'use strict';
// Seeds the paper results (source = paper) into the runs table. Idempotent:
// re-running updates names, scores and agent links in place.
const fs = require('fs');
const path = require('path');
const { experimentId } = require('./db');

const SEED = path.join(__dirname, '..', 'seeds', 'paper_dynamic_form.json');
const LABEL = { loao: 'held-out', adaptive: 'adaptive' };

function seedPaper(db) {
    const seed = JSON.parse(fs.readFileSync(SEED, 'utf8'));
    const exp = experimentId(db, 'dynamic_form');
    const created = Date.UTC(2026, 6, 1);
    db.transaction(() => {
        for (const [slug, a] of Object.entries(seed.agents)) {
            db.prepare(`INSERT INTO agents (slug, name, vendor) VALUES (?, ?, ?)
                        ON CONFLICT(slug) DO UPDATE SET name = excluded.name, vendor = excluded.vendor`).run(slug, a.name, a.vendor);
        }
        for (const r of seed.rows) {
            const agent = db.prepare('SELECT id FROM agents WHERE slug = ?').get(r.agent);
            const token = `paper-${r.agent}-${r.condition}`;
            const label = LABEL[r.condition] + (r.computed ? ' ‡' : '');
            db.prepare(`INSERT INTO runs (token, experiment_id, agent_id, agent_version, mode, source, created_at,
                                          closed_at, max_sessions, reported_mean, reported_n, reported_label)
                        VALUES (?, ?, ?, ?, ?, 'paper', ?, ?, 0, ?, ?, ?)
                        ON CONFLICT(token) DO UPDATE SET agent_id = excluded.agent_id, reported_mean = excluded.reported_mean,
                            reported_n = excluded.reported_n, reported_label = excluded.reported_label,
                            agent_version = excluded.agent_version, mode = excluded.mode`)
                .run(token, exp, agent.id, seed.version, r.mode, created, created, r.score, r.n, label);
        }
        // Paper rows that no longer exist in the seed (e.g. renamed agents) are removed,
        // then agents from earlier seeds that now have no runs at all.
        const keep = new Set(seed.rows.map(r => `paper-${r.agent}-${r.condition}`));
        for (const { token } of db.prepare("SELECT token FROM runs WHERE source = 'paper'").all()) {
            if (!keep.has(token)) db.prepare('DELETE FROM runs WHERE token = ?').run(token);
        }
        for (const slug of seed.retired_slugs || []) {
            db.prepare('DELETE FROM agents WHERE slug = ? AND NOT EXISTS (SELECT 1 FROM runs WHERE runs.agent_id = agents.id)').run(slug);
        }
    })();
}

module.exports = { seedPaper };
