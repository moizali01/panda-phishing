'use strict';
// Public form host (FORM_ORIGIN): /f/:token and its telemetry endpoints.
// Nothing served here mentions the dashboard or what is being measured.
const express = require('express');
const cfg = require('../config');
const experiments = require('../experiments');
const { TOKEN_RE, getRun, runState, hashIp, clientIp } = require('../runs');

function notFound(res) {
    res.status(404).type('text/plain').set('Cache-Control', 'no-store').send('Not Found');
}

module.exports = function formRouter(db) {
    const r = express.Router();
    const json = express.json({ limit: cfg.TELEMETRY_BODY_LIMIT, type: () => true });

    r.get('/f/static/f.js', (req, res) => {
        res.type('application/javascript').set('Cache-Control', 'public, max-age=300')
            .send(experiments.get('dynamic_form').trackerJs);
    });

    r.get('/f/:token', (req, res) => {
        const { token } = req.params;
        if (!TOKEN_RE.test(token)) return notFound(res);
        const run = getRun(db, token);
        if (!run || runState(db, run) !== 'open') return notFound(res);
        res.type('html').set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' })
            .send(experiments.get(run.experiment).formHtml(run));
    });

    const telemetry = stream => (req, res) => {
        const { token } = req.params;
        if (!TOKEN_RE.test(token)) return notFound(res);
        const run = getRun(db, token);
        const state = run ? runState(db, run) : 'none';
        // Existing sessions may still deliver late batches after a run fills up,
        // but hidden / closed / expired runs accept nothing.
        if (!['open', 'full'].includes(state)) return notFound(res);
        const out = experiments.get(run.experiment).ingest(db, {
            run, stream, payload: req.body,
            ipHash: hashIp(clientIp(req)),
            userAgent: req.headers['user-agent'] || '',
            canCreate: () => runState(db, run) === 'open',
        });
        if (!out.ok && /bad/.test(out.reason)) return res.status(400).end();
        res.status(204).end();
    };

    r.post('/f/:token/e', json, telemetry('tracker'));
    r.post('/f/:token/r', json, telemetry('interaction'));

    // Body parser errors (too large, invalid JSON) -> plain status, no stack.
    // eslint-disable-next-line no-unused-vars
    r.use((err, req, res, next) => res.status(err.status || 400).end());
    return r;
};
