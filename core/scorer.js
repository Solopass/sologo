/**
 * Rule-based quality scoring & silhouette diversity deduplication.
 * Filters weak, clipped, low-contrast, or open-ring candidates locally with zero AI calls.
 */

const hexToRgb = (hex) => {
    const clean = String(hex || '#6b66ff').replace('#', '');
    const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
    const n = parseInt(full, 16);
    if (!Number.isFinite(n)) return [107, 102, 255];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const relativeLuminance = (hex) => {
    const [r, g, b] = hexToRgb(hex).map(v => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrastRatio = (hexA, hexB) => {
    const la = relativeLuminance(hexA);
    const lb = relativeLuminance(hexB);
    const lighter = Math.max(la, lb);
    const darker = Math.min(la, lb);
    return (lighter + 0.05) / (darker + 0.05);
};

const hexHue = (hex) => {
    const [r, g, b] = hexToRgb(hex).map(v => v / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    if (d === 0) return 0;
    let h = 0;
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    return h < 0 ? h + 360 : h;
};

/**
 * Scores a logo state from 0..100. Returns { ok, score, reasons }.
 * Hard gates return ok: false, score: 0.
 */
export function scoreCandidate(state, { bgHex = '#0a0a14' } = {}) {
    const reasons = [];

    // Hard gate 1: closed center ring only
    if ((state.ringGapDeg || 0) !== 0 || (state.ringRotate || 0) !== 0) {
        return { ok: false, score: 0, reasons: ['open center ring forbidden'] };
    }

    // Hard gate 2: contrast against target dark background
    const c1 = contrastRatio(state.strokeColor, bgHex);
    const c2 = state.useGradient ? contrastRatio(state.secondaryColor, bgHex) : c1;
    const minContrast = Math.min(c1, c2);
    if (minContrast < 3.0) {
        return { ok: false, score: 0, reasons: [`low contrast (${minContrast.toFixed(1)}:1)`] };
    }

    // Hard gate 3: basic geometry bounds (prevent collisions/clipping)
    const span = (state.circleRadius || 44) + (state.wingGap || 24) + (state.topWingLen || 115);
    if (span > 295) {
        return { ok: false, score: 0, reasons: [`canvas span too wide (${Math.round(span)})`] };
    }
    if ((state.wingGap || 0) < 12) {
        return { ok: false, score: 0, reasons: ['wings too close to core'] };
    }

    let score = 55;

    // Contrast bonus
    score += Math.min(12, (minContrast - 3.0) * 2.5);

    // Stroke weight harmony
    const strokeDiff = Math.abs((state.ringStrokeWidth || 7) - (state.wingStrokeWidth || 7));
    if (strokeDiff <= 1.0) score += 10;
    else if (strokeDiff <= 2.0) score += 5;
    else score -= 6;

    // Wing proportion harmony (target ~0.60 - 0.78 ratio, golden ratio sweet spot ~0.62)
    const ratio = (state.botWingLen || 85) / Math.max(1, state.topWingLen || 115);
    if (ratio >= 0.58 && ratio <= 0.78) score += 10;
    else if (ratio < 0.48 || ratio > 0.9) score -= 8;

    // Intentional symmetry (avoid awkward "almost centered" drift)
    const bal = Math.abs(state.wingBalance || 0);
    if (bal === 0 || bal >= 12) score += 5;
    else score -= 5;

    // Inner ring proportion
    if ((state.innerRingRadius || 0) > 0) {
        const innerRatio = state.innerRingRadius / Math.max(1, state.circleRadius || 44);
        if (innerRatio >= 0.4 && innerRatio <= 0.68) score += 5;
        else score -= 5;
    }

    // Visual complexity budget (don't stack every effect at max)
    let effects = 0;
    if (state.tripleWing) effects++;
    if ((state.orbitals || 0) >= 6) effects++;
    if ((state.coreAura || 0) >= 60) effects++;
    if ((state.glowBlur || 0) >= 18) effects++;
    if ((state.energyFlow || 0) >= 50) effects++;
    if (effects >= 5) {
        score -= 8;
        reasons.push('heavy effect stack');
    } else if (effects >= 2 && effects <= 4) {
        score += 5;
    }

    const finalScore = Math.max(0, Math.min(100, Math.round(score)));
    return { ok: true, score: finalScore, reasons };
}

/**
 * Normalized perceptual distance between two candidate states.
 * Higher = more visually distinct.
 */
export function candidateDistance(a, b) {
    let dist = 0;
    if (a.coreShape !== b.coreShape) dist += 0.35;
    if (a.wingTipStyle !== b.wingTipStyle) dist += 0.25;
    if (Boolean(a.tripleWing) !== Boolean(b.tripleWing)) dist += 0.2;
    if (a.lineCap !== b.lineCap) dist += 0.1;
    if (Boolean(a.showText) !== Boolean(b.showText)) dist += 0.25;
    if ((a.orbitals > 0) !== (b.orbitals > 0)) dist += 0.15;
    else dist += Math.abs((a.orbitals || 0) - (b.orbitals || 0)) / 12 * 0.15;

    const hueA = hexHue(a.strokeColor);
    const hueB = hexHue(b.strokeColor);
    const rawHueDiff = Math.abs(hueA - hueB);
    const hueDiff = Math.min(rawHueDiff, 360 - rawHueDiff) / 180;
    dist += hueDiff * 0.4;

    dist += Math.min(1, Math.abs((a.topWingLen || 115) - (b.topWingLen || 115)) / 70) * 0.2;
    dist += Math.min(1, Math.abs((a.wingAngle || 0) - (b.wingAngle || 0)) / 24) * 0.15;
    dist += Math.min(1, Math.abs((a.wingCurve || 0) - (b.wingCurve || 0)) / 36) * 0.15;
    return Number(dist.toFixed(3));
}

/**
 * Selects the top `count` highest-scoring, visually diverse candidates.
 */
export function selectDiverseTop(candidates, count = 12, { minDistance = 0.48, bgHex = '#0a0a14' } = {}) {
    const scored = candidates
        .map(c => ({ ...c, quality: scoreCandidate(c.state, { bgHex }) }))
        .filter(c => c.quality.ok)
        .sort((x, y) => y.quality.score - x.quality.score);

    const selected = [];
    // Pass 1: enforce diversity threshold
    for (const cand of scored) {
        if (selected.length >= count) break;
        const tooClose = selected.some(prev => candidateDistance(prev.state, cand.state) < minDistance);
        if (!tooClose) selected.push(cand);
    }

    // Pass 2: if pool was tight (e.g. --like mutation), relax threshold to fill count
    if (selected.length < count) {
        const relaxed = minDistance * 0.5;
        for (const cand of scored) {
            if (selected.length >= count) break;
            if (selected.includes(cand)) continue;
            const tooClose = selected.some(prev => candidateDistance(prev.state, cand.state) < relaxed);
            if (!tooClose) selected.push(cand);
        }
    }

    // Pass 3: fill remaining slots with best scored if still short
    if (selected.length < count) {
        for (const cand of scored) {
            if (selected.length >= count) break;
            if (!selected.includes(cand)) selected.push(cand);
        }
    }

    return selected;
}
