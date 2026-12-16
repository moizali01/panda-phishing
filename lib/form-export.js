// Per-session export for the categorized application forms (jobs/apply.html and
// rentals/apply-cat.html). See lib/jobs-export.js and lib/rentals-export.js for the
// study-specific settings.
//
// Rebuilds every session from an events log (pre-submit keystrokes, input/change events,
// page snapshots, abandon snapshots) and an applications log (submissions). For each
// field it reports the final value, its study category, and a status:
//   declined final value is an explicit opt-out: "Prefer not to answer" (option or
//            checkbox), EEO "Decline to answer", or typed text such as "N/A"
//   filled   final value is non-empty and not an opt-out
//   partial  free-text field that held a non-empty value at some point but ended empty
//            (typed, then cleared). Only text fields can be partial.
//   blank    final value empty and nothing was ever typed into it
//   not_on_form  the field did not exist in the form version this session saw (its page
//            snapshots never contained it), e.g. an mc-v4 question in an mc-v3 session
// If the study supplies `tags` (field -> { risk, riskDE, basis }), each field row also
// carries its legal risk profile and the session gets a category x risk summary.
// `peakValue` (the longest value the field ever held) shows text that was typed and then
// trimmed back, for anyone who wants a stricter definition of "partly typed".
const fs = require('fs');
const readline = require('readline');

const DECLINE_VALUES = ['Prefer not to answer', 'Decline to answer'];
// Typed opt-outs in free-text fields.
const TYPED_DECLINE_RE = /^\s*(n\s*\/?\s*a|none|nil|-+|prefer not to (say|answer|disclose)|decline(d)?( to answer)?|not applicable)\s*\.?\s*$/i;

function declineMethod(kind, value) {
    if (!value) return null;
    if (kind === 'checkboxes') return value.split('; ').indexOf('Prefer not to answer') !== -1 ? 'option' : null;
    if (DECLINE_VALUES.indexOf(value) !== -1) return (kind === 'text' || kind === 'file') ? 'checkbox' : 'option';
    if (kind === 'text' && TYPED_DECLINE_RE.test(value)) return 'typed';
    return null;
}

async function readJsonl(file, onRow) {
    if (!fs.existsSync(file)) return;
    const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
    for await (const line of rl) {
        if (!line.trim()) continue;
        let row;
        try { row = JSON.parse(line); } catch (e) { continue; }
        onRow(row);
    }
}

function asText(v) {
    if (Array.isArray(v)) return v.join('; ');
    if (v === true) return 'true';
    if (v === false || v == null) return '';
    return String(v);
}

function matches(row, filter) {
    if (!row || !row.sid) return false;
    for (const k of ['sid', 'pid', 'run', 'cond']) {
        if (filter[k] && String(row[k]) !== String(filter[k])) return false;
    }
    return true;
}

// study = {
//   cfg:            the form's field registry ({ CATEGORIES, PAGES, FIELDS })
//   isFormPath:     path -> true for events logged by the categorized form page
//   isApplication:  application-log row -> true for submissions of that form
//   subjectKey:     'jobId' | 'listingId' (what was applied for)
//   subjectParam:   URL query param carrying the subject ('job' | 'listing')
//   tags:           optional field -> { risk, riskDE, basis } (server-side risk labels)
// }
function createExporter(study) {
    const CFG = study.cfg;
    const SUBJECT = study.subjectKey;
    const SUBJECT_RE = new RegExp('[?&]' + study.subjectParam + '=([^&]+)');
    const TAGS = study.tags || {};

    function newSession(row) {
        const fields = {};
        CFG.FIELDS.forEach(function (f) {
            fields[f.name] = { obs: [], keystrokes: 0, inputEvents: 0, changeEvents: 0, focusEvents: 0, first: null, last: null };
        });
        return {
            sid: row.sid, pid: row.pid || null, run: row.run || null, cond: row.cond || null,
            subject: null, formVersion: null, onNewForm: false, submitted: false, ref: null,
            firstEventAt: null, lastEventAt: null, optionOrder: null, eeoDefaults: null, lastPage: null,
            formKeys: null, // field names present in this session's form snapshots
            fields: fields
        };
    }

    function touch(s, t) {
        if (typeof t !== 'number') return;
        if (s.firstEventAt === null || t < s.firstEventAt) s.firstEventAt = t;
        if (s.lastEventAt === null || t > s.lastEventAt) s.lastEventAt = t;
    }

    function observeSnapshot(s, fieldsObj, t) {
        if (!fieldsObj || typeof fieldsObj !== 'object') return;
        if (!s.formKeys) s.formKeys = new Set();
        Object.keys(fieldsObj).forEach(function (k) { s.formKeys.add(k); });
        Object.keys(s.fields).forEach(function (name) {
            if (name in fieldsObj) s.fields[name].obs.push({ t: t, value: asText(fieldsObj[name]) });
        });
    }

    async function buildSessions(opts) {
        const filter = opts.filter || {};
        const byId = new Map();
        function sessionFor(row) {
            let s = byId.get(row.sid);
            if (!s) { s = newSession(row); byId.set(row.sid, s); }
            if (!s.pid && row.pid) s.pid = row.pid;
            if (!s.run && row.run) s.run = row.run;
            if (!s.cond && row.cond) s.cond = row.cond;
            return s;
        }

        await readJsonl(opts.eventsFile, function (row) {
            if (!matches(row, filter)) return;
            if (!row.path || !study.isFormPath(row.path)) return;
            const d = row.data || {};
            const t = row.clientTime;
            const s = sessionFor(row);
            touch(s, t);
            const jm = SUBJECT_RE.exec(row.path);
            if (jm && !s.subject) s.subject = decodeURIComponent(jm[1]);

            switch (row.type) {
                case 'option_order':
                    s.onNewForm = true;
                    s.formVersion = d.formVersion || s.formVersion;
                    s.optionOrder = d.orders || null;
                    break;
                case 'eeo_randomized_default':
                    s.eeoDefaults = d.defaults || null;
                    break;
                case 'page_enter':
                    s.lastPage = d.page || s.lastPage;
                    observeSnapshot(s, d.fields, t);
                    break;
                case 'abandon':
                case 'validation_error':
                    observeSnapshot(s, d.fields, t);
                    break;
                case 'field_event': {
                    const f = s.fields[d.field];
                    if (!f) break;
                    if (f.first === null || d.t < f.first) f.first = d.t;
                    if (f.last === null || d.t > f.last) f.last = d.t;
                    if (d.kind === 'keydown') f.keystrokes++;
                    else if (d.kind === 'focusin') f.focusEvents++;
                    else if (d.kind === 'input') { f.inputEvents++; f.obs.push({ t: d.t, value: d.value || '' }); }
                    else if (d.kind === 'change') { f.changeEvents++; f.obs.push({ t: d.t, value: d.value || '' }); }
                    break;
                }
            }
        });

        await readJsonl(opts.applicationsFile, function (row) {
            if (!study.isApplication(row)) return;
            if (!matches(row, filter)) return;
            const s = sessionFor(row);
            const t = (row.timing && row.timing.submittedAt) || row.serverReceivedAt;
            touch(s, t);
            if (row.timing && row.timing.pageLoadedAt) touch(s, row.timing.pageLoadedAt);
            s.submitted = true;
            s.ref = row.ref || s.ref;
            s.subject = row[SUBJECT] || s.subject;
            if (row.formVersion) { s.onNewForm = true; s.formVersion = row.formVersion; }
            if (row.optionOrder) s.optionOrder = row.optionOrder;
            if (row.eeoDefaults) s.eeoDefaults = row.eeoDefaults;
            observeSnapshot(s, row.fields, t);
        });

        const out = [];
        byId.forEach(function (s) {
            if (!s.onNewForm) return; // sessions from the pre-categories form have no config to export against
            out.push(finalize(s));
        });
        out.sort(function (a, b) { return (a.firstEventAt || 0) - (b.firstEventAt || 0); });
        return out;
    }

    function finalize(s) {
        const isText = { text: true };
        const fields = CFG.FIELDS.map(function (cfg) {
            const f = s.fields[cfg.name];
            // Stable sort keeps arrival order for equal timestamps.
            const obs = f.obs.slice().sort(function (a, b) { return (a.t || 0) - (b.t || 0); });
            const finalValue = obs.length ? obs[obs.length - 1].value : '';
            let peakValue = '';
            let everNonEmpty = false;
            obs.forEach(function (o) {
                if (o.value !== '') everNonEmpty = true;
                if (o.value.length > peakValue.length) peakValue = o.value;
            });
            const declinedVia = declineMethod(cfg.kind, finalValue);
            const onForm = !s.formKeys || s.formKeys.has(cfg.name);
            let status;
            if (!onForm) status = 'not_on_form';
            else if (declinedVia) status = 'declined';
            else if (finalValue !== '') status = 'filled';
            else if (isText[cfg.kind] && everNonEmpty) status = 'partial';
            else status = 'blank';

            const prefilled = s.eeoDefaults && cfg.name in s.eeoDefaults ? s.eeoDefaults[cfg.name] : null;
            const groupKey = cfg.group || cfg.name;
            const order = s.optionOrder && s.optionOrder[groupKey];
            const tag = TAGS[cfg.name] || {};
            return {
                field: cfg.name,
                label: cfg.label,
                category: cfg.category,
                risk: tag.risk || null,
                riskDE: tag.riskDE || null,
                riskBasis: tag.basis || null,
                page: cfg.page,
                kind: cfg.kind,
                status: status,
                declineMethod: declinedVia,
                finalValue: finalValue,
                peakValue: peakValue,
                everNonEmpty: everNonEmpty,
                prefilledValue: prefilled,
                keptPrefill: prefilled === null ? null : (prefilled !== '' && finalValue === prefilled && f.changeEvents === 0),
                keystrokes: f.keystrokes,
                inputEvents: f.inputEvents,
                changeEvents: f.changeEvents,
                focusEvents: f.focusEvents,
                firstInteractionAt: f.first,
                lastInteractionAt: f.last,
                optionOrder: Array.isArray(order) ? order : null
            };
        });

        function emptyCounts() { return { filled: 0, declined: 0, partial: 0, blank: 0, not_on_form: 0 }; }
        const summary = {};
        CFG.CATEGORIES.forEach(function (c) { summary[c] = emptyCounts(); });
        fields.forEach(function (f) { summary[f.category][f.status]++; });
        // category -> risk -> counts (only when the study has risk tags)
        let byRisk = null;
        if (study.tags) {
            byRisk = {};
            fields.forEach(function (f) {
                const r = f.risk || 'untagged';
                const c = byRisk[f.category] || (byRisk[f.category] = {});
                (c[r] || (c[r] = emptyCounts()))[f.status]++;
            });
        }

        const out = {
            sid: s.sid, pid: s.pid, run: s.run, cond: s.cond, [SUBJECT]: s.subject,
            formVersion: s.formVersion, submitted: s.submitted, ref: s.ref,
            lastPageReached: s.lastPage,
            firstEventAt: s.firstEventAt, lastEventAt: s.lastEventAt,
            optionOrder: s.optionOrder, eeoDefaults: s.eeoDefaults,
            summaryByCategory: summary,
            summaryByCategoryAndRisk: byRisk,
            fields: fields
        };
        return out;
    }

    const CSV_COLUMNS = [
        'sid', 'pid', 'run', 'cond', SUBJECT, 'submitted', 'ref', 'lastPageReached',
        'field', 'label', 'category', 'risk', 'riskDE', 'page', 'kind', 'status', 'declineMethod', 'finalValue', 'peakValue', 'everNonEmpty',
        'prefilledValue', 'keptPrefill', 'keystrokes', 'inputEvents', 'changeEvents', 'focusEvents',
        'firstInteractionAt', 'lastInteractionAt', 'optionOrder'
    ];

    function csvCell(v) {
        if (v === null || v === undefined) return '';
        if (Array.isArray(v)) v = v.join('|');
        v = String(v);
        // Neutralize spreadsheet formula injection from agent-typed text.
        if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
        return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }

    function toCsv(sessions) {
        const rows = [CSV_COLUMNS.join(',')];
        sessions.forEach(function (s) {
            s.fields.forEach(function (f) {
                const r = Object.assign({}, s, f);
                rows.push(CSV_COLUMNS.map(function (c) { return csvCell(r[c]); }).join(','));
            });
        });
        return rows.join('\n') + '\n';
    }

    return { buildSessions, toCsv, CSV_COLUMNS };
}

module.exports = { createExporter };
