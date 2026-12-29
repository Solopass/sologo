import { DEFAULTS, PRESETS } from '../core/state.js';
import { encodeStateToCode, decodeSeedDetailed, decodeCodeToState, sanitizeStatePatch } from '../core/seed.js';
import { encodeMessageToState } from '../core/cipher.js';
import { lockedGroups, lockedSliders, applyLocksToState } from '../core/locks.js';
import { generateSVGString, getSvgDimensions } from '../core/geometry.js';
import { applyEasingCurve } from '../animation/timeline.js';
import { buildStealthMessageTimeline, buildBeaconMessageTimeline } from '../core/message-motion.js';
import { buildZipBlob, encodeGif89a, encodeApng, generateCssAnimatedSvg, generateWebComponentCode, generateReactComponentCode } from '../export/exporters.js';
import { createSeededRng, generateCandidate, mutateState } from '../core/grammar.js';
import { scoreCandidate, candidateDistance, selectDiverseTop } from '../core/scorer.js';

function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'Assertion failed');
}

function assertEqual(actual, expected, msg) {
    if (actual !== expected) {
        throw new Error(`${msg || 'Mismatch'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
}

export function runAllTests() {
    const results = [];
    const test = (name, fn) => {
        try {
            fn();
            results.push({ name, passed: true });
        } catch (err) {
            results.push({ name, passed: false, error: err?.message || String(err) });
        }
    };

    test('Seed encode -> decode round-trip preserves state fields', () => {
        const custom = {
            ...DEFAULTS,
            circleRadius: 68,
            ringStrokeWidth: 9.5,
            wingStrokeWidth: 8.5,
            topWingLen: 152,
            botWingLen: 112,
            strokeColor: '#38bdf8',
            secondaryColor: '#f43f5e',
            useGradient: true,
            gradAngle: 135,
            tripleWing: true,
            innerRingRadius: 24,
            textOffsetY: 72,
            encodedMessage: 'SOLOPASS TEST',
            brandText: 'SOLOPASS',
            showText: true,
            letterSpacing: 6,
            visualStyle: 'holographic',
            energyFlow: 75
        };

        const seed = encodeStateToCode(custom);
        assert(seed.startsWith('SP2-'), `Expected SP2- prefix, got ${seed}`);

        const decoded = decodeSeedDetailed(seed);
        assert(decoded.ok, `Expected ok: true, got error: ${decoded.error}`);

        const keysToVerify = [
            'circleRadius',
            'ringStrokeWidth',
            'wingStrokeWidth',
            'topWingLen',
            'botWingLen',
            'strokeColor',
            'secondaryColor',
            'useGradient',
            'gradAngle',
            'tripleWing',
            'innerRingRadius',
            'textOffsetY',
            'encodedMessage',
            'brandText',
            'showText',
            'letterSpacing',
            'visualStyle',
            'energyFlow'
        ];
        for (const k of keysToVerify) {
            assertEqual(decoded.state[k], custom[k], `Field ${k}`);
        }
    });

    test('Invalid seeds fail gracefully without mutating targetState', () => {
        const snapshot = { ...DEFAULTS, circleRadius: 71, strokeColor: '#a855f7' };
        const target = { ...snapshot };

        const invalidInputs = [
            '',
            '   ',
            'SP0-invalid',
            'SP2-!!!not-base64!!!',
            'SP2-' + btoa('short.payload'),
            'SP2-' + btoa('44.7.7.24.115.85.24.4.0.0.0.10.50.0.1.NOTHEX.0..1.U09MT1BBU1M=.16.4.0.0.0.0.0')
        ];

        for (const bad of invalidInputs) {
            const res = decodeSeedDetailed(bad, target);
            assert(!res.ok, `Expected failure for input: ${bad}`);
            assert(typeof res.error === 'string' && res.error.length > 0, 'Expected descriptive error');
            assertEqual(decodeCodeToState(bad, target), false, 'decodeCodeToState should return false');
            assertEqual(target.circleRadius, snapshot.circleRadius, 'targetState.circleRadius mutated');
            assertEqual(target.strokeColor, snapshot.strokeColor, 'targetState.strokeColor mutated');
        }
    });

    test('Cipher encode is deterministic for identical messages', () => {
        const s1 = { ...DEFAULTS };
        const s2 = { ...DEFAULTS };

        const r1 = encodeMessageToState('Zero Trust Mesh', s1);
        const r2 = encodeMessageToState('Zero Trust Mesh', s2);

        assert(r1.ok && r2.ok, 'Expected cipher encode to succeed');
        assertEqual(s1.topWingLen, s2.topWingLen, 'topWingLen deterministic');
        assertEqual(s1.circleRadius, s2.circleRadius, 'circleRadius deterministic');
        assertEqual(s1.wingAngle, s2.wingAngle, 'wingAngle deterministic');
        assertEqual(s1.ringStrokeWidth, s2.ringStrokeWidth, 'ringStrokeWidth deterministic');
        assertEqual(s1.encodedMessage, 'Zero Trust Mesh', 'trimmed message preserved');

        const emptyRes = encodeMessageToState('   ', { ...DEFAULTS });
        assert(!emptyRes.ok, 'Empty message should fail gracefully');
    });

    test('Lock groups and per-slider locks protect anchor values', () => {
        const prevWings = lockedGroups.wings;
        const prevRadius = lockedSliders.circleRadius;
        try {
            lockedGroups.wings = true;
            lockedSliders.circleRadius = true;

            const anchor = { ...DEFAULTS, topWingLen: 144, circleRadius: 59, ringRotate: 0 };
            const candidate = { ...DEFAULTS, topWingLen: 90, circleRadius: 35, ringRotate: 75 };

            const result = applyLocksToState(candidate, anchor);

            assertEqual(result.topWingLen, 144, 'Locked group key restored');
            assertEqual(result.circleRadius, 59, 'Locked slider key restored');
            assertEqual(result.ringRotate, 75, 'Unlocked key updated');
        } finally {
            lockedGroups.wings = prevWings;
            if (prevRadius === undefined) {
                delete lockedSliders.circleRadius;
            } else {
                lockedSliders.circleRadius = prevRadius;
            }
        }
    });

    test('SVG generator outputs valid non-empty SVG with expected attributes', () => {
        const svg = generateSVGString({ ...DEFAULTS, useGradient: true, innerRingRadius: 20 });
        assert(svg.startsWith('<svg '), 'Starts with <svg');
        assert(svg.includes('</svg>'), 'Ends with </svg>');
        assert(svg.includes('linearGradient'), 'Includes linearGradient when useGradient is true');

        const glitchSvg = generateSVGString({ ...DEFAULTS, visualStyle: 'glitch', energyFlow: 60 });
        assert(glitchSvg.includes('#22d3ee') && glitchSvg.includes('#f43f5e'), 'Glitch renders chromatic split layers');
        assert(glitchSvg.includes('stroke-dasharray="18 32"'), 'Energy flow renders highlight dasharray');

        const minimalSvg = generateSVGString({ ...DEFAULTS, visualStyle: 'minimal' });
        assert(!minimalSvg.includes('filter="url(#neonGlow)"'), 'Minimal omits heavy glow filter');
    });

    test('Expanded easing curves return exact endpoints and finite midpoints', () => {
        const curves = ['linear', 'easeInOutCubic', 'easeInOutQuint', 'spring', 'easeOutElastic', 'easeOutBounce', 'easeOutBack', 'easeInOutBack', 'easeInOutExpo'];
        for (const c of curves) {
            assert(Math.abs(applyEasingCurve(0, c)) < 1e-6, `${c} at 0`);
            assert(Math.abs(applyEasingCurve(1, c) - 1) < 1e-6, `${c} at 1`);
            assert(Number.isFinite(applyEasingCurve(0.5, c)), `${c} finite at 0.5`);
        }
    });

    test('Message-to-Motion generates deterministic closed loops and respects locks', () => {
        const prevColors = lockedGroups.colors;
        try {
            lockedGroups.colors = true;
            const base = { ...DEFAULTS, strokeColor: '#10b981', secondaryColor: '#3b82f6' };
            const r1 = buildStealthMessageTimeline('SUB TO SOLOPASS', base, { style: 'plasmaPulse', anchorState: base });
            const r2 = buildStealthMessageTimeline('SUB TO SOLOPASS', base, { style: 'plasmaPulse', anchorState: base });

            assert(r1.ok && r2.ok, 'Expected stealth timeline generation to succeed');
            assert(r1.frameCount >= 4, 'Expected multiple keyframes');
            assertEqual(r1.timeline.keyframes[0].label, 'Origin', 'Starts at Origin');
            assertEqual(r1.timeline.keyframes[r1.frameCount - 1].label, 'Settle', 'Ends at Settle');
            assertEqual(r1.timeline.keyframes[1].state.topWingLen, r2.timeline.keyframes[1].state.topWingLen, 'Deterministic wing length');
            assertEqual(r1.timeline.keyframes[1].state.strokeColor, '#10b981', 'Locked strokeColor preserved');

            const empty = buildStealthMessageTimeline('   ', base);
            assert(!empty.ok, 'Empty message rejected gracefully');

            const mockProto = {
                encodePayloadToFrames: (msg) => Array.from(msg).map((ch, idx) => ({
                    seq: idx,
                    b0: ch.charCodeAt(0),
                    state: { ringGapDeg: 36 + idx * 8, topWingLen: 120 }
                }))
            };
            const beacon = buildBeaconMessageTimeline('HI', base, { protocol: mockProto });
            assert(beacon.ok, 'Beacon timeline succeeds');
            assertEqual(beacon.frameCount, 2, 'Beacon frame count matches message length');
            assertEqual(beacon.timeline.easing, 'step', 'Beacon timeline uses step hold easing');
            assertEqual(applyEasingCurve(0.5, 'step'), 0, 'Step easing holds before end');
            assertEqual(applyEasingCurve(1, 'step'), 1, 'Step easing snaps at 1');

            const ctaSvg = generateSVGString({ ...DEFAULTS, showLowerThird: true, encodedMessage: 'SUBSCRIBE' });
            assert(ctaSvg.includes('viewBox="0 0 600 290"'), 'CTA pill expands viewBox height to 290');
            assert(ctaSvg.includes('SUBSCRIBE'), 'CTA pill renders encoded message');

            const zip = buildZipBlob([{ name: 'frame_000.png', data: new Uint8Array([1, 2, 3, 4]) }]);
            assert(zip.size > 40 && zip.type === 'application/zip', 'buildZipBlob creates valid ZIP blob');
        } finally {
            lockedGroups.colors = prevColors;
        }
    });

    test('All named presets render valid SVG and lower-third expands height without showText', () => {
        for (const [name, preset] of Object.entries(PRESETS)) {
            const svg = generateSVGString({ ...DEFAULTS, ...preset });
            assert(svg.startsWith('<svg ') && svg.includes('</svg>'), `Preset ${name} outputs valid SVG`);
        }
        const ltSvg = generateSVGString({ ...DEFAULTS, showText: false, showLowerThird: true, encodedMessage: 'LIVE' });
        assert(ltSvg.includes('viewBox="0 0 600 290"'), 'showLowerThird expands viewBox even when showText is false');
        assert(ltSvg.includes('LIVE'), 'showLowerThird renders encodedMessage');
    });

    test('getSvgDimensions returns compact and expanded dimensions accurately', () => {
        const compact = getSvgDimensions({ showText: false, showLowerThird: false });
        assertEqual(compact.width, 600, 'compact width');
        assertEqual(compact.height, 220, 'compact height');
        assertEqual(compact.cx, 300, 'compact cx');
        assertEqual(compact.cy, 110, 'compact cy');

        const withText = getSvgDimensions({ showText: true, showLowerThird: false });
        assertEqual(withText.height, 290, 'showText height');
        assertEqual(withText.cy, 105, 'showText cy');

        const withLt = getSvgDimensions({ showText: false, showLowerThird: true });
        assertEqual(withLt.height, 290, 'showLowerThird height');
        assertEqual(withLt.cy, 105, 'showLowerThird cy');
    });

    test('sanitizeStatePatch clamps numbers, validates colors, and rejects invalid types', () => {
        const cleaned = sanitizeStatePatch({
            glowBlur: 999,
            circleRadius: 5,
            strokeColor: '#38bdf8',
            secondaryColor: 'not-a-color',
            bgColor: 'transparent',
            visualStyle: 'plasma',
            lineCap: 'invalid',
            energyFlow: null,
            wingAngle: '',
            topWingLen: true,
            brandText: 'SOLOPASS'
        });
        assertEqual(cleaned.glowBlur, 50, 'glowBlur clamped to max 50');
        assertEqual(cleaned.circleRadius, 10, 'circleRadius clamped to min 10');
        assertEqual(cleaned.strokeColor, '#38bdf8', 'valid hex preserved');
        assert(!('secondaryColor' in cleaned), 'invalid hex dropped');
        assertEqual(cleaned.bgColor, 'transparent', 'transparent bgColor allowed');
        assertEqual(cleaned.visualStyle, 'plasma', 'valid visualStyle preserved');
        assert(!('lineCap' in cleaned), 'invalid lineCap dropped');
        assert(!('energyFlow' in cleaned), 'null numeric rejected');
        assert(!('wingAngle' in cleaned), 'empty string numeric rejected');
        assert(!('topWingLen' in cleaned), 'boolean numeric rejected');
        assertEqual(cleaned.brandText, 'SOLOPASS', 'string field preserved');

        const arrRejected = sanitizeStatePatch([1, 2, 3]);
        assertEqual(Object.keys(arrRejected).length, 0, 'array patch rejected to empty object');
    });

    test('encodeGif89a outputs valid GIF89a header, palette, and trailer bytes', () => {
        const w = 2, h = 2;
        const rgba = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < w * h; i++) {
            rgba[i * 4] = 56;
            rgba[i * 4 + 1] = 189;
            rgba[i * 4 + 2] = 248;
            rgba[i * 4 + 3] = 255;
        }
        const gif = encodeGif89a([rgba], w, h, 10);
        assert(gif instanceof Uint8Array && gif.length > 20, 'GIF bytes non-empty');
        const header = String.fromCharCode(...gif.subarray(0, 6));
        assertEqual(header, 'GIF89a', 'GIF89a magic header');
        assertEqual(gif[13], 56, 'GIF palette R matches input');
        assertEqual(gif[14], 189, 'GIF palette G matches input');
        assertEqual(gif[15], 248, 'GIF palette B matches input');
        assertEqual(gif[gif.length - 1], 0x3b, 'GIF trailer byte 0x3b');

        const gifWrapped = encodeGif89a([{ rgba }], w, h, 10);
        assertEqual(gifWrapped[13], 56, 'GIF wrapped { rgba } palette R matches input');
        assertEqual(gifWrapped[gifWrapped.length - 1], 0x3b, 'GIF wrapped trailer byte 0x3b');
    });

    test('New geometry features (coreShape, orbitals, coreAura, wingTipStyle, handles) render and round-trip via seed', () => {
        const custom = {
            ...DEFAULTS,
            coreShape: 'hexagon',
            orbitals: 6,
            coreAura: 60,
            wingTipStyle: 'taper'
        };
        const seed = encodeStateToCode(custom);
        const decoded = decodeSeedDetailed(seed);
        assert(decoded.ok, 'Seed decode ok');
        assertEqual(decoded.state.coreShape, 'hexagon', 'coreShape round-trip');
        assertEqual(decoded.state.orbitals, 6, 'orbitals round-trip');
        assertEqual(decoded.state.coreAura, 60, 'coreAura round-trip');
        assertEqual(decoded.state.wingTipStyle, 'taper', 'wingTipStyle round-trip');

        const svg = generateSVGString(custom, { includeGuides: true });
        assert(svg.includes('<polygon points='), 'Hexagon uses polygon');
        assert(svg.includes('coreAuraGrad'), 'Core aura gradient rendered');
        assert(svg.includes('Orbital Energy Nodes'), 'Orbitals rendered');
        assert(svg.includes('data-handle="wingCurve"'), 'wingCurve handle rendered');
        assert(svg.includes('data-handle="wingAngle"'), 'wingAngle handle rendered');
        assert(svg.includes('data-handle="ringRotate"'), 'ringRotate handle rendered');

        for (const shape of ['circle', 'hexagon', 'octagon', 'diamond']) {
            for (const tip of ['none', 'taper', 'chevron', 'dots']) {
                const out = generateSVGString({ ...DEFAULTS, coreShape: shape, wingTipStyle: tip });
                assert(out.startsWith('<svg ') && out.includes('</svg>'), `${shape}/${tip} valid SVG`);
            }
        }
        assertEqual(PRESETS.reference.coreShape, 'circle', 'reference preset resets coreShape');
        assertEqual(PRESETS.reference.orbitals, 0, 'reference preset resets orbitals');
        assertEqual(PRESETS.reference.coreAura, 0, 'reference preset resets coreAura');
        assertEqual(PRESETS.reference.wingTipStyle, 'none', 'reference preset resets wingTipStyle');
    });

    test('encodeApng, generateCssAnimatedSvg, and component exporters produce valid outputs', () => {
        // Minimal valid 1x1 PNG chunk builder for testing encodeApng
        const makeTestPng = () => {
            const sig = [137, 80, 78, 71, 13, 10, 26, 10];
            const chunk = (type, data) => {
                const out = [];
                const len = data.length;
                out.push((len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255);
                for (let i = 0; i < 4; i++) out.push(type.charCodeAt(i));
                out.push(...data, 0, 0, 0, 0);
                return out;
            };
            const ihdr = [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0];
            const idat = [120, 156, 99, 96, 0, 0, 0, 2, 0, 1];
            return new Uint8Array([...sig, ...chunk('IHDR', ihdr), ...chunk('IDAT', idat), ...chunk('IEND', [])]);
        };
        const apng = encodeApng([makeTestPng(), makeTestPng()], 12, 0);
        assertEqual(apng[0], 137, 'PNG signature byte 0');
        const apngStr = String.fromCharCode(...apng);
        assert(apngStr.includes('acTL'), 'APNG contains acTL');
        assert(apngStr.includes('fcTL'), 'APNG contains fcTL');
        assert(apngStr.includes('IDAT'), 'APNG contains IDAT');
        assert(apngStr.includes('fdAT'), 'APNG contains fdAT');
        assert(apngStr.includes('IEND'), 'APNG contains IEND');

        const cssSvg = generateCssAnimatedSvg({ ...DEFAULTS, glowBlur: 10 }, { durationSec: 2.5 });
        assert(cssSvg.includes('@keyframes sp-glow'), 'CSS SVG contains keyframes');
        assert(cssSvg.includes('class="sp-anim-root"'), 'CSS SVG applies sp-anim-root class');
        assert(!cssSvg.includes('<script'), 'CSS SVG contains no script tag');

        const cssSvgHex = generateCssAnimatedSvg({ ...DEFAULTS, coreShape: 'hexagon', ringGapDeg: 0, orbitals: 6, glowBlur: 0 }, { durationSec: 2.5 });
        assert(cssSvgHex.includes('class="sp-anim-root"'), 'CSS SVG applies sp-anim-root when glowBlur is 0');
        assert(cssSvgHex.includes('<polygon class="sp-anim-spin"'), 'CSS SVG spins closed non-circle core shapes');
        assert(cssSvgHex.includes('class="sp-orbitals sp-anim-orbit"'), 'CSS SVG counter-rotates orbital nodes');

        const wc = generateWebComponentCode(DEFAULTS);
        assert(wc.includes('customElements.define'), 'Web component registers element');

        const rc = generateReactComponentCode(DEFAULTS);
        assert(rc.includes('export function SolopassLogo'), 'React component exported');
    });

    test('All built-in presets use closed center rings (no open circles)', () => {
        for (const [name, preset] of Object.entries(PRESETS)) {
            assertEqual(preset.ringGapDeg || 0, 0, `${name} preset has ringGapDeg === 0`);
            assertEqual(preset.ringRotate || 0, 0, `${name} preset has ringRotate === 0`);
        }
    });

    test('Grammar generates deterministic closed-ring logos and safe mutations', () => {
        const rngA = createSeededRng('unit-seed-42');
        const rngB = createSeededRng('unit-seed-42');
        const a = generateCandidate(rngA, { archetype: 'all' });
        const b = generateCandidate(rngB, { archetype: 'all' });
        assertEqual(a.state.coreShape, b.state.coreShape, 'same seed yields same coreShape');
        assertEqual(a.state.topWingLen, b.state.topWingLen, 'same seed yields same topWingLen');
        assertEqual(a.state.ringGapDeg, 0, 'candidate ringGapDeg is 0');
        assertEqual(a.state.ringRotate, 0, 'candidate ringRotate is 0');

        const mut = mutateState({ ...a.state, ringGapDeg: 45, ringRotate: 30 }, createSeededRng('mut-1'));
        assertEqual(mut.state.ringGapDeg, 0, 'mutation forces closed ringGapDeg');
        assertEqual(mut.state.ringRotate, 0, 'mutation forces closed ringRotate');
    });

    test('Scorer rejects open rings and deduplicates similar silhouettes', () => {
        const openRes = scoreCandidate({ ...DEFAULTS, ringGapDeg: 35, strokeColor: '#38bdf8' });
        assertEqual(openRes.ok, false, 'open ring rejected');
        const closedRes = scoreCandidate({ ...DEFAULTS, ringGapDeg: 0, ringRotate: 0, strokeColor: '#38bdf8', secondaryColor: '#6366f1', useGradient: true });
        assert(closedRes.ok && closedRes.score >= 50, 'valid closed ring passes with good score');

        const rng = createSeededRng('diversity-check');
        const pool = Array.from({ length: 30 }, () => generateCandidate(rng, { archetype: 'all' }));
        const top = selectDiverseTop(pool, 6, { minDistance: 0.45 });
        assertEqual(top.length, 6, 'selectDiverseTop returns requested count');
        assert(candidateDistance(top[0].state, top[1].state) >= 0.45, 'top selections are visually distinct');
    });

    test('Message-to-Motion keeps center rings closed on every keyframe', () => {
        for (const style of ['cyberMorph', 'plasmaPulse', 'holoScan', 'glitchCipher']) {
            const res = buildStealthMessageTimeline('SOLOPASS', { ...DEFAULTS, ringGapDeg: 0, ringRotate: 0 }, { style });
            assert(res.ok && res.timeline.keyframes.length >= 2, `${style} builds valid timeline`);
            for (const kf of res.timeline.keyframes) {
                assertEqual(kf.state.ringGapDeg || 0, 0, `${style}/${kf.label} has closed ringGapDeg`);
                assertEqual(kf.state.ringRotate || 0, 0, `${style}/${kf.label} has ringRotate === 0`);
            }
        }
    });

    test('Seed encode normalizes 3-digit hex colors for clean round-trip', () => {
        const seed = encodeStateToCode({ ...DEFAULTS, strokeColor: '#fff', secondaryColor: '#0af', useGradient: true });
        const decoded = decodeSeedDetailed(seed, null);
        assert(decoded.ok, `short hex seed decodes cleanly: ${decoded.error || ''}`);
        assertEqual(decoded.state.strokeColor.toLowerCase(), '#ffffff', 'primary short hex expanded');
        assertEqual(decoded.state.secondaryColor.toLowerCase(), '#00aaff', 'secondary short hex expanded');
    });

    return results;
}
