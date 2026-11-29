#!/usr/bin/env node
'use strict';
// Re-score every finished session with a model version and make it the active one.
//   node scripts/rescore.js dynamicForm.v2
// Safe to run while the server is up (SQLite WAL); the dashboard picks up the new
// active model on its next request.
require('dotenv').config();
const cfg = require('../lib/config');
const db = require('../lib/db');
const finalizer = require('../lib/finalizer');
const exp = require('../lib/experiments').get('dynamic_form');

const version = process.argv[2];
if (!version) {
    console.error(`usage: rescore.js <model version>\navailable: ${exp.listModels().join(', ')}`);
    process.exit(2);
}
const conn = db.open(cfg.DB_PATH);
const n = finalizer.rescoreAll(conn, exp.slug, version);
db.setSetting(conn, `model:${exp.slug}`, version);
console.log(`re-scored ${n} sessions with ${version}; active model is now ${version}`);
