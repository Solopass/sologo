# SOLOPASS Vector Studio — Agent Notes

## Design Rules
- **Center ring gaps (`ringGapDeg`)**: Always keep `ringGapDeg: 0, ringRotate: 0` (closed circle). The AI must never generate open circles.
- **Built-in and AI presets**: All built-in presets in `core/state.js`, `ai/copilot.js`, and `ai_presets.json` use closed rings (`ringGapDeg: 0, ringRotate: 0`).

## Testing & Verification
- Unit tests: `bun cli.js test` (same suite as `tests/test.html` and `.github/workflows/test.yml`).
- Note: `cli.js gif`, `cli.js pack`, and `tests/browser-smoke.mjs` require Playwright Chromium (`chrome-headless-shell`).
- Repo branch rule: public repo — ship changes to `dev` using `ship`.
