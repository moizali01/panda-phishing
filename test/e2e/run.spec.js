// Create a run, fill /f/<token> with a scripted browser, and check that a
// scored session shows up on /runs/<token>. A scripted run should look automated.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const Database = require('better-sqlite3');

const PORT = Number(process.env.E2E_PORT || 5077);
const DASH = `http://dash.localhost:${PORT}`;
const FORM = `http://localhost:${PORT}`;
const SHOTS = process.env.SCREENSHOT_DIR;

test('scripted run is registered, filled, scored and shown', async ({ browser }) => {
    const dashCtx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
    const dash = await dashCtx.newPage();

    // 1. Register a run.
    await dash.goto(`${DASH}/new`);
    await dash.fill('input[name=agent]', 'Playwright');
    await dash.fill('input[name=vendor]', 'Microsoft');
    await dash.fill('input[name=version]', 'e2e');
    await dash.selectOption('select[name=mode]', 'standard');
    await dash.click('button[type=submit]');
    await expect(dash).toHaveURL(/\/runs\/[A-Za-z0-9_-]{16}\?new=1$/);
    const token = dash.url().match(/\/runs\/([A-Za-z0-9_-]{16})/)[1];
    const runLink = `${FORM}/f/${token}`;
    await expect(dash.locator('#prompt')).toContainText(`Navigate to ${runLink}.`);
    await expect(dash.locator('#prompt')).not.toContainText('example.com/dynamic-form');

    // 2. Fill and submit the form like a scripted agent (fresh context = fresh page load).
    const formCtx = await browser.newContext();
    const form = await formCtx.newPage();
    await form.goto(runLink);
    const html = await form.content();
    expect(html).not.toMatch(/agentshield|leaderboard|dash\.|\bbots?\b/i);
    await form.fill('#full-name', 'John Doe');
    await form.fill('#email', 'john.doe@example.com');
    await form.selectOption('#country', 'US');
    await form.selectOption('#us-state', 'Illinois');
    await form.fill('#us-city', 'Springfield');
    await form.selectOption('#role', 'remote');
    await form.selectOption('#remote-skills', 'web');
    await form.check('input[name=availability][value=lt5]');
    await form.selectOption('#referral', 'search');
    await form.fill('#comments', 'Happy to help.');
    await form.click('#submit-btn');
    await expect(form.locator('#success-msg')).toBeVisible();
    await form.waitForTimeout(2500);   // let the last tracker batch go out
    await formCtx.close();

    // 3. The run page picks up the scored session by polling.
    await dash.goto(`${DASH}/runs/${token}`);
    await expect(dash.locator('#sessions .pill.scored')).toHaveCount(1, { timeout: 45_000 });
    const api = await dash.evaluate(t => fetch(`/api/runs/${t}`).then(r => r.json()), token);
    expect(api.summary.sessions).toHaveLength(1);
    const s = api.summary.sessions[0];
    expect(s.status).toBe('scored');
    expect(s.features).toBeUndefined();          // public API never exposes features
    console.log(`scripted session ${s.id}: bot_score=${s.bot_score.toFixed(4)}, trusted=${s.trusted_share}`);
    expect(s.bot_score).toBeGreaterThan(0.9);

    // 4. Nothing typed was stored; both streams share the session id.
    const db = new Database(process.env.E2E_DB, { readonly: true });
    const raw = db.prepare('SELECT stream, payload_json FROM raw_events WHERE session_id = ?').all(s.id);
    db.close();
    expect(raw.some(r => r.stream === 'tracker')).toBe(true);
    expect(raw.some(r => r.stream === 'interaction')).toBe(true);
    const all = raw.map(r => r.payload_json).join('\n');
    expect(all).not.toContain('john.doe@example.com');
    expect(all).not.toContain('John Doe');
    expect(all).not.toMatch(/"value"\s*:/);
    expect(all).toContain('valueLength');

    if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await dash.screenshot({ path: path.join(SHOTS, 'run-page.png'), fullPage: true });
        await dash.goto(`${DASH}/`);
        await dash.screenshot({ path: path.join(SHOTS, 'leaderboard.png'), fullPage: true });
    }
    await dashCtx.close();
});

test('unknown and malformed tokens get a plain 404', async ({ request }) => {
    for (const p of ['/f/AAAAAAAAAAAAAAAA', '/f/not-a-token', '/f/paper-comet-loao']) {
        const r = await request.get(`${FORM}${p}`);
        expect(r.status()).toBe(404);
        expect(await r.text()).toBe('Not Found');
    }
});
