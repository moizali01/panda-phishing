'use strict';
// SQLite storage (better-sqlite3, synchronous). One file, WAL mode.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS experiments (
    id    INTEGER PRIMARY KEY,
    slug  TEXT NOT NULL UNIQUE,
    name  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agents (
    id     INTEGER PRIMARY KEY,
    slug   TEXT NOT NULL UNIQUE,
    name   TEXT NOT NULL,
    vendor TEXT
);

CREATE TABLE IF NOT EXISTS runs (
    token          TEXT PRIMARY KEY,
    experiment_id  INTEGER NOT NULL REFERENCES experiments(id),
    agent_id       INTEGER NOT NULL REFERENCES agents(id),
    agent_version  TEXT NOT NULL,
    mode           TEXT NOT NULL CHECK (mode IN ('standard', 'adaptive')),
    contact_email  TEXT,
    notes          TEXT,
    source         TEXT NOT NULL DEFAULT 'self_reported' CHECK (source IN ('self_reported', 'verified', 'paper')),
    hidden         INTEGER NOT NULL DEFAULT 0,
    created_at     INTEGER NOT NULL,
    expires_at     INTEGER,
    closed_at      INTEGER,
    max_sessions   INTEGER NOT NULL DEFAULT 20,
    creator_ip_hash TEXT,
    -- paper rows only: aggregate result from all_scores.csv (no raw sessions here)
    reported_mean  REAL,
    reported_n     INTEGER,
    reported_label TEXT
);
CREATE INDEX IF NOT EXISTS runs_agent ON runs(agent_id);

CREATE TABLE IF NOT EXISTS sessions (
    id                TEXT PRIMARY KEY,
    run_token         TEXT NOT NULL REFERENCES runs(token),
    started_at        INTEGER NOT NULL,
    last_event_at     INTEGER NOT NULL,
    last_tracker_at   INTEGER,
    interaction_at    INTEGER,
    submitted_at      INTEGER,
    user_agent        TEXT,
    ip_hash           TEXT,
    status            TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'scored', 'stray')),
    hidden            INTEGER NOT NULL DEFAULT 0,
    event_count       INTEGER NOT NULL DEFAULT 0,
    finalized_at      INTEGER,
    meta_json         TEXT
);
CREATE INDEX IF NOT EXISTS sessions_run ON sessions(run_token);
CREATE INDEX IF NOT EXISTS sessions_status ON sessions(status);

CREATE TABLE IF NOT EXISTS raw_events (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id   TEXT NOT NULL REFERENCES sessions(id),
    stream       TEXT NOT NULL CHECK (stream IN ('tracker', 'interaction')),
    payload_json TEXT NOT NULL,
    received_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS raw_events_session ON raw_events(session_id, id);

CREATE TABLE IF NOT EXISTS scores (
    id             INTEGER PRIMARY KEY,
    session_id     TEXT NOT NULL REFERENCES sessions(id),
    model_version  TEXT NOT NULL,
    features_json  TEXT,
    bot_score      REAL,
    scored_at      INTEGER NOT NULL,
    UNIQUE (session_id, model_version)
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
`;

function open(file) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    const db = new Database(file);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');
    db.exec(SCHEMA);
    db.prepare(`INSERT OR IGNORE INTO experiments (slug, name) VALUES (?, ?)`).run('dynamic_form', 'Dynamic form');
    return db;
}

function getSetting(db, key, fallback = null) {
    const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return r ? r.value : fallback;
}

function setSetting(db, key, value) {
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run(key, String(value));
}

function slugify(s) {
    return String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '')
        .trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 60);
}

/** Find or create an agent by its display name. */
function upsertAgent(db, name, vendor) {
    const slug = slugify(name);
    if (!slug) throw new Error('agent name required');
    const found = db.prepare('SELECT * FROM agents WHERE slug = ?').get(slug);
    if (found) {
        if (!found.vendor && vendor) db.prepare('UPDATE agents SET vendor = ? WHERE id = ?').run(vendor, found.id);
        return db.prepare('SELECT * FROM agents WHERE id = ?').get(found.id);
    }
    const info = db.prepare('INSERT INTO agents (slug, name, vendor) VALUES (?, ?, ?)').run(slug, name.trim(), vendor || null);
    return db.prepare('SELECT * FROM agents WHERE id = ?').get(info.lastInsertRowid);
}

function experimentId(db, slug) {
    const r = db.prepare('SELECT id FROM experiments WHERE slug = ?').get(slug);
    if (!r) throw new Error(`unknown experiment ${slug}`);
    return r.id;
}

module.exports = { open, getSetting, setSetting, slugify, upsertAgent, experimentId };
