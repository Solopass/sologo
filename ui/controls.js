/**
 * Studio controls, Undo history, Lock UI, Direct Canvas Drag Handles,
 * 4-Workspace Mode Switcher, and Modals.
 */
import { state, DEFAULTS, PRESETS, SECTION_RESET_PRESETS } from '../core/state.js';
import {
    lockedGroups,
    lockedSliders,
    safeWriteStorage,
    findLockGroupForKey,
    isKeyLocked,
    applyLocksToState
} from '../core/locks.js';
import { generateSVGString, getSvgDimensions } from '../core/geometry.js';
import {
    els,
    render,
    scheduleRender,
    syncInputsFromState,
    showToast,
    updateLockUI,
    updateSliderLockUI
} from './render.js';
import { copyTextToClipboard } from '../export/exporters.js';
import { initBrandKit } from './brandKit.js';
import { initLabControls } from './lab.js';

export function initControls({ timelineApi }) {
    const {
        getIsTimelinePlaying,
        getIsMorphLoopActive,
        stopTimelinePlayback,
        stopSmoothMorphLoop
    } = timelineApi;

    // Undo / Redo History Stacks
    const historyStack = [];
    const redoStack = [];
    let isApplyingHistory = false;

    function updateUndoButton() {
        const undoBtn = document.getElementById('undoBtn');
        const redoBtn = document.getElementById('redoBtn');
        if (undoBtn) undoBtn.disabled = historyStack.length <= 1;
        if (redoBtn) redoBtn.disabled = redoStack.length === 0;
    }

    function pushHistory() {
        if (isApplyingHistory) return;
        const snapshot = JSON.stringify(state);
        if (historyStack[historyStack.length - 1] === snapshot) return;
        historyStack.push(snapshot);
        if (historyStack.length > 40) historyStack.shift();
        redoStack.length = 0;
        updateUndoButton();
    }

    function applyHistorySnapshot(snapStr) {
        const prev = JSON.parse(snapStr);
        isApplyingHistory = true;
        Object.assign(state, prev);
        const cipherInput = document.getElementById('cipherMessageInput');
        if (cipherInput) cipherInput.value = state.encodedMessage || '';
        syncInputsFromState();
        render();
        isApplyingHistory = false;
        updateUndoButton();
    }

    document.getElementById('undoBtn')?.addEventListener('click', () => {
        if (historyStack.length <= 1) return;
        redoStack.push(historyStack.pop());
        applyHistorySnapshot(historyStack[historyStack.length - 1]);
        showToast('Undid last change');
    });

    document.getElementById('redoBtn')?.addEventListener('click', () => {
        if (redoStack.length === 0) return;
        const next = redoStack.pop();
        historyStack.push(next);
        applyHistorySnapshot(next);
        showToast('Redid change');
    });

    // Color Harmony Generator
    const hexToHsl = (hex) => {
        const clean = (hex || '#6b66ff').replace('#', '');
        const n = parseInt(clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean, 16);
        const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        let h = 0, s = 0, l = (max + min) / 2;
        if (max !== min) {
            const d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
            else if (max === g) h = (b - r) / d + 2;
            else h = (r - g) / d + 4;
            h /= 6;
        }
        return [h * 360, s * 100, l * 100];
    };
    const hslToHex = (h, s, l) => {
        h = ((h % 360) + 360) % 360;
        s = Math.max(0, Math.min(100, s)) / 100;
        l = Math.max(0, Math.min(100, l)) / 100;
        const f = (n) => {
            const k = (n + h / 30) % 12;
            const a = s * Math.min(l, 1 - l);
            return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
        };
        return `#${[f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join('')}`;
    };
    document.querySelectorAll('[data-harmony]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const mode = btn.dataset.harmony;
            const [h, s, l] = hexToHsl(state.strokeColor);
            if (mode === 'complementary') {
                state.secondaryColor = hslToHex(h + 180, Math.max(65, s), Math.min(68, Math.max(48, l)));
            } else if (mode === 'triadic') {
                state.secondaryColor = hslToHex(h + 120, Math.max(65, s), Math.min(68, Math.max(48, l)));
            } else if (mode === 'analogous') {
                state.secondaryColor = hslToHex(h + 38, Math.max(65, s), Math.min(70, Math.max(50, l)));
            } else if (mode === 'cyberpunk') {
                state.strokeColor = '#00f5d4';
                state.secondaryColor = '#f43f5e';
            }
            state.useGradient = true;
            syncInputsFromState();
            render();
            pushHistory();
            showToast(`Applied ${mode} harmony palette`);
        });
    });

    // Color Inputs
    els.strokeColor?.addEventListener('input', (e) => {
        state.strokeColor = e.target.value;
        if (els.strokeColorHex) els.strokeColorHex.value = e.target.value;
        scheduleRender();
    });
    els.strokeColor?.addEventListener('change', pushHistory);

    els.strokeColorHex?.addEventListener('input', (e) => {
        const val = e.target.value;
        if (/^#[0-9A-Fa-f]{6}$/.test(val)) {
            state.strokeColor = val;
            if (els.strokeColor) els.strokeColor.value = val;
            render();
            pushHistory();
        }
    });

    els.secondaryColor?.addEventListener('input', (e) => {
        state.secondaryColor = e.target.value;
        if (els.secondaryColorHex) els.secondaryColorHex.value = e.target.value;
        scheduleRender();
    });
    els.secondaryColor?.addEventListener('change', pushHistory);

    els.secondaryColorHex?.addEventListener('input', (e) => {
        const val = e.target.value;
        if (/^#[0-9A-Fa-f]{6}$/.test(val)) {
            state.secondaryColor = val;
            if (els.secondaryColor) els.secondaryColor.value = val;
            render();
            pushHistory();
        }
    });

    els.useGradient?.addEventListener('change', (e) => {
        state.useGradient = e.target.checked;
        render();
        pushHistory();
    });

    document.getElementById('showLowerThird')?.addEventListener('change', (e) => {
        state.showLowerThird = e.target.checked;
        render();
        pushHistory();
    });

    els.visualStyleSelect?.addEventListener('change', (e) => {
        state.visualStyle = e.target.value || 'classic';
        render();
        pushHistory();
    });

    els.coreShapeSelect?.addEventListener('change', (e) => {
        state.coreShape = e.target.value || 'circle';
        render();
        pushHistory();
    });

    els.wingTipSelect?.addEventListener('change', (e) => {
        state.wingTipStyle = e.target.value || 'none';
        render();
        pushHistory();
    });

    document.getElementById('closeRingStaticBtn')?.addEventListener('click', () => {
        state.ringGapDeg = 0;
        state.ringRotate = 0;
        syncInputsFromState();
        render();
        pushHistory();
        showToast('Ring closed (Static-Safe)');
    });

    // Numeric Range Sliders + Lock & Fine-Step Buttons
    const rangeBindings = [
        ['glowBlur', 'glowBlur'],
        ['glowOpacity', 'glowOpacity'],
        ['gradAngle', 'gradAngle'],
        ['energyFlow', 'energyFlow'],
        ['circleRadius', 'circleRadius'],
        ['ringStrokeWidth', 'ringStrokeWidth'],
        ['ringFillOpacity', 'ringFillOpacity'],
        ['ringGapDeg', 'ringGapDeg'],
        ['ringRotate', 'ringRotate'],
        ['innerRingRadius', 'innerRingRadius'],
        ['wingStrokeWidth', 'wingStrokeWidth'],
        ['wingGap', 'wingGap'],
        ['topWingLen', 'topWingLen'],
        ['botWingLen', 'botWingLen'],
        ['wingSpacing', 'wingSpacing'],
        ['wingOffsetY', 'wingOffsetY'],
        ['botInnerInset', 'botInnerInset'],
        ['wingAngle', 'wingAngle'],
        ['wingCurve', 'wingCurve'],
        ['wingBalance', 'wingBalance'],
        ['wingLag', 'wingLag'],
        ['orbitals', 'orbitals'],
        ['coreAura', 'coreAura'],
        ['fontSize', 'fontSize'],
        ['letterSpacing', 'letterSpacing'],
        ['textOffsetY', 'textOffsetY'],
        ['previewZoom', 'zoom']
    ];

    rangeBindings.forEach(([elId, stateKey]) => {
        const slider = els[elId];
        if (!slider) return;
        slider.title = 'Double-click to reset to default';

        const headerRow = slider.previousElementSibling;
        const valSpan = headerRow?.querySelector('span:last-child');
        if (headerRow && valSpan && !headerRow.querySelector('.step-btn')) {
            const stepWrap = document.createElement('span');
            stepWrap.className = 'inline-flex items-center gap-1';

            if (stateKey !== 'zoom') {
                const lockBtn = document.createElement('button');
                lockBtn.type = 'button';
                lockBtn.dataset.sliderLock = stateKey;
                lockBtn.className = 'slider-lock-btn min-w-[22px] min-h-[22px] sm:min-w-[18px] sm:min-h-[18px] px-1 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] leading-none text-gray-500 hover:text-amber-200 transition';
                lockBtn.textContent = isKeyLocked(stateKey) ? '🔒' : '🔓';
                lockBtn.setAttribute('aria-pressed', String(isKeyLocked(stateKey)));
                lockBtn.title = isKeyLocked(stateKey) ? `Unlock ${stateKey}` : `Lock ${stateKey} during Randomize & AI`;
                lockBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const grp = findLockGroupForKey(stateKey);
                    if (grp && lockedGroups[grp]) {
                        lockedGroups[grp] = false;
                        safeWriteStorage('solopass_locks', lockedGroups);
                        import('../core/state.js').then(({ LOCK_GROUP_KEYS }) => {
                            LOCK_GROUP_KEYS[grp].forEach(k => {
                                if (k !== stateKey && els[k]) lockedSliders[k] = true;
                            });
                            lockedSliders[stateKey] = false;
                            safeWriteStorage('solopass_locked_sliders', lockedSliders);
                            updateLockUI();
                            showToast(`${stateKey} unlocked 🔓`);
                        });
                        return;
                    }
                    lockedSliders[stateKey] = !lockedSliders[stateKey];
                    safeWriteStorage('solopass_locked_sliders', lockedSliders);
                    updateLockUI();
                    showToast(`${stateKey} ${isKeyLocked(stateKey) ? 'locked 🔒' : 'unlocked 🔓'}`);
                });
                stepWrap.appendChild(lockBtn);
            }

            const makeStepBtn = (label, title) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'step-btn';
                btn.textContent = label;
                btn.title = title;
                return btn;
            };
            const minusBtn = makeStepBtn('−', 'Decrease by 1 step');
            const plusBtn = makeStepBtn('+', 'Increase by 1 step');

            const nudge = (dir) => {
                if (getIsTimelinePlaying()) stopTimelinePlayback();
                const step = parseFloat(slider.step) || 1;
                const min = parseFloat(slider.min);
                const max = parseFloat(slider.max);
                const next = Math.max(min, Math.min(max, Number((state[stateKey] + dir * step).toFixed(3))));
                state[stateKey] = next;
                slider.value = next;
                render();
                pushHistory();
            };
            minusBtn.addEventListener('click', () => nudge(-1));
            plusBtn.addEventListener('click', () => nudge(1));

            headerRow.removeChild(valSpan);
            stepWrap.appendChild(minusBtn);
            stepWrap.appendChild(valSpan);
            stepWrap.appendChild(plusBtn);
            headerRow.appendChild(stepWrap);
        }

        slider.addEventListener('pointerdown', (e) => e.stopPropagation());
        slider.addEventListener('input', (e) => {
            if (getIsTimelinePlaying() && stateKey !== 'zoom') stopTimelinePlayback();
            state[stateKey] = parseFloat(e.target.value);
            scheduleRender();
        });
        slider.addEventListener('change', () => {
            if (stateKey !== 'zoom') pushHistory();
        });
        slider.addEventListener('dblclick', () => {
            if (DEFAULTS[stateKey] !== undefined) {
                state[stateKey] = DEFAULTS[stateKey];
                slider.value = DEFAULTS[stateKey];
                render();
                if (stateKey !== 'zoom') pushHistory();
                showToast(`Reset ${elId} to default`);
            }
        });
    });

    // Brand Wordmark Controls
    els.showText?.addEventListener('change', (e) => {
        state.showText = e.target.checked;
        render();
        pushHistory();
    });
    els.brandText?.addEventListener('input', (e) => {
        state.brandText = e.target.value;
        scheduleRender();
    });
    els.brandText?.addEventListener('change', pushHistory);

    // Harmonic Mutate
    document.getElementById('mutateBtn')?.addEventListener('click', () => {
        const palettes = [
            { primary: '#6b66ff', secondary: '#38bdf8' },
            { primary: '#818cf8', secondary: '#c084fc' },
            { primary: '#38bdf8', secondary: '#34d399' },
            { primary: '#6366f1', secondary: '#f472b6' },
            { primary: '#60a5fa', secondary: '#a78bfa' }
        ];
        const preAnchor = { ...state };
        const pal = palettes[Math.floor(Math.random() * palettes.length)];
        const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

        state.strokeColor = pal.primary;
        state.secondaryColor = pal.secondary;
        state.useGradient = Math.random() > 0.35;
        state.circleRadius = randInt(34, 56);
        state.ringGapDeg = Math.random() > 0.5 ? randInt(16, 68) : 0;
        state.ringRotate = state.ringGapDeg > 0 ? randInt(-45, 45) : 0;
        state.wingGap = randInt(16, 38);
        state.topWingLen = randInt(95, 160);
        state.botWingLen = Math.round(state.topWingLen * (0.58 + Math.random() * 0.24));
        state.wingSpacing = randInt(18, 34);
        state.wingAngle = Math.random() > 0.55 ? (randInt(-6, 6) * 0.5) : 0;
        state.wingCurve = Math.random() > 0.55 ? randInt(-10, 10) : 0;
        state.tripleWing = Math.random() > 0.72;
        Object.assign(state, applyLocksToState(state, preAnchor));

        syncInputsFromState();
        render();
        pushHistory();
        showToast('Generated harmonic logo variation!');
    });

    // Line cap, 3-wing, Arc Lock, Stage Background
    document.querySelectorAll('.cap-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            state.lineCap = btn.dataset.cap;
            syncInputsFromState();
            render();
            pushHistory();
        });
    });

    document.getElementById('tripleWingBtn')?.addEventListener('click', () => {
        state.tripleWing = !state.tripleWing;
        syncInputsFromState();
        render();
        pushHistory();
        showToast(state.tripleWing ? '3-Wing accent tier enabled' : '3-Wing accent tier disabled');
    });

    document.getElementById('lockNonStraightBtn')?.addEventListener('click', () => {
        state.lockNonStraight = !state.lockNonStraight;
        syncInputsFromState();
        render();
        pushHistory();
        showToast(state.lockNonStraight ? 'Arc Lock enabled: Wings stay curved/angled' : 'Arc Lock disabled');
    });

    document.querySelectorAll('.bg-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            state.bgColor = btn.dataset.bg;
            render();
        });
    });

    // Presets
    window.showToast = showToast;
    window.applyPreset = function(type) {
        if (getIsTimelinePlaying()) stopTimelinePlayback();
        const preset = PRESETS[type];
        if (!preset) return;
        Object.assign(state, {
            coreShape: 'circle',
            orbitals: 0,
            coreAura: 0,
            wingTipStyle: 'none'
        }, preset);
        syncInputsFromState();
        render();
        pushHistory();
    };

    document.getElementById('resetBtn')?.addEventListener('click', () => {
        state.encodedMessage = '';
        const cipherInput = document.getElementById('cipherMessageInput');
        if (cipherInput) cipherInput.value = '';
        window.applyPreset('reference');
        showToast('Reset to Exact Reference');
    });

    // Section Resets
    document.querySelectorAll('.reset-section-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const sec = btn.dataset.resetSection;
            const patch = SECTION_RESET_PRESETS[sec];
            if (!patch) return;
            if (getIsTimelinePlaying()) stopTimelinePlayback();
            Object.assign(state, patch);
            syncInputsFromState();
            render();
            pushHistory();
            showToast(`Reset ${sec} section to defaults ↺`);
        });
    });

    // Lock Group & Lock All Buttons
    document.querySelectorAll('.lock-group-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const grp = btn.dataset.lockGroup;
            if (!grp || !(grp in lockedGroups)) return;
            lockedGroups[grp] = !lockedGroups[grp];
            safeWriteStorage('solopass_locks', lockedGroups);
            updateLockUI();
            showToast(`${grp.charAt(0).toUpperCase() + grp.slice(1)} ${lockedGroups[grp] ? 'locked 🔒' : 'unlocked 🔓'}`);
        });
    });

    document.getElementById('toggleAllLocksBtn')?.addEventListener('click', () => {
        const nextLocked = !Object.values(lockedGroups).every(Boolean);
        Object.keys(lockedGroups).forEach(k => { lockedGroups[k] = nextLocked; });
        document.querySelectorAll('.slider-lock-btn').forEach(btn => {
            const key = btn.dataset.sliderLock;
            if (key) lockedSliders[key] = nextLocked;
        });
        safeWriteStorage('solopass_locked_sliders', lockedSliders);
        safeWriteStorage('solopass_locks', lockedGroups);
        updateLockUI();
        showToast(nextLocked ? 'All groups & sliders locked 🔒' : 'All locks cleared 🔓');
    });
    updateLockUI();

    // Motion Trail Toggle
    const motionTrailBtn = document.getElementById('motionTrailBtn');
    motionTrailBtn?.addEventListener('click', () => {
        state.motionTrail = !state.motionTrail;
        motionTrailBtn.classList.toggle('bg-sky-500/25', state.motionTrail);
        motionTrailBtn.classList.toggle('border-sky-400/50', state.motionTrail);
        motionTrailBtn.classList.toggle('text-sky-200', state.motionTrail);
        render();
        showToast(`Motion Trail ${state.motionTrail ? 'enabled ✨' : 'disabled'}`);
    });

    // Guides & Direct Canvas Drag Handles
    document.getElementById('toggleGuidesBtn')?.addEventListener('click', (e) => {
        state.showGuides = !state.showGuides;
        e.currentTarget.classList.toggle('border-indigo-400', state.showGuides);
        e.currentTarget.classList.toggle('bg-indigo-500/20', state.showGuides);
        document.getElementById('directDragHint')?.classList.toggle('hidden', !state.showGuides);
        render();
    });

    let activeDragHandle = null;
    els.svgStage?.addEventListener('pointerdown', (e) => {
        const handleEl = e.target.closest('[data-handle]');
        if (!handleEl) return;
        e.preventDefault();
        e.stopPropagation();
        if (getIsTimelinePlaying()) stopTimelinePlayback();
        activeDragHandle = handleEl.dataset.handle;
        els.svgStage.setPointerCapture?.(e.pointerId);
    });

    window.addEventListener('pointermove', (e) => {
        if (!activeDragHandle || !els.svgStage) return;
        const svgEl = els.svgStage.querySelector('svg');
        if (!svgEl) return;
        const rect = svgEl.getBoundingClientRect();
        const { width: viewW, height: viewH, cx, cy } = getSvgDimensions(state);
        const svgX = ((e.clientX - rect.left) / rect.width) * viewW;
        const svgY = ((e.clientY - rect.top) / rect.height) * viewH;

        if (activeDragHandle === 'radius') {
            state.circleRadius = Math.max(20, Math.min(72, Math.round(Math.abs(cy - svgY))));
        } else if (activeDragHandle === 'gap') {
            state.wingGap = Math.max(6, Math.min(65, Math.round(svgX - cx - state.circleRadius)));
        } else if (activeDragHandle === 'topLen') {
            state.topWingLen = Math.max(30, Math.min(190, Math.round(svgX - cx - state.circleRadius - state.wingGap)));
        } else if (activeDragHandle === 'botLen') {
            state.botWingLen = Math.max(20, Math.min(170, Math.round(svgX - cx - state.circleRadius - state.wingGap - state.botInnerInset)));
        } else if (activeDragHandle === 'wingCurve') {
            const topY = cy - state.wingSpacing / 2 + state.wingOffsetY;
            state.wingCurve = Math.max(-28, Math.min(28, Math.round((topY - svgY) * 2)));
        } else if (activeDragHandle === 'wingAngle') {
            const halfSpread = state.wingSpacing / 2;
            const leftLen = Math.max(15, state.topWingLen * (1 - (state.wingBalance || 0) / 100));
            const restX = state.circleRadius + state.wingGap + leftLen;
            const restAng = Math.atan2(-halfSpread, restX) * (180 / Math.PI);
            const curAng = Math.atan2(svgY - (cy + state.wingOffsetY), cx - svgX) * (180 / Math.PI);
            state.wingAngle = Math.max(-15, Math.min(15, Math.round((curAng - restAng) * 2) / 2));
        } else if (activeDragHandle === 'ringRotate') {
            const deg = Math.round((Math.atan2(svgY - cy, svgX - cx) * (180 / Math.PI)) / 5) * 5;
            state.ringRotate = Math.max(-180, Math.min(180, deg));
        }
        syncInputsFromState();
        scheduleRender();
    });

    const endHandleDrag = () => {
        if (activeDragHandle) {
            activeDragHandle = null;
            pushHistory();
        }
    };
    window.addEventListener('pointerup', endHandleDrag);
    window.addEventListener('pointercancel', endHandleDrag);

    initLabControls({ pushHistory, timelineApi });

    // Video Corner Bug Preview Toggle
    let isVideoBugPreview = false;
    document.getElementById('videoBugPreviewBtn')?.addEventListener('click', () => {
        isVideoBugPreview = !isVideoBugPreview;
        const btn = document.getElementById('videoBugPreviewBtn');
        const overlay = document.getElementById('videoBugMockOverlay');
        btn?.classList.toggle('border-rose-400/50', isVideoBugPreview);
        btn?.classList.toggle('text-rose-200', isVideoBugPreview);
        overlay?.classList.toggle('hidden', !isVideoBugPreview);
        if (els.svgStage) {
            els.svgStage.classList.toggle('scale-[0.38]', isVideoBugPreview);
            els.svgStage.classList.toggle('origin-bottom-right', isVideoBugPreview);
            els.svgStage.classList.toggle('translate-x-[-4%]', isVideoBugPreview);
            els.svgStage.classList.toggle('translate-y-[-6%]', isVideoBugPreview);
        }
        showToast(isVideoBugPreview ? '16:9 YouTube Corner Bug Preview active' : 'Returned to full stage preview');
    });

    // Live SVG Inspector Modal
    let lastFocusedBeforeModal = null;
    document.getElementById('inspectSvgBtn')?.addEventListener('click', () => {
        lastFocusedBeforeModal = document.activeElement;
        const previewEl = document.getElementById('svgCodePreview');
        if (previewEl) previewEl.textContent = generateSVGString(state, { forExport: false, includeGuides: false });
        document.getElementById('svgInspectorModal')?.classList.remove('hidden');
        document.getElementById('closeInspectorBtn')?.focus();
    });

    function closeSvgInspectorModal() {
        const modal = document.getElementById('svgInspectorModal');
        if (modal && !modal.classList.contains('hidden')) {
            modal.classList.add('hidden');
            if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === 'function') {
                lastFocusedBeforeModal.focus();
            }
        }
    }
    document.getElementById('closeInspectorBtn')?.addEventListener('click', closeSvgInspectorModal);
    document.getElementById('svgInspectorModal')?.addEventListener('click', (e) => {
        if (e.target.id === 'svgInspectorModal') closeSvgInspectorModal();
    });
    document.getElementById('modalCopySvgBtn')?.addEventListener('click', () => {
        copyTextToClipboard(generateSVGString(state, { forExport: false, includeGuides: false }), 'Copied formatted SVG XML!');
    });

    // Ambient Pulse Preview
    let pulseAnimId = null;
    let isPulsing = false;
    function setPulseActive(active) {
        isPulsing = active;
        const dot = document.getElementById('pulseDot');
        const btn = document.getElementById('pulseToggleBtn');
        dot?.classList.toggle('bg-indigo-400', isPulsing);
        dot?.classList.toggle('shadow-[0_0_8px_#818cf8]', isPulsing);
        dot?.classList.toggle('bg-gray-500', !isPulsing);
        btn?.classList.toggle('border-indigo-400/40', isPulsing);

        if (isPulsing) {
            const start = performance.now();
            const tick = (now) => {
                if (!isPulsing) return;
                const wave = Math.sin((now - start) / 550);
                const blur = Math.max(2, state.glowBlur + wave * 4);
                const blurEl = els.svgStage?.querySelector('feGaussianBlur');
                if (blurEl) blurEl.setAttribute('stdDeviation', blur.toFixed(1));
                pulseAnimId = requestAnimationFrame(tick);
            };
            pulseAnimId = requestAnimationFrame(tick);
        } else {
            if (pulseAnimId) cancelAnimationFrame(pulseAnimId);
            render();
        }
    }
    document.getElementById('pulseToggleBtn')?.addEventListener('click', () => setPulseActive(!isPulsing));

    // Persistent Visual Snapshot Vault (localStorage + mini-SVG thumbnails)
    const SNAPSHOT_KEY = 'solopass_snapshots_v1';
    const savedSnapshots = (() => {
        try {
            const raw = JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || '[]');
            return Array.isArray(raw) ? raw.slice(0, 16) : [];
        } catch {
            return [];
        }
    })();
    function persistSnapshots() {
        try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(savedSnapshots.slice(0, 16))); } catch {}
    }
    function renderSnapshotVault() {
        const vault = document.getElementById('snapshotVault');
        const list = document.getElementById('snapshotList');
        if (!vault || !list) return;
        if (!savedSnapshots.length) {
            vault.classList.add('hidden');
            return;
        }
        vault.classList.remove('hidden');
        list.innerHTML = '';
        savedSnapshots.forEach((snap, idx) => {
            const btn = document.createElement('button');
            btn.className = 'shrink-0 px-2 py-1 rounded-xl bg-black/50 hover:bg-white/10 border border-white/10 flex items-center gap-1.5 transition text-[10px] text-gray-200';
            const thumb = generateSVGString({ ...snap, showGuides: false, showOpticalGrid: false }, { forExport: true });
            btn.innerHTML = `<span class="inline-block w-11 h-5 overflow-hidden rounded bg-[#0d0d16] pointer-events-none">${thumb}</span><span>#${idx + 1}</span>`;
            btn.title = 'Click to load this saved snapshot';
            btn.addEventListener('click', () => {
                Object.assign(state, snap);
                const cipherInput = document.getElementById('cipherMessageInput');
                if (cipherInput) cipherInput.value = state.encodedMessage || '';
                syncInputsFromState();
                render();
                pushHistory();
                showToast(`Loaded Snapshot #${idx + 1}`);
            });
            list.appendChild(btn);
        });
    }
    renderSnapshotVault();
    document.getElementById('saveSnapshotBtn')?.addEventListener('click', () => {
        savedSnapshots.push(JSON.parse(JSON.stringify(state)));
        if (savedSnapshots.length > 16) savedSnapshots.shift();
        persistSnapshots();
        renderSnapshotVault();
        showToast(`Saved Snapshot #${savedSnapshots.length} to Vault`);
    });
    document.getElementById('clearVaultBtn')?.addEventListener('click', () => {
        savedSnapshots.length = 0;
        persistSnapshots();
        renderSnapshotVault();
        showToast('Cleared saved snapshots');
    });

    // 4-Workspace Mode Switcher (Design | Motion | Lab | Export)
    const modeOrder = ['design', 'motion', 'lab', 'export'];
    const modeMeta = {
        design: { title: '🎨 Design Studio', subtitle: 'Emblem geometry, colors & wordmark', panel: 'tabPanelStudio' },
        motion: { title: '🎬 Motion & Video Bug', subtitle: 'Phrase motion, keyframes & AI choreographer', panel: 'tabPanelAnimate' },
        lab: { title: '🧪 Cipher & Optical Lab', subtitle: 'SP2 seeds, video beacon decode & SoloSync', panel: 'tabPanelCipher' }
    };
    let currentWorkspaceMode = 'design';
    let lastEditorMode = 'design';

    function setWorkspaceMode(mode) {
        if (!modeOrder.includes(mode)) mode = 'design';
        currentWorkspaceMode = mode;
        if (mode !== 'export') lastEditorMode = mode;

        const editorWorkspace = document.getElementById('editorWorkspace');
        const exportPageView = document.getElementById('exportPageView');
        const isExport = mode === 'export';
        if (editorWorkspace) editorWorkspace.classList.toggle('hidden', isExport);
        if (exportPageView) exportPageView.classList.toggle('hidden', !isExport);

        document.querySelectorAll('.workspace-mode-btn').forEach(btn => {
            const btnMode = btn.dataset.workspaceMode;
            const active = btnMode === mode;
            btn.setAttribute('aria-selected', String(active));
            btn.setAttribute('tabindex', active ? '0' : '-1');
            if (btnMode === 'export') {
                btn.className = active
                    ? 'workspace-mode-btn flex-1 lg:flex-none px-3.5 py-1.5 rounded-xl bg-indigo-500 border border-indigo-300/70 text-xs font-semibold text-white shadow-[0_0_20px_rgba(99,102,241,0.55)] transition flex items-center justify-center gap-1.5'
                    : 'workspace-mode-btn flex-1 lg:flex-none px-3.5 py-1.5 rounded-xl bg-indigo-600/80 hover:bg-indigo-500 border border-indigo-400/40 text-xs font-semibold text-white shadow-[0_0_14px_rgba(99,102,241,0.3)] transition flex items-center justify-center gap-1.5';
            } else {
                btn.className = active
                    ? 'workspace-mode-btn flex-1 lg:flex-none px-3 py-1.5 rounded-xl bg-indigo-600/30 border border-indigo-400/50 text-xs font-semibold text-white transition flex items-center justify-center gap-1.5'
                    : 'workspace-mode-btn flex-1 lg:flex-none px-3 py-1.5 rounded-xl bg-transparent border border-transparent text-xs font-medium text-gray-300 hover:text-white hover:bg-white/5 transition flex items-center justify-center gap-1.5';
            }
        });

        if (!isExport) {
            const meta = modeMeta[mode];
            const titleEl = document.getElementById('sidebarModeTitle');
            const subEl = document.getElementById('sidebarModeSubtitle');
            if (titleEl && meta) titleEl.textContent = meta.title;
            if (subEl && meta) subEl.textContent = meta.subtitle;

            Object.entries(modeMeta).forEach(([key, info]) => {
                document.getElementById(info.panel)?.classList.toggle('hidden', key !== mode);
            });
            // Keep motion phrase input synced with cipher input
            const cEl = document.getElementById('cipherMessageInput');
            const mEl = document.getElementById('motionPhraseInput');
            if (cEl && mEl && mEl.value !== cEl.value) mEl.value = cEl.value;
        }

        window.dispatchEvent(new CustomEvent('solopass:modechange', { detail: { mode, lastEditorMode } }));
        try { localStorage.setItem('solopass_workspace_mode', mode); } catch {}
    }

    document.querySelectorAll('.workspace-mode-btn').forEach(btn => {
        btn.addEventListener('click', () => setWorkspaceMode(btn.dataset.workspaceMode));
        btn.addEventListener('keydown', (e) => {
            const idx = modeOrder.indexOf(btn.dataset.workspaceMode);
            if (idx === -1) return;
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault();
                const nextIdx = (idx + (e.key === 'ArrowRight' ? 1 : -1) + modeOrder.length) % modeOrder.length;
                const nextMode = modeOrder[nextIdx];
                setWorkspaceMode(nextMode);
                document.querySelector(`[data-workspace-mode="${nextMode}"]`)?.focus();
            }
        });
    });

    document.querySelectorAll('[data-jump-export="true"]').forEach(btn => {
        btn.addEventListener('click', () => setWorkspaceMode('export'));
    });
    document.querySelectorAll('[data-jump-motion="true"]').forEach(btn => {
        btn.addEventListener('click', () => setWorkspaceMode('motion'));
    });
    document.getElementById('backToEditorBtn')?.addEventListener('click', () => {
        setWorkspaceMode(lastEditorMode || 'design');
    });

    let initialMode = 'design';
    try {
        const savedMode = localStorage.getItem('solopass_workspace_mode');
        if (savedMode && modeOrder.includes(savedMode) && savedMode !== 'export') initialMode = savedMode;
    } catch {}
    setWorkspaceMode(initialMode);

    // Compare Peek
    const comparePeekBtn = document.getElementById('comparePeekBtn');
    let comparePreSnapshot = null;
    comparePeekBtn?.addEventListener('click', () => {
        if (!comparePreSnapshot) {
            comparePreSnapshot = { ...state };
            window.applyPreset('reference');
            comparePeekBtn.classList.add('bg-indigo-500/30', 'border-indigo-400', 'text-white');
            showToast('Comparing against Exact Reference (click again to restore)');
        } else {
            Object.assign(state, comparePreSnapshot);
            comparePreSnapshot = null;
            syncInputsFromState();
            render();
            comparePeekBtn.classList.remove('bg-indigo-500/30', 'border-indigo-400', 'text-white');
            showToast('Restored your design');
        }
    });

    // 3D Stage Tilt Parallax
    const tiltStageBtn = document.getElementById('tiltStageBtn');
    const previewWrapperEl = document.getElementById('previewWrapper');
    let isTiltEnabled = false;
    if (tiltStageBtn && previewWrapperEl) {
        tiltStageBtn.addEventListener('click', () => {
            isTiltEnabled = !isTiltEnabled;
            tiltStageBtn.classList.toggle('bg-sky-500/30', isTiltEnabled);
            tiltStageBtn.classList.toggle('border-sky-400', isTiltEnabled);
            tiltStageBtn.classList.toggle('text-white', isTiltEnabled);
            if (!isTiltEnabled) previewWrapperEl.style.transform = '';
            showToast(`3D Stage Tilt ${isTiltEnabled ? 'enabled 🪩' : 'disabled'}`);
        });
        previewWrapperEl.addEventListener('mousemove', (e) => {
            if (!isTiltEnabled) return;
            const rect = previewWrapperEl.getBoundingClientRect();
            const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
            const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
            previewWrapperEl.style.transform = `perspective(900px) rotateY(${(nx * 7).toFixed(2)}deg) rotateX(${(-ny * 7).toFixed(2)}deg)`;
        });
        previewWrapperEl.addEventListener('mouseleave', () => {
            if (isTiltEnabled) previewWrapperEl.style.transform = '';
        });
    }

    // Stage Telemetry HUD sync (event-driven, no polling)
    function updateStageHud() {
        const seedEl = document.getElementById('hudSeedBadge');
        const locksEl = document.getElementById('hudLocksBadge');
        const modeEl = document.getElementById('hudModeBadge');
        const seedVal = document.getElementById('motionSeedInput')?.value || '4829';
        if (seedEl) seedEl.textContent = `Seed #${seedVal}`;
        const activeLocks = Object.entries(lockedGroups).filter(([, v]) => v).map(([k]) => k);
        const sliderLockCount = Object.values(lockedSliders).filter(Boolean).length;
        if (sliderLockCount > 0) activeLocks.push(`${sliderLockCount}s`);
        if (locksEl) {
            locksEl.classList.toggle('hidden', activeLocks.length === 0);
            locksEl.textContent = `🔒 ${activeLocks.join(',')}`;
        }
        if (modeEl) {
            if (getIsMorphLoopActive()) modeEl.textContent = 'Morphing';
            else if (getIsTimelinePlaying()) modeEl.textContent = 'Playing';
            else modeEl.textContent = 'Ready';
        }
    }
    window.addEventListener('solopass:hud', updateStageHud);
    window.addEventListener('solopass:modechange', updateStageHud);
    document.getElementById('motionSeedInput')?.addEventListener('input', updateStageHud);
    document.getElementById('motionSeedInput')?.addEventListener('change', updateStageHud);
    updateStageHud();

    // Shortcuts & Global Keyboard Navigation
    const openShortcutsBtn = document.getElementById('openShortcutsBtn');
    openShortcutsBtn?.addEventListener('click', () => {
        showToast('Shortcuts: [1-4] Modes · [Space] Play/Pause · [R] Randomize · [M] Smooth Morph · [G] Guides · [Ctrl+S] Save');
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeSvgInspectorModal();
            document.getElementById('aiPresetsModal')?.classList.add('hidden');
            document.getElementById('userProfileModal')?.classList.add('hidden');
            if (currentWorkspaceMode === 'export') setWorkspaceMode(lastEditorMode || 'design');
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
            e.preventDefault();
            document.getElementById('undoBtn')?.click();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
            e.preventDefault();
            document.getElementById('redoBtn')?.click();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
            e.preventDefault();
            document.getElementById('quickSaveVaultBtn')?.click();
            return;
        }
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
        if (e.key === '1') setWorkspaceMode('design');
        else if (e.key === '2') setWorkspaceMode('motion');
        else if (e.key === '3') setWorkspaceMode('lab');
        else if (e.key === '4') setWorkspaceMode('export');
        else if (e.key === ' ') {
            e.preventDefault();
            if (getIsMorphLoopActive()) stopSmoothMorphLoop();
            else document.getElementById('playTimelineBtn')?.click();
        } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
            document.getElementById('aiRandomizeMotionBtn')?.click();
        } else if (e.key.toLowerCase() === 'm') {
            document.getElementById('morphLoopBtn')?.click();
        } else if (e.key.toLowerCase() === 'g') {
            document.getElementById('toggleGuidesBtn')?.click();
        } else if (e.key === '?') {
            openShortcutsBtn?.click();
        }
    });

    initBrandKit({ pushHistory });

    return {
        pushHistory,
        setPulseActive,
        stopPulse: () => { if (isPulsing) setPulseActive(false); }
    };
}
