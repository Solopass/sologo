#!/usr/bin/env bun
/**
 * Headless CLI, live AI-to-tab bridge, & zero-dependency MCP stdio server
 * for SOLOPASS Vector Studio (Bun / Node ESM).
 *
 * Examples:
 *   bun cli.js serve --port 8765
 *   bun cli.js describe
 *   bun cli.js presets
 *   bun cli.js svg --preset plasma --lower-third --message "SUBSCRIBE" --out out.svg
 *   bun cli.js svg --seed SP2-... --patch '{"topWingLen":160,"strokeColor":"#38bdf8"}'
 *   bun cli.js seed --decode SP2-...
 *   bun cli.js seed --encode --preset hologram
 *   bun cli.js cipher --message "ZERO TRUST" --out cipher.svg
 *   bun cli.js timeline --message "SOLOPASS" --style plasmaPulse --out loop.spmotion
 *   bun cli.js timeline --message "HI" --beacon --out beacon.spmotion
 *   bun cli.js gif --preset plasma --message "SOLOPASS" --out loop.gif
 *   bun cli.js pack --preset plasma --out brand-pack.zip
 *   bun cli.js mcp
 *   bun cli.js test
 */
import http from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, normalize, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';
import { DEFAULTS, PRESETS, ANIMATABLE_KEYS, state as baseDefaults } from './core/state.js';
import { generateSVGString, getSvgDimensions } from './core/geometry.js';
import { encodeStateToCode, decodeSeedDetailed, sanitizeStatePatch } from './core/seed.js';
import { encodeMessageToState } from './core/cipher.js';
import { buildStealthMessageTimeline, buildBeaconMessageTimeline } from './core/message-motion.js';
import { applyEasingCurve } from './animation/timeline.js';
import { buildZipBlob, encodeGif89a, generateCssAnimatedSvg } from './export/exporters.js';
import { ARCHETYPE_IDS, createSeededRng, generateCandidate, mutateState } from './core/grammar.js';
import { selectDiverseTop } from './core/scorer.js';
import { runAllTests } from './tests/core.test.js';

const ROOT_DIR = dirname(fileURLToPath(import.meta.url));
const VISUAL_STYLES = ['classic', 'plasma', 'holographic', 'glitch', 'bloom', 'minimal', 'aggressive'];
const MOTION_STYLES = ['cyberMorph', 'plasmaPulse', 'holoScan', 'glitchCipher', 'beacon'];

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon'
};

const BRIDGE_SCRIPT = `<script>
(function(){
  if (!window.EventSource) return;
  var es = new EventSource('/__solopass/events');
  window.addEventListener('pagehide', function(){ try { es.close(); } catch {} });
  es.onmessage = async function(ev){
    var msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (!msg || !msg.id || !msg.method) return;
    try {
      var api = window.SOLOPASS_API;
      if (!api || typeof api[msg.method] !== 'function') {
        throw new Error('Unknown SOLOPASS_API method: ' + msg.method);
      }
      var result = await api[msg.method].apply(api, Array.isArray(msg.args) ? msg.args : []);
      await fetch('/__solopass/result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: msg.id, ok: true, result: result })
      });
    } catch (err) {
      await fetch('/__solopass/result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: msg.id, ok: false, error: String(err && err.message || err) })
      });
    }
  };
})();
</script>`;

function loadSoloSyncProtocol() {
    const scope = {};
    const code = readFileSync(join(ROOT_DIR, 'optical-sync.js'), 'utf8');
    new Function('window', code)(scope);
    return scope.SoloSyncProtocol || null;
}

function parseArgs(argv) {
    const cmd = argv[0] || 'help';
    const flags = {};
    for (let i = 1; i < argv.length; i++) {
        const arg = argv[i];
        if (!arg.startsWith('--')) continue;
        const eq = arg.indexOf('=');
        if (eq !== -1) {
            flags[arg.slice(2, eq)] = arg.slice(eq + 1);
        } else {
            const next = argv[i + 1];
            if (next !== undefined && !next.startsWith('--')) {
                flags[arg.slice(2)] = next;
                i++;
            } else {
                flags[arg.slice(2)] = true;
            }
        }
    }
    return { cmd, flags };
}

function buildStateFromFlags(flags) {
    const s = { ...baseDefaults };
    if (flags.preset) {
        const preset = PRESETS[flags.preset];
        if (!preset) {
            throw new Error(`Unknown preset "${flags.preset}". Available: ${Object.keys(PRESETS).join(', ')}`);
        }
        Object.assign(s, preset);
    }
    if (flags.seed) {
        const res = decodeSeedDetailed(String(flags.seed), s);
        if (!res.ok) throw new Error(`Invalid seed: ${res.error}`);
    }
    if (flags.message && !flags['no-cipher']) {
        const res = encodeMessageToState(String(flags.message), s);
        if (!res.ok) throw new Error(`Cipher error: ${res.error}`);
    }
    if (flags.style) {
        if (!VISUAL_STYLES.includes(flags.style)) {
            throw new Error(`Unknown visualStyle "${flags.style}". Available: ${VISUAL_STYLES.join(', ')}`);
        }
        s.visualStyle = flags.style;
    }
    if (flags['lower-third']) s.showLowerThird = true;
    if (flags['show-text']) s.showText = true;
    if (flags.brand) s.brandText = String(flags.brand);
    if (flags.patch) {
        let patch;
        try {
            patch = typeof flags.patch === 'string' ? JSON.parse(flags.patch) : flags.patch;
        } catch (err) {
            throw new Error(`Invalid JSON for --patch: ${err.message}`);
        }
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
            throw new Error('--patch must be a JSON object.');
        }
        Object.assign(s, sanitizeStatePatch(patch));
    }
    return s;
}

function generateTimelineResult(flags) {
    if (!flags.message) throw new Error('Missing --message "<phrase>"');
    const { style: motionStyleFlag, beacon, ...stateFlags } = flags;
    const s = buildStateFromFlags(stateFlags);
    const style = beacon ? 'beacon' : (motionStyleFlag || 'cyberMorph');
    if (!MOTION_STYLES.includes(style)) {
        throw new Error(`Unknown motion style "${style}". Available: ${MOTION_STYLES.join(', ')}`);
    }
    const res = style === 'beacon'
        ? buildBeaconMessageTimeline(String(flags.message), s, { protocol: loadSoloSyncProtocol() })
        : buildStealthMessageTimeline(String(flags.message), s, { style });
    if (!res.ok) throw new Error(res.error);
    return { ...res.timeline, seed: encodeStateToCode(s), message: res.message, style: res.style };
}

function emitOutput(content, outPath) {
    if (outPath) {
        writeFileSync(String(outPath), content, 'utf8');
        console.log(JSON.stringify({ ok: true, out: String(outPath), bytes: Buffer.byteLength(content, 'utf8') }));
    } else {
        process.stdout.write(content.endsWith('\n') ? content : `${content}\n`);
    }
}

function readJsonBody(req) {
    return new Promise((resolveBody, rejectBody) => {
        let raw = '';
        req.on('data', (chunk) => { raw += chunk; });
        req.on('end', () => {
            try {
                resolveBody(raw ? JSON.parse(raw) : {});
            } catch (err) {
                rejectBody(err);
            }
        });
        req.on('error', rejectBody);
    });
}

function createBridgeServer(port = 8765, host = '127.0.0.1', { autoClose = false, idleGraceMs = 5000 } = {}) {
    const clients = new Set();
    const pending = new Map();
    let seq = 1;
    let hasConnected = false;
    let shutdownTimer = null;

    const cancelShutdown = () => {
        if (shutdownTimer !== null) {
            clearTimeout(shutdownTimer);
            shutdownTimer = null;
        }
    };

    const scheduleShutdownIfIdle = () => {
        if (!autoClose || !hasConnected || clients.size > 0) return;
        cancelShutdown();
        const waitMs = Number.isFinite(idleGraceMs) && idleGraceMs >= 0 ? idleGraceMs : 5000;
        shutdownTimer = setTimeout(() => {
            if (clients.size > 0) return;
            console.log('No browser tabs connected — shutting down.');
            server.close(() => process.exit(0));
            setTimeout(() => process.exit(0), 500).unref();
        }, waitMs);
    };

    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url || '/', `http://${host}:${port}`);
        const pathname = url.pathname;

        if (pathname === '/__solopass/events' && req.method === 'GET') {
            res.writeHead(200, {
                'Content-Type': 'text/event-stream; charset=utf-8',
                'Cache-Control': 'no-cache, no-transform',
                'Connection': 'keep-alive'
            });
            res.write(': connected\n\n');
            hasConnected = true;
            cancelShutdown();
            clients.add(res);
            req.on('close', () => {
                clients.delete(res);
                scheduleShutdownIfIdle();
            });
            return;
        }

        if (pathname === '/__solopass/result' && req.method === 'POST') {
            try {
                const payload = await readJsonBody(req);
                const waiter = pending.get(payload.id);
                if (waiter) {
                    clearTimeout(waiter.timer);
                    pending.delete(payload.id);
                    waiter.resolve(payload);
                }
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: true }));
            } catch (err) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: err.message }));
            }
            return;
        }

        if (pathname === '/__solopass/command' && req.method === 'POST') {
            if (clients.size === 0) {
                res.writeHead(503, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: 'No browser tab connected to /__solopass/events' }));
                return;
            }
            try {
                const payload = await readJsonBody(req);
                const method = String(payload.method || '');
                if (!method) throw new Error('Missing "method"');
                const args = Array.isArray(payload.args) ? payload.args : [];
                const id = `cmd_${seq++}`;
                const data = `data: ${JSON.stringify({ id, method, args })}\n\n`;
                for (const c of clients) c.write(data);
                const reply = await new Promise((resolveCmd, rejectCmd) => {
                    const timer = setTimeout(() => {
                        pending.delete(id);
                        rejectCmd(new Error('Timed out waiting for browser tab response'));
                    }, Math.min(30000, Number(payload.timeoutMs || 10000)));
                    pending.set(id, { resolve: resolveCmd, timer });
                });
                res.writeHead(reply.ok ? 200 : 500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(reply));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }));
            }
            return;
        }

        let decodedPath;
        try {
            decodedPath = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
        } catch {
            res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Bad request');
            return;
        }
        const safePath = normalize(decodedPath).replace(/^(\.\.[/\\])+/, '');
        const filePath = resolve(ROOT_DIR, `.${safePath}`);
        const rel = relative(ROOT_DIR, filePath);
        if (rel.startsWith('..') || isAbsolute(rel) || !existsSync(filePath) || statSync(filePath).isDirectory()) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not found');
            return;
        }

        const ext = extname(filePath).toLowerCase();
        const mime = MIME_TYPES[ext] || 'application/octet-stream';
        if (pathname === '/' || pathname === '/index.html') {
            const html = readFileSync(filePath, 'utf8');
            const injected = html.includes('</body>')
                ? html.replace('</body>', `${BRIDGE_SCRIPT}\n</body>`)
                : `${html}\n${BRIDGE_SCRIPT}`;
            res.writeHead(200, { 'Content-Type': mime });
            res.end(injected);
            return;
        }
        res.writeHead(200, { 'Content-Type': mime });
        res.end(readFileSync(filePath));
    });

    return { server, clients };
}

async function loadOptionalPlaywright() {
    try {
        const pw = await import('playwright');
        return pw.chromium ? pw : (pw.default || pw);
    } catch {
        throw new Error(
            'Optional dependency "playwright" is not installed. Run `bun add -d playwright && bunx playwright install chromium` (or `npm i -D playwright && npx playwright install chromium`) to enable headless GIF/brand-pack rendering.'
        );
    }
}

async function renderSvgFramesWithPlaywright(svgStrings, width, height, bgHex = '#0d0d16') {
    const pw = await loadOptionalPlaywright();
    const browser = await pw.chromium.launch({ headless: true });
    try {
        const page = await browser.newPage({ viewport: { width, height } });
        await page.setContent(
            `<!doctype html><html><body style="margin:0;padding:0;background:${bgHex};overflow:hidden;">` +
            `<canvas id="c" width="${width}" height="${height}"></canvas></body></html>`
        );
        const frames = [];
        for (const svg of svgStrings) {
            const raw = await page.evaluate(async ({ svgStr, w, h, bg }) => {
                const canvas = document.getElementById('c');
                const ctx = canvas.getContext('2d');
                ctx.clearRect(0, 0, w, h);
                if (bg && bg !== 'transparent') {
                    ctx.fillStyle = bg;
                    ctx.fillRect(0, 0, w, h);
                }
                const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                try {
                    const img = new Image();
                    await new Promise((res, rej) => {
                        img.onload = res;
                        img.onerror = rej;
                        img.src = url;
                    });
                    ctx.drawImage(img, 0, 0, w, h);
                } finally {
                    URL.revokeObjectURL(url);
                }
                return Array.from(ctx.getImageData(0, 0, w, h).data);
            }, { svgStr: svg, w: width, h: height, bg: bgHex });
            frames.push(new Uint8ClampedArray(raw));
        }
        return frames;
    } finally {
        await browser.close();
    }
}

async function renderPngWithPlaywright(svgString, width, height, bgHex = 'transparent') {
    const pw = await loadOptionalPlaywright();
    const browser = await pw.chromium.launch({ headless: true });
    try {
        const page = await browser.newPage({ viewport: { width, height } });
        await page.setContent(
            `<!doctype html><html><body style="margin:0;padding:0;background:transparent;overflow:hidden;">` +
            `<canvas id="c" width="${width}" height="${height}"></canvas></body></html>`
        );
        const raw = await page.evaluate(async ({ svgStr, w, h, bg }) => {
            const canvas = document.getElementById('c');
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, w, h);
            if (bg && bg !== 'transparent') {
                ctx.fillStyle = bg;
                ctx.fillRect(0, 0, w, h);
            }
            const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            try {
                const img = new Image();
                await new Promise((res, rej) => {
                    img.onload = res;
                    img.onerror = rej;
                    img.src = url;
                });
                ctx.drawImage(img, 0, 0, w, h);
            } finally {
                URL.revokeObjectURL(url);
            }
            const pngBlob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
            if (!pngBlob) throw new Error('canvas.toBlob returned null');
            return Array.from(new Uint8Array(await pngBlob.arrayBuffer()));
        }, { svgStr: svgString, w: width, h: height, bg: bgHex });
        return new Uint8Array(raw);
    } finally {
        await browser.close();
    }
}

function lerpHexColor(a, b, t) {
    const parse = (h) => {
        const c = String(h || '#6b66ff').replace('#', '');
        const full = c.length === 3 ? c[0] + c[0] + c[1] + c[1] + c[2] + c[2] : c;
        const n = parseInt(full, 16);
        return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [107, 102, 255];
    };
    const p1 = parse(a);
    const p2 = parse(b);
    return '#' + [0, 1, 2].map((i) => Math.max(0, Math.min(255, Math.round(p1[i] + (p2[i] - p1[i]) * t))).toString(16).padStart(2, '0')).join('');
}

function buildGifSvgFrames(s, timeline, frameCount) {
    const kfs = timeline.keyframes || [];
    if (kfs.length < 2) return [generateSVGString(s, { forExport: true, includeGuides: false })];
    const frames = [];
    for (let i = 0; i < frameCount; i++) {
        const rawProg = frameCount === 1 ? 0 : i / frameCount;
        const prog = timeline.playMode === 'pingpong'
            ? (rawProg <= 0.5 ? rawProg * 2 : (1 - rawProg) * 2)
            : rawProg;
        let a, b, lt;
        if ((timeline.easing || kfs[0].easing) === 'step') {
            const sIdx = Math.min(kfs.length - 1, Math.floor(prog * kfs.length));
            a = kfs[sIdx].state || s;
            b = a;
            lt = 0;
        } else {
            const sc = prog * (kfs.length - 1);
            const idx = Math.min(kfs.length - 2, Math.floor(sc));
            const curve = timeline.easing || kfs[idx].easing || 'easeInOutCubic';
            lt = applyEasingCurve(sc - idx, curve);
            a = kfs[idx].state || s;
            b = kfs[idx + 1].state || a;
        }
        const fs = { ...s };
        for (const key of ANIMATABLE_KEYS) {
            if (typeof a[key] === 'number' && typeof b[key] === 'number') {
                fs[key] = a[key] + (b[key] - a[key]) * lt;
            }
        }
        if (a.strokeColor || b.strokeColor) fs.strokeColor = lerpHexColor(a.strokeColor || s.strokeColor, b.strokeColor || a.strokeColor || s.strokeColor, lt);
        if (a.secondaryColor || b.secondaryColor) fs.secondaryColor = lerpHexColor(a.secondaryColor || s.secondaryColor, b.secondaryColor || a.secondaryColor || s.secondaryColor, lt);
        const pick = lt < 0.5 ? a : b;
        if (typeof pick.useGradient === 'boolean') fs.useGradient = pick.useGradient;
        if (typeof pick.tripleWing === 'boolean') fs.tripleWing = pick.tripleWing;
        if (typeof pick.visualStyle === 'string') fs.visualStyle = pick.visualStyle;
        if (typeof pick.coreShape === 'string') fs.coreShape = pick.coreShape;
        if (typeof pick.wingTipStyle === 'string') fs.wingTipStyle = pick.wingTipStyle;
        frames.push(generateSVGString(fs, { forExport: true, includeGuides: false }));
    }
    return frames;
}

function startMcpServer() {
    const tools = [
        {
            name: 'solopass_describe',
            description: 'Return SOLOPASS defaults, animatable keys, presets, visual styles, and motion styles.',
            inputSchema: { type: 'object', properties: {} }
        },
        {
            name: 'solopass_presets',
            description: 'List available SOLOPASS presets, visual styles, and motion styles.',
            inputSchema: { type: 'object', properties: {} }
        },
        {
            name: 'solopass_svg',
            description: 'Generate a clean SOLOPASS SVG logo from a preset, SP2 seed, message cipher, and/or JSON patch. Optionally write to `out`.',
            inputSchema: {
                type: 'object',
                properties: {
                    preset: { type: 'string' },
                    seed: { type: 'string' },
                    message: { type: 'string' },
                    style: { type: 'string' },
                    lowerThird: { type: 'boolean' },
                    showText: { type: 'boolean' },
                    brand: { type: 'string' },
                    patch: { type: 'object' },
                    out: { type: 'string' }
                }
            }
        },
        {
            name: 'solopass_seed',
            description: 'Encode a design into an SP2- seed or decode an existing SP2- seed.',
            inputSchema: {
                type: 'object',
                properties: {
                    decode: { type: 'string' },
                    preset: { type: 'string' },
                    patch: { type: 'object' }
                }
            }
        },
        {
            name: 'solopass_cipher',
            description: 'Deterministically encode a text phrase into geometric SOLOPASS state parameters and an SP2- seed.',
            inputSchema: {
                type: 'object',
                properties: {
                    message: { type: 'string' },
                    preset: { type: 'string' },
                    seed: { type: 'string' }
                },
                required: ['message']
            }
        },
        {
            name: 'solopass_timeline',
            description: 'Generate a deterministic .spmotion timeline (stealth morph or CRC-8 beacon) from a message. Optionally write to `out`.',
            inputSchema: {
                type: 'object',
                properties: {
                    message: { type: 'string' },
                    style: { type: 'string', enum: MOTION_STYLES },
                    preset: { type: 'string' },
                    seed: { type: 'string' },
                    out: { type: 'string' }
                },
                required: ['message']
            }
        },
        {
            name: 'solopass_test',
            description: 'Run the headless SOLOPASS unit test suite and return per-test pass/fail status.',
            inputSchema: { type: 'object', properties: {} }
        }
    ];

    const send = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);

    const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    rl.on('line', (line) => {
        const cleaned = line.replace(/^\uFEFF/, '').trim();
        if (!cleaned) return;
        let msg;
        try {
            msg = JSON.parse(cleaned);
        } catch {
            return;
        }
        const { id, method, params } = msg;
        if (method === 'initialize') {
            send({
                jsonrpc: '2.0',
                id,
                result: {
                    protocolVersion: '2024-11-05',
                    capabilities: { tools: {} },
                    serverInfo: { name: 'solopass', version: '1.1.0' }
                }
            });
            return;
        }
        if (method === 'notifications/initialized') return;
        if (method === 'tools/list') {
            send({ jsonrpc: '2.0', id, result: { tools } });
            return;
        }
        if (method === 'tools/call') {
            try {
                const name = params?.name;
                const args = params?.arguments || {};
                let text = '';
                if (name === 'solopass_describe') {
                    text = JSON.stringify({
                        defaults: DEFAULTS,
                        animatableKeys: ANIMATABLE_KEYS,
                        presets: Object.keys(PRESETS),
                        visualStyles: VISUAL_STYLES,
                        motionStyles: MOTION_STYLES
                    }, null, 2);
                } else if (name === 'solopass_presets') {
                    text = JSON.stringify({
                        presets: Object.keys(PRESETS),
                        visualStyles: VISUAL_STYLES,
                        motionStyles: MOTION_STYLES
                    }, null, 2);
                } else if (name === 'solopass_svg') {
                    const s = buildStateFromFlags({
                        preset: args.preset,
                        seed: args.seed,
                        message: args.message,
                        style: args.style,
                        'lower-third': Boolean(args.lowerThird),
                        'show-text': Boolean(args.showText),
                        brand: args.brand,
                        patch: args.patch
                    });
                    const svg = generateSVGString(s, { forExport: true, includeGuides: false });
                    if (args.out) {
                        writeFileSync(String(args.out), svg, 'utf8');
                        text = JSON.stringify({ ok: true, out: String(args.out), bytes: Buffer.byteLength(svg, 'utf8') });
                    } else {
                        text = svg;
                    }
                } else if (name === 'solopass_seed') {
                    if (args.decode) {
                        const res = decodeSeedDetailed(String(args.decode));
                        if (!res.ok) throw new Error(res.error);
                        text = JSON.stringify(res, null, 2);
                    } else {
                        const s = buildStateFromFlags({ preset: args.preset, patch: args.patch });
                        text = encodeStateToCode(s);
                    }
                } else if (name === 'solopass_cipher') {
                    if (!args.message) throw new Error('Missing "message"');
                    const s = buildStateFromFlags({ preset: args.preset, seed: args.seed, 'no-cipher': true });
                    const res = encodeMessageToState(String(args.message), s);
                    if (!res.ok) throw new Error(res.error);
                    text = JSON.stringify({
                        ok: true,
                        message: res.message,
                        seed: encodeStateToCode(s),
                        patch: res.patch
                    }, null, 2);
                } else if (name === 'solopass_timeline') {
                    const tl = generateTimelineResult({
                        message: args.message,
                        style: args.style,
                        preset: args.preset,
                        seed: args.seed
                    });
                    const json = JSON.stringify(tl, null, 2);
                    if (args.out) {
                        writeFileSync(String(args.out), json, 'utf8');
                        text = JSON.stringify({ ok: true, out: String(args.out), bytes: Buffer.byteLength(json, 'utf8') });
                    } else {
                        text = json;
                    }
                } else if (name === 'solopass_test') {
                    const results = runAllTests();
                    const failed = results.filter(r => !r.passed).length;
                    text = JSON.stringify({ ok: failed === 0, total: results.length, failed, results }, null, 2);
                } else {
                    throw new Error(`Unknown tool: ${name}`);
                }
                send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }] } });
            } catch (err) {
                send({
                    jsonrpc: '2.0',
                    id,
                    result: { isError: true, content: [{ type: 'text', text: String(err?.message || err) }] }
                });
            }
            return;
        }
        if (id !== undefined) {
            send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
        }
    });
}

async function main() {
    const { cmd, flags } = parseArgs(process.argv.slice(2));

    if (cmd === 'serve') {
        const port = Number(flags.port ?? 8765);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
            throw new Error(`Invalid --port "${flags.port}". Must be an integer between 1 and 65535.`);
        }
        const host = String(flags.host || '127.0.0.1');
        const autoClose = !flags['no-auto-close'];
        const idleGraceMs = Number(flags['grace-ms'] ?? 5000);
        const { server } = createBridgeServer(port, host, { autoClose, idleGraceMs });
        server.listen(port, host, () => {
            console.log(`SOLOPASS live server + AI bridge running at http://${host}:${port}/`);
            console.log(`POST http://${host}:${port}/__solopass/command { "method": "applyPreset", "args": ["plasma"] }`);
            if (autoClose) {
                console.log(`Auto-close enabled: stops ${Math.round(idleGraceMs / 1000)}s after the last browser tab closes (pass --no-auto-close to keep running).`);
            }
        });
        return;
    }

    if (cmd === 'mcp') {
        startMcpServer();
        return;
    }

    if (cmd === 'describe') {
        emitOutput(JSON.stringify({
            name: 'SOLOPASS Vector Studio',
            defaults: DEFAULTS,
            animatableKeys: ANIMATABLE_KEYS,
            presets: Object.keys(PRESETS),
            visualStyles: VISUAL_STYLES,
            motionStyles: MOTION_STYLES,
            commands: ['serve', 'describe', 'presets', 'svg', 'seed', 'cipher', 'timeline', 'gif', 'pack', 'mcp', 'test']
        }, null, 2), flags.out);
        return;
    }

    if (cmd === 'presets') {
        emitOutput(JSON.stringify({
            presets: Object.keys(PRESETS),
            visualStyles: VISUAL_STYLES,
            motionStyles: MOTION_STYLES
        }, null, 2), flags.out);
        return;
    }

    if (cmd === 'svg') {
        const s = buildStateFromFlags(flags);
        const svg = generateSVGString(s, {
            forExport: !flags.guides,
            includeGuides: Boolean(flags.guides)
        });
        emitOutput(svg, flags.out);
        return;
    }

    if (cmd === 'seed') {
        if (flags.decode) {
            const res = decodeSeedDetailed(String(flags.decode));
            if (!res.ok) throw new Error(res.error);
            emitOutput(JSON.stringify(res, null, 2), flags.out);
            return;
        }
        const s = buildStateFromFlags(flags);
        const code = encodeStateToCode(s);
        emitOutput(flags.json ? JSON.stringify({ ok: true, seed: code }, null, 2) : code, flags.out);
        return;
    }

    if (cmd === 'cipher') {
        if (!flags.message) throw new Error('Missing --message "<phrase>"');
        const s = buildStateFromFlags({ ...flags, 'no-cipher': true });
        const res = encodeMessageToState(String(flags.message), s);
        if (!res.ok) throw new Error(res.error);
        const code = encodeStateToCode(s);
        if (flags.out && String(flags.out).endsWith('.svg')) {
            emitOutput(generateSVGString(s, { forExport: true, includeGuides: false }), flags.out);
        } else {
            emitOutput(JSON.stringify({ ok: true, message: res.message, seed: code, patch: res.patch }, null, 2), flags.out);
        }
        return;
    }

    if (cmd === 'timeline') {
        const payload = generateTimelineResult(flags);
        emitOutput(JSON.stringify(payload, null, 2), flags.out);
        return;
    }

    if (cmd === 'gif') {
        const s = buildStateFromFlags(flags);
        const dims = getSvgDimensions(s);
        const fps = Math.max(4, Math.min(30, Number(flags.fps || 12)));
        const frameCount = Math.max(4, Math.min(48, Number(flags.frames || 16)));
        const timeline = flags.message
            ? generateTimelineResult(flags)
            : { keyframes: [{ state: s }, { state: { ...s, gradAngle: (s.gradAngle || 0) + 180, coreAura: 70 } }], durationSec: 2 };
        const svgs = buildGifSvgFrames(s, timeline, frameCount);
        const bgHex = s.bgColor && s.bgColor !== 'transparent' ? s.bgColor : '#0d0d16';
        const frames = await renderSvgFramesWithPlaywright(svgs, dims.width, dims.height, bgHex);
        const gifBytes = encodeGif89a(frames, dims.width, dims.height, Math.round(100 / fps));
        const outPath = String(flags.out || 'solopass.gif');
        writeFileSync(outPath, gifBytes);
        console.log(JSON.stringify({ ok: true, out: outPath, bytes: gifBytes.byteLength, frames: frameCount, width: dims.width, height: dims.height }));
        return;
    }

    if (cmd === 'pack') {
        const s = buildStateFromFlags(flags);
        const dims = getSvgDimensions(s);
        const enc = new TextEncoder();
        const svgStr = generateSVGString(s, { forExport: true, includeGuides: false });
        const iconSvg = generateSVGString({ ...s, showText: false }, { forExport: true, includeGuides: false });
        const seedCode = encodeStateToCode(s);
        const pngBytes = await renderPngWithPlaywright(svgStr, 1800, Math.round((1800 * dims.height) / dims.width), 'transparent');
        const iconBytes = await renderPngWithPlaywright(iconSvg, 512, 512, s.bgColor !== 'transparent' ? s.bgColor : '#0d0d16');
        const timeline = flags.message
            ? generateTimelineResult(flags)
            : { keyframes: [{ state: s }, { state: { ...s, gradAngle: (s.gradAngle || 0) + 180, coreAura: 70 } }], durationSec: 2 };
        const gifSvgs = buildGifSvgFrames(s, timeline, 12);
        const gifFrames = await renderSvgFramesWithPlaywright(gifSvgs, dims.width, dims.height, s.bgColor !== 'transparent' ? s.bgColor : '#0d0d16');
        const gifBytes = encodeGif89a(gifFrames, dims.width, dims.height, 8);
        const zipBlob = buildZipBlob([
            { name: 'logo.svg', data: enc.encode(svgStr) },
            { name: 'logo-1800.png', data: pngBytes },
            { name: 'icon-512.png', data: iconBytes },
            { name: 'loop.gif', data: gifBytes },
            { name: 'timeline.spmotion', data: enc.encode(JSON.stringify(timeline, null, 2)) },
            { name: 'seed.txt', data: enc.encode(`${seedCode}\n`) }
        ]);
        const zipBytes = new Uint8Array(await zipBlob.arrayBuffer());
        const outPath = String(flags.out || 'solopass-brand-pack.zip');
        writeFileSync(outPath, zipBytes);
        console.log(JSON.stringify({ ok: true, out: outPath, bytes: zipBytes.byteLength, files: 6 }));
        return;
    }

    if (cmd === 'batch') {
        const count = Math.max(1, Math.min(60, parseInt(flags.count || '12', 10) || 12));
        const archetype = String(flags.archetype || 'all');
        const palette = flags.palette ? String(flags.palette) : null;
        const seedStr = String(flags.seed || 'solopass-batch');
        const brandText = String(flags.brand || 'SOLOPASS');
        const animate = Boolean(flags.animate);
        const outDir = resolve(String(flags.out || join('out', 'batch')));
        mkdirSync(outDir, { recursive: true });

        let likeBase = null;
        if (flags.like) {
            const decoded = decodeSeedDetailed(String(flags.like), null);
            if (!decoded.ok) {
                throw new Error(`Invalid --like seed: ${decoded.error}`);
            }
            likeBase = { ...DEFAULTS, ...decoded.state, ringGapDeg: 0, ringRotate: 0 };
        }

        const rng = createSeededRng(seedStr);
        const poolSize = Math.max(count * 4, 24);
        const pool = [];
        for (let i = 0; i < poolSize; i++) {
            const cand = likeBase
                ? mutateState(likeBase, rng, { brandText: flags.brand ? brandText : null })
                : generateCandidate(rng, { archetype, palette, brandText });
            pool.push(cand);
        }

        const winners = selectDiverseTop(pool, count, {
            minDistance: likeBase ? 0.25 : 0.48,
            bgHex: '#0a0a14'
        });

        const escHtml = (str) => String(str)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

        const manifest = [];
        const cards = [];
        winners.forEach((item, idx) => {
            const slug = `${String(idx + 1).padStart(2, '0')}-${item.archetype}-${item.state.coreShape}`;
            const staticSvg = generateSVGString(item.state, { forExport: true, includeGuides: false });
            const svgFile = `${slug}.svg`;
            writeFileSync(join(outDir, svgFile), staticSvg, 'utf8');

            let animFile = null;
            let stageSvg = staticSvg;
            if (animate) {
                const animSvg = generateCssAnimatedSvg(item.state, { durationSec: item.motion.durationSec });
                animFile = `${slug}-anim.svg`;
                writeFileSync(join(outDir, animFile), animSvg, 'utf8');
                stageSvg = animSvg;
            }

            const seedCode = encodeStateToCode(item.state);
            manifest.push({
                index: idx + 1,
                slug,
                archetype: item.archetype,
                archetypeLabel: item.archetypeLabel,
                palette: item.palette.name,
                score: item.quality.score,
                motion: item.motion.id,
                seed: seedCode,
                svg: svgFile,
                animatedSvg: animFile
            });

            const likeCmd = `bun cli.js batch --like ${seedCode} --count 12${animate ? ' --animate' : ''} --out ./out/mutate-${idx + 1}`;
            const motionClass = animate ? item.motion.motionClass : '';
            cards.push(`
    <article class="card" data-seed="${escHtml(seedCode)}">
      <div class="stage ${motionClass}">${stageSvg}</div>
      <div class="meta">
        <div class="row">
          <h2>#${idx + 1} ${escHtml(item.archetypeLabel)}</h2>
          <span class="score">${item.quality.score}</span>
        </div>
        <p>${escHtml(item.state.coreShape)} · ${escHtml(item.state.wingTipStyle)} tips · ${item.state.orbitals} orbitals · ${escHtml(item.palette.name)}</p>
        <div class="actions">
          <button type="button" class="btn-fav" data-seed="${escHtml(seedCode)}">☆ Star</button>
          <button type="button" class="btn-copy" data-copy="${escHtml(seedCode)}">Copy Seed</button>
          <button type="button" class="btn-copy" data-copy="${escHtml(likeCmd)}">More Like This</button>
          <a href="${svgFile}" download>SVG</a>
          ${animFile ? `<a href="${animFile}" download>Anim</a>` : ''}
        </div>
        <code class="seed">${escHtml(seedCode)}</code>
      </div>
    </article>`);
        });

        writeFileSync(join(outDir, 'manifest.json'), JSON.stringify({
            seed: seedStr,
            archetype,
            like: flags.like || null,
            poolSize,
            count: winners.length,
            animate,
            items: manifest
        }, null, 2), 'utf8');

        const galleryHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>SOLOPASS Batch Gallery — ${escHtml(seedStr)}</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 30px; font-family: Inter, system-ui, sans-serif; background: radial-gradient(circle at top, #15172e 0%, #080810 65%); color: #e5e7eb; min-height: 100vh; }
  header { max-width: 1280px; margin: 0 auto 22px; display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: 14px; }
  h1 { margin: 0 0 4px; font-size: 24px; }
  .sub { margin: 0; color: #9ca3af; font-size: 13px; }
  .toolbar { display: flex; gap: 8px; flex-wrap: wrap; }
  .toolbar button, .actions button, .actions a {
    background: rgba(99,102,241,0.16); color: #e0e7ff; border: 1px solid rgba(129,140,248,0.35);
    border-radius: 6px; padding: 5px 10px; font-size: 11px; cursor: pointer; text-decoration: none;
  }
  .toolbar button:hover, .actions button:hover, .actions a:hover { background: rgba(99,102,241,0.3); }
  .card.starred { border-color: rgba(250,204,21,0.65); box-shadow: 0 0 18px rgba(250,204,21,0.15); }
  .btn-fav.active { background: rgba(250,204,21,0.25); border-color: rgba(250,204,21,0.6); color: #fef08a; }
  .grid { max-width: 1280px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 18px; }
  .card { background: rgba(14,15,28,0.88); border: 1px solid rgba(255,255,255,0.09); border-radius: 14px; overflow: hidden; display: flex; flex-direction: column; }
  .card.hidden { display: none; }
  .stage { background: #0a0a14; padding: 26px 16px; display: flex; align-items: center; justify-content: center; min-height: 175px; }
  .stage svg { width: 100%; height: auto; max-height: 165px; transform-origin: center; }
  .m-breathe svg { animation: breathe 3.2s ease-in-out infinite; }
  .m-float svg { animation: float 3.6s ease-in-out infinite; }
  .m-surge svg { animation: surge 2.3s ease-in-out infinite; }
  body.paused .stage svg, body.paused .stage svg * { animation-play-state: paused !important; }
  @keyframes breathe { 0%,100%{transform:scale(.985);filter:brightness(.95)} 50%{transform:scale(1.035);filter:brightness(1.16)} }
  @keyframes float { 0%,100%{transform:translateY(3px) scale(.99)} 50%{transform:translateY(-4px) scale(1.02)} }
  @keyframes surge { 0%,100%{transform:scale(.97);filter:brightness(.92)} 45%{transform:scale(1.04);filter:brightness(1.22)} }
  .meta { padding: 12px 14px 14px; border-top: 1px solid rgba(255,255,255,0.06); }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  h2 { margin: 0; font-size: 14px; color: #fff; }
  .score { font-size: 11px; font-weight: 700; color: #6ee7b7; background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.3); padding: 2px 7px; border-radius: 999px; }
  .meta p { margin: 4px 0 10px; font-size: 11px; color: #94a3b8; }
  .actions { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; }
  .seed { display: block; font-size: 9px; color: #a5b4fc; background: rgba(0,0,0,0.45); padding: 5px 7px; border-radius: 5px; word-break: break-all; }
</style>
</head>
<body>
  <header>
    <div>
      <h1>SOLOPASS Batch Gallery</h1>
      <p class="sub">${winners.length} closed-ring winners filtered from ${poolSize} candidates · seed <code>${escHtml(seedStr)}</code></p>
    </div>
    <div class="toolbar">
      ${animate ? '<button id="pauseBtn" type="button">Pause Animations</button>' : ''}
      <button id="filterStarBtn" type="button">Starred Only (0)</button>
      <button id="copyStarsBtn" type="button">Copy Starred Seeds</button>
    </div>
  </header>
  <main class="grid">${cards.join('\n')}</main>
  <script>
    const key = ${JSON.stringify(`solopass_favs_${seedStr}`).replace(/</g, '\\u003c')};
    const favs = new Set(JSON.parse(localStorage.getItem(key) || '[]'));
    let starredOnly = false;
    const filterBtn = document.getElementById('filterStarBtn');
    const syncFavs = () => {
      localStorage.setItem(key, JSON.stringify([...favs]));
      filterBtn.textContent = (starredOnly ? 'Show All' : 'Starred Only') + ' (' + favs.size + ')';
      document.querySelectorAll('.card').forEach(c => {
        const s = c.dataset.seed;
        const isFav = favs.has(s);
        c.classList.toggle('starred', isFav);
        c.classList.toggle('hidden', starredOnly && !isFav);
        const b = c.querySelector('.btn-fav');
        b.classList.toggle('active', isFav);
        b.textContent = isFav ? '★ Starred' : '☆ Star';
      });
    };
    document.querySelectorAll('.btn-fav').forEach(b => b.addEventListener('click', () => {
      const s = b.dataset.seed;
      if (favs.has(s)) favs.delete(s); else favs.add(s);
      syncFavs();
    }));
    document.querySelectorAll('.btn-copy').forEach(b => b.addEventListener('click', async () => {
      await navigator.clipboard.writeText(b.dataset.copy);
      const orig = b.textContent;
      b.textContent = 'Copied!';
      setTimeout(() => b.textContent = orig, 1100);
    }));
    filterBtn.addEventListener('click', () => { starredOnly = !starredOnly; syncFavs(); });
    document.getElementById('copyStarsBtn').addEventListener('click', async () => {
      await navigator.clipboard.writeText([...favs].join('\\n'));
    });
    const pauseBtn = document.getElementById('pauseBtn');
    if (pauseBtn) pauseBtn.addEventListener('click', () => {
      const p = document.body.classList.toggle('paused');
      pauseBtn.textContent = p ? 'Resume Animations' : 'Pause Animations';
    });
    syncFavs();
  </script>
</body>
</html>`;
        writeFileSync(join(outDir, 'gallery.html'), galleryHtml, 'utf8');

        console.log(JSON.stringify({
            ok: true,
            out: outDir,
            gallery: join(outDir, 'gallery.html'),
            manifest: join(outDir, 'manifest.json'),
            poolSize,
            count: winners.length,
            archetypes: ARCHETYPE_IDS
        }));
        return;
    }

    if (cmd === 'test') {
        const results = runAllTests();
        let failed = 0;
        for (const r of results) {
            console.log(`${r.passed ? 'PASS' : 'FAIL'}: ${r.name}${r.error ? ` -> ${r.error}` : ''}`);
            if (!r.passed) failed++;
        }
        console.log(`Total: ${results.length}, Failed: ${failed}`);
        process.exit(failed ? 1 : 0);
    }

    console.log(`SOLOPASS Headless CLI, Live Bridge & MCP Server

Usage:
  bun cli.js serve [--port 8765] [--host 127.0.0.1]
  bun cli.js describe [--out schema.json]
  bun cli.js presets
  bun cli.js svg [--preset <name>] [--seed <SP2-...>] [--message "<text>"] [--style <style>] [--lower-third] [--show-text] [--brand "<text>"] [--patch '<json>'] [--out file.svg]
  bun cli.js seed --encode [--preset <name>] [--patch '<json>'] | --decode <SP2-...>
  bun cli.js cipher --message "<text>" [--out file.svg|file.json]
  bun cli.js timeline --message "<text>" [--style cyberMorph|plasmaPulse|holoScan|glitchCipher|beacon | --beacon] [--out loop.spmotion]
  bun cli.js gif [--preset <name>] [--message "<text>"] [--fps 12] [--frames 16] [--out solopass.gif]
  bun cli.js pack [--preset <name>] [--message "<text>"] [--out solopass-brand-pack.zip]
  bun cli.js batch [--count 12] [--archetype all|monolith|aegis|celestial|valkyrie|nova|sentinel] [--palette <id|mood>] [--seed <str>] [--like <SP2-...>] [--animate] [--out ./out/batch]
  bun cli.js mcp
  bun cli.js test`);
}

main().catch((err) => {
    console.error(`[SOLOPASS CLI] ${err?.message || err}`);
    process.exit(1);
});
