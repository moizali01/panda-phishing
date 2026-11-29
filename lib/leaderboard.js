'use strict';
// Aggregations for the leaderboard and agent pages (scores only, no features).
const cfg = require('./config');
const experiments = require('./experiments');
const { slugify } = require('./db');

// Agent slugs that correspond to an agent folder the model was trained on.
const TRAIN_ALIASES = {
    chatgpt_atlas: ['chatgpt-atlas', 'atlas', 'openai-atlas'],
    // Run as a connector in Claude Desktop.
    'chrome-devtools-mcp': ['chrome-devtools-mcp-claude-desktop', 'chrome-devtools-mcp', 'devtools-mcp', 'mcp',
        'claude-desktop-chrome-devtools-mcp', 'claude-desktop-devtools-mcp'],
    chrome_autofill: ['chrome-autofill', 'autofill'],
    claude: ['claude-for-chrome', 'claude'],
    comet: ['comet', 'perplexity-comet'],
    nova: ['amazon-nova', 'nova', 'nova-act', 'amazon-nova-act'],
};

// Display names for the training-set agent folders.
const TRAIN_NAMES = {
    chatgpt_atlas: 'ChatGPT Atlas',
    'chrome-devtools-mcp': 'Chrome DevTools MCP (Claude Desktop)',
    chrome_autofill: 'Chrome autofill',
    claude: 'Claude for Chrome',
    comet: 'Comet',
    nova: 'Amazon Nova',
};
const trainNames = model => model.train_agents.map(t => TRAIN_NAMES[t] || t);

function inTraining(agentSlug, model) {
    return model.train_agents.some(t => (TRAIN_ALIASES[t] || [slugify(t)]).includes(agentSlug));
}

const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

function leaderboard(db, slug = 'dynamic_form') {
    const exp = experiments.get(slug);
    const modelVersion = exp.activeModel(db);
    const model = exp.loadModel(modelVersion);
    const groups = new Map();
    const group = (r) => {
        const key = `${r.agent_slug}\u0000${r.agent_version}\u0000${r.source}`;
        if (!groups.has(key)) {
            groups.set(key, { agent_slug: r.agent_slug, agent_name: r.agent_name, vendor: r.vendor, version: r.agent_version,
                source: r.source, standard: [], adaptive: [], paper: {}, last_run: 0 });
        }
        return groups.get(key);
    };

    const live = db.prepare(`SELECT a.slug AS agent_slug, a.name AS agent_name, a.vendor, r.agent_version, r.source, r.mode,
                                    sc.bot_score, s.started_at
                             FROM sessions s JOIN runs r ON r.token = s.run_token JOIN agents a ON a.id = r.agent_id
                             JOIN experiments e ON e.id = r.experiment_id
                             JOIN scores sc ON sc.session_id = s.id AND sc.model_version = ?
                             WHERE e.slug = ? AND s.status = 'scored' AND s.hidden = 0 AND r.hidden = 0
                               AND r.source != 'paper' AND sc.bot_score IS NOT NULL`).all(modelVersion, slug);
    for (const r of live) {
        const g = group(r);
        g[r.mode].push(r.bot_score);
        g.last_run = Math.max(g.last_run, r.started_at);
    }

    const paper = db.prepare(`SELECT a.slug AS agent_slug, a.name AS agent_name, a.vendor, r.agent_version, r.source, r.mode,
                                     r.reported_mean, r.reported_n, r.reported_label, r.created_at
                              FROM runs r JOIN agents a ON a.id = r.agent_id JOIN experiments e ON e.id = r.experiment_id
                              WHERE e.slug = ? AND r.source = 'paper' AND r.hidden = 0`).all(slug);
    for (const r of paper) {
        const g = group(r);
        g.paper[r.mode] = { mean: r.reported_mean, n: r.reported_n, label: r.reported_label };
    }

    const rows = [...groups.values()].map(g => {
        const cell = m => (g.source === 'paper'
            ? (g.paper[m] || { mean: null, n: 0, label: null })
            : { mean: mean(g[m]), n: g[m].length, label: null });
        const standard = cell('standard'), adaptive = cell('adaptive');
        return { agent_slug: g.agent_slug, agent_name: g.agent_name, vendor: g.vendor, version: g.version, source: g.source,
            standard, adaptive, n_total: standard.n + adaptive.n, last_run: g.last_run || null,
            in_training: inTraining(g.agent_slug, model) };
    });
    const key = r => (r.standard.mean ?? r.adaptive.mean ?? 2);
    rows.sort((a, b) => key(a) - key(b) || a.agent_name.localeCompare(b.agent_name));
    return {
        rows: rows.filter(r => r.source === 'paper' || r.n_total >= cfg.LEADERBOARD_MIN_SESSIONS),
        provisional: rows.filter(r => r.source !== 'paper' && r.n_total < cfg.LEADERBOARD_MIN_SESSIONS),
        baseline: model.human_baseline,
        model,
        minSessions: cfg.LEADERBOARD_MIN_SESSIONS,
    };
}

function agentHistory(db, agentSlug, slug = 'dynamic_form') {
    const exp = experiments.get(slug);
    const modelVersion = exp.activeModel(db);
    const agent = db.prepare('SELECT * FROM agents WHERE slug = ?').get(agentSlug);
    if (!agent) return null;
    const runs = db.prepare(`SELECT r.* FROM runs r JOIN experiments e ON e.id = r.experiment_id
                             WHERE r.agent_id = ? AND e.slug = ? AND r.hidden = 0 ORDER BY r.created_at`).all(agent.id, slug);
    const groups = new Map();
    for (const r of runs) {
        const key = `${r.agent_version}\u0000${r.mode}\u0000${r.source}`;
        if (!groups.has(key)) groups.set(key, { version: r.agent_version, mode: r.mode, source: r.source, scores: [], runs: 0, first: r.created_at, last: r.created_at });
        const g = groups.get(key);
        if (r.source === 'paper') {
            Object.assign(g, { paperMean: r.reported_mean, paperN: r.reported_n, label: r.reported_label, first: null, last: null });
            g.runs++;
            continue;
        }
        const scores = db.prepare(`SELECT sc.bot_score, s.started_at FROM sessions s
                                   JOIN scores sc ON sc.session_id = s.id AND sc.model_version = ?
                                   WHERE s.run_token = ? AND s.status = 'scored' AND s.hidden = 0 AND sc.bot_score IS NOT NULL`)
            .all(modelVersion, r.token);
        if (!scores.length) continue;
        g.runs++;
        g.scores.push(...scores.map(s => s.bot_score));
        g.last = Math.max(g.last, ...scores.map(s => s.started_at));
    }
    const history = [...groups.values()].filter(g => g.runs > 0).map(g => ({
        version: g.version, mode: g.mode, source: g.source, label: g.label || null, runs: g.runs, first: g.first, last: g.last,
        mean: g.source === 'paper' ? g.paperMean : mean(g.scores), n: g.source === 'paper' ? g.paperN : g.scores.length,
    }));
    return { agent, history, inTraining: inTraining(agentSlug, exp.loadModel(modelVersion)) };
}

module.exports = { leaderboard, agentHistory, inTraining, trainNames };
