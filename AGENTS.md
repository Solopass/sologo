# SOLOPASS Vector Studio — Agent Notes

## Design Rules
- **Center ring gaps (`ringGapDeg`)**: Keep `ringGapDeg: 0` (closed circle) on static logos, presets, and emblems. Only use `ringGapDeg > 0` for **animated** logos where the ring is actively spinning (animated `ringRotate`).

## Testing & Verification
- Unit tests: `bun cli.js test` (same suite as `tests/test.html` and `.github/workflows/test.yml`).
- Note: `cli.js gif`, `cli.js pack`, and `tests/browser-smoke.mjs` require Playwright Chromium (`chrome-headless-shell`).
- Repo branch rule: public repo — ship changes to `dev` using `ship`.
