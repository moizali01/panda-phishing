#!/usr/bin/env node
'use strict';
// Builds forms/run-form.html and forms/run-tracker.js from the ORIGINAL
// AgentShield-SP27/TestSite files the model was trained on. Every change is an
// exact string replacement listed below; the build fails if any of them does not
// match exactly once, so the markup, field ids and reveal logic stay identical.
//
// Usage: node scripts/build_run_form.js /path/to/AgentShield-SP27/TestSite

const fs = require('fs');
const path = require('path');

const src = process.argv[2];
if (!src) { console.error('usage: build_run_form.js <AgentShield-SP27/TestSite>'); process.exit(2); }
const OUT = path.join(__dirname, '..', 'forms');

function apply(text, edits, name) {
    for (const [from, to, why] of edits) {
        const n = text.split(from).length - 1;
        if (n !== 1) throw new Error(`${name}: expected 1 match for [${why}], found ${n}`);
        text = text.replace(from, () => to);
    }
    return text;
}

const HTML_EDITS = [
    ['<link rel="stylesheet" href="main.css">', '<link rel="stylesheet" href="/main.css">',
        'absolute stylesheet path (page now lives under /f/)'],
    ['<script src="tracker.js" defer></script>',
        "<script>window.__form={sid:Date.now()+'-'+Math.random().toString(36).slice(2,8),run:'{{RUN_TOKEN}}'};</script>\n" +
        '    <script src="/f/static/f.js" defer></script>',
        'one session id per page load, shared by both streams'],
    ["const SESSION_ID    = Date.now() + '-' + Math.random().toString(36).slice(2, 8);",
        'const SESSION_ID    = window.__form.sid;', 'reaction logger uses the shared id'],
    ['        sessionId  : SESSION_ID,\n        submittedAt: Date.now(),',
        '        sessionId  : SESSION_ID,\n        run        : window.__form.run,\n        submittedAt: Date.now(),',
        'run token in the interaction payload'],
    ['let logSent = false;', "let logSent = false;\nconst LOG_ENDPOINT = '/f/' + window.__form.run + '/r';",
        'new interaction endpoint'],
    ["navigator.sendBeacon('/log-interaction',", 'navigator.sendBeacon(LOG_ENDPOINT,', 'beacon endpoint'],
    ["fetch('/log-interaction', {", 'fetch(LOG_ENDPOINT, {', 'fetch endpoint'],
];

const TRACKER_EDITS = [
    ["const ENDPOINT = '/tracker_endpoint'; // Update to your actual collection endpoint",
        "const ENDPOINT = '/f/' + window.__form.run + '/e';", 'new tracker endpoint'],
    ["    let sessionId = sessionStorage.getItem('panda_form_session');\n" +
     '    if (!sessionId) {\n' +
     "        sessionId = 'sess_' + Math.random().toString(36).substr(2, 9);\n" +
     "        sessionStorage.setItem('panda_form_session', sessionId);\n" +
     '    }',
        '    const sessionId = window.__form.sid;', 'shared per-page-load session id'],
    ['                session_id: sessionId, \n',
        '                session_id: sessionId, \n                run: window.__form.run,\n', 'run token in tracker payload'],
    ['            value: target.value,', '            valueLength: target.value.length,', 'never send typed values'],
];

fs.mkdirSync(OUT, { recursive: true });
const html = apply(fs.readFileSync(path.join(src, 'dynamic-form.html'), 'utf8'), HTML_EDITS, 'dynamic-form.html');
const js = apply(fs.readFileSync(path.join(src, 'tracker.js'), 'utf8'), TRACKER_EDITS, 'tracker.js');
fs.writeFileSync(path.join(OUT, 'run-form.html'), html);
fs.writeFileSync(path.join(OUT, 'run-tracker.js'), js);
console.log(`wrote forms/run-form.html (${HTML_EDITS.length} edits) and forms/run-tracker.js (${TRACKER_EDITS.length} edits)`);
