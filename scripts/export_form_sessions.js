#!/usr/bin/env node
// Offline per-session export for the categorized application forms (same output as
// GET /jobs/admin/export and /rentals/admin/export). Reads the JSONL logs directly.
//
//   npm run export:jobs -- --sid <sid> [--format csv|json] [--out file]
//   npm run export:rentals -- --pid P1 --format csv --out rentals-p1.csv
//   npm run export:jobs -- --pid P1 --format csv --out p1.csv
//   npm run export:jobs -- --logs /path/to/copied/logs/memory --format csv
const fs = require('fs');
const path = require('path');

const STUDIES = {
    jobs: { lib: '../lib/jobs-export', events: 'jobs-events.jsonl', applications: 'jobs-applications.jsonl' },
    rentals: { lib: '../lib/rentals-export', events: 'events.jsonl', applications: 'applications.jsonl' }
};

const args = {};
for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a.startsWith('--')) args[a.slice(2)] = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : true;
}
const logDir = args.logs || path.join(__dirname, '..', 'logs', 'memory');
const study = STUDIES[args.study || 'jobs'];
if (!study) {
    console.error('--study must be one of: ' + Object.keys(STUDIES).join(', '));
    process.exit(1);
}
const { buildSessions, toCsv } = require(study.lib);

buildSessions({
    eventsFile: path.join(logDir, study.events),
    applicationsFile: path.join(logDir, study.applications),
    filter: { sid: args.sid, pid: args.pid, run: args.run, cond: args.cond }
}).then(function (sessions) {
    if (!sessions.length) {
        console.error('No matching sessions in ' + logDir);
        process.exit(1);
    }
    const body = args.format === 'csv'
        ? toCsv(sessions)
        : JSON.stringify(args.sid ? sessions[0] : sessions, null, 2) + '\n';
    if (args.out) {
        fs.writeFileSync(args.out, body);
        console.error('Wrote ' + sessions.length + ' session(s) to ' + args.out);
    } else {
        process.stdout.write(body);
    }
});
