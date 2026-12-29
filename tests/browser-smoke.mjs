/**
 * Optional Playwright browser smoke test for SOLOPASS Vector Studio.
 * Run locally with Playwright installed while serving the repo:
 *   python -m http.server 8765 --bind 127.0.0.1
 *   node tests/browser-smoke.mjs
 */
const BASE_URL = process.env.SOLOPASS_URL || 'http://127.0.0.1:8765';

let playwright;
try {
    playwright = await import('playwright');
} catch {
    console.error('Playwright is not installed. Run: bun add -d playwright');
    process.exit(1);
}

const browser = await playwright.chromium.launch({ headless: true });
const errors = [];

try {
    const page = await browser.newPage();
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const text = msg.text();
        const url = msg.location()?.url || '';
        // The optional local LLM health probe on :11440 isn't running in CI.
        if (url.startsWith('http://127.0.0.1:11440/') && text.includes('ERR_CONNECTION_REFUSED')) {
            return;
        }
        errors.push(`console.error: ${text}${url ? ` (${url})` : ''}`);
    });

    // 1. Verify unit test runner page
    await page.goto(`${BASE_URL}/tests/test.html`, { waitUntil: 'networkidle' });
    const testSummary = await page.evaluate(() => {
        const el = document.getElementById('summary');
        return el ? {
            text: el.textContent,
            passed: Number(el.dataset.passed),
            failed: Number(el.dataset.failed),
        } : null;
    });
    if (!testSummary || !Number.isFinite(testSummary.passed) || testSummary.passed <= 0 || testSummary.failed !== 0) {
        throw new Error(`Browser unit tests failed: ${JSON.stringify(testSummary)}`);
    }
    console.log(`PASS: tests/test.html (${testSummary.text})`);

    // 2. Load studio & verify SOLOPASS_API live control + validation
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    const apiCheck = await page.evaluate(() => {
        const api = window.SOLOPASS_API;
        if (!api) return { ok: false, reason: 'SOLOPASS_API missing' };

        const events = [];
        const unsub = api.onChange((ev) => events.push(ev.type));
        api.playTimeline();
        const seed = api.setState({ circleRadius: 999, strokeColor: 'NOTHEX', wingGap: 30 });
        const st = api.getState();
        const badPreset = api.applyMotionPreset('nonexistent');
        const badIdle = api.setIdleMode('bad');
        const badMode = api.setMode('bad');
        const okPreset = api.applyPreset('plasma');
        const okAssemble = api.applyMotionPreset('assembleCenter');
        const okGlitchBoot = api.applyMotionPreset('glitchBoot');

        // Verify Brand Kit save + apply-while-playing restores saved color cleanly
        const savedStroke = api.getState().strokeColor;
        document.getElementById('saveBrandKitBtn')?.click();
        api.setState({ strokeColor: '#22d3ee' });
        api.playTimeline();
        const applyKitBtn = document.querySelector('#brandKitStrip button[title^="Apply Brand Kit"]');
        applyKitBtn?.click();
        const restoredStroke = api.getState().strokeColor;
        unsub();

        return {
            ok: seed.startsWith('SP2-')
                && st.circleRadius === 120
                && st.wingGap === 30
                && st.strokeColor !== 'NOTHEX'
                && badPreset === false
                && badIdle === false
                && badMode === false
                && okPreset === true
                && okAssemble === true
                && okGlitchBoot === true
                && Boolean(applyKitBtn)
                && restoredStroke === savedStroke
                && events.length >= 2,
            st,
            events,
            okAssemble,
            okGlitchBoot,
            restoredStroke,
            savedStroke
        };
    });

    if (!apiCheck.ok) {
        throw new Error(`SOLOPASS_API check failed: ${JSON.stringify(apiCheck)}`);
    }
    console.log('PASS: SOLOPASS_API live control, sanitization & onChange');

    if (errors.length) {
        throw new Error(`Runtime errors detected:\n${errors.join('\n')}`);
    }
    console.log('ALL BROWSER SMOKE TESTS PASSED');
} finally {
    await browser.close();
}
