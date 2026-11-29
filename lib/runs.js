'use strict';
const crypto = require('crypto');
const cfg = require('./config');
const { upsertAgent, experimentId } = require('./db');

const TOKEN_RE = /^[A-Za-z0-9_-]{16}$/;
const DAY = 24 * 3600 * 1000;

const newToken = () => crypto.randomBytes(12).toString('base64url');

function hashIp(ip) {
    return crypto.createHash('sha256').update(cfg.IP_SALT + String(ip || '')).digest('hex');
}

/** Client IP as the existing routes see it: first X-Forwarded-For hop, else the socket. */
function clientIp(req) {
    const xff = req.headers['x-forwarded-for'];
    if (xff) return String(xff).split(',')[0].trim();
    return req.socket.remoteAddress || '';
}

function createRun(db, { experiment = 'dynamic_form', agentName, vendor, version, mode, email, notes, ipHash, now = Date.now() }) {
    const agent = upsertAgent(db, agentName, vendor);
    const token = newToken();
    db.prepare(`INSERT INTO runs (token, experiment_id, agent_id, agent_version, mode, contact_email, notes, source,
                                  created_at, expires_at, max_sessions, creator_ip_hash)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'self_reported', ?, ?, ?, ?)`)
        .run(token, experimentId(db, experiment), agent.id, version, mode, email || null, notes || null,
            now, now + cfg.RUN_TTL_DAYS * DAY, cfg.MAX_SESSIONS_DEFAULT, ipHash || null);
    return getRun(db, token);
}

function getRun(db, token) {
    if (typeof token !== 'string') return null;
    return db.prepare(`SELECT r.*, a.slug AS agent_slug, a.name AS agent_name, a.vendor AS agent_vendor, e.slug AS experiment
                       FROM runs r JOIN agents a ON a.id = r.agent_id JOIN experiments e ON e.id = r.experiment_id
                       WHERE r.token = ?`).get(token) || null;
}

function sessionCount(db, token) {
    return db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE run_token = ?').get(token).n;
}

/** 'open' if the form link works and new sessions are accepted. */
function runState(db, run, now = Date.now()) {
    if (!run || run.source === 'paper') return 'none';
    if (run.hidden) return 'hidden';
    if (run.closed_at) return 'closed';
    if (run.expires_at && now > run.expires_at) return 'expired';
    if (sessionCount(db, run.token) >= run.max_sessions) return 'full';
    return 'open';
}

module.exports = { TOKEN_RE, newToken, hashIp, clientIp, createRun, getRun, runState, sessionCount };
