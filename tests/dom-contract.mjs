/**
 * Zero-dependency DOM contract check for SOLOPASS Vector Studio.
 * Verifies index.html has no duplicate IDs and that data-* preset/mode attributes
 * stay aligned with the canonical JS exports.
 *
 * Run: bun tests/dom-contract.mjs
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MOTION_PRESETS } from '../animation/timeline.js';

const htmlPath = resolve(process.cwd(), 'index.html');
const html = readFileSync(htmlPath, 'utf8');

const failures = [];

// 1. No duplicate element IDs in index.html
const idCounts = new Map();
for (const m of html.matchAll(/\bid="([^"]+)"/g)) {
    const id = m[1];
    idCounts.set(id, (idCounts.get(id) || 0) + 1);
}
const dupIds = [...idCounts.entries()].filter(([, count]) => count > 1).map(([id, count]) => `${id} (x${count})`);
if (dupIds.length) {
    failures.push(`Duplicate IDs in index.html: ${dupIds.join(', ')}`);
}

// 2. Helper to extract sorted unique data-* attribute values from index.html
const getAttrValues = (attr) => {
    const re = new RegExp(`\\b${attr}="([^"]+)"`, 'g');
    const vals = new Set();
    for (const m of html.matchAll(re)) vals.add(m[1]);
    return [...vals].sort();
};

// 3. Every data-motion-preset in index.html must exist in canonical MOTION_PRESETS
const htmlMotionPresets = getAttrValues('data-motion-preset');
const canonicalMotionPresets = [...MOTION_PRESETS].sort();
const unknownInHtml = htmlMotionPresets.filter(p => !canonicalMotionPresets.includes(p));
const missingInHtml = canonicalMotionPresets.filter(p => !htmlMotionPresets.includes(p));
if (unknownInHtml.length) {
    failures.push(`data-motion-preset values missing from MOTION_PRESETS: ${unknownInHtml.join(', ')}`);
}
if (missingInHtml.length) {
    failures.push(`MOTION_PRESETS missing data-motion-preset buttons in index.html: ${missingInHtml.join(', ')}`);
}

// 4. Verify core UI data-* enumerations match known contracts
const expectedContracts = {
    'data-idle-mode': ['flow', 'none', 'orbit', 'pulse'],
    'data-workspace-mode': ['design', 'export', 'lab', 'motion'],
    'data-reset-section': ['colors', 'ring', 'text', 'wings'],
    'data-lock-group': ['colors', 'glow', 'ring', 'text', 'wings'],
    'data-harmony': ['analogous', 'complementary', 'cyberpunk', 'triadic'],
    'data-cap': ['butt', 'round'],
    'data-director-nudge': ['color', 'glow', 'keep', 'minimal', 'sharper']
};

for (const [attr, expected] of Object.entries(expectedContracts)) {
    const actual = getAttrValues(attr);
    const expSorted = [...expected].sort();
    if (actual.join(',') !== expSorted.join(',')) {
        failures.push(`${attr} mismatch: got [${actual.join(', ')}], expected [${expSorted.join(', ')}]`);
    }
}

if (failures.length) {
    for (const msg of failures) console.error(`FAIL: ${msg}`);
    process.exit(1);
}

console.log(`PASS: index.html has ${idCounts.size} unique IDs and 0 duplicates`);
console.log(`PASS: data-motion-preset matches MOTION_PRESETS (${canonicalMotionPresets.length} presets)`);
console.log(`PASS: all ${Object.keys(expectedContracts).length} data-* UI contracts match`);
