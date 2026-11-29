'use strict';
// Dashboard host (DASH_HOSTS): leaderboard, run registration, run pages, method.
const express = require('express');
const cfg = require('../config');
const views = require('../views');
const experiments = require('../experiments');
const lb = require('../leaderboard');
const adminRouter = require('./admin');
const { createRun, getRun, runState, hashIp, clientIp } = require('../runs');
const { limiter } = require('../ratelimit');

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,100}\.[^\s@]{2,}$/;

module.exports = function dashRouter(db) {
    const r = express.Router();
    const form = express.urlencoded({ extended: false, limit: '8kb' });
    const createLimit = limiter({ limit: cfg.RUNS_PER_HOUR_PER_IP, windowMs: 3600 * 1000 });
    const admin = adminRouter.isAdmin;

    r.use((req, res, next) => {
        res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' });
        next();
    });

    r.get('/', (req, res) => {
        res.send(views.leaderboard({ ...lb.leaderboard(db), isAdmin: admin(req) }));
    });

    r.get('/new', (req, res) => res.send(views.newRun({ isAdmin: admin(req) })));

    r.post('/new', form, (req, res) => {
        const b = req.body || {};
        const v = {
            agent: String(b.agent || '').trim().slice(0, 60),
            vendor: String(b.vendor || '').trim().slice(0, 60),
            version: String(b.version || '').trim().slice(0, 40),
            mode: b.mode === 'adaptive' ? 'adaptive' : 'standard',
            email: String(b.email || '').trim().slice(0, 120),
            notes: String(b.notes || '').trim().slice(0, 1000),
        };
        const fail = (code, error) => res.status(code).send(views.newRun({ error, values: v, isAdmin: admin(req) }));
        if (!v.agent || !/[a-z0-9]/i.test(v.agent)) return fail(400, 'Agent name is required.');
        if (!v.version) return fail(400, 'Version is required.');
        if (v.email && !EMAIL_RE.test(v.email)) return fail(400, 'That email address does not look valid.');
        const ipHash = hashIp(clientIp(req));
        if (!admin(req) && !createLimit.take(ipHash)) return fail(429, 'Too many runs created from your network in the last hour. Try again later.');
        const run = createRun(db, { agentName: v.agent, vendor: v.vendor, version: v.version, mode: v.mode,
            email: v.email, notes: v.notes, ipHash });
        res.redirect(303, `/runs/${run.token}?new=1`);
    });

    function runView(req, token) {
        const run = getRun(db, token);
        if (!run || run.source === 'paper' || (run.hidden && !admin(req))) return null;
        const exp = experiments.get(run.experiment);
        const model = exp.loadModel(exp.activeModel(db));
        const link = `${cfg.FORM_ORIGIN}/f/${run.token}`;
        return {
            run, exp, link,
            state: runState(db, run),
            prompt: exp.promptFor(run.mode, link),
            summary: exp.summarize(db, run.token),
            baseline: model.human_baseline,
            inTraining: lb.inTraining(run.agent_slug, model),
        };
    }

    r.get('/runs/:token', (req, res) => {
        const v = runView(req, req.params.token);
        if (!v) return res.status(404).send(views.notFound({ isAdmin: admin(req) }));
        res.set('Cache-Control', 'no-store').send(views.runPage({ ...v, created: req.query.new === '1', isAdmin: admin(req) }));
    });

    r.get('/api/runs/:token', (req, res) => {
        const v = runView(req, req.params.token);
        if (!v) return res.status(404).json({ error: 'not found' });
        res.set('Cache-Control', 'no-store').json({ token: v.run.token, state: v.state, summary: v.summary, baseline: v.baseline });
    });

    r.get('/agents/:slug', (req, res) => {
        const h = lb.agentHistory(db, req.params.slug);
        if (!h) return res.status(404).send(views.notFound({ isAdmin: admin(req) }));
        res.send(views.agentPage({ ...h, isAdmin: admin(req) }));
    });

    r.get('/about', (req, res) => {
        const exp = experiments.get('dynamic_form');
        res.send(views.about({ model: exp.loadModel(exp.activeModel(db)), isAdmin: admin(req) }));
    });

    r.use(adminRouter(db));

    r.use((req, res) => res.status(404).send(views.notFound({ isAdmin: admin(req) })));
    // eslint-disable-next-line no-unused-vars
    r.use((err, req, res, next) => {
        if (err.status && err.status < 500) return res.status(err.status).end();
        console.error('[dash]', err);
        res.status(500).send('Server error');
    });
    return r;
};
