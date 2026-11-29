'use strict';
// Background loop: finds open sessions that are finished and scores them.
const cfg = require('./config');
const experiments = require('./experiments');

function tick(db, now = Date.now()) {
    const open = db.prepare(`SELECT s.*, e.slug AS experiment FROM sessions s
                             JOIN runs r ON r.token = s.run_token JOIN experiments e ON e.id = r.experiment_id
                             WHERE s.status = 'open'`).all();
    let done = 0;
    for (const s of open) {
        const exp = experiments.get(s.experiment);
        if (!exp.finalizeSession(s, now)) continue;
        try {
            exp.score(db, s, exp.activeModel(db), { now });
            done++;
        } catch (err) {
            console.error(`[dash] scoring ${s.id} failed:`, err.message);
        }
    }
    return done;
}

function start(db) {
    const t = setInterval(() => {
        try { tick(db); } catch (err) { console.error('[dash] finalizer:', err.message); }
    }, cfg.FINALIZE_TICK_MS);
    t.unref();
    return () => clearInterval(t);
}

/** Re-score every finished session with `modelVersion` (does not change statuses' meaning). */
function rescoreAll(db, slug, modelVersion) {
    const exp = experiments.get(slug);
    exp.loadModel(modelVersion);   // throws if the model file is missing
    const rows = db.prepare(`SELECT s.* FROM sessions s JOIN runs r ON r.token = s.run_token
                             JOIN experiments e ON e.id = r.experiment_id
                             WHERE e.slug = ? AND s.status != 'open'`).all(slug);
    db.transaction(() => { for (const s of rows) exp.score(db, s, modelVersion); })();
    return rows.length;
}

module.exports = { tick, start, rescoreAll };
