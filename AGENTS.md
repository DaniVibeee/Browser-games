# Coin Table — project instructions

## Working style (user preferences — keep these)
- Ask clarifying questions when a prompt is ambiguous or asks for a redesign; confirm understanding first.
- Make a to-do list from every non-trivial prompt and update it as work completes.
- Report progress in real time (short updates between steps: doing / found / next).
- Do not commit or push git changes unless the user explicitly asks.

## What this is
Static browser-games site ("Coin Table"): 10 games, fake chips, solo-vs-bots + PeerJS rooms,
Bulgarian (default) + English. Vite + React 18 + TypeScript, plain CSS in one `src/styles.css`.

## Commands
- `npm run dev -- --port 5173 --strictPort` (dev server; Playwright uses port 5180 on its own)
- `npm run build` (tsc --noEmit + vite build)
- `npm run test:unit` / `npx vitest run` (Vitest, `tests/unit/*.test.ts`)
- `npx playwright test` (Chrome, desktop 1280×800 + mobile 390×844, `tests/e2e/*.spec.ts`)
- `npx playwright test tests/e2e/features.spec.ts --project=desktop` for fast targeted runs

## Architecture rules
- Every game: `src/games/<id>/logic.ts` = pure rules (`state + action → new state`, no React/DOM),
  `ui.tsx` = rendering + dispatching only. Same reducer runs under `core/LocalGame.tsx` (solo) and
  `screens/RoomPlay.tsx` (PeerJS rooms).
- Settings: `src/types.ts` (`*Settings`), `src/games/settings.ts` (defaults/sanitize/describe),
  UI in `src/screens/Setup.tsx`.
- i18n: add every key to BOTH `src/i18n/en.ts` and `src/i18n/bg.ts` (Bulgarian is default; keep BG
  copy natural, not machine-translated).
- Design tokens + `--motion` multiplier live in `src/styles.css`; new CSS is appended at the bottom.
  Respect `prefers-reduced-motion`. Icons come from `lucide-react` only.
- localStorage keys: `cointable.prefs.v1`, `cointable.gamestats.v1`, `cointable.roulette.favorites.v1`,
  `cointable.solitaire.*.v2`.
- Existing e2e tests rely on selectors/text: keep `.game-card`, `.btn.primary.lg.block`, `.bj-chip`,
  `.bj-table-notes`, `.pk-actionbar`, `.pk-raise-presets`, `.rt-side .rt-chips`, `.rt-cell`,
  `.rt-out.red`, `.one-dir-arrow`, `.ludo-board`, `.ludo-piece.movable`, `.ludo-roll-btn`,
  `.sol-slot.stock`, `.sol-pile .sol-card`, Russian/Bulgarian button names (`Раздай`, `Завърти`,
  `Хвърли зара`, …). Update tests when a deliberate UI change breaks them.
- Tests: `tests/phase5-report.md` documents the feature matrix. Keep `tests/unit` deterministic
  (use the injected RNG seams: `__setPokerRngForTest`, `__setDieRngForTest`).
- PeerJS room e2e (`tests/e2e/rooms.spec.ts`) needs internet access to the public broker.

## Conventions
- Card hands / tables should read like the real game (see user's layout asks).
- Keep the "casino lounge" palette (felt green-black, brass-gold `--gold`/`--accent`, Playfair Display
  + Inter) but prefer floating corner controls over wide top bars.
- Verify UI changes with a real screenshot at 390 px and 1280 px before calling them done.
