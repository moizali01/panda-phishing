#!/usr/bin/env node
'use strict';
// Parity check: original Python score_logs.py vs the Node port, per session.
//
//   AGENTSHIELD_REF=/path/to/AgentShield-SP27/FormInteraction \
//   AGENTSHIELD_PYTHON=/path/to/venv/bin/python \
//   node test/parity/parity.js
//
// Scores every folder under logs/dynamicForm/* and logs/adaptive/dynamic/* with
// the full model (model_output/dynamicForm_model.joblib) in Python, and with
// models/dynamicForm.v1.json in JS using the same nearest-time join (these old
// logs have no shared session id). Fails if any bot_score differs by > 1e-6.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const scorer = require('../../lib/scoring/dynamicForm');

const TOL = 1e-6;

function readJsonl(file) {
    if (!file || !fs.existsSync(file)) return [];
    const out = [];
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
        if (!line.trim()) continue;
        try { out.push(JSON.parse(line)); } catch (e) { /* the extractors skip bad JSON too */ }
    }
    return out;
}

// formfeatures._find: preferred names, then the first glob hit.
function findLog(folder, names, pattern) {
    for (const n of names) if (fs.existsSync(path.join(folder, n))) return path.join(folder, n);
    const hits = fs.readdirSync(folder).filter(f => pattern.test(f)).sort();
    return hits.length ? path.join(folder, hits[0]) : null;
}

function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (q) {
            if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
            else if (c === '"') q = false;
            else cell += c;
        } else if (c === '"') q = true;
        else if (c === ',') { row.push(cell); cell = ''; }
        else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
        else if (c !== '\r') cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    const [head, ...body] = rows;
    return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

function pythonScores(ref, py, folder, tmp) {
    const csv = path.join(tmp, path.basename(folder) + '-' + Math.random().toString(36).slice(2) + '.csv');
    // -E -s: ignore PYTHON* env vars and user site-packages, but keep the script
    // directory on sys.path (score_logs.py imports formfeatures from there).
    execFileSync(py, ['-E', '-s', 'score_logs.py', folder, '--form', 'dynamicForm', '--csv', csv],
        { cwd: ref, stdio: ['ignore', 'ignore', 'pipe'] });
    return parseCsv(fs.readFileSync(csv, 'utf8'));
}

function folders(ref) {
    const out = [];
    for (const base of ['logs/dynamicForm', 'logs/adaptive/dynamic']) {
        const dir = path.join(ref, base);
        if (!fs.existsSync(dir)) continue;
        for (const d of fs.readdirSync(dir).sort()) {
            const full = path.join(dir, d);
            if (fs.statSync(full).isDirectory()) out.push({ label: `${base.replace('logs/', '')}/${d}`, full });
        }
    }
    return out;
}

function runParity({ ref, py, log = console.log }) {
    const model = scorer.loadModel('dynamicForm.v1');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-'));
    const table = [];
    let worst = 0, sessions = 0, failures = [];

    for (const { label, full } of folders(ref)) {
        const tracker = readJsonl(findLog(full, ['tracker-log.jsonl', 'tracker-pledge-form.jsonl'], /tracker.*\.jsonl$/));
        const inter = readJsonl(findLog(full, ['interaction-log.jsonl', 'pledge-form-interactions.jsonl'], /interaction.*\.jsonl$/));
        const js = scorer.scoreLegacyLogs(tracker, inter, model);
        const pyRows = pythonScores(ref, py, full, tmp);

        const jsById = new Map(js.map(r => [r.sessionId, r.bot_score]));
        let maxDiff = 0;
        const missing = [];
        for (const p of pyRows) {
            const b = Number(p.bot_score);
            if (!jsById.has(p.sessionId)) { missing.push(p.sessionId); continue; }
            const d = Math.abs(jsById.get(p.sessionId) - b);
            if (d > maxDiff) maxDiff = d;
        }
        const extra = js.filter(r => !pyRows.some(p => p.sessionId === r.sessionId)).map(r => r.sessionId);
        const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
        const pyMean = mean(pyRows.map(p => Number(p.bot_score)));
        const jsMean = mean(js.map(r => r.bot_score));
        const ok = maxDiff <= TOL && !missing.length && !extra.length && pyRows.length === js.length;
        if (!ok) failures.push({ label, maxDiff, missing, extra });
        worst = Math.max(worst, maxDiff);
        sessions += pyRows.length;
        table.push({ folder: label, n_py: pyRows.length, n_js: js.length,
            mean_py: pyMean.toFixed(6), mean_js: jsMean.toFixed(6),
            max_abs_diff: maxDiff.toExponential(2), ok: ok ? 'PASS' : 'FAIL' });
    }
    fs.rmSync(tmp, { recursive: true, force: true });

    const cols = Object.keys(table[0]);
    const w = cols.map(c => Math.max(c.length, ...table.map(r => String(r[c]).length)));
    const fmt = r => '| ' + cols.map((c, i) => String(r[c]).padEnd(w[i])).join(' | ') + ' |';
    log(fmt(Object.fromEntries(cols.map(c => [c, c]))));
    log('|' + w.map(n => '-'.repeat(n + 2)).join('|') + '|');
    table.forEach(r => log(fmt(r)));
    log(`\n${sessions} sessions, worst |Δ bot_score| = ${worst.toExponential(3)} (tolerance ${TOL})`);
    return { table, failures, worst, sessions };
}

module.exports = { runParity };

if (require.main === module) {
    const ref = process.env.AGENTSHIELD_REF;
    const py = process.env.AGENTSHIELD_PYTHON || 'python3';
    if (!ref) { console.error('set AGENTSHIELD_REF to AgentShield-SP27/FormInteraction'); process.exit(2); }
    const { failures } = runParity({ ref, py });
    if (failures.length) { console.error('\nPARITY FAILED:', JSON.stringify(failures, null, 2)); process.exit(1); }
    console.log('PARITY OK');
}
