/**
 * Constrained Design Grammar for deterministic, high-taste, closed-ring logos.
 * Zero LLM calls: encodes silhouette archetypes, curated palettes, and proportional ratios.
 */
import { DEFAULTS } from './state.js';

/**
 * Deterministic 32-bit hash + Mulberry32 PRNG.
 */
export function createSeededRng(seedStr = 'solopass') {
    let h = 2166136261 >>> 0;
    const s = String(seedStr);
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    let a = h >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const CURATED_PALETTES = [
    // Cyber
    { id: 'cyber-cyan', mood: 'cyber', name: 'Cyber Cyan', strokeColor: '#38bdf8', secondaryColor: '#6366f1' },
    { id: 'neon-iris', mood: 'cyber', name: 'Neon Iris', strokeColor: '#6366f1', secondaryColor: '#22d3ee' },
    { id: 'synth-pulse', mood: 'cyber', name: 'Synth Pulse', strokeColor: '#a855f7', secondaryColor: '#ec4899' },
    // Solar
    { id: 'solar-amber', mood: 'solar', name: 'Solar Amber', strokeColor: '#f59e0b', secondaryColor: '#ef4444' },
    { id: 'ember-gold', mood: 'solar', name: 'Ember Gold', strokeColor: '#fb923c', secondaryColor: '#facc15' },
    { id: 'magma-rose', mood: 'solar', name: 'Magma Rose', strokeColor: '#f43f5e', secondaryColor: '#fb923c' },
    // Emerald
    { id: 'aurora-teal', mood: 'emerald', name: 'Aurora Teal', strokeColor: '#14b8a6', secondaryColor: '#38bdf8' },
    { id: 'emerald-matrix', mood: 'emerald', name: 'Emerald Matrix', strokeColor: '#34d399', secondaryColor: '#06b6d4' },
    { id: 'mint-electric', mood: 'emerald', name: 'Mint Electric', strokeColor: '#2dd4bf', secondaryColor: '#818cf8' },
    // Royal
    { id: 'royal-violet', mood: 'royal', name: 'Royal Violet', strokeColor: '#8b5cf6', secondaryColor: '#38bdf8' },
    { id: 'nova-magenta', mood: 'royal', name: 'Nova Magenta', strokeColor: '#ec4899', secondaryColor: '#8b5cf6' },
    { id: 'orchid-sky', mood: 'royal', name: 'Orchid Sky', strokeColor: '#c084fc', secondaryColor: '#22d3ee' },
    // Arctic / Minimal
    { id: 'arctic-white', mood: 'minimal', name: 'Arctic White', strokeColor: '#f8fafc', secondaryColor: '#94a3b8' },
    { id: 'frost-blue', mood: 'minimal', name: 'Frost Blue', strokeColor: '#e2e8f0', secondaryColor: '#38bdf8' },
    { id: 'silver-indigo', mood: 'minimal', name: 'Silver Indigo', strokeColor: '#cbd5e1', secondaryColor: '#818cf8' },
    // Bold Accent
    { id: 'lime-cyan', mood: 'bold', name: 'Lime Cyan', strokeColor: '#a3e635', secondaryColor: '#22d3ee' },
    { id: 'crimson-violet', mood: 'bold', name: 'Crimson Violet', strokeColor: '#f43f5e', secondaryColor: '#8b5cf6' },
    { id: 'gold-teal', mood: 'bold', name: 'Gold Teal', strokeColor: '#facc15', secondaryColor: '#14b8a6' }
];

export const ARCHETYPES = {
    monolith: {
        id: 'monolith',
        label: 'Monolith Minimal',
        coreShapes: ['octagon', 'circle', 'hexagon'],
        wingTipStyles: ['none', 'chevron'],
        lineCaps: ['butt', 'round'],
        visualStyles: ['minimal', 'classic'],
        moods: ['minimal', 'cyber'],
        radiusRange: [38, 48],
        strokeRange: [3.5, 5.5],
        topWingRange: [115, 148],
        botRatioRange: [0.64, 0.74],
        spacingRange: [18, 26],
        angleRange: [0, 0],
        curveRange: [0, 0],
        insetRange: [0, 10],
        fillOpacityRange: [0, 0.06],
        orbitalsChoices: [0, 0, 4],
        auraRange: [0, 20],
        glowRange: [0, 6],
        energyRange: [0, 0],
        tripleChance: 0.1,
        innerRingChance: 0.65,
        showText: false
    },
    aegis: {
        id: 'aegis',
        label: 'Aegis Hex',
        coreShapes: ['hexagon', 'octagon'],
        wingTipStyles: ['chevron', 'dots'],
        lineCaps: ['round', 'butt'],
        visualStyles: ['holographic', 'classic'],
        moods: ['cyber', 'royal', 'emerald'],
        radiusRange: [42, 50],
        strokeRange: [6, 8],
        topWingRange: [128, 160],
        botRatioRange: [0.62, 0.74],
        spacingRange: [20, 28],
        angleRange: [-6, 8],
        curveRange: [-6, 10],
        insetRange: [4, 14],
        fillOpacityRange: [0.06, 0.14],
        orbitalsChoices: [0, 6, 8],
        auraRange: [25, 55],
        glowRange: [10, 16],
        energyRange: [20, 55],
        tripleChance: 0.25,
        innerRingChance: 0.75,
        showText: false
    },
    celestial: {
        id: 'celestial',
        label: 'Celestial Orbit',
        coreShapes: ['circle'],
        wingTipStyles: ['taper', 'dots'],
        lineCaps: ['round'],
        visualStyles: ['plasma', 'holographic'],
        moods: ['emerald', 'cyber', 'royal'],
        radiusRange: [44, 52],
        strokeRange: [5.5, 7.5],
        topWingRange: [142, 174],
        botRatioRange: [0.68, 0.78],
        spacingRange: [22, 30],
        angleRange: [-5, 5],
        curveRange: [8, 18],
        insetRange: [0, 8],
        fillOpacityRange: [0.08, 0.16],
        orbitalsChoices: [6, 8, 10],
        auraRange: [55, 90],
        glowRange: [14, 20],
        energyRange: [35, 70],
        tripleChance: 0.85,
        innerRingChance: 0.7,
        showText: false
    },
    valkyrie: {
        id: 'valkyrie',
        label: 'Valkyrie Sharp',
        coreShapes: ['diamond', 'hexagon'],
        wingTipStyles: ['dots', 'chevron', 'taper'],
        lineCaps: ['butt'],
        visualStyles: ['aggressive', 'classic'],
        moods: ['solar', 'bold', 'cyber'],
        radiusRange: [40, 48],
        strokeRange: [6.5, 8.5],
        topWingRange: [148, 176],
        botRatioRange: [0.56, 0.68],
        spacingRange: [20, 28],
        angleRange: [6, 12],
        curveRange: [-12, 4],
        insetRange: [10, 18],
        fillOpacityRange: [0.08, 0.16],
        orbitalsChoices: [0, 4, 4],
        auraRange: [20, 50],
        glowRange: [10, 16],
        energyRange: [25, 65],
        tripleChance: 0.7,
        innerRingChance: 0.5,
        showText: false
    },
    nova: {
        id: 'nova',
        label: 'Nova Bloom',
        coreShapes: ['circle'],
        wingTipStyles: ['taper', 'none'],
        lineCaps: ['round'],
        visualStyles: ['bloom', 'plasma'],
        moods: ['royal', 'solar', 'emerald'],
        radiusRange: [44, 52],
        strokeRange: [7, 9],
        topWingRange: [136, 166],
        botRatioRange: [0.68, 0.78],
        spacingRange: [24, 30],
        angleRange: [-3, 3],
        curveRange: [10, 18],
        insetRange: [0, 6],
        fillOpacityRange: [0.1, 0.2],
        orbitalsChoices: [0, 4, 6],
        auraRange: [60, 95],
        glowRange: [16, 24],
        energyRange: [25, 55],
        tripleChance: 0.65,
        innerRingChance: 0.55,
        showText: false
    },
    sentinel: {
        id: 'sentinel',
        label: 'Sentinel Lockup',
        coreShapes: ['circle', 'hexagon', 'octagon'],
        wingTipStyles: ['none', 'dots', 'chevron'],
        lineCaps: ['round'],
        visualStyles: ['classic', 'minimal'],
        moods: ['cyber', 'minimal', 'royal', 'emerald'],
        radiusRange: [36, 42],
        strokeRange: [5.5, 7],
        topWingRange: [106, 128],
        botRatioRange: [0.65, 0.74],
        spacingRange: [20, 24],
        angleRange: [0, 0],
        curveRange: [0, 6],
        insetRange: [0, 8],
        fillOpacityRange: [0.02, 0.1],
        orbitalsChoices: [0, 0, 6],
        auraRange: [10, 45],
        glowRange: [6, 13],
        energyRange: [0, 25],
        tripleChance: 0.15,
        innerRingChance: 0.55,
        showText: true
    }
};

export const ARCHETYPE_IDS = Object.keys(ARCHETYPES);

export const MOTION_RECIPES = [
    { id: 'aura-breathe', label: 'Aura Breathe', durationSec: 3.2, motionClass: 'm-breathe' },
    { id: 'energy-flow', label: 'Energy Flow', durationSec: 3.4, motionClass: 'm-float' },
    { id: 'wing-surge', label: 'Flare Surge', durationSec: 2.3, motionClass: 'm-surge' },
    { id: 'holo-sweep', label: 'Holo Sweep', durationSec: 3.8, motionClass: 'm-breathe' }
];

const randBetween = (rng, min, max, decimals = 0) => {
    const val = min + rng() * (max - min);
    const factor = 10 ** decimals;
    return Math.round(val * factor) / factor;
};

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

/**
 * Generates one well-proportioned, closed-ring logo candidate.
 */
export function generateCandidate(rng, { archetype = 'all', palette = null, brandText = 'SOLOPASS' } = {}) {
    const archId = archetype !== 'all' && ARCHETYPES[archetype]
        ? archetype
        : pick(rng, ARCHETYPE_IDS);
    const arch = ARCHETYPES[archId];

    let chosenPalette = null;
    if (palette) {
        chosenPalette = CURATED_PALETTES.find(p => p.id === palette || p.mood === palette) || null;
    }
    if (!chosenPalette) {
        const moodMatches = CURATED_PALETTES.filter(p => arch.moods.includes(p.mood));
        chosenPalette = pick(rng, moodMatches.length ? moodMatches : CURATED_PALETTES);
    }

    const circleRadius = randBetween(rng, arch.radiusRange[0], arch.radiusRange[1]);
    const ringStrokeWidth = randBetween(rng, arch.strokeRange[0], arch.strokeRange[1], 1);
    const strokeDelta = randBetween(rng, -1, 1, 1);
    const wingStrokeWidth = clamp(Number((ringStrokeWidth + strokeDelta).toFixed(1)), 3, 10);
    const topWingLen = randBetween(rng, arch.topWingRange[0], arch.topWingRange[1]);
    const botRatio = randBetween(rng, arch.botRatioRange[0], arch.botRatioRange[1], 2);
    const botWingLen = Math.round(topWingLen * botRatio);
    const wingGap = clamp(Math.round(circleRadius * randBetween(rng, 0.44, 0.62, 2)), 16, 34);
    const innerRingRadius = rng() < arch.innerRingChance
        ? Math.round(circleRadius * randBetween(rng, 0.44, 0.62, 2))
        : 0;
    const wingTipStyle = pick(rng, arch.wingTipStyles);
    const coreShape = pick(rng, arch.coreShapes);
    const lineCap = pick(rng, arch.lineCaps);
    const visualStyle = pick(rng, arch.visualStyles);
    const orbitals = pick(rng, arch.orbitalsChoices);
    const tripleWing = rng() < arch.tripleChance;
    const energyFlow = arch.energyRange[1] > 0 ? randBetween(rng, arch.energyRange[0], arch.energyRange[1]) : 0;

    const state = {
        ...DEFAULTS,
        coreShape,
        circleRadius,
        ringStrokeWidth,
        ringFillOpacity: randBetween(rng, arch.fillOpacityRange[0], arch.fillOpacityRange[1], 2),
        // Hard invariant: closed center ring always
        ringGapDeg: 0,
        ringRotate: 0,
        innerRingRadius,
        orbitals,
        coreAura: randBetween(rng, arch.auraRange[0], arch.auraRange[1]),
        wingTipStyle,
        wingStrokeWidth,
        wingGap,
        topWingLen,
        botWingLen,
        wingSpacing: randBetween(rng, arch.spacingRange[0], arch.spacingRange[1]),
        wingOffsetY: randBetween(rng, -4, 4),
        botInnerInset: randBetween(rng, arch.insetRange[0], arch.insetRange[1]),
        wingAngle: randBetween(rng, arch.angleRange[0], arch.angleRange[1]),
        wingCurve: randBetween(rng, arch.curveRange[0], arch.curveRange[1]),
        wingBalance: 0,
        wingLag: 0,
        tripleWing,
        lineCap,
        visualStyle,
        strokeColor: chosenPalette.strokeColor,
        secondaryColor: chosenPalette.secondaryColor,
        useGradient: true,
        gradAngle: pick(rng, [-30, -15, 0, 15, 25, 45]),
        glowBlur: randBetween(rng, arch.glowRange[0], arch.glowRange[1]),
        glowOpacity: randBetween(rng, 0.8, 1.0, 2),
        energyFlow,
        showText: arch.showText,
        brandText,
        fontSize: 30,
        letterSpacing: 14,
        textOffsetY: 58
    };

    const motion = pick(rng, MOTION_RECIPES);
    return {
        archetype: archId,
        archetypeLabel: arch.label,
        palette: chosenPalette,
        motion,
        state
    };
}

/**
 * Generates a controlled mutation around an existing winner state (for `--like <seed>`).
 */
export function mutateState(baseState, rng, { brandText = null } = {}) {
    const mode = pick(rng, ['ratios', 'palette', 'geometry', 'tips']);
    const s = { ...DEFAULTS, ...baseState, ringGapDeg: 0, ringRotate: 0 };
    let palette = CURATED_PALETTES.find(p =>
        p.strokeColor.toLowerCase() === String(s.strokeColor).toLowerCase() &&
        p.secondaryColor.toLowerCase() === String(s.secondaryColor).toLowerCase()
    ) || { id: 'custom', mood: 'custom', name: 'Inherited', strokeColor: s.strokeColor, secondaryColor: s.secondaryColor };

    if (mode === 'ratios' || mode === 'geometry') {
        s.circleRadius = clamp(Math.round(s.circleRadius + randBetween(rng, -5, 5)), 34, 56);
        s.topWingLen = clamp(Math.round(s.topWingLen + randBetween(rng, -18, 22)), 95, 185);
        s.botWingLen = clamp(Math.round(s.topWingLen * randBetween(rng, 0.6, 0.78, 2)), 60, 150);
        s.wingGap = clamp(Math.round(s.wingGap + randBetween(rng, -4, 5)), 16, 36);
        s.wingAngle = clamp(Math.round(s.wingAngle + randBetween(rng, -4, 4)), -12, 12);
        s.wingCurve = clamp(Math.round(s.wingCurve + randBetween(rng, -6, 6)), -18, 20);
        s.coreAura = clamp(Math.round((s.coreAura || 0) + randBetween(rng, -18, 20)), 0, 95);
    }
    if (mode === 'palette') {
        palette = pick(rng, CURATED_PALETTES);
        s.strokeColor = palette.strokeColor;
        s.secondaryColor = palette.secondaryColor;
        s.useGradient = true;
        s.gradAngle = pick(rng, [-30, -15, 0, 15, 25, 45]);
    }
    if (mode === 'geometry') {
        s.coreShape = pick(rng, ['circle', 'hexagon', 'octagon', 'diamond']);
        s.tripleWing = rng() > 0.45 ? !s.tripleWing : s.tripleWing;
        s.orbitals = pick(rng, [0, 4, 6, 8]);
    }
    if (mode === 'tips') {
        s.wingTipStyle = pick(rng, ['none', 'taper', 'chevron', 'dots']);
        s.lineCap = pick(rng, ['round', 'butt']);
        s.innerRingRadius = rng() > 0.35 ? Math.round(s.circleRadius * randBetween(rng, 0.44, 0.62, 2)) : 0;
    }
    if (brandText !== null) s.brandText = brandText;

    // Hard invariant always re-enforced
    s.ringGapDeg = 0;
    s.ringRotate = 0;
    s.wingBalance = 0;

    return {
        archetype: 'mutation',
        archetypeLabel: `Mutation (${mode})`,
        palette,
        motion: pick(rng, MOTION_RECIPES),
        state: s
    };
}
