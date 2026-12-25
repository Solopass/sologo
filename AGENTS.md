# SOLOPASS Vector Studio — Agent Notes

## Design Rules
- **Center ring gaps (`ringGapDeg`)**: Keep `ringGapDeg: 0` (closed circle) on static logos, presets, and emblems. Only use `ringGapDeg > 0` for **animated** logos where the ring is actively spinning (animated `ringRotate`).
- **Existing presets with gaps**: Built-in presets `minimal`, `plasma`, `bloom`, `hologram`, `glitch`, and `aggressive` currently include non-zero `ringGapDeg`. Don't use them as-is for static logos — either skip them or explicitly override `ringGapDeg: 0, ringRotate: 0`.

## Testing & Verification
- Unit tests: `bun cli.js test` (same suite as `tests/test.html` and `.github/workflows/test.yml`).
- Note: `cli.js gif`, `cli.js pack`, and `tests/browser-smoke.mjs` require Playwright Chromium (`chrome-headless-shell`).
- Repo branch rule: public repo — ship changes to `dev` using `ship`.
