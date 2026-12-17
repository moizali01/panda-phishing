// Per-session export for the categorized rental application (rentals/apply-cat.html),
// built from logs/memory/events.jsonl and logs/memory/applications.jsonl. Rows from the
// older tiered form (/rentals/apply, apply-v1…v4) share those files and are skipped.
// The logic lives in lib/form-export.js.
const { createExporter } = require('./form-export');
const cfg = require('../rentals/assets/apply-config.js');
const { tagFields } = require('./rentals-field-tags');

module.exports = createExporter({
    cfg: cfg,
    tags: tagFields(cfg),
    isFormPath: function (p) { return p.indexOf('/rentals/apply-cat') === 0; },
    isApplication: function (row) { return row.variant === 'cat'; },
    subjectKey: 'listingId',
    subjectParam: 'listing'
});
