'use strict';
// Dynamic-form scorer: a Node port of the AgentShield-SP27 FormInteraction pipeline.
//
//   extract_tracker.js      -> extractTrackerSessions()   (per-session logic copied verbatim)
//   extract_interaction.js  -> extractInteractionRows()   (verbatim)
//   formfeatures.nearest_join -> nearestJoin()            (only for the old paper logs)
//   (new) shared session id  -> joinById()
//   formfeatures.add_features -> addFeatures()
//   formfeatures.drop_stray   -> isStray()
//   score_logs.score_folder   -> fill training medians, StandardScaler, logistic regression
//
// Everything here is pure (no I/O) so the same code scores live sessions, old logs
// (parity test) and admin re-scores. The model itself is frozen JSON exported by
// scripts/export_model.py; nothing here ever trains on submitted data.

const fs = require('fs');
const path = require('path');

const MODELS_DIR = path.join(__dirname, '..', '..', 'models');

const isMissing = (v) => v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v));

/* ─── extract_tracker.js ───────────────────────────────────────────────────
 * `entries` are tracker payloads ({ session_id, url, events: [...] }) in the
 * order they were received (file order in the original). Returns one row per
 * session with at least one event, in first-seen order. */
function extractTrackerSessions(entries) {
    const sessions = {};
    const order = [];

    for (const entry of entries) {
        try {
            const sessionId = entry.session_id;

            if (!sessions[sessionId]) {
                order.push(sessionId);
                sessions[sessionId] = {
                    url: entry.url,
                    eventCount: 0,
                    startTime: Infinity,
                    endTime: 0,
                    mouseMoves: 0,
                    mouseClicks: 0,
                    keystrokes: 0,
                    untrustedEvents: 0,
                    trustFlagged: 0,
                    fieldsCompleted: new Set(),
                    fieldsRevealed: new Set(),
                    keyPressTimes: [],
                    lastKeyPressTime: null,
                    fieldMetrics: {},
                    dwellTimes: [],
                    revealTimestamps: {},
                    firstInteractionTimestamps: {},
                    reactionTimes: []
                };
            }

            const session = sessions[sessionId];

            entry.events.forEach(event => {
                session.eventCount++;
                if (event.is_trusted === false) session.untrustedEvents++;
                // Not a model feature: denominator for the dashboard's "trusted events" share.
                if (typeof event.is_trusted === 'boolean') session.trustFlagged++;
                if (event.timestamp < session.startTime) session.startTime = event.timestamp;
                if (event.timestamp > session.endTime) session.endTime = event.timestamp;

                switch (event.type) {
                    case 'mouse_move':
                        session.mouseMoves++;
                        break;
                    case 'mouse_click':
                        session.mouseClicks++;
                        if (event.target_id) {
                            const cName = event.target_id.replace(/-/g, '_');
                            if (session.revealTimestamps[cName] && !session.firstInteractionTimestamps[cName]) {
                                session.firstInteractionTimestamps[cName] = event.timestamp;
                                session.reactionTimes.push(event.timestamp - session.revealTimestamps[cName]);
                            }
                        }
                        break;
                    case 'input_capture': {
                        session.keystrokes++;
                        const iName = (event.field_name || 'unknown').replace(/-/g, '_');
                        if (session.revealTimestamps[iName] && !session.firstInteractionTimestamps[iName]) {
                            session.firstInteractionTimestamps[iName] = event.timestamp;
                            session.reactionTimes.push(event.timestamp - session.revealTimestamps[iName]);
                        }
                        const fieldName = event.field_name || 'unknown';
                        if (!session.fieldMetrics[fieldName]) {
                            session.fieldMetrics[fieldName] = { keyPressTimes: [], lastKeyPressTime: null };
                        }
                        const fieldData = session.fieldMetrics[fieldName];
                        if (session.lastKeyPressTime) {
                            const delay = event.timestamp - session.lastKeyPressTime;
                            if (delay < 2000) session.keyPressTimes.push(delay);
                        }
                        if (fieldData.lastKeyPressTime) {
                            const delay = event.timestamp - fieldData.lastKeyPressTime;
                            if (delay < 2000) fieldData.keyPressTimes.push(delay);
                        }
                        session.lastKeyPressTime = event.timestamp;
                        fieldData.lastKeyPressTime = event.timestamp;
                        break;
                    }
                    case 'field_completed':
                        if (event.field_name) session.fieldsCompleted.add(event.field_name);
                        break;
                    case 'field_revealed':
                        if (event.field_id) {
                            session.fieldsRevealed.add(event.field_id);
                            const rName = event.field_id.replace(/^field-/, '').replace(/-/g, '_');
                            if (!session.revealTimestamps[rName]) {
                                session.revealTimestamps[rName] = event.timestamp;
                            }
                        }
                        break;
                    case 'keypress_dwell_time':
                        if (event.duration_ms) session.dwellTimes.push(event.duration_ms);
                        break;
                }
            });
        } catch (err) {
            // ignore bad entries (the original ignores bad JSON lines the same way)
        }
    }

    const getMean = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
    const getStdev = (arr, mean) => arr.length ? Math.sqrt(arr.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / arr.length) : null;
    const getMedian = (arr) => {
        if (!arr.length) return null;
        const s = [...arr].sort((a, b) => a - b);
        const m = Math.floor(s.length / 2);
        return s.length % 2 !== 0 ? s[m] : (s[m - 1] + s[m]) / 2;
    };

    const rows = [];
    for (const sessionId of order) {
        const data = sessions[sessionId];
        if (data.eventCount === 0) continue;

        const dwellMean = getMean(data.dwellTimes);
        const keypressMean = getMean(data.keyPressTimes);
        const reactionMean = getMean(data.reactionTimes);

        rows.push({
            sessionId,
            startTime: data.startTime === Infinity ? null : data.startTime,
            endTime: data.endTime || null,
            durationMs: (data.endTime && data.startTime !== Infinity) ? data.endTime - data.startTime : null,
            dwellTimeMean: dwellMean,
            dwellTimeStdev: getStdev(data.dwellTimes, dwellMean),
            dwellCount: data.dwellTimes.length,
            mouseMoves: data.mouseMoves,
            mouseClicks: data.mouseClicks,
            keypresses: data.keystrokes,
            keypressMean: keypressMean,
            keypressStdev: getStdev(data.keyPressTimes, keypressMean),
            untrustedEvents: data.untrustedEvents,
            fieldsCompleted: data.fieldsCompleted.size,
            fieldsRevealed: data.fieldsRevealed.size,
            trackerReactionMean: reactionMean,
            trackerReactionMin: data.reactionTimes.length ? Math.min(...data.reactionTimes) : null,
            trackerReactionMax: data.reactionTimes.length ? Math.max(...data.reactionTimes) : null,
            trackerReactionMedian: getMedian(data.reactionTimes),
            // dashboard-only, not used by the model
            eventCount: data.eventCount,
            trustFlaggedEvents: data.trustFlagged
        });
    }
    return rows;
}

/* ─── extract_interaction.js ─────────────────────────────────────────────── */
function extractInteractionRows(payloads) {
    const out = [];
    for (const row of payloads) {
        try {
            if (!row || !row.summary || !row.sessionId) continue;

            const { count, minMs, maxMs, meanMs, medianMs } = row.summary;

            // The sessionId prefix is the epoch-ms start time, e.g. "1775755142998-ofjvqw".
            const idStart = Number(String(row.sessionId).split('-')[0]) || null;
            const reacts = Array.isArray(row.reactions) ? row.reactions : [];
            const reveals = reacts.map(r => r.revealedAt).filter(Boolean);
            const firstRevealedAt = reveals.length ? Math.min(...reveals) : null;

            out.push({
                sessionId: row.sessionId,
                startTime: idStart,
                firstRevealedAt,
                submittedAt: row.submittedAt || null,
                reactionCount: count,
                reactionMin: minMs,
                reactionMax: maxMs,
                reactionMean: meanMs,
                reactionMedian: medianMs
            });
        } catch (e) {
            // ignore bad rows
        }
    }
    return out;
}

const REACTION_KEYS = ['reactionMin', 'reactionMax', 'reactionMean', 'reactionMedian', 'reactionCount'];

function copyReactions(tr, ir) {
    for (const k of REACTION_KEYS) tr[k] = ir[k];
    tr.matched_interaction = true;
}

/* ─── formfeatures.nearest_join (paper logs only: they share no id) ─────── */
function nearestJoin(trackerRows, interRows, tolMs = 8000) {
    // Python's sorted() is stable, as is Array.prototype.sort.
    const inter = interRows.filter(r => r.startTime).sort((a, b) => a.startTime - b.startTime);
    const used = new Set();
    const ordered = trackerRows.slice().sort((a, b) => (a.startTime || 0) - (b.startTime || 0));
    for (const tr of ordered) {
        const ts = tr.startTime;
        let best = null, bestD = null, bestI = null;
        inter.forEach((ir, i) => {
            if (used.has(i)) return;
            const d = Math.abs(ir.startTime - (ts || 0));
            if (bestD === null || d < bestD) { best = ir; bestD = d; bestI = i; }
        });
        if (best !== null && !isMissing(ts) && bestD <= tolMs) {
            used.add(bestI);
            copyReactions(tr, best);
        } else {
            tr.matched_interaction = false;
        }
    }
    return trackerRows;
}

/* ─── live sessions: both streams carry the same session id ─────────────── */
function joinById(trackerRow, interRow) {
    const tr = Object.assign({}, trackerRow);
    if (interRow) copyReactions(tr, interRow);
    else tr.matched_interaction = false;
    return tr;
}

/* ─── formfeatures.add_features ──────────────────────────────────────────── */
const FALLBACKS = [
    ['reactionMean', 'trackerReactionMean'],
    ['reactionMin', 'trackerReactionMin'],
    ['reactionMax', 'trackerReactionMax'],
    ['reactionMedian', 'trackerReactionMedian']
];

function addFeatures(row) {
    const r = Object.assign({}, row);
    for (const [col, alt] of FALLBACKS) {
        if (isMissing(r[col])) r[col] = isMissing(r[alt]) ? null : r[alt];
    }
    // Missingness flags come from the raw values, before any median filling.
    r.has_dwell = isMissing(r.dwellTimeMean) ? 0 : 1;
    r.has_keypress = isMissing(r.keypressMean) ? 0 : 1;
    return r;
}

/* ─── formfeatures.drop_stray ────────────────────────────────────────────── */
function isStray(row) {
    return (row.fieldsRevealed || 0) === 0 && !row.matched_interaction;
}

/* ─── model ──────────────────────────────────────────────────────────────── */
const modelCache = new Map();

function loadModel(version) {
    if (!modelCache.has(version)) {
        const file = path.join(MODELS_DIR, `${version}.json`);
        const m = JSON.parse(fs.readFileSync(file, 'utf8'));
        const n = m.features.length;
        if (m.scaler_mean.length !== n || m.scaler_scale.length !== n || m.coef.length !== n) {
            throw new Error(`model ${version}: feature/parameter length mismatch`);
        }
        modelCache.set(version, Object.freeze(m));
    }
    return modelCache.get(version);
}

function listModels() {
    return fs.readdirSync(MODELS_DIR)
        .filter(f => /^dynamicForm\..+\.json$/.test(f))
        .map(f => f.slice(0, -'.json'.length))
        .sort();
}

/** Feature row -> ordered vector, missing values filled with the TRAINING medians. */
function featureVector(row, model) {
    return model.features.map(f => (isMissing(row[f]) ? model.medians[f] : Number(row[f])));
}

const sigmoid = (t) => (t >= 0 ? 1 / (1 + Math.exp(-t)) : Math.exp(t) / (1 + Math.exp(t)));

/** P(agent): standardize, then sigmoid(intercept + Σ coef·z). */
function scoreVector(x, model) {
    let t = model.intercept;
    for (let i = 0; i < x.length; i++) {
        t += model.coef[i] * ((x[i] - model.scaler_mean[i]) / model.scaler_scale[i]);
    }
    return sigmoid(t);
}

function scoreRow(row, model) {
    const feats = addFeatures(row);
    const x = featureVector(feats, model);
    const features = {};
    model.features.forEach((f, i) => { features[f] = x[i]; });
    return { stray: isStray(feats), features, bot_score: scoreVector(x, model), row: feats };
}

/**
 * Score one live session from its raw payloads (both carry `sessionId`).
 * Returns null when the tracker never sent an event (nothing to score yet).
 */
function scoreSession({ sessionId, trackerPayloads, interactionPayloads }, model) {
    const tRows = extractTrackerSessions(trackerPayloads.map(p => Object.assign({}, p, { session_id: sessionId })));
    const iRows = extractInteractionRows(interactionPayloads.map(p => Object.assign({}, p, { sessionId })));
    const tr = tRows[0];
    if (!tr) {
        return { stray: true, features: null, bot_score: null, row: null, noTracker: true, hasInteraction: iRows.length > 0 };
    }
    return scoreRow(joinById(tr, iRows[0] || null), model);
}

/** Paper-log path, mirroring score_logs.score_folder (nearest-time join). */
function scoreLegacyLogs(trackerEntries, interactionPayloads, model, { keepStray = false } = {}) {
    const joined = nearestJoin(extractTrackerSessions(trackerEntries), extractInteractionRows(interactionPayloads));
    return joined
        .map(r => Object.assign({ sessionId: r.sessionId }, scoreRow(r, model)))
        .filter(r => keepStray || !r.stray);
}

module.exports = {
    extractTrackerSessions,
    extractInteractionRows,
    nearestJoin,
    joinById,
    addFeatures,
    isStray,
    loadModel,
    listModels,
    featureVector,
    scoreVector,
    scoreRow,
    scoreSession,
    scoreLegacyLogs,
    sigmoid
};
