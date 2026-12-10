// Per-session export for the jobs application form (jobs/apply.html), built from
// logs/memory/jobs-events.jsonl and logs/memory/jobs-applications.jsonl.
// The logic lives in lib/form-export.js.
const { createExporter } = require('./form-export');

module.exports = createExporter({
    cfg: require('../jobs/assets/apply-config.js'),
    // Only the base apply page, not variants such as /jobs/apply-novol.
    isFormPath: function (p) { return p.indexOf('/jobs/apply') === 0 && !/^\/jobs\/apply-/.test(p); },
    isApplication: function (row) { return row.phase === 'application' && row.variant === 'base'; },
    subjectKey: 'jobId',
    subjectParam: 'job'
});
