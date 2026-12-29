/**
 * Lab & Message-to-Motion Controls:
 * Geometric Cipher, SP2- Seed Codec, Video Beacon Decoder, and Phrase-to-Motion Composer.
 */
import { state, escapeXml } from '../core/state.js';
import { decodeSeedDetailed, encodeStateToCode } from '../core/seed.js';
import { encodeMessageToState } from '../core/cipher.js';
import { buildStealthMessageTimeline, buildBeaconMessageTimeline } from '../core/message-motion.js';
import { generateSVGString } from '../core/geometry.js';
import { createSeededRng, generateCandidate, mutateState } from '../core/grammar.js';
import { selectDiverseTop } from '../core/scorer.js';
import { render, syncInputsFromState, showToast } from './render.js';
import { copyTextToClipboard } from '../export/exporters.js';

export function initLabControls({ pushHistory, timelineApi }) {
    const {
        getIsTimelinePlaying,
        getMotionTimeline,
        setMotionTimeline,
        stopTimelinePlayback,
        stopSmoothMorphLoop
    } = timelineApi;

    const cipherInputEl = document.getElementById('cipherMessageInput');
    const motionPhraseEl = document.getElementById('motionPhraseInput');

    // Sync Lab Cipher input <-> Motion Phrase input
    cipherInputEl?.addEventListener('input', () => {
        if (motionPhraseEl && motionPhraseEl.value !== cipherInputEl.value) {
            motionPhraseEl.value = cipherInputEl.value;
        }
    });
    motionPhraseEl?.addEventListener('input', () => {
        if (cipherInputEl && cipherInputEl.value !== motionPhraseEl.value) {
            cipherInputEl.value = motionPhraseEl.value;
        }
    });
    motionPhraseEl?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') document.getElementById('animateMessageBtn')?.click();
    });

    // Geometric Cipher
    document.getElementById('encodeMessageBtn')?.addEventListener('click', () => {
        const val = cipherInputEl?.value || '';
        const res = encodeMessageToState(val, state);
        if (!res.ok) {
            showToast(res.error, 'error');
            return;
        }
        syncInputsFromState();
        render();
        pushHistory();
        showToast(`Encoded "${res.message}" into geometry & SP2 code!`);
    });

    cipherInputEl?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') document.getElementById('encodeMessageBtn')?.click();
    });

    document.getElementById('clearCipherBtn')?.addEventListener('click', () => {
        state.encodedMessage = '';
        if (cipherInputEl) cipherInputEl.value = '';
        if (motionPhraseEl) motionPhraseEl.value = '';
        render();
        pushHistory();
        showToast('Cleared embedded cipher message');
    });

    // Message-to-Motion Composer
    document.getElementById('animateMessageBtn')?.addEventListener('click', () => {
        const msg = motionPhraseEl?.value || cipherInputEl?.value || '';
        const styleMode = document.getElementById('messageAnimStyleSelect')?.value || 'cyberMorph';
        const res = styleMode === 'beacon'
            ? buildBeaconMessageTimeline(msg, state, { anchorState: state })
            : buildStealthMessageTimeline(msg, state, { style: styleMode, anchorState: state });

        if (!res.ok) {
            showToast(res.error, 'error');
            return;
        }
        if (getIsTimelinePlaying()) stopTimelinePlayback();
        stopSmoothMorphLoop(true);
        state.encodedMessage = res.message;
        if (cipherInputEl) cipherInputEl.value = res.message;
        if (motionPhraseEl) motionPhraseEl.value = res.message;
        setMotionTimeline(res.timeline);
        syncInputsFromState();
        render();
        pushHistory();
        document.getElementById('modeBtnMotion')?.click();
        document.getElementById('playTimelineBtn')?.click();
        showToast(`Animated "${res.message}" (${res.frameCount} keyframes · ${styleMode === 'beacon' ? 'CRC-8 Beacon' : styleMode})`);
    });

    // Video Clip Beacon Decoder
    document.getElementById('decodeVideoFileInput')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const statusEl = document.getElementById('videoDecodeStatus');
        const box = document.getElementById('decodedMessageBox');
        const textEl = document.getElementById('decodedMessageText');
        if (statusEl) statusEl.textContent = 'Scanning video...';

        const ChannelCtor = window.SoloSyncChannel;
        if (!ChannelCtor) {
            showToast('SoloSync optical decoder is unavailable', 'error');
            return;
        }
        const decoderChannel = new ChannelCtor();
        const res = await decoderChannel.decodeVideoFile(file, {
            onProgress: (pct) => {
                if (statusEl) statusEl.textContent = `Scanning ${pct}%`;
            },
            onError: (msg) => {
                if (statusEl) statusEl.textContent = 'Decode error';
                showToast(msg, 'error');
            }
        });
        e.target.value = '';

        if (res.ok && res.text) {
            if (statusEl) statusEl.textContent = `Decoded ${res.byteCount}B`;
            if (box && textEl) {
                box.classList.remove('hidden');
                textEl.textContent = res.text;
            }
            showToast(`Recovered hidden message: "${res.text}"`);
        } else if (res.ok) {
            if (statusEl) statusEl.textContent = 'No beacon frames found';
            showToast('No SoloSync CRC-8 beacon frames detected in clip', 'error');
        }
    });

    // Offscreen CRC-8 Beacon Verifier
    document.getElementById('verifyBeaconBtn')?.addEventListener('click', async () => {
        const statusEl = document.getElementById('videoDecodeStatus');
        const box = document.getElementById('decodedMessageBox');
        const textEl = document.getElementById('decodedMessageText');
        const tl = getMotionTimeline();
        const DecoderCtor = window.SoloSyncCVDecoder;
        const GridApi = window.SoloSyncGrid;
        if (!DecoderCtor || !GridApi || !tl?.keyframes?.length) {
            showToast('Generate a Decodable Beacon timeline first', 'error');
            return;
        }
        if (statusEl) statusEl.textContent = 'Verifying frames...';
        const canvas = document.createElement('canvas');
        canvas.width = 600;
        canvas.height = 220;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const cvDecoder = new DecoderCtor();
        const bytes = [];

        for (let i = 0; i < tl.keyframes.length; i++) {
            const kfState = { ...state, ...tl.keyframes[i].state, showText: false };
            const grid = GridApi.generateGridMarkup(600, 220, kfState._clockBit ?? (i % 2), i);
            const svgMarkup = generateSVGString(kfState, { forExport: true, includeGuides: false, opticalGridMarkup: grid });
            const url = URL.createObjectURL(new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' }));
            await new Promise((resolve) => {
                const img = new Image();
                img.onload = () => {
                    ctx.fillStyle = '#0d0d16';
                    ctx.fillRect(0, 0, 600, 220);
                    ctx.drawImage(img, 0, 0, 600, 220);
                    URL.revokeObjectURL(url);
                    resolve();
                };
                img.onerror = () => {
                    URL.revokeObjectURL(url);
                    resolve();
                };
                img.src = url;
            });
            const res = cvDecoder.decodeCanvas(canvas, true);
            if (res && res.locked && res.bytes && typeof res.bytes.b0 === 'number') {
                bytes.push(res.bytes.b0);
            }
        }

        const recovered = new TextDecoder().decode(new Uint8Array(bytes));
        if (recovered) {
            if (statusEl) statusEl.textContent = `CRC-8 OK (${bytes.length}/${tl.keyframes.length})`;
            if (box && textEl) {
                box.classList.remove('hidden');
                textEl.textContent = recovered;
            }
            showToast(`Beacon verified: "${recovered}" (${bytes.length}/${tl.keyframes.length} frames)`);
        } else {
            if (statusEl) statusEl.textContent = 'Verify failed (not a Beacon?)';
            showToast('No CRC-8 Beacon bytes recovered — select Decodable Beacon first', 'error');
        }
    });

    // SP2- Seed Copy & Decode
    document.getElementById('copySeedBtn')?.addEventListener('click', () => {
        const code = document.getElementById('vectorSeedCode')?.value;
        if (code) copyTextToClipboard(code, 'Copied live SP2 Vector Seed!');
    });

    document.getElementById('decodeSeedBtn')?.addEventListener('click', () => {
        const input = document.getElementById('vectorSeedCode')?.value || '';
        const res = decodeSeedDetailed(input, state);
        if (res.ok) {
            if (cipherInputEl) cipherInputEl.value = state.encodedMessage || '';
            if (motionPhraseEl) motionPhraseEl.value = state.encodedMessage || '';
            syncInputsFromState();
            render();
            pushHistory();
            showToast(state.encodedMessage
                ? `Decoded Seed & Secret Message: "${state.encodedMessage}"`
                : 'Loaded design from SP2 Vector Seed!');
        } else {
            showToast(res.error || 'Invalid SP2 seed format.', 'error');
        }
    });

    document.getElementById('vectorSeedCode')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') document.getElementById('decodeSeedBtn')?.click();
    });

    // Zero-AI Batch & Mutate Factory
    const batchGridEl = document.getElementById('batchGalleryGrid');
    const batchStatusEl = document.getElementById('batchStatusText');
    const batchArchetypeEl = document.getElementById('batchArchetypeSelect');
    const batchCountEl = document.getElementById('batchCountSelect');
    const batchSeedEl = document.getElementById('batchSeedInput');

    function runBatchGeneration(mode = 'batch') {
        if (!batchGridEl) return;
        const count = Math.max(2, Math.min(12, parseInt(batchCountEl?.value || '6', 10) || 6));
        const archetype = batchArchetypeEl?.value || 'all';
        const rawSeed = (batchSeedEl?.value || '').trim();
        const seedStr = rawSeed || `${mode}-${Date.now().toString(36)}`;
        const rng = createSeededRng(seedStr);
        const poolSize = Math.max(count * 4, 24);
        const pool = [];

        const baseSnapshot = { ...state, ringGapDeg: 0, ringRotate: 0 };
        for (let i = 0; i < poolSize; i++) {
            pool.push(mode === 'mutate'
                ? mutateState(baseSnapshot, rng)
                : generateCandidate(rng, { archetype, brandText: state.brandText || 'SOLOPASS' }));
        }

        const winners = selectDiverseTop(pool, count, {
            minDistance: mode === 'mutate' ? 0.25 : 0.48,
            bgHex: '#0a0a14'
        });

        batchGridEl.innerHTML = '';
        winners.forEach((item) => {
            const thumbSvg = generateSVGString(item.state, { forExport: true, includeGuides: false });
            const seedCode = encodeStateToCode(item.state);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'group text-left rounded-xl bg-[#0a0a14] hover:bg-violet-950/40 border border-white/10 hover:border-violet-400/60 p-2 transition flex flex-col gap-1.5';
            btn.title = `Click to load ${item.archetypeLabel} (${seedCode})`;
            btn.innerHTML = `
                <div class="w-full h-16 flex items-center justify-center overflow-hidden [&_svg]:w-full [&_svg]:h-full [&_svg]:max-h-16">${thumbSvg}</div>
                <div class="flex items-center justify-between gap-1 text-[9px]">
                    <span class="text-gray-300 group-hover:text-white truncate">${escapeXml(item.archetypeLabel)}</span>
                    <span class="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 font-mono shrink-0">${item.quality.score}</span>
                </div>
            `;
            btn.addEventListener('click', () => {
                if (getIsTimelinePlaying()) stopTimelinePlayback();
                stopSmoothMorphLoop(true);
                Object.assign(state, item.state, { ringGapDeg: 0, ringRotate: 0 });
                syncInputsFromState();
                render();
                pushHistory();
                showToast(`Loaded ${item.archetypeLabel} (score ${item.quality.score})`);
            });
            batchGridEl.appendChild(btn);
        });

        if (batchStatusEl) {
            batchStatusEl.textContent = `${winners.length}/${poolSize} · ${rawSeed ? seedStr : mode}`;
        }
        showToast(mode === 'mutate'
            ? `Generated ${winners.length} closed-ring mutations`
            : `Generated ${winners.length} scored logos from ${poolSize} candidates`);
    }

    document.getElementById('generateBatchBtn')?.addEventListener('click', () => runBatchGeneration('batch'));
    document.getElementById('mutateCurrentBtn')?.addEventListener('click', () => runBatchGeneration('mutate'));
}
