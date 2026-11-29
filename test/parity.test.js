'use strict';
// Python vs JS parity on the paper logs. Needs the reference repo + Python env:
//   AGENTSHIELD_REF=/path/to/AgentShield-SP27/FormInteraction AGENTSHIELD_PYTHON=/path/to/python npm run test:parity
const test = require('node:test');
const assert = require('node:assert/strict');
const { runParity } = require('./parity/parity');

const ref = process.env.AGENTSHIELD_REF;
test('JS scorer matches score_logs.py within 1e-6 on every paper log folder', { skip: !ref && 'AGENTSHIELD_REF not set' }, () => {
    const { failures, sessions } = runParity({ ref, py: process.env.AGENTSHIELD_PYTHON || 'python3' });
    assert.ok(sessions > 0);
    assert.deepEqual(failures, []);
});
