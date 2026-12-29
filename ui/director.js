/**
 * Live AI Director (Main Default Window):
 * Lets the user watch closed-ring AI variations smoothly morph live on the stage,
 * adjust playback speed, jump back to recent picks, steer with plain-English cues
 * (instant offline heuristics or optional local LLM at 127.0.0.1:11440), and see
 * live updates whenever an external AI drives window.SOLOPASS_API.
 */
import { state, ANIMATABLE_KEYS, lerpHexColor } from '../core/state.js';
import { sanitizeStatePatch } from '../core/seed.js';
import { applyLocksToState } from '../core/locks.js';
import { generateSVGString } from '../core/geometry.js';
import { createSeededRng, CURATED_PALETTES, generateCandidate, mutateState } from '../core/grammar.js';
import { scoreCandidate } from '../core/scorer.js';
import { MOTION_PRESETS } from '../animation/timeline.js';
import { render, syncInputsFromState, showToast } from './render.js';

const SPEED_MS = {
    slow: 4200,
    normal: 2600,
    fast: 1400
};
const MORPH_MS = 450;
const MAX_RECENT_PICKS = 4;

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function parseDirectionCue(rawCue) {
    const text = String(rawCue || '').trim().toLowerCase();
    const cue = {
        raw: String(rawCue || '').trim(),
        archetype: 'all',
        palette: null,
        coreShape: null,
        tripleWing: null,
        showText: null,
        glowDelta: 0,
        sharper: false,
        softer: false
    };
    if (!text) return cue;

    if (/(minimal|clean|simple|monolith|flat)/.test(text)) cue.archetype = 'monolith';
    else if (/(sharp|razor|aggressive|valkyrie|edgy|angular)/.test(text)) { cue.archetype = 'valkyrie'; cue.sharper = true; }
    else if (/(hex|shield|aegis|armor)/.test(text)) cue.archetype = 'aegis';
    else if (/(orbit|celestial|space|cosmic|ring)/.test(text)) cue.archetype = 'celestial';
    else if (/(bloom|nova|soft|calm)/.test(text) || (/\bglow\b/.test(text) && !/(less glow|matte|subtle|dim|flat)/.test(text))) { cue.archetype = 'nova'; cue.softer = true; }
    else if (/(wordmark|lockup|text|title|sentinel)/.test(text)) { cue.archetype = 'sentinel'; cue.showText = true; }

    if (/(cyan|blue|ice|arctic|cyber)/.test(text)) cue.palette = 'cyber';
    else if (/(gold|amber|fire|solar|orange|red|warm|magma)/.test(text)) cue.palette = 'solar';
    else if (/(green|teal|emerald|mint|aqua)/.test(text)) cue.palette = 'emerald';
    else if (/(purple|violet|magenta|pink|royal|orchid)/.test(text)) cue.palette = 'royal';
    else if (/(white|silver|gray|grey|mono)/.test(text)) cue.palette = 'minimal';
    else if (/(bold|lime|crimson)/.test(text)) cue.palette = 'bold';

    if (/(hexagon|hex)/.test(text)) cue.coreShape = 'hexagon';
    else if (/(octagon|oct)/.test(text)) cue.coreShape = 'octagon';
    else if (/(diamond|rhombus)/.test(text)) cue.coreShape = 'diamond';
    else if (/(circle|round)/.test(text)) cue.coreShape = 'circle';

    if (/(triple|3-wing|three wing|wings\+)/.test(text)) cue.tripleWing = true;
    else if (/(double|2-wing|two wing|single tier)/.test(text)) cue.tripleWing = false;

    if (/(more glow|glow\+|brighter|neon|bloom)/.test(text)) cue.glowDelta = 6;
    else if (/(less glow|matte|subtle|dim|flat)/.test(text)) cue.glowDelta = -6;

    return cue;
}

function applyDirectionToCandidate(candidateState, cue) {
    const next = { ...candidateState };
    if (cue.coreShape) next.coreShape = cue.coreShape;
    if (cue.tripleWing !== null) next.tripleWing = cue.tripleWing;
    if (cue.showText !== null) next.showText = cue.showText;
    if (cue.sharper) {
        next.lineCap = 'butt';
        next.wingAngle = Math.max(4, next.wingAngle || 6);
    }
    if (cue.softer) {
        next.lineCap = 'round';
        next.wingCurve = Math.max(6, next.wingCurve || 10);
    }
    if (cue.glowDelta) {
        if (cue.glowDelta > 0) next.glowEnabled = true;
        next.glowBlur = Math.max(0, Math.min(28, (next.glowBlur ?? 10) + cue.glowDelta));
    }
    // Hard closed-ring invariant
    next.ringGapDeg = 0;
    next.ringRotate = 0;
    return next;
}

const MOTION_PRESET_LABELS = {
    idlePulse: 'Idle Pulse',
    powerUp: 'Power Up',
    scan: 'Scan',
    spinExpand: 'Spin Expand',
    glitchBurst: 'Glitch Burst',
    stingerPopIn: 'Pop In',
    stingerSlideOut: 'Slide Out',
    stingerBugPulse: 'Bug Pulse',
    assembleCenter: 'Assemble',
    glitchBoot: 'Glitch Boot',
    smoothMorphLoop: 'Morph Loop'
};

function pickMotionPresetFromCue(rawCue, rng) {
    const text = String(rawCue || '').trim().toLowerCase();
    if (/(boot|startup|online)/.test(text)) return 'glitchBoot';
    if (/(glitch|flicker|static)/.test(text)) return 'glitchBurst';
    if (/(assemble|center|intro|build)/.test(text)) return 'assembleCenter';
    if (/(spin|expand|rotate)/.test(text)) return 'spinExpand';
    if (/(scan|holo|sweep)/.test(text)) return 'scan';
    if (/(power|surge|energy|charge)/.test(text)) return 'powerUp';
    if (/(pop|stinger)/.test(text)) return 'stingerPopIn';
    if (/(slide|outro|exit)/.test(text)) return 'stingerSlideOut';
    if (/(bug|corner|youtube)/.test(text)) return 'stingerBugPulse';
    if (/(morph|loop|smooth)/.test(text)) return 'smoothMorphLoop';
    if (/(idle|calm|pulse|breathe|soft)/.test(text)) return 'idlePulse';
    return MOTION_PRESETS[Math.floor(rng() * MOTION_PRESETS.length)];
}

export function initDirector({ pushHistory, timelineApi } = {}) {
    const toggleBtn = document.getElementById('directorToggleBtn');
    const toggleIcon = document.getElementById('directorToggleIcon');
    const toggleLabel = document.getElementById('directorToggleLabel');
    const dotEl = document.getElementById('directorDot');
    const statusEl = document.getElementById('directorStatus');
    const inputEl = document.getElementById('directorInput');
    const steerBtn = document.getElementById('directorSteerBtn');
    const targetEl = document.getElementById('directorTargetSelect');
    const speedEl = document.getElementById('directorSpeedSelect');
    const llmToggleEl = document.getElementById('directorLlmToggle');
    const recentStripEl = document.getElementById('directorRecentStrip');

    if (!toggleBtn || !statusEl) return;

    const isMotionMode = () => targetEl?.value === 'motion';

    let timerId = null;
    let morphRafId = null;
    let isRunning = false;
    let stepCount = 0;
    let llmRequestSeq = 0;
    let activeCue = parseDirectionCue('');
    const recentPicks = [];

    const cancelMorph = () => {
        if (morphRafId !== null) {
            cancelAnimationFrame(morphRafId);
            morphRafId = null;
        }
    };

    const stopAnimations = () => {
        cancelMorph();
        if (timelineApi?.getIsTimelinePlaying?.()) timelineApi.stopTimelinePlayback?.();
        timelineApi?.stopSmoothMorphLoop?.(true);
        timelineApi?.stopIdleBehavior?.(false);
    };

    const getIntervalMs = () => SPEED_MS[speedEl?.value] || SPEED_MS.normal;

    const setStatus = (text, tone = 'idle') => {
        statusEl.textContent = text;
        if (!dotEl) return;
        dotEl.className = 'w-2 h-2 rounded-full shrink-0 transition-colors ';
        if (tone === 'live') dotEl.className += 'bg-emerald-400 shadow-[0_0_8px_#34d399] animate-pulse';
        else if (tone === 'external') dotEl.className += 'bg-sky-400 shadow-[0_0_8px_#38bdf8] animate-pulse';
        else dotEl.className += 'bg-gray-500';
    };

    const updateToggleUI = () => {
        if (toggleIcon) toggleIcon.textContent = isRunning ? '⏸' : '▶';
        if (toggleLabel) toggleLabel.textContent = isRunning ? 'Pause' : 'Watch AI';
        toggleBtn.setAttribute('aria-pressed', String(isRunning));
        toggleBtn.className = isRunning
            ? 'shrink-0 px-2.5 py-1 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/50 text-[11px] font-semibold text-emerald-200 transition flex items-center gap-1.5'
            : 'shrink-0 px-2.5 py-1 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-[11px] font-semibold text-indigo-100 transition flex items-center gap-1.5';
    };

    const renderRecentStrip = () => {
        if (!recentStripEl) return;
        recentStripEl.innerHTML = '';
        if (recentPicks.length === 0) {
            const hint = document.createElement('span');
            hint.className = 'text-[9px] text-gray-500 font-mono px-1';
            hint.textContent = 'Recent picks appear here';
            recentStripEl.appendChild(hint);
            return;
        }

        recentPicks.forEach((pick) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            if (pick.kind === 'motion') {
                btn.className = 'shrink-0 h-6 px-2 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/30 border border-indigo-400/30 hover:border-indigo-400/70 text-[9px] font-mono text-indigo-200 transition flex items-center gap-1';
                btn.title = `Replay motion preset: ${pick.label}`;
                btn.textContent = `▶ ${pick.label}`;
                btn.addEventListener('click', () => {
                    stopAuto({ quiet: true });
                    cancelMorph();
                    timelineApi?.applyMotionPreset?.(pick.preset);
                    setStatus(`Replayed: ${pick.label}`, 'idle');
                    showToast(`Replayed "${pick.label}"`);
                });
            } else {
                btn.className = 'shrink-0 w-10 h-6 rounded-lg bg-[#0a0a14] hover:bg-indigo-950/60 border border-white/15 hover:border-indigo-400/60 overflow-hidden p-0.5 transition [&_svg]:w-full [&_svg]:h-full';
                btn.title = `Restore ${pick.label}${pick.score ? ` (score ${pick.score})` : ''}`;
                btn.innerHTML = generateSVGString(pick.state, { forExport: true, includeGuides: false });
                btn.addEventListener('click', () => {
                    stopAuto({ quiet: true });
                    stopAnimations();
                    Object.assign(state, pick.state, { ringGapDeg: 0, ringRotate: 0 });
                    syncInputsFromState();
                    render();
                    pushHistory?.();
                    setStatus(`Restored: ${pick.label}`, 'idle');
                    showToast(`Restored "${pick.label}"`);
                });
            }
            recentStripEl.appendChild(btn);
        });
    };

    const recordRecentPick = (label, snapshotState, score = 0) => {
        const clean = { ...snapshotState, ringGapDeg: 0, ringRotate: 0 };
        recentPicks.unshift({ kind: 'design', label: String(label || 'Look'), state: clean, score });
        if (recentPicks.length > MAX_RECENT_PICKS) recentPicks.length = MAX_RECENT_PICKS;
        renderRecentStrip();
    };

    const recordRecentMotion = (preset) => {
        const label = MOTION_PRESET_LABELS[preset] || preset;
        recentPicks.unshift({ kind: 'motion', preset, label });
        if (recentPicks.length > MAX_RECENT_PICKS) recentPicks.length = MAX_RECENT_PICKS;
        renderRecentStrip();
    };

    const pickMotionStep = ({ cue = '' } = {}) => {
        if (typeof timelineApi?.applyMotionPreset !== 'function') {
            setStatus('Motion presets unavailable', 'idle');
            return;
        }
        const rng = createSeededRng(`mot-${Date.now().toString(36)}-${stepCount++}`);
        const preset = pickMotionPresetFromCue(cue, rng);
        const label = MOTION_PRESET_LABELS[preset] || preset;
        cancelMorph();
        timelineApi.applyMotionPreset(preset);
        recordRecentMotion(preset);
        const cueTag = cue ? ` · "${cue.slice(0, 18)}"` : '';
        setStatus(`Motion: ${label}${cueTag}`, isRunning ? 'live' : 'idle');
    };

    const morphToState = (targetState, { onComplete } = {}) => {
        const startState = { ...state };
        const endState = { ...targetState, ringGapDeg: 0, ringRotate: 0 };
        cancelMorph();
        const startTime = performance.now();

        const step = (now) => {
            const rawT = Math.min(1, (now - startTime) / MORPH_MS);
            const t = easeInOutCubic(rawT);

            if (rawT >= 1) {
                Object.assign(state, endState);
                state.ringGapDeg = 0;
                state.ringRotate = 0;
                morphRafId = null;
                syncInputsFromState();
                render();
                onComplete?.();
                return;
            }

            for (const key of ANIMATABLE_KEYS) {
                if (typeof startState[key] === 'number' && typeof endState[key] === 'number') {
                    state[key] = startState[key] + (endState[key] - startState[key]) * t;
                }
            }
            if (typeof startState.strokeColor === 'string' && typeof endState.strokeColor === 'string'
                && startState.strokeColor.startsWith('#') && endState.strokeColor.startsWith('#')) {
                state.strokeColor = lerpHexColor(startState.strokeColor, endState.strokeColor, t);
            }
            if (typeof startState.secondaryColor === 'string' && typeof endState.secondaryColor === 'string'
                && startState.secondaryColor.startsWith('#') && endState.secondaryColor.startsWith('#')) {
                state.secondaryColor = lerpHexColor(startState.secondaryColor, endState.secondaryColor, t);
            }
            // Snap discrete properties cleanly on the midpoint
            if (t >= 0.5) {
                state.coreShape = endState.coreShape;
                state.wingTipStyle = endState.wingTipStyle;
                state.lineCap = endState.lineCap;
                state.tripleWing = endState.tripleWing;
                state.useGradient = endState.useGradient;
                state.glowEnabled = endState.glowEnabled;
                state.showText = endState.showText;
                state.visualStyle = endState.visualStyle;
            }
            state.ringGapDeg = 0;
            state.ringRotate = 0;
            render();
            morphRafId = requestAnimationFrame(step);
        };

        morphRafId = requestAnimationFrame(step);
    };

    const pickBestStep = ({ mode = 'auto', cue = activeCue, commitHistory = false, animate = true } = {}) => {
        const anchor = { ...state };
        const rng = createSeededRng(`dir-${Date.now().toString(36)}-${stepCount++}`);
        let best = null;

        for (let i = 0; i < 6; i++) {
            const rawCand = mode === 'mutate'
                ? mutateState({ ...state, ringGapDeg: 0, ringRotate: 0 }, rng)
                : generateCandidate(rng, {
                    archetype: cue.archetype,
                    palette: cue.palette,
                    brandText: state.brandText || 'SOLOPASS'
                });
            const steered = applyDirectionToCandidate(rawCand.state, cue);
            const locked = applyLocksToState(steered, anchor);
            locked.ringGapDeg = 0;
            locked.ringRotate = 0;
            const quality = scoreCandidate(locked, { bgHex: '#0a0a14' });
            if (!best || quality.score > best.quality.score) {
                best = { label: rawCand.archetypeLabel, state: locked, quality };
            }
        }

        if (!best) return;
        recordRecentPick(best.label, best.state, best.quality.score);
        stopAnimations();

        const cueTag = cue.raw ? ` · "${cue.raw.slice(0, 18)}"` : '';
        setStatus(`${best.label} · ${best.quality.score}${cueTag}`, isRunning ? 'live' : 'idle');

        if (animate && !document.hidden) {
            morphToState(best.state, {
                onComplete: () => {
                    if (commitHistory) pushHistory?.();
                }
            });
        } else {
            Object.assign(state, best.state, { ringGapDeg: 0, ringRotate: 0 });
            syncInputsFromState();
            render();
            if (commitHistory) pushHistory?.();
        }
    };

    const tryLocalLlmSteer = async (promptText, reqId) => {
        const anchor = { ...state };
        const sys = `You are a geometric vector logo director. Return ONLY a JSON object with optional keys: circleRadius (24..72), ringStrokeWidth (2..14), ringFillOpacity (0..0.4), innerRingRadius (0..38), wingStrokeWidth (2..12), wingGap (12..50), topWingLen (80..185), botWingLen (50..150), wingSpacing (12..40), wingAngle (-15..15), wingCurve (-22..22), coreShape ("circle"|"hexagon"|"octagon"|"diamond"), wingTipStyle ("none"|"taper"|"chevron"|"dots"), orbitals (0|4|6|8), coreAura (0..95), lineCap ("round"|"butt"), tripleWing (boolean), glowEnabled (boolean), glowBlur (0..28), strokeColor ("#RRGGBB"), secondaryColor ("#RRGGBB"), useGradient (boolean), label (short title). ALWAYS keep ringGapDeg=0 and ringRotate=0 (closed ring).`;
        const resp = await fetch('http://127.0.0.1:11440/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: 'default',
                messages: [
                    { role: 'system', content: sys },
                    { role: 'user', content: `Current: strokeColor=${state.strokeColor}, coreShape=${state.coreShape || 'circle'}, glowBlur=${state.glowBlur}, tripleWing=${state.tripleWing}. Request: ${promptText}` }
                ],
                max_tokens: 384,
                temperature: 0.7
            })
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        if (reqId !== llmRequestSeq) return;
        const raw = data.choices?.[0]?.message?.content?.trim() || '';
        const match = raw.match(/\{[\s\S]*\}/);
        if (!match) throw new Error('No JSON object returned');
        const parsed = JSON.parse(match[0]);
        const cleanPatch = sanitizeStatePatch(parsed);
        const next = applyLocksToState({ ...state, ...cleanPatch, ringGapDeg: 0, ringRotate: 0 }, anchor);
        next.ringGapDeg = 0;
        next.ringRotate = 0;
        const label = typeof parsed.label === 'string' && parsed.label.trim() ? parsed.label.trim().slice(0, 22) : 'Local AI';
        recordRecentPick(label, next, 0);
        stopAnimations();
        setStatus(`Local AI: ${label}`, isRunning ? 'live' : 'idle');
        morphToState(next, { onComplete: () => pushHistory?.() });
        showToast(`Local AI steered: "${label}"`);
    };

    const restartInterval = () => {
        if (timerId !== null) {
            clearInterval(timerId);
            timerId = null;
        }
        if (!isRunning) return;
        const intervalMs = isMotionMode() ? Math.max(getIntervalMs(), 3200) : getIntervalMs();
        timerId = window.setInterval(() => {
            if (document.hidden) return;
            if (isMotionMode()) {
                pickMotionStep({ cue: activeCue.raw });
            } else {
                pickBestStep({ mode: Math.random() < 0.35 ? 'mutate' : 'auto', cue: activeCue, commitHistory: false, animate: true });
            }
        }, intervalMs);
    };

    const startAuto = () => {
        if (isRunning) return;
        isRunning = true;
        updateToggleUI();
        if (isMotionMode()) {
            pickMotionStep({ cue: activeCue.raw });
        } else {
            pickBestStep({ mode: 'auto', cue: activeCue, commitHistory: false, animate: true });
        }
        restartInterval();
    };

    const stopAuto = ({ quiet = false } = {}) => {
        llmRequestSeq++;
        if (timerId !== null) {
            clearInterval(timerId);
            timerId = null;
        }
        cancelMorph();
        isRunning = false;
        updateToggleUI();
        if (!quiet) setStatus('Paused · ready to steer', 'idle');
    };

    const applyDirection = async (rawText) => {
        const reqId = ++llmRequestSeq;
        const trimmed = String(rawText || '').trim();
        activeCue = parseDirectionCue(trimmed);
        if (inputEl && inputEl.value !== trimmed) inputEl.value = trimmed;

        if (isMotionMode()) {
            if (trimmed && llmToggleEl?.checked && typeof window.SOLOPASS_API?.generateAiMotion === 'function') {
                setStatus('Generating AI motion…', 'external');
                try {
                    await window.SOLOPASS_API.generateAiMotion(trimmed);
                    if (reqId !== llmRequestSeq) return;
                    setStatus(`AI Motion: "${trimmed.slice(0, 18)}"`, isRunning ? 'live' : 'idle');
                    return;
                } catch (err) {
                    if (reqId !== llmRequestSeq) return;
                    console.warn('[SOLOPASS] Director AI motion failed, picking preset:', err);
                }
            }
            pickMotionStep({ cue: trimmed });
            if (trimmed) showToast(`AI motion steered: "${trimmed}"`);
            return;
        }

        if (trimmed && llmToggleEl?.checked) {
            setStatus('Asking local AI…', 'external');
            try {
                await tryLocalLlmSteer(trimmed, reqId);
                return;
            } catch (err) {
                if (reqId !== llmRequestSeq) return;
                console.warn('[SOLOPASS] Director local LLM unavailable, using heuristic:', err);
                showToast('Local model offline — steering with heuristic mode');
            }
        }

        pickBestStep({ mode: trimmed ? 'auto' : 'mutate', cue: activeCue, commitHistory: true, animate: true });
        if (trimmed) showToast(`AI steered: "${trimmed}"`);
    };

    const applyQuickNudge = (nudge) => {
        const anchor = { ...state };
        if (nudge === 'keep') {
            stopAuto({ quiet: true });
            recordRecentPick('Kept', state, 0);
            pushHistory?.();
            setStatus('Kept look in history', 'idle');
            showToast('Kept current AI look in Undo history');
            return;
        }
        if (nudge === 'sharper') {
            stopAnimations();
            Object.assign(state, applyLocksToState({
                ...state,
                lineCap: 'butt',
                wingTipStyle: 'chevron',
                wingAngle: Math.min(12, Math.max(4, (state.wingAngle || 0) + 4)),
                coreShape: state.coreShape === 'circle' ? 'diamond' : state.coreShape,
                ringGapDeg: 0,
                ringRotate: 0
            }, anchor));
            recordRecentPick('Sharper', state, 0);
            syncInputsFromState();
            render();
            pushHistory?.();
            setStatus('Nudged: Sharper', isRunning ? 'live' : 'idle');
            return;
        }
        if (nudge === 'minimal') {
            applyDirection('minimal');
            return;
        }
        if (nudge === 'glow') {
            stopAnimations();
            const nextGlow = Math.min(28, (state.glowBlur ?? 10) + 6);
            Object.assign(state, applyLocksToState({
                ...state,
                glowEnabled: true,
                glowBlur: nextGlow,
                coreAura: Math.min(95, (state.coreAura || 0) + 20),
                ringGapDeg: 0,
                ringRotate: 0
            }, anchor));
            recordRecentPick(`Glow ${nextGlow}`, state, 0);
            syncInputsFromState();
            render();
            pushHistory?.();
            setStatus(`Nudged: Glow ${nextGlow}px`, isRunning ? 'live' : 'idle');
            return;
        }
        if (nudge === 'color') {
            stopAnimations();
            const pal = CURATED_PALETTES[Math.floor(Math.random() * CURATED_PALETTES.length)];
            Object.assign(state, applyLocksToState({
                ...state,
                strokeColor: pal.strokeColor,
                secondaryColor: pal.secondaryColor,
                useGradient: true,
                ringGapDeg: 0,
                ringRotate: 0
            }, anchor));
            recordRecentPick(pal.name, state, 0);
            syncInputsFromState();
            render();
            pushHistory?.();
            setStatus(`Palette: ${pal.name}`, isRunning ? 'live' : 'idle');
        }
    };

    toggleBtn.addEventListener('click', () => {
        if (isRunning) stopAuto();
        else startAuto();
    });

    targetEl?.addEventListener('change', () => {
        if (inputEl) {
            inputEl.placeholder = isMotionMode()
                ? 'Steer motion (e.g. glitch boot, scan, power up)'
                : 'Steer AI (e.g. sharper cyan glow)';
        }
        if (isRunning) {
            restartInterval();
            if (isMotionMode()) pickMotionStep({ cue: activeCue.raw });
            else pickBestStep({ mode: 'auto', cue: activeCue, commitHistory: false, animate: true });
        } else {
            setStatus(isMotionMode() ? 'Motion mode · ready' : 'Ready to watch', 'idle');
        }
        showToast(isMotionMode() ? 'Watch AI switched to Motion presets' : 'Watch AI switched to Design looks');
    });

    speedEl?.addEventListener('change', () => {
        if (isRunning) restartInterval();
        showToast(`AI watch speed: ${speedEl.value}`);
    });

    steerBtn?.addEventListener('click', () => {
        applyDirection(inputEl?.value || '');
    });

    inputEl?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            applyDirection(inputEl.value);
        }
    });

    document.querySelectorAll('[data-director-nudge]').forEach((btn) => {
        btn.addEventListener('click', () => {
            applyQuickNudge(btn.dataset.directorNudge);
        });
    });

    // Reflect external AI / SOLOPASS_API changes live in the main window
    window.SOLOPASS_API?.onChange?.((ev) => {
        if (isRunning) stopAuto({ quiet: true });
        else cancelMorph();
        const detail = ev.preset || ev.mode || ev.message || '';
        setStatus(`Live AI: ${ev.type}${detail ? ` (${detail})` : ''}`, 'external');
    });

    updateToggleUI();
    renderRecentStrip();
}
