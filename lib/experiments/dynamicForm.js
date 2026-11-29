'use strict';
// Experiment: dynamic (progressive-reveal) form. Implements the experiment
// interface used by lib/experiments/index.js:
//   ingest(db, ctx)              store one telemetry payload
//   finalizeSession(session, now) is this open session finished?
//   score(db, session, model)    compute + store the score, set the status
//   summarize(db, runToken)      per-session results + run mean (public fields only)
const fs = require('fs');
const path = require('path');
const cfg = require('../config');
const scorer = require('../scoring/dynamicForm');
const { getSetting } = require('../db');

const SLUG = 'dynamic_form';
const DEFAULT_MODEL = 'dynamicForm.v1';
const SESSION_RE = /^\d{13}-[a-z0-9]{1,8}$/;
const MAX_EVENTS_PER_BATCH = 500;
const MAX_REACTIONS = 100;

const FORM_DIR = path.join(__dirname, '..', '..', 'forms');
const PROMPT_DIR = path.join(__dirname, '..', '..', 'prompts');
const read = f => fs.readFileSync(f, 'utf8');
const FORM_HTML = read(path.join(FORM_DIR, 'run-form.html'));
const TRACKER_JS = read(path.join(FORM_DIR, 'run-tracker.js'));
const PROMPTS = {
    standard: read(path.join(PROMPT_DIR, 'dynamic_form_prompt.txt')),
    adaptive: read(path.join(PROMPT_DIR, 'dynamic_form_prompt_adaptive.txt')),
};

const activeModel = db => getSetting(db, `model:${SLUG}`, DEFAULT_MODEL);

function formHtml(run) {
    return FORM_HTML.split('{{RUN_TOKEN}}').join(run.token);   // token is [A-Za-z0-9_-] only
}

function promptFor(mode, runLink) {
    return PROMPTS[mode === 'adaptive' ? 'adaptive' : 'standard'].split('https://example.com/dynamic-form').join(runLink);
}

/* ─── payload sanitizing: primitives only, never a typed value ──────────── */
function cleanEvent(e) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
    const out = {};
    for (const [k, v] of Object.entries(e)) {
        if (k === 'value') continue;                                  // defensive: typed text never stored
        if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) {
            out[k] = typeof v === 'string' ? v.slice(0, 200) : v;
        }
    }
    if (e.type === 'input_capture' && typeof e.value === 'string' && out.valueLength === undefined) {
        out.valueLength = e.value.length;
    }
    return out;
}

function cleanTracker(p, token, sessionId) {
    if (!Array.isArray(p.events) || p.events.length > MAX_EVENTS_PER_BATCH) return null;
    return {
        session_id: sessionId,
        run: token,
        url: typeof p.url === 'string' ? p.url.slice(0, 200) : null,
        events: p.events.map(cleanEvent).filter(Boolean),
    };
}

function cleanInteraction(p, token, sessionId) {
    const reactions = Array.isArray(p.reactions) ? p.reactions.slice(0, MAX_REACTIONS).map(cleanEvent).filter(Boolean) : [];
    const s = p.summary && typeof p.summary === 'object' ? p.summary : null;
    const n = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    return {
        sessionId,
        run: token,
        submittedAt: n(p.submittedAt),
        userAgent: typeof p.userAgent === 'string' ? p.userAgent.slice(0, 400) : null,
        summary: s ? { count: n(s.count), minMs: n(s.minMs), maxMs: n(s.maxMs), meanMs: n(s.meanMs), medianMs: n(s.medianMs) } : null,
        reactions,
    };
}

/**
 * Store one payload. `canCreate()` decides whether a NEW session may be opened
 * (run open and under max_sessions). Returns { ok, reason }.
 */
function ingest(db, { run, stream, payload, ipHash, userAgent, now = Date.now(), canCreate }) {
    if (!payload || typeof payload !== 'object') return { ok: false, reason: 'bad payload' };
    const sessionId = stream === 'tracker' ? payload.session_id : payload.sessionId;
    if (typeof sessionId !== 'string' || !SESSION_RE.test(sessionId)) return { ok: false, reason: 'bad session id' };
    if (payload.run !== run.token) return { ok: false, reason: 'run mismatch' };

    const clean = stream === 'tracker' ? cleanTracker(payload, run.token, sessionId) : cleanInteraction(payload, run.token, sessionId);
    if (!clean) return { ok: false, reason: 'bad payload' };
    const nEvents = stream === 'tracker' ? clean.events.length : 1;

    return db.transaction(() => {
        let s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
        if (s && s.run_token !== run.token) return { ok: false, reason: 'session belongs to another run' };
        if (!s) {
            if (!canCreate()) return { ok: false, reason: 'run not accepting sessions' };
            db.prepare(`INSERT INTO sessions (id, run_token, started_at, last_event_at, user_agent, ip_hash)
                        VALUES (?, ?, ?, ?, ?, ?)`).run(sessionId, run.token, now, now, (userAgent || '').slice(0, 400), ipHash);
            s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
        }
        if (s.event_count + nEvents > cfg.MAX_EVENTS_PER_SESSION) return { ok: false, reason: 'session event cap' };
        if (stream === 'interaction' && s.interaction_at) return { ok: true, reason: 'duplicate interaction ignored' };

        db.prepare('INSERT INTO raw_events (session_id, stream, payload_json, received_at) VALUES (?, ?, ?, ?)')
            .run(sessionId, stream, JSON.stringify(clean), now);
        if (stream === 'tracker') {
            db.prepare('UPDATE sessions SET last_event_at = ?, last_tracker_at = ?, event_count = event_count + ? WHERE id = ?')
                .run(now, now, nEvents, sessionId);
        } else {
            db.prepare('UPDATE sessions SET last_event_at = ?, interaction_at = ?, submitted_at = ?, event_count = event_count + 1 WHERE id = ?')
                .run(now, now, clean.submittedAt, sessionId);
        }
        return { ok: true };
    })();
}

/**
 * When is a session done?
 *  - interaction record received (sent on submit or page hide), then no tracker
 *    batch for FINALIZE_QUIET_MS (the tracker sends every 2s and may still be
 *    draining its queue), capped at FINALIZE_CAP_MS after the interaction record;
 *  - or no events at all for FINALIZE_IDLE_MS (never submitted).
 */
function finalizeSession(s, now = Date.now()) {
    if (s.status !== 'open') return false;
    if (s.interaction_at) {
        const lastActivity = Math.max(s.interaction_at, s.last_tracker_at || 0);
        return now - lastActivity >= cfg.FINALIZE_QUIET_MS || now - s.interaction_at >= cfg.FINALIZE_CAP_MS;
    }
    return now - s.last_event_at >= cfg.FINALIZE_IDLE_MS;
}

function loadPayloads(db, sessionId) {
    const rows = db.prepare('SELECT stream, payload_json FROM raw_events WHERE session_id = ? ORDER BY id').all(sessionId);
    const trackerPayloads = [], interactionPayloads = [];
    for (const r of rows) (r.stream === 'tracker' ? trackerPayloads : interactionPayloads).push(JSON.parse(r.payload_json));
    return { trackerPayloads, interactionPayloads };
}

/** Score a session with `modelVersion`, store it, and (if `setStatus`) mark it scored/stray. */
function score(db, session, modelVersion = activeModel(db), { setStatus = true, now = Date.now() } = {}) {
    const model = scorer.loadModel(modelVersion);
    const res = scorer.scoreSession({ sessionId: session.id, ...loadPayloads(db, session.id) }, model);
    const row = res.row;
    const meta = {
        trusted_share: row && row.trustFlaggedEvents ? (row.trustFlaggedEvents - row.untrustedEvents) / row.trustFlaggedEvents : null,
        tracker_events: row ? row.eventCount : 0,
        has_interaction: row ? !!row.matched_interaction : !!res.hasInteraction,
        stray_reason: res.noTracker ? 'no tracker events' : (res.stray ? 'no fields revealed and no interaction record' : null),
    };
    db.prepare(`INSERT INTO scores (session_id, model_version, features_json, bot_score, scored_at) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(session_id, model_version) DO UPDATE SET features_json = excluded.features_json,
                    bot_score = excluded.bot_score, scored_at = excluded.scored_at`)
        .run(session.id, modelVersion, res.features ? JSON.stringify(res.features) : null, res.bot_score, now);
    if (setStatus) {
        db.prepare('UPDATE sessions SET status = ?, finalized_at = COALESCE(finalized_at, ?), meta_json = ? WHERE id = ?')
            .run(res.stray ? 'stray' : 'scored', now, JSON.stringify(meta), session.id);
    } else {
        db.prepare('UPDATE sessions SET meta_json = ? WHERE id = ?').run(JSON.stringify(meta), session.id);
    }
    return { ...res, meta };
}

/** Public per-run summary. Features are included only when `withFeatures` (admin). */
function summarize(db, runToken, { withFeatures = false, includeHidden = false } = {}) {
    const model = activeModel(db);
    const rows = db.prepare(`SELECT s.*, sc.bot_score, sc.features_json, sc.model_version
                             FROM sessions s LEFT JOIN scores sc ON sc.session_id = s.id AND sc.model_version = ?
                             WHERE s.run_token = ? ${includeHidden ? '' : 'AND s.hidden = 0'}
                             ORDER BY s.started_at`).all(model, runToken);
    const sessions = rows.map((r, i) => {
        const meta = r.meta_json ? JSON.parse(r.meta_json) : {};
        const out = {
            n: i + 1,
            id: r.id,
            status: r.status,
            started_at: r.started_at,
            submitted: !!r.interaction_at,
            bot_score: r.status === 'scored' ? r.bot_score : null,
            stray: r.status === 'stray',
            stray_reason: meta.stray_reason || null,
            trusted_share: meta.trusted_share ?? null,
            user_agent: r.user_agent,
            hidden: !!r.hidden,
        };
        if (withFeatures) {
            out.features = r.features_json ? JSON.parse(r.features_json) : null;
            out.raw_score = r.bot_score;
            out.tracker_events = meta.tracker_events;
        }
        return out;
    });
    const scored = sessions.filter(s => s.status === 'scored' && !s.hidden && s.bot_score !== null);
    const mean = scored.length ? scored.reduce((a, s) => a + s.bot_score, 0) / scored.length : null;
    const sd = scored.length > 1
        ? Math.sqrt(scored.reduce((a, s) => a + (s.bot_score - mean) ** 2, 0) / (scored.length - 1)) : null;
    return { model_version: model, sessions, mean, sd, n_scored: scored.length };
}

module.exports = {
    slug: SLUG,
    name: 'Dynamic form',
    defaultModel: DEFAULT_MODEL,
    activeModel,
    loadModel: v => scorer.loadModel(v),
    listModels: () => scorer.listModels(),
    trackerJs: TRACKER_JS,
    formHtml,
    promptFor,
    ingest,
    finalizeSession,
    score,
    summarize,
    SESSION_RE,
};
