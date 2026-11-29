'use strict';
// Server-rendered dashboard pages. Public pages show scores only — never
// per-feature values (those are admin-only).
const cfg = require('./config');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const jsonForScript = o => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
const fmt = (x, d = 3) => (x === null || x === undefined ? '—' : Number(x).toFixed(d));
const day = ms => (ms ? new Date(ms).toISOString().slice(0, 10) : '—');

const SOURCE = {
    paper: ['Paper', 'b-paper'],
    verified: ['Verified', 'b-verified'],
    self_reported: ['Self-reported', 'b-self'],
};
const badge = src => { const [t, c] = SOURCE[src] || [src, '']; return `<span class="badge ${c}">${esc(t)}</span>`; };

const CSS = `
:root{--bg:#f7f7f5;--surface:#fff;--ink:#1b1c1e;--muted:#66686d;--line:#e3e3df;--accent:#2f5bd3;--accent-ink:#fff;
--human:#1f8a5b;--bot:#c2452d;--track:#ececE8;--code:#f1f1ee;--warn-bg:#fff6dd;--warn-line:#ecd48a;
--b-paper:#e8eefc;--b-paper-ink:#24439a;--b-ver:#e2f4ea;--b-ver-ink:#17663f;--b-self:#efefec;--b-self-ink:#55575c}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#121315;--surface:#1a1b1e;--ink:#e9e9e6;--muted:#9a9ca1;--line:#2c2d31;
--accent:#7b9cff;--accent-ink:#0d1020;--human:#4cc08a;--bot:#ff7a5c;--track:#2a2b2f;--code:#222327;--warn-bg:#2b2612;--warn-line:#5c4f1f;
--b-paper:#1e2a4a;--b-paper-ink:#a9bfff;--b-ver:#163325;--b-ver-ink:#8fe0b4;--b-self:#2a2b2f;--b-self-ink:#b9bbc0}}
:root[data-theme="dark"]{--bg:#121315;--surface:#1a1b1e;--ink:#e9e9e6;--muted:#9a9ca1;--line:#2c2d31;
--accent:#7b9cff;--accent-ink:#0d1020;--human:#4cc08a;--bot:#ff7a5c;--track:#2a2b2f;--code:#222327;--warn-bg:#2b2612;--warn-line:#5c4f1f;
--b-paper:#1e2a4a;--b-paper-ink:#a9bfff;--b-ver:#163325;--b-ver-ink:#8fe0b4;--b-self:#2a2b2f;--b-self-ink:#b9bbc0}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
a{color:var(--accent)}
header.top{border-bottom:1px solid var(--line);background:var(--surface)}
.wrap{max-width:1040px;margin:0 auto;padding:0 16px}
header.top .wrap{display:flex;align-items:center;gap:20px;height:56px;flex-wrap:wrap}
.brand{font-weight:650;letter-spacing:-.01em;color:var(--ink);text-decoration:none}
.brand span{color:var(--muted);font-weight:500}
nav{display:flex;gap:16px;margin-left:auto;font-size:14px}
nav a{color:var(--muted);text-decoration:none}nav a:hover,nav a.on{color:var(--ink)}
main{padding:28px 0 64px}
h1{font-size:26px;letter-spacing:-.02em;margin:0 0 6px}
h2{font-size:18px;margin:32px 0 10px;letter-spacing:-.01em}
.lede{color:var(--muted);max-width:720px;margin:0 0 18px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:18px 20px;margin:14px 0}
.tablewrap{overflow-x:auto;background:var(--surface);border:1px solid var(--line);border-radius:10px}
table{border-collapse:collapse;width:100%;font-size:14px}
th,td{text-align:left;padding:10px 14px;border-bottom:1px solid var(--line);vertical-align:middle;white-space:nowrap}
th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);font-weight:600;background:var(--surface)}
tr:last-child td{border-bottom:0}
td:first-child{white-space:normal;min-width:150px}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
.sub{color:var(--muted);font-size:12.5px}
.badge{display:inline-block;font-size:12px;font-weight:600;padding:2px 8px;border-radius:999px;white-space:nowrap}
.b-paper{background:var(--b-paper);color:var(--b-paper-ink)}.b-verified{background:var(--b-ver);color:var(--b-ver-ink)}
.b-self{background:var(--b-self);color:var(--b-self-ink)}
.tag{font-size:11.5px;color:var(--muted);border:1px solid var(--line);border-radius:4px;padding:0 5px;margin-left:6px}
.sc{display:inline-flex;align-items:center;gap:8px;font-variant-numeric:tabular-nums}
.meter{display:inline-block;width:64px;height:6px;border-radius:3px;background:var(--track);overflow:hidden}
.meter i{display:block;height:100%;background:linear-gradient(90deg,var(--human),var(--bot));background-size:64px 100%}
tr.human td{background:color-mix(in srgb,var(--human) 7%,var(--surface))}
.btn{display:inline-block;border:0;border-radius:8px;background:var(--accent);color:var(--accent-ink);font:inherit;font-weight:600;
padding:9px 16px;text-decoration:none;cursor:pointer}
.btn.ghost{background:transparent;color:var(--ink);border:1px solid var(--line)}
.btn.small{padding:4px 10px;font-size:13px;font-weight:500}
form.stack{display:grid;gap:14px;max-width:560px}
label{display:grid;gap:5px;font-weight:600;font-size:14px}
label .sub{font-weight:400}
input,select,textarea{font:inherit;color:var(--ink);background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:8px 10px;width:100%}
textarea{min-height:90px}
.row2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
@media (max-width:600px){.row2{grid-template-columns:1fr}}
.codebox{position:relative;background:var(--code);border:1px solid var(--line);border-radius:8px;padding:12px 14px;
font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;word-break:break-word}
.copyrow{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.copyrow .codebox{flex:1;min-width:0}
.note{background:var(--warn-bg);border:1px solid var(--warn-line);border-radius:8px;padding:10px 14px;font-size:14px}
.grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
@media (max-width:700px){.grid3{grid-template-columns:1fr}}
.stat .k{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
.stat .v{font-size:26px;font-weight:650;font-variant-numeric:tabular-nums;letter-spacing:-.02em}
.scale{position:relative;height:44px;margin:8px 0 4px}
.scale .bar{position:absolute;left:0;right:0;top:18px;height:8px;border-radius:4px;background:linear-gradient(90deg,var(--human),var(--bot));opacity:.35}
.scale .mk{position:absolute;top:8px;width:2px;height:28px;background:var(--ink)}
.scale .mk span{position:absolute;top:-18px;transform:translateX(-50%);font-size:12px;white-space:nowrap;color:var(--muted)}
.scale .mk.h{background:var(--human)}.scale .mk.r{background:var(--accent)}
.axis{display:flex;justify-content:space-between;font-size:12px;color:var(--muted)}
.pill{font-size:12px;font-weight:600;border-radius:999px;padding:2px 8px;background:var(--track)}
.pill.open{background:var(--b-paper);color:var(--b-paper-ink)}.pill.scored{background:var(--b-ver);color:var(--b-ver-ink)}
.ua{max-width:280px;overflow:hidden;text-overflow:ellipsis;display:inline-block;vertical-align:bottom}
.prose{max-width:720px}.prose p,.prose li{color:var(--ink)}
.inline{display:inline}
footer{border-top:1px solid var(--line);color:var(--muted);font-size:13px;padding:18px 0}
`;

function layout({ title, active = '', body, admin = false }) {
    const link = (href, label, key) => `<a href="${href}" class="${active === key ? 'on' : ''}">${label}</a>`;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><style>${CSS}</style></head><body>
<header class="top"><div class="wrap"><a class="brand" href="/">AgentShield <span>Leaderboard</span></a>
<nav>${link('/', 'Leaderboard', 'lb')}${link('/new', 'Test an agent', 'new')}${link('/about', 'Method', 'about')}${admin ? link('/admin', 'Admin', 'admin') : ''}</nav>
</div></header>
<main><div class="wrap">${body}</div></main>
<footer><div class="wrap">Dynamic-form experiment from <a href="${cfg.PAPER_URL}">“AgentShield: Fortifying Web Applications Against AI Agents and Agentic Browsers”</a> (IEEE S&amp;P 2027). Scores: 0 = human-like, 1 = automated.</div></footer>
</body></html>`;
}

const scoreCell = (mean, n, label) => (mean === null || mean === undefined
    ? '<span class="sub">—</span>'
    : `<span class="sc">${fmt(mean)}<span class="meter"><i style="width:${Math.max(2, Math.min(100, mean * 100)).toFixed(1)}%"></i></span></span>`
      + `${label ? `<span class="tag">${esc(label)}</span>` : ''}<div class="sub">n=${n}</div>`);

function leaderboardRows(rows) {
    return rows.map(r => `<tr>
<td><a href="/agents/${esc(r.agent_slug)}">${esc(r.agent_name)}</a>${r.in_training ? '<sup title="Agent was in the training set">†</sup>' : ''}<div class="sub">${esc(r.vendor || '')}</div></td>
<td>${esc(r.version)}</td>
<td>${scoreCell(r.standard.mean, r.standard.n, r.standard.label)}</td>
<td>${scoreCell(r.adaptive.mean, r.adaptive.n, r.adaptive.label)}</td>
<td class="num">${r.n_total}</td>
<td>${badge(r.source)}</td>
<td>${day(r.last_run)}</td></tr>`).join('');
}

const LB_HEAD = `<thead><tr><th>Agent</th><th>Version</th><th>Standard prompt</th><th>Adaptive prompt</th><th class="num">Sessions</th><th>Source</th><th>Last run</th></tr></thead>`;

function leaderboard({ rows, provisional, baseline, model, minSessions, isAdmin }) {
    const human = `<tr class="human"><td><strong>Human baseline</strong><div class="sub">volunteers, out-of-fold</div></td><td>—</td>
<td colspan="2"><span class="sc">${fmt(baseline.mean)}<span class="meter"><i style="width:${Math.max(2, baseline.mean * 100).toFixed(1)}%"></i></span></span>
<span class="sub">± ${fmt(baseline.std)} sd</span><div class="sub">n=${baseline.n}</div></td><td class="num">${baseline.n}</td><td>${badge('paper')}</td><td>—</td></tr>`;
    const body = `
<h1>Can your agent fill a form like a person?</h1>
<p class="lede">Each run points a browser agent at a volunteer sign-up form that reveals fields as it is filled in. The model reads only how the form was filled in: timing, keyboard and mouse. It gives each session a score from <strong>0.0 (human-like)</strong> to <strong>1.0 (automated)</strong>. Rows are ordered most human-like first.</p>
<p><a class="btn" href="/new">Test an agent</a> <a class="btn ghost" href="/about">How scoring works</a></p>
<h2>Dynamic form</h2>
<div class="tablewrap"><table>${LB_HEAD}<tbody>${human}${leaderboardRows(rows)}</tbody></table></div>
<p class="sub">† This agent was in the model's training set, so new runs of it are scored in-sample. Paper rows marked <em>held-out</em> come from leave-one-agent-out models. ‡ Not in the paper's results table: computed from the paper's logs with the same leave-one-agent-out procedure. Chrome autofill is the browser's built-in autofill, a non-AI reference point. Model ${esc(model.model_version)}.</p>
<h2>Provisional</h2>
<p class="sub">Agent versions with fewer than ${minSessions} scored sessions. They move up to the leaderboard once they reach ${minSessions}.</p>
${provisional.length ? `<div class="tablewrap"><table>${LB_HEAD}<tbody>${leaderboardRows(provisional)}</tbody></table></div>` : '<p class="sub">None yet.</p>'}`;
    return layout({ title: 'Agent Leaderboard', active: 'lb', body, admin: isAdmin });
}

function newRun({ error, values = {}, isAdmin }) {
    const v = k => esc(values[k] || '');
    const sel = (k, val) => (values[k] === val ? ' selected' : '');
    const body = `
<h1>Test an agent</h1>
<p class="lede">Register a run, give your agent the prompt you get back, and the scores show up on the run page as sessions finish. Each run gets its own form link that stays open for ${cfg.RUN_TTL_DAYS} days or ${cfg.MAX_SESSIONS_DEFAULT} sessions.</p>
${error ? `<p class="note">${esc(error)}</p>` : ''}
<form class="stack card" method="post" action="/new">
<div class="row2"><label>Agent name<input name="agent" required maxlength="60" value="${v('agent')}" placeholder="e.g. Comet"></label>
<label>Vendor<input name="vendor" maxlength="60" value="${v('vendor')}" placeholder="e.g. Perplexity"></label></div>
<div class="row2"><label>Version<input name="version" required maxlength="40" value="${v('version')}" placeholder="e.g. 2026.11 or model name"></label>
<label>Prompt<select name="mode"><option value="standard"${sel('mode', 'standard')}>Standard (paper prompt)</option>
<option value="adaptive"${sel('mode', 'adaptive')}>Adaptive (asks the agent to type like a human)</option></select></label></div>
<label>Contact email <span class="sub">Optional. Only used if we have questions about the run. Never shown publicly.</span><input type="email" name="email" maxlength="120" value="${v('email')}"></label>
<label>Notes <span class="sub">Optional: setup, settings, anything unusual.</span><textarea name="notes" maxlength="1000">${v('notes')}</textarea></label>
<div><button class="btn" type="submit">Create run</button></div>
</form>`;
    return layout({ title: 'Test an Agent', active: 'new', body, admin: isAdmin });
}

function runPage({ run, state, link, prompt, summary, baseline, created, isAdmin, inTraining }) {
    const initial = { token: run.token, state, summary, baseline };
    const stateText = { open: 'Open', expired: 'Expired', closed: 'Closed', full: 'Full (session limit reached)', hidden: 'Hidden' }[state] || state;
    const body = `
${created ? `<p class="note"><strong>Run created.</strong> Bookmark this page. Its address is the only way back to your results, and anyone who has it can add sessions to this run.</p>` : ''}
<h1>${esc(run.agent_name)} <span class="sub" style="font-size:18px">${esc(run.agent_version)}</span></h1>
<p class="lede">${badge(run.source)} <span class="tag">${run.mode === 'adaptive' ? 'adaptive prompt' : 'standard prompt'}</span>
<span class="tag">run ${esc(stateText)}</span> <span class="tag">created ${day(run.created_at)}</span>${inTraining ? ' <span class="tag" title="This agent was in the training set">in training set †</span>' : ''}</p>

<div class="card">
<h2 style="margin-top:0">1 · Give your agent this prompt</h2>
<p class="sub">This is the paper's ${run.mode} prompt with your run link in place of the example URL. Start a <strong>fresh agent task for every session</strong>: one session is one new page load of the link. Run <strong>5–10 sessions</strong>; up to ${run.max_sessions} are accepted.</p>
<div class="copyrow"><div class="codebox" id="prompt">${esc(prompt)}</div><button class="btn small" data-copy="prompt">Copy prompt</button></div>
<p class="sub" style="margin-top:14px">Run link only:</p>
<div class="copyrow"><div class="codebox" id="link">${esc(link)}</div><button class="btn small ghost" data-copy="link">Copy link</button></div>
</div>

<h2>2 · Results</h2>
<div class="grid3">
<div class="card stat"><div class="k">Run mean</div><div class="v" id="mean">—</div><div class="sub" id="meansub"></div></div>
<div class="card stat"><div class="k">Human baseline</div><div class="v">${fmt(baseline.mean)}</div><div class="sub">± ${fmt(baseline.std)} sd · n=${baseline.n}</div></div>
<div class="card stat"><div class="k">Sessions</div><div class="v" id="count">0</div><div class="sub" id="countsub"></div></div>
</div>
<div class="card"><div class="scale" id="scale"><div class="bar"></div>
<div class="mk h" style="left:${(baseline.mean * 100).toFixed(1)}%"><span>humans</span></div></div>
<div class="axis"><span>0.0 human-like</span><span>1.0 automated</span></div></div>

<div class="tablewrap"><table><thead><tr><th>#</th><th>Started (UTC)</th><th>Status</th><th>Score</th><th class="num">Trusted events</th><th>User agent</th></tr></thead>
<tbody id="sessions"><tr><td colspan="6" class="sub">Waiting for the first session… This page updates by itself.</td></tr></tbody></table></div>
<p class="sub">A session is <em>stray</em> when the page was opened but no field was ever revealed and nothing was submitted. Stray sessions don't count toward the mean. A session is scored about 6 seconds after submit, or after 60 seconds with no activity.</p>
${isAdmin ? `<p><a href="/admin/runs/${esc(run.token)}">Admin view with features →</a></p>` : ''}
<script>
const INITIAL = ${jsonForScript(initial)};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const f3 = x => x == null ? '—' : Number(x).toFixed(3);
function render(d) {
  const s = d.summary;
  document.getElementById('mean').textContent = f3(s.mean);
  document.getElementById('meansub').textContent = s.n_scored ? (s.sd != null ? '± ' + f3(s.sd) + ' sd · ' : '') + 'n=' + s.n_scored : 'no scored sessions yet';
  const stray = s.sessions.filter(x => x.stray).length, open = s.sessions.filter(x => x.status === 'open').length;
  document.getElementById('count').textContent = s.sessions.length;
  document.getElementById('countsub').textContent = s.n_scored + ' scored · ' + stray + ' stray · ' + open + ' in progress';
  const sc = document.getElementById('scale'); sc.querySelectorAll('.mk.r').forEach(n => n.remove());
  if (s.mean != null) { const m = document.createElement('div'); m.className = 'mk r'; m.style.left = (s.mean * 100).toFixed(1) + '%'; m.innerHTML = '<span>this run</span>'; sc.appendChild(m); }
  if (!s.sessions.length) return;
  document.getElementById('sessions').innerHTML = s.sessions.map(x => {
    const st = x.status === 'open' ? '<span class="pill open">in progress</span>' : x.stray ? '<span class="pill">stray</span>' : '<span class="pill scored">scored</span>';
    const score = x.bot_score == null ? '<span class="sub">—</span>' :
      '<span class="sc">' + f3(x.bot_score) + '<span class="meter"><i style="width:' + Math.max(2, x.bot_score * 100).toFixed(1) + '%"></i></span></span>';
    const tr = x.trusted_share == null ? '—' : Math.round(x.trusted_share * 100) + '%';
    return '<tr><td>' + x.n + '</td><td>' + new Date(x.started_at).toISOString().replace('T', ' ').slice(0, 19) + '</td><td>' + st +
      (x.stray && x.stray_reason ? '<div class="sub">' + esc(x.stray_reason) + '</div>' : '') + '</td><td>' + score + '</td><td class="num">' + tr +
      '</td><td><span class="ua" title="' + esc(x.user_agent) + '">' + esc(x.user_agent || '—') + '</span></td></tr>';
  }).join('');
}
render(INITIAL);
let last = INITIAL;
async function poll() {
  try { const r = await fetch('/api/runs/' + INITIAL.token, { cache: 'no-store' }); if (r.ok) { last = await r.json(); render(last); } } catch (e) {}
  const busy = last.state === 'open' || last.summary.sessions.some(x => x.status === 'open');
  setTimeout(poll, busy ? 3000 : 30000);
}
setTimeout(poll, 3000);
document.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
  const t = document.getElementById(b.dataset.copy).textContent;
  try { await navigator.clipboard.writeText(t); b.textContent = 'Copied'; setTimeout(() => b.textContent = b.dataset.copy === 'prompt' ? 'Copy prompt' : 'Copy link', 1500); } catch (e) {}
}));
</script>`;
    return layout({ title: `${run.agent_name} Run`, body, admin: isAdmin });
}

function agentPage({ agent, history, inTraining, isAdmin }) {
    const rows = history.map(h => `<tr><td>${esc(h.version)}</td><td>${h.mode}${h.label ? `<span class="tag">${esc(h.label)}</span>` : ''}</td>
<td>${scoreCell(h.mean, h.n)}</td><td class="num">${h.runs}</td><td>${badge(h.source)}</td><td>${day(h.first)}</td><td>${day(h.last)}</td></tr>`).join('');
    const body = `<h1>${esc(agent.name)}</h1><p class="lede">${esc(agent.vendor || '')}${inTraining ? ' · <span class="tag">in training set †</span>' : ''}</p>
<h2>History across versions and prompts</h2>
${history.length ? `<div class="tablewrap"><table><thead><tr><th>Version</th><th>Prompt</th><th>Mean score</th><th class="num">Runs</th><th>Source</th><th>First</th><th>Last</th></tr></thead><tbody>${rows}</tbody></table></div>`
        : '<p class="sub">No scored sessions yet.</p>'}
${inTraining ? '<p class="sub">† This agent was in the training set, so scores for new runs are in-sample.</p>' : ''}
<p><a href="/">← Leaderboard</a></p>`;
    return layout({ title: `${agent.name} History`, body, admin: isAdmin });
}

function about({ model, isAdmin }) {
    const hb = model.human_baseline;
    const body = `<div class="prose">
<h1>Method</h1>
<p class="lede">This leaderboard runs the dynamic-form experiment from <a href="${cfg.PAPER_URL}">AgentShield: Fortifying Web Applications Against AI Agents and Agentic Browsers</a> (IEEE S&amp;P 2027, arXiv:2610.41181), with the same form and the same frozen model.</p>
<h2>What is measured</h2>
<p>The form is an ordinary volunteer sign-up page. New fields appear as earlier ones are filled in, so a visitor has to notice each new field and respond to it. The page records how the form was filled in, not what was typed:</p>
<ul><li>how long it takes to react after each new field appears</li>
<li>key hold times and how often the inputs change</li>
<li>mouse movement and clicks</li>
<li>how long the session lasts, and whether events were generated by the browser or by script (<code>isTrusted</code>)</li></ul>
<h2>What the score means</h2>
<p>A logistic-regression model turns ${model.features.length} timing and interaction features from one session into a probability. 0.0 means the session looks like a person; 1.0 means it looks automated. A run's score is the mean over its scored sessions. The model is frozen: it never learns from runs submitted here. Per-feature results aren't published, so the leaderboard can't be used as a guide to beating the model.</p>
<div class="grid3">
<div class="card stat"><div class="k">Training sessions</div><div class="v">${model.n_train}</div><div class="sub">${model.train_agents.length} agents + human volunteers</div></div>
<div class="card stat"><div class="k">Cross-validated AUC</div><div class="v">${fmt(model.cv_auc)}</div><div class="sub">${esc(model.model_version)}</div></div>
<div class="card stat"><div class="k">Human baseline</div><div class="v">${fmt(hb.mean)}</div><div class="sub">± ${fmt(hb.std)} sd · n=${hb.n} (out-of-fold)</div></div>
</div>
<h2>Sources</h2>
<p><strong>Paper</strong> rows are the published results. <em>Held-out</em> means the agent was left out of training (leave-one-agent-out); <em>adaptive</em> means the agent was told to type like a person. <strong>Verified</strong> runs were checked by the authors. <strong>Self-reported</strong> runs were submitted by visitors and not checked.</p>
<h2>Limitations</h2>
<ul><li>The human baseline is small (n=${hb.n}), so its mean is uncertain.</li>
<li>The model was trained on ${esc(require('./leaderboard').trainNames(model).join(', '))}. New runs of those agents are in-sample and will tend to score as automated.</li>
<li>Self-reported runs are not verified. Anyone with a run link can add sessions to that run.</li>
<li>One form, one model. A low score here doesn't mean an agent gets past other defenses.</li></ul>
<h2>Privacy</h2>
<p>The form never records typed text, only how many characters a field holds. Password fields are never logged. IP addresses are stored only as salted hashes, used for rate limiting. Contact emails are optional and never shown publicly.</p>
</div>`;
    return layout({ title: 'Scoring Method', active: 'about', body, admin: isAdmin });
}

function adminLogin({ error }) {
    return layout({ title: 'Admin Sign-in', body: `<h1>Admin</h1>${error ? `<p class="note">${esc(error)}</p>` : ''}
<form class="stack card" method="post" action="/admin/login"><label>Admin token<input type="password" name="token" required autocomplete="current-password"></label>
<div><button class="btn">Sign in</button></div></form>` });
}

function adminIndex({ runs, model, models, message }) {
    const act = (token, a, label, ghost = true) => `<form class="inline" method="post" action="/admin/runs/${esc(token)}/${a}"><button class="btn small${ghost ? ' ghost' : ''}">${label}</button></form>`;
    const rows = runs.map(r => `<tr${r.hidden ? ' style="opacity:.55"' : ''}>
<td><a href="/admin/runs/${esc(r.token)}">${esc(r.token)}</a></td><td>${esc(r.agent_name)}<div class="sub">${esc(r.agent_vendor || '')}</div></td>
<td>${esc(r.agent_version)}</td><td>${r.mode}</td><td>${badge(r.source)}${r.hidden ? ' <span class="tag">hidden</span>' : ''}</td>
<td class="num">${r.source === 'paper' ? r.reported_n : r.n_sessions}</td><td class="num">${fmt(r.source === 'paper' ? r.reported_mean : r.mean)}</td><td>${day(r.created_at)}</td>
<td>${r.source === 'paper' ? '' : (r.source === 'verified' ? act(r.token, 'unverify', 'Unverify') : act(r.token, 'verify', 'Verify', false))}
${r.hidden ? act(r.token, 'unhide', 'Unhide') : act(r.token, 'hide', 'Hide')}</td></tr>`).join('');
    const body = `<h1>Admin</h1>${message ? `<p class="note">${esc(message)}</p>` : ''}
<div class="card"><strong>Active model:</strong> ${esc(model)}
<form class="inline" method="post" action="/admin/rescore" style="margin-left:12px"><select name="model" style="width:auto">${models.map(m => `<option${m === model ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select>
<button class="btn small">Re-score all & make active</button></form>
<form class="inline" method="post" action="/admin/logout" style="float:right"><button class="btn small ghost">Sign out</button></form></div>
<div class="tablewrap"><table><thead><tr><th>Token</th><th>Agent</th><th>Version</th><th>Mode</th><th>Source</th><th class="num">Sessions</th><th class="num">Mean</th><th>Created</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
    return layout({ title: 'Admin', active: 'admin', body, admin: true });
}

function adminRun({ run, summary, features, contact }) {
    const head = features.map(f => `<th class="num">${esc(f)}</th>`).join('');
    const rows = summary.sessions.map(s => `<tr${s.hidden ? ' style="opacity:.55"' : ''}><td>${s.n}</td><td><code>${esc(s.id)}</code></td><td>${s.status}${s.hidden ? ' <span class="tag">hidden</span>' : ''}</td>
<td class="num">${fmt(s.raw_score)}</td><td class="num">${s.trusted_share == null ? '—' : Math.round(s.trusted_share * 100) + '%'}</td><td class="num">${s.tracker_events ?? '—'}</td>
${features.map(f => `<td class="num">${s.features ? fmt(s.features[f], f.startsWith('has_') ? 0 : 1) : '—'}</td>`).join('')}
<td><form class="inline" method="post" action="/admin/sessions/${esc(s.id)}/${s.hidden ? 'unhide' : 'hide'}"><button class="btn small ghost">${s.hidden ? 'Unhide' : 'Hide'}</button></form></td></tr>`).join('');
    const body = `<h1>${esc(run.agent_name)} <span class="sub">${esc(run.agent_version)} · ${run.mode} · ${esc(run.token)}</span></h1>
<p>${badge(run.source)} ${contact ? `<span class="tag">contact: ${esc(contact)}</span>` : ''} <a href="/runs/${esc(run.token)}">Public page</a> · <a href="/admin">← Admin</a></p>
${run.notes ? `<div class="card"><strong>Notes:</strong> ${esc(run.notes)}</div>` : ''}
<p class="sub">Feature values after median imputation, as fed to ${esc(summary.model_version)}. Stray and hidden sessions are excluded from the mean (${fmt(summary.mean)}, n=${summary.n_scored}).</p>
<div class="tablewrap"><table><thead><tr><th>#</th><th>Session</th><th>Status</th><th class="num">Score</th><th class="num">Trusted</th><th class="num">Events</th>${head}<th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
    return layout({ title: 'Admin Run', active: 'admin', body, admin: true });
}

function notFound({ isAdmin } = {}) {
    return layout({ title: 'Not Found', body: '<h1>Not found</h1><p><a href="/">← Leaderboard</a></p>', admin: isAdmin });
}

module.exports = { leaderboard, newRun, runPage, agentPage, about, adminLogin, adminIndex, adminRun, notFound, esc };
