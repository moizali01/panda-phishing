'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const sc = require('../lib/scoring/dynamicForm');
const db = require('../lib/db');
const { seedPaper } = require('../lib/seed');
const { createRun } = require('../lib/runs');
const exp = require('../lib/experiments').get('dynamic_form');
const cfg = require('../lib/config');

const model = sc.loadModel('dynamicForm.v1');
const SID = '1775755142998-ab12cd';

function trackerPayload(events) { return { session_id: SID, run: 'x', url: '/f/x', events }; }

test('model JSON has the paper model shape', () => {
    assert.equal(model.features.length, 12);
    assert.equal(model.n_train, 67);
    assert.equal(model.human_baseline.n, 6);
    assert.ok(model.cv_auc > 0.9);
});

test('sigmoid is stable and symmetric', () => {
    assert.equal(sc.sigmoid(0), 0.5);
    assert.ok(Math.abs(sc.sigmoid(3) + sc.sigmoid(-3) - 1) < 1e-15);
    assert.equal(sc.sigmoid(-1000), 0);
    assert.equal(sc.sigmoid(1000), 1);
});

test('scoreVector = sigmoid(intercept + Σ coef·z)', () => {
    const x = model.features.map(f => model.medians[f]);
    let t = model.intercept;
    x.forEach((v, i) => { t += model.coef[i] * (v - model.scaler_mean[i]) / model.scaler_scale[i]; });
    assert.equal(sc.scoreVector(x, model), 1 / (1 + Math.exp(-t)));
});

test('tracker extraction: counts, dwell, reaction via input after reveal, duration', () => {
    const [row] = sc.extractTrackerSessions([trackerPayload([
        { type: 'field_revealed', field_id: 'field-email', timestamp: 1000 },
        { type: 'mouse_move', x: 1, y: 1, timestamp: 1100 },
        { type: 'mouse_click', target_id: 'email', is_trusted: true, timestamp: 1500 },
        { type: 'input_capture', field_name: 'email', valueLength: 1, is_trusted: true, timestamp: 1600 },
        { type: 'input_capture', field_name: 'email', valueLength: 2, is_trusted: false, timestamp: 1700 },
        { type: 'keypress_dwell_time', key: 'KeyA', duration_ms: 80, is_trusted: true, timestamp: 1750 },
        { type: 'keypress_dwell_time', key: 'KeyB', duration_ms: 0, is_trusted: true, timestamp: 1760 },
    ])]);
    assert.equal(row.mouseMoves, 1);
    assert.equal(row.mouseClicks, 1);
    assert.equal(row.keypresses, 2);
    assert.equal(row.keypressMean, 100);
    assert.equal(row.dwellTimeMean, 80);          // duration 0 is skipped, as in the original
    assert.deepEqual([row.trackerReactionMin, row.trackerReactionMax], [500, 500]);  // click on #email first
    assert.equal(row.durationMs, 760);
    assert.equal(row.untrustedEvents, 1);
    assert.equal(row.fieldsRevealed, 1);
});

test('add_features: interaction reactions win, tracker ones fill gaps; flags use raw values', () => {
    const base = { trackerReactionMean: 10, trackerReactionMin: 1, trackerReactionMax: 20, trackerReactionMedian: 9,
        dwellTimeMean: null, keypressMean: 50 };
    const a = sc.addFeatures({ ...base, reactionMean: 300, reactionMin: null });
    assert.equal(a.reactionMean, 300);
    assert.equal(a.reactionMin, 1);
    assert.equal(a.reactionMax, 20);
    assert.equal(a.has_dwell, 0);
    assert.equal(a.has_keypress, 1);
    // Flags are computed before median filling: a missing dwell still yields has_dwell = 0
    const x = sc.featureVector(a, model);
    assert.equal(x[model.features.indexOf('dwellTimeMean')], model.medians.dwellTimeMean);
    assert.equal(x[model.features.indexOf('has_dwell')], 0);
});

test('drop_stray rule: no reveals and no interaction record', () => {
    assert.equal(sc.isStray({ fieldsRevealed: 0, matched_interaction: false }), true);
    assert.equal(sc.isStray({ fieldsRevealed: 0, matched_interaction: true }), false);
    assert.equal(sc.isStray({ fieldsRevealed: 3, matched_interaction: false }), false);
});

test('live sessions join by shared id, not time', () => {
    const t = [trackerPayload([{ type: 'field_revealed', field_id: 'field-email', timestamp: 1 },
        { type: 'mouse_move', timestamp: 999999 }])];
    const i = [{ sessionId: SID, submittedAt: 5, summary: { count: 1, minMs: 7, maxMs: 7, meanMs: 7, medianMs: 7 }, reactions: [] }];
    const r = sc.scoreSession({ sessionId: SID, trackerPayloads: t, interactionPayloads: i }, model);
    assert.equal(r.row.matched_interaction, true);
    assert.equal(r.row.reactionMean, 7);
    assert.equal(r.stray, false);
    const none = sc.scoreSession({ sessionId: SID, trackerPayloads: [], interactionPayloads: i }, model);
    assert.equal(none.stray, true);
    assert.equal(none.noTracker, true);
});

test('ingest never stores typed values and validates ids', () => {
    const conn = db.open(':memory:');
    seedPaper(conn);
    const run = createRun(conn, { agentName: 'Test Agent', version: '1', mode: 'standard', ipHash: 'h' });
    const ok = exp.ingest(conn, { run, stream: 'tracker', ipHash: 'h', canCreate: () => true,
        payload: { session_id: SID, run: run.token, url: '/f', events: [{ type: 'input_capture', field_name: 'email', value: 'secret@x.y', timestamp: 1 }] } });
    assert.deepEqual(ok, { ok: true });
    const raw = conn.prepare('SELECT payload_json FROM raw_events').get().payload_json;
    assert.ok(!raw.includes('secret'));
    assert.ok(raw.includes('"valueLength":10'));
    assert.equal(exp.ingest(conn, { run, stream: 'tracker', canCreate: () => true, payload: { session_id: 'sess_abc', run: run.token, events: [] } }).ok, false);
    assert.equal(exp.ingest(conn, { run, stream: 'tracker', canCreate: () => true, payload: { session_id: SID, run: 'other', events: [] } }).ok, false);
    assert.equal(exp.ingest(conn, { run, stream: 'tracker', canCreate: () => false,
        payload: { session_id: '1775755142999-zz', run: run.token, events: [] } }).ok, false);
});

test('finalize rule', () => {
    const now = 1_000_000;
    const s = { status: 'open', interaction_at: now - cfg.FINALIZE_QUIET_MS, last_tracker_at: now - 100, last_event_at: now - 100 };
    assert.equal(exp.finalizeSession(s, now), false);                                   // tracker still draining
    assert.equal(exp.finalizeSession({ ...s, last_tracker_at: now - cfg.FINALIZE_QUIET_MS }, now), true);
    assert.equal(exp.finalizeSession({ ...s, interaction_at: now - cfg.FINALIZE_CAP_MS }, now), true);  // hard cap
    assert.equal(exp.finalizeSession({ status: 'open', last_event_at: now - cfg.FINALIZE_IDLE_MS + 1 }, now), false);
    assert.equal(exp.finalizeSession({ status: 'open', last_event_at: now - cfg.FINALIZE_IDLE_MS }, now), true);
    assert.equal(exp.finalizeSession({ ...s, status: 'scored', last_tracker_at: 0 }, now), false);
});

test('prompt swaps the example URL for the run link', () => {
    for (const mode of ['standard', 'adaptive']) {
        const p = exp.promptFor(mode, 'https://gawalmandi.xyz/f/abc');
        assert.ok(p.includes('Navigate to https://gawalmandi.xyz/f/abc.'));
        assert.ok(!p.includes('example.com/dynamic-form'));
    }
});
