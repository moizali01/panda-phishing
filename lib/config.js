'use strict';
// All dashboard/form settings, read once from the environment (.env via dotenv).
const crypto = require('crypto');
const path = require('path');

const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const list = (v, d) => String(v || d).split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

let ipSalt = process.env.IP_SALT;
if (!ipSalt) {
    ipSalt = crypto.randomBytes(16).toString('hex');
    if (process.env.NODE_ENV === 'production') {
        console.warn('[dash] IP_SALT is not set; using a random per-process salt (hashes will not survive restarts).');
    }
}

module.exports = {
    // Hostnames (no port) that serve the dashboard. Everything else is the normal site.
    DASH_HOSTS: list(process.env.DASH_HOSTS, 'dash.gawalmandi.xyz,dash.localhost'),
    // Public origin of the run-specific form links handed to agents.
    FORM_ORIGIN: String(process.env.FORM_ORIGIN || 'https://gawalmandi.xyz').replace(/\/+$/, ''),
    // Link to the dashboard (used only on dashboard pages, never on the form).
    DASH_ORIGIN: String(process.env.DASH_ORIGIN || 'https://dash.gawalmandi.xyz').replace(/\/+$/, ''),
    DB_PATH: process.env.DASH_DB_PATH || path.join(__dirname, '..', 'data', 'dash.sqlite'),
    ADMIN_TOKEN: process.env.ADMIN_TOKEN || '',
    IP_SALT: ipSalt,
    PAPER_URL: 'https://arxiv.org/abs/2610.41181',

    RUN_TTL_DAYS: num(process.env.RUN_TTL_DAYS, 14),
    MAX_SESSIONS_DEFAULT: num(process.env.MAX_SESSIONS_DEFAULT, 20),
    RUNS_PER_HOUR_PER_IP: num(process.env.RUNS_PER_HOUR_PER_IP, 10),
    LEADERBOARD_MIN_SESSIONS: num(process.env.LEADERBOARD_MIN_SESSIONS, 5),

    TELEMETRY_BODY_LIMIT: process.env.TELEMETRY_BODY_LIMIT || '256kb',
    MAX_EVENTS_PER_SESSION: num(process.env.MAX_EVENTS_PER_SESSION, 20000),

    // Session finalization (ms). See lib/experiments/dynamicForm.js.
    FINALIZE_QUIET_MS: num(process.env.FINALIZE_QUIET_MS, 6000),   // no tracker batch for this long after the interaction record
    FINALIZE_CAP_MS: num(process.env.FINALIZE_CAP_MS, 30000),      // hard cap after the interaction record
    FINALIZE_IDLE_MS: num(process.env.FINALIZE_IDLE_MS, 60000),    // no events at all (never submitted)
    FINALIZE_TICK_MS: num(process.env.FINALIZE_TICK_MS, 2000),

    COOKIE_SECURE: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === '1' : process.env.NODE_ENV === 'production',
};
