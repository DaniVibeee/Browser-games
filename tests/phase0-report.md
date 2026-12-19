# Phase 0 — Test setup & baseline report

## Tooling

| Layer | Tool | Command |
|---|---|---|
| Rule unit tests | Vitest 2 (Vite 5 compatible) | `npm run test:unit` |
| E2E smoke (1280px desktop + 390px phone) | Playwright, system Chrome (`channel: 'chrome'`) | `npm run test:e2e` |

- Unit tests live in `tests/unit/*.test.ts` and import the pure `logic.ts` modules directly.
- E2E tests live in `tests/e2e/smoke.spec.ts`. They open every game from the home screen, start it,
  make one light interaction, save screenshots to `tests/e2e/screenshots/<project>/` and **fail on
  any `console.error` or unhandled exception**.
- The Playwright config starts the dev server on port 5180; tests clear `localStorage` on every load.

## Baseline results (before any changes)

- **Unit tests:** 102 tests — **100 pass, 2 fail** (both Solitaire foundation tests = the real bug).
- **E2E smoke:** 22 tests (11 × desktop/mobile) — **22 pass**, zero console errors while opening,
  starting and poking each game.
- Every game's money invariant is covered by a unit test (integer chips, never negative, no NaN,
  pot/chips conserved; Blackjack / Roulette verify the exact house payout delta).

## Per-game report

| Game | Works | Broken / missing (before changes) |
|---|---|---|
| **Blackjack** | Deal, hit, stand, double, dealer stands on 17, natural 3:2, push, bust, bots bet & play, multi-seat, end/cash-out refunds, table-total invariant | No split, insurance, surrender, configurable min/max bet or deck count. Low-risk logic guard missing: `stand`/`hit`/`double` would overwrite a `blackjack` status if ever sent for that seat (unreachable from the UI today, because the deal skips seats whose status isn't `playing`). |
| **Poker (Hold'em)** | Blinds, all streets, fold/check/call/raise/all-in, showdown, side pots via `totalBet`, bots, evaluator (all 9 categories + wheel), conservation of chips + bets on every action | Solo vs bots only (no rooms). Lacks the Phase-3 UI: oval table, action timer, raise presets/typed amount, all-in confirm, history/replay. |
| **Roulette** | Straight/colour/odd-even/dozen bets, 35:1 & 1:1 & 2:1 payouts, zero kills outside bets, undo/clear, host-only spin, history strip, bots, exact payout reconciliation | No racetrack/call bets, saved bets, min/max bet settings, spin timer, rebet/double. |
| **66** | 24-card deck, 6+6+trump+11 stock, follow-suit / must-trump legality, trick winner & points, marriage 20/40 awarded once, declare 66, last trick ends the deal, pot paid to the winner, bots finish games, pot conserved | Missing the full Santase layer required in Phase 3: closing the deck, 9-of-trumps swap, +10 last trick, game points 1/2/3, playing to 11, settings (auto-collect, reveal opponent points). |
| **One** | 108-card deck, colour/number/symbol matching, skip, reverse (skip with 2), draw 2, wild, wild 4, draw + reshuffle, “ONE!” call / catch / forgetting penalty, win and pot payout, 108-card conservation across bot games | No stacking, jump-in, 7-0, wild-4 challenge, direction arrow, Space-to-draw. |
| **Curling** | Fixed 120 Hz physics, launch power cap, deceleration, sweeping, collisions, house scoring, dotted trajectory preview, bot throws | Non-money game — no known bugs. |
| **Solitaire** | Deal (7 piles 1..7, top face up, 24 stock), tableau rules, stack moves + auto-flip, draw/recycle, undo, drag & drop, double-click/tap foundation attempt, win detection, win cascade code — all run without runtime errors | **BROKEN: `canPlaceOnFoundation` compares ranks backwards** (`last.r === card.r + 1`) and, with Aces stored as 14, does not wrap A → 2, so after an Ace no card can ever be added to a foundation — the game can never be won. Fixed in Phase 1 (`A → 2 → … → K` ladder) and all Phase-1 features added: Draw 1/3, hint, tap-to-move, auto-complete, saved game, stats, timer, restart deal, compact mobile bar. |
| **Fishing** | Power meter, bite window, reel zone timing, fish rarity/value logic | Non-money game — no known bugs. |
| **Tetris** | SRS rotation + wall kicks, DAS/ARR as configured, soft/hard drop, lock delay + resets, buffered input across line clears, hold, ghost, 7-bag, clear/collapse/scoring, levels every 10 lines, game over, pause | No known bugs (14 engine tests green). |
| **Ludo** | Leave yard only on 6, exact roll to enter home, capture vs safe squares, extra roll on 6, three-sixes forfeit, win detection + pot payout, gone-seat skipping, bots finish games with valid positions | Dice uses `Math.random` (Phase 4 asks for `crypto.getRandomValues`). No per-corner 3D dice, drag-to-throw, turn banner or side panel yet (Phase 4). |

## Root cause of the Solitaire breakage

`src/games/solitaire/logic.ts`:

```ts
// BEFORE (bug)
return last.s === card.s && last.r === card.r + 1;   // foundation top must be HIGHER than the card
```

Only an Ace can start a foundation, and nothing is lower than an Ace, so every subsequent
foundation move was rejected: `move(...)` returned `null`, `autoToFoundation`/`findFoundationMove`
never moved anything, and `isWon` could never become true.

**Fixed in Phase 1** — ranks are stored 2..14 with Ace = 14, so the correct rule is the ladder
`A(14) → 2 → 3 … K(13)`, same suit:

```ts
if (!last) return card.r === 14;
if (last.s !== card.s) return false;
if (last.r === 14) return card.r === 2;
return last.r < 13 && card.r === last.r + 1;
```
