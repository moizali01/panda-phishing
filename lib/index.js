'use strict';
// Entry point used by server.js: host-based dispatch for the dashboard and the
// run-specific form. Must be mounted before the site's global body parsers so
// these routes can enforce their own (small) body limits. Requests that are not
// for a dashboard host and not under /f/ pass straight through untouched.
const cfg = require('./config');
const db = require('./db');
const { seedPaper } = require('./seed');
const finalizer = require('./finalizer');

function hostOf(req) {
    return String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
}

function mount(app) {
    const conn = db.open(cfg.DB_PATH);
    seedPaper(conn);
    finalizer.tick(conn);              // score anything that finished while we were down
    finalizer.start(conn);
    const dash = require('./routes/dash')(conn);
    const form = require('./routes/form')(conn);
    const notFound = res => res.status(404).type('text/plain').send('Not Found');

    app.use((req, res, next) => {
        if (cfg.DASH_HOSTS.includes(hostOf(req))) return dash(req, res, () => notFound(res));
        if (req.path.startsWith('/f/')) return form(req, res, () => notFound(res));
        next();
    });
    console.log(`[dash] dashboard on ${cfg.DASH_HOSTS.join(', ')}; form links ${cfg.FORM_ORIGIN}/f/<token>; db ${cfg.DB_PATH}`);
    return conn;
}

module.exports = { mount, hostOf };
