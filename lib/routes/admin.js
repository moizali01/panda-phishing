'use strict';
// Admin: ADMIN_TOKEN as a bearer token, or a login form that sets an HttpOnly
// cookie holding an HMAC of the token (the token itself is never stored).
const crypto = require('crypto');
const express = require('express');
const cfg = require('../config');
const views = require('../views');
const experiments = require('../experiments');
const finalizer = require('../finalizer');
const { setSetting } = require('../db');
const { getRun, hashIp, clientIp } = require('../runs');
const { limiter } = require('../ratelimit');

const COOKIE = 'dash_admin';
const cookieValue = () => crypto.createHmac('sha256', cfg.ADMIN_TOKEN).update('dash-admin-v1').digest('hex');

function safeEqual(a, b) {
    const x = Buffer.from(String(a)), y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function readCookie(req, name) {
    const raw = req.headers.cookie || '';
    for (const part of raw.split(';')) {
        const i = part.indexOf('=');
        if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
    }
    return null;
}

function isAdmin(req) {
    if (!cfg.ADMIN_TOKEN) return false;
    const auth = req.headers.authorization || '';
    if (auth.startsWith('Bearer ') && safeEqual(auth.slice(7).trim(), cfg.ADMIN_TOKEN)) return true;
    const c = readCookie(req, COOKIE);
    return !!c && safeEqual(c, cookieValue());
}

const wantsJson = req => (req.headers.accept || '').includes('application/json') || !!req.headers.authorization;

module.exports = function adminRouter(db) {
    const r = express.Router();
    const form = express.urlencoded({ extended: false, limit: '4kb' });
    const loginLimit = limiter({ limit: 10, windowMs: 15 * 60 * 1000 });

    r.get('/admin/login', (req, res) => {
        if (!cfg.ADMIN_TOKEN) return res.status(404).send(views.notFound());
        res.send(views.adminLogin({}));
    });

    r.post('/admin/login', form, (req, res) => {
        if (!cfg.ADMIN_TOKEN) return res.status(404).send(views.notFound());
        if (!loginLimit.take(hashIp(clientIp(req)))) return res.status(429).send(views.adminLogin({ error: 'Too many attempts. Try again later.' }));
        if (!safeEqual((req.body && req.body.token) || '', cfg.ADMIN_TOKEN)) {
            return res.status(401).send(views.adminLogin({ error: 'Wrong token.' }));
        }
        const flags = ['HttpOnly', 'SameSite=Strict', 'Path=/', 'Max-Age=43200'];
        if (cfg.COOKIE_SECURE) flags.push('Secure');
        res.set('Set-Cookie', `${COOKIE}=${cookieValue()}; ${flags.join('; ')}`).redirect(303, '/admin');
    });

    r.post('/admin/logout', (req, res) => {
        res.set('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`).redirect(303, '/');
    });

    r.use('/admin', (req, res, next) => {
        if (isAdmin(req)) return next();
        if (!cfg.ADMIN_TOKEN) return res.status(404).send(views.notFound());
        if (wantsJson(req)) return res.status(401).json({ error: 'unauthorized' });
        res.redirect(303, '/admin/login');
    });

    const exp = experiments.get('dynamic_form');

    r.get('/admin', (req, res) => {
        const runs = db.prepare(`SELECT r.*, a.name AS agent_name, a.vendor AS agent_vendor,
                                   (SELECT COUNT(*) FROM sessions s WHERE s.run_token = r.token) AS n_sessions
                                 FROM runs r JOIN agents a ON a.id = r.agent_id ORDER BY r.created_at DESC`).all();
        for (const run of runs) if (run.source !== 'paper') run.mean = exp.summarize(db, run.token).mean;
        if (wantsJson(req)) return res.json({ model: exp.activeModel(db), runs });
        res.send(views.adminIndex({ runs, model: exp.activeModel(db), models: exp.listModels(), message: req.query.msg }));
    });

    r.get('/admin/runs/:token', (req, res) => {
        const run = getRun(db, req.params.token);
        if (!run) return res.status(404).send(views.notFound({ isAdmin: true }));
        const summary = exp.summarize(db, run.token, { withFeatures: true, includeHidden: true });
        if (wantsJson(req)) return res.json({ run, summary });
        res.send(views.adminRun({ run, summary, features: exp.loadModel(summary.model_version).features, contact: run.contact_email }));
    });

    const RUN_ACTIONS = {
        verify: "UPDATE runs SET source = 'verified' WHERE token = ? AND source != 'paper'",
        unverify: "UPDATE runs SET source = 'self_reported' WHERE token = ? AND source = 'verified'",
        hide: 'UPDATE runs SET hidden = 1 WHERE token = ?',
        unhide: 'UPDATE runs SET hidden = 0 WHERE token = ?',
        close: 'UPDATE runs SET closed_at = COALESCE(closed_at, CAST(strftime(\'%s\',\'now\') AS INTEGER) * 1000) WHERE token = ?',
        reopen: 'UPDATE runs SET closed_at = NULL WHERE token = ?',
    };
    r.post('/admin/runs/:token/:action', (req, res) => {
        const sql = RUN_ACTIONS[req.params.action];
        if (!sql) return res.status(404).end();
        const n = db.prepare(sql).run(req.params.token).changes;
        if (wantsJson(req)) return res.json({ ok: true, changed: n });
        res.redirect(303, req.get('referer') && req.get('referer').includes('/admin/runs/') ? `/admin/runs/${encodeURIComponent(req.params.token)}` : '/admin');
    });

    r.post('/admin/sessions/:id/:action', (req, res) => {
        const hidden = { hide: 1, unhide: 0 }[req.params.action];
        if (hidden === undefined) return res.status(404).end();
        const s = db.prepare('SELECT run_token FROM sessions WHERE id = ?').get(req.params.id);
        if (!s) return res.status(404).end();
        db.prepare('UPDATE sessions SET hidden = ? WHERE id = ?').run(hidden, req.params.id);
        if (wantsJson(req)) return res.json({ ok: true });
        res.redirect(303, `/admin/runs/${encodeURIComponent(s.run_token)}`);
    });

    r.post('/admin/rescore', form, express.json({ limit: '4kb' }), (req, res) => {
        const model = (req.body && req.body.model) || exp.activeModel(db);
        if (!exp.listModels().includes(model)) return res.status(400).json({ error: `unknown model ${model}` });
        const n = finalizer.rescoreAll(db, exp.slug, model);
        setSetting(db, `model:${exp.slug}`, model);
        if (wantsJson(req)) return res.json({ ok: true, model, rescored: n });
        res.redirect(303, `/admin?msg=${encodeURIComponent(`Re-scored ${n} sessions with ${model}; it is now the active model.`)}`);
    });

    return r;
};

module.exports.isAdmin = isAdmin;
