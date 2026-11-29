'use strict';
// Experiment registry, keyed by experiments.slug. To add EPD or content
// modification later, write a module with the same interface
// (ingest, finalizeSession, score, summarize, activeModel, formHtml, promptFor)
// and register it here plus a row in `experiments`.
const registry = {
    dynamic_form: require('./dynamicForm'),
};

function get(slug) {
    const e = registry[slug];
    if (!e) throw new Error(`no experiment module for ${slug}`);
    return e;
}

module.exports = { get, all: () => Object.values(registry) };
