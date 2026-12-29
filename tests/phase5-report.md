# Phase 5 — completeness pass report

This pass closed the gaps left after the original Phase 3/4 work (features that were missing,
placeholder or only half-wired) and ran the full verification matrix. Everything below was run
on the real app (Vite dev server + Google Chrome) on 2026-12-29.

## Verification summary

| Check | Result |
|---|---|
| `npm run build` (tsc --noEmit + vite build) | passes |
| Vitest unit suite (`tests/unit/*.test.ts`) | **13 files / 220 tests passed** |
| Playwright e2e (`tests/e2e/*.spec.ts`, desktop 1280×800 + mobile 390×844) | **108 tests: 107 passed, 1 skipped (rooms runs once by design)** |
| Console / page errors during all e2e runs | none |

New e2e files: `tests/e2e/features.spec.ts` (new table features, 7 tests × 2 viewports) and
`tests/e2e/rooms.spec.ts` (real two-context PeerJS room: create → join → ready → start → roll
sync → disconnect grace → forfeit → results).

Also fixed a pre-existing unit-test flake found while re-running the suite: the Blackjack
"rejects invalid bets and deals once every seat has bet" test did not allow the `insurance` phase
that opens when the dealer's up-card is an Ace under default rules.

## What was missing / wrong → what I did

| Game | Feature | Status | What I fixed / built |
|---|---|---|---|
| Blackjack | Split | ✅ | New `BjHand[]` per seat (2–4 hands) with `canSplit`, pair + any ten-value cards, split aces one card & auto-stand, double after split, sequential hand play, per-hand settlement, 21 after split pays even money. Unit tests (8) cover all of it; action bar always exposes **Split (P)**. |
| Blackjack | Pre-deal bet controls | ✅ | Rebuilt the betting tray: tap casino chips to add, **Clear / Undo / Double bet / Rebet**, All-in chip, staged bet spot with stacked chip visuals. e2e covers add → undo → double → clear → deal. |
| Blackjack | Hand stats | ✅ | Session stats strip (rounds / wins / losses / pushes / blackjacks) tallied on every settled round. |
| Poker | Four-color deck | ✅ (was a placebo) | The old "four-color deck" only reordered the deck before shuffling and had no UI control. Now `suitColor()` colours hearts red, diamonds blue, clubs green, spades black; `PlayingCard`/`FlippableCard` honour it; lobby has a **Deck style** Standard / Four-color switch; unit test asserts all four suits are distinct and that it is a rendering style only. |
| Poker | Sit-out | ✅ | `sitOut` action + `sittingOut` seat flag: folds the current hand, keeps chips, skips future hands, the host cannot deal with fewer than two eligible players, and the player returns with "Sit back in". Unit + e2e covered. |
| Poker | Quick emotes | ✅ | Host-authoritative `emote` action with a 6-emoji allowlist, animated bubble on the seat, synced through rooms. Unit + e2e. |
| Poker | Chips to pot / winner animation | ✅ | Measured chip flights from each seat pod to the pot when chips go in, and from the pot to the winner at hand end (skipped with reduced motion). |
| Poker | Random-tie test flake | ✅ | Added `__setPokerRngForTest`; the all-in heads-up test uses a fixed seed (no more 500/500 split flake). |
| Roulette | Racetrack | ✅ | 37-pocket strip in physical European wheel order; tap a number to place a 5-chip neighbour bet (2 each side). Chips show on the pocket; winning targets glow. |
| Roulette | Call bets | ✅ | Voisins du Zéro (9 chips), Tiers du Cylindre (6), Orphelins (5) with the exact classic split/street placements. Unit tests prove the house edge of every call bet equals 1/37 and payouts match the classic chip math (e.g. Voisins returns 24/18 per pack). |
| Roulette | Favourites | ✅ | Save the current bet layout to `localStorage`, one-tap re-place, remove with ×. e2e covers save + replay. |
| Roulette | Rebet / Double | ✅ | Last spin's layout is remembered; Rebet / Double are enabled in the next betting round when the felt is clear. |
| 66 | First to 11 match | ✅ (was dead logic) | Match play is now real: hands award 1/2/3 game points, `handOver` phase + host "Deal next hand" (`nextHand`), the lead alternates, the pot is paid once to the match winner, and the table shows a match scoreboard + between-hands panel. Lobby exposes **Match to 11 / Single hand** and **Q+King / Queen only**. Legacy single-hand mode kept for old direct callers/tests. |
| One | Draw stacking | ✅ | Host toggle; +2 stacks on +2 and +4 on +4, the penalty travels with the turn, the draw pile shows the running count, the victim draws the whole stack. |
| One | Jump-in | ✅ | Host toggle; play an identical non-wild card out of turn; highlighted with a ↯ marker; reducer enforces it. |
| One | 7-0 | ✅ | Host toggle; a 7 pauses for a swap target (bots choose the opponent with the fewest cards), a 0 rotates all active hands in play direction. |
| One | Wild +4 challenge | ✅ | Host toggle; the victim can challenge +4: a guilty player (held a card of the current colour) draws 4, an honest player makes the doubter draw 6. Bots prefer honest plays. |
| One | 5-second ONE! window | ✅ (was instant/cosmetic) | Real 5 s window with a draining timer: `oneTimeout` action penalises the human who forgets, bots now wait 5 s before calling One (`nextDelay`), so opponents can catch them; Catch stays available during the window. Unit + e2e covered. |
| Ludo | Pip dice | ✅ | Die faces with pips in every base (active one highlighted and wobbling) and on the roll control. |
| Ludo | Entry arrows | ✅ | Directional SVG arrows on the four start squares, rotated along the travel path. |
| Ludo | Home-progress side info | ✅ | Per-seat 4-pip home progress + yard count instead of a plain text string. |
| All | BG copy | ✅ | Fixed mistranslations/typos (`rt.cold`, `rt.callBets`, `pk.presetHalfPot/TwoThirdsPot/Pot`, `one.dirArrow`, `one.bigOneHint`, etc.) and added EN/BG strings for every new control. |
| All | UX / accessibility | ✅ | House-rule toggle switches, touch-target sizing for new controls on coarse pointers, reduced-motion disables the new animations, tabular numerals, screenshots reviewed at 390 px and 1280 px (fixed mobile bet-tray height, wrapped racetrack, 66 action row overflow). |

## Test coverage added in this pass

- **Unit** (+31 tests): blackjack split (pair, ten-value, sequential play, split aces, double after
  split, even-money 21, re-split to four hands, chip conservation); roulette call bets (wheel order,
  neighbours, number sets, 1/37 edge, payouts, validation, win conservation); One house rules
  (stacking, challenge guilty/innocent/accept, 7-0 swap/rotate, jump-in, oneTimeout, bot delay,
  full bot games with all rules on keeping 108 cards); 66 match play (handOver, next hand redeal,
  match end, full bot matches to 11); poker (sit-out, emote allowlist, seeded all-in); poker deck
  styles.
- **E2E** (feature suite, 7 scenarios × desktop/mobile): blackjack bet tray, blackjack action bar +
  shortcuts, roulette racetrack/call/favourites/rebet, 66 match scoreboard + lobby settings, One
  house-rule toggles, Poker four-color + sit-out + emotes, Ludo pip dice/arrows/progress.
- **E2E** (rooms, 1 scenario): real PeerJS create/join/ready/start, host roll synced to guest,
  guest drop → connection-lost banner → 20 s grace → forfeit → results table (host +100, guest −100).

## UI / layout pass (follow-up round)

| Area | Change |
|---|---|
| Global chrome | Full-width sticky header removed; logo floats top-left (always returns to the main menu, including mid-game), sound/settings/language float top-right; screens clear the floating controls with top padding; in-game GameBar is compact and play screens widen to 1280px so boards get the space. Route changes scroll to top (Setup screens are long). |
| Poker | Dashed gold ring replaced by a real oval felt table (wooden rail, seats across the top, board + pot centred, hero hole cards (`pcard.xl`) bottom-centre with seat badge, controls in a compact panel). |
| Blackjack | Tall felt table with wooden rail, arched dealer top-centre, player pod bottom-centre with larger cards (lg in solo, md multi/split), shoe indicator pinned top-right. |
| 66 | Opponent fan at the top, stock/trump/trick in the centre, your hand large at the bottom inside the table; toolbar panel below. |
| One | Opponents at the top, pile/deck centred, your hand (bigger cards) at the bottom inside the table; controls panel below. |
| Roulette | Desktop: big wheel (340px) on the left with balance/stake, history, hot/cold, result and the spin button; full betting cloth (numbers, 12-col outside bets, racetrack, call bets, favourites, chip selector, Undo/Clear/Rebet/Double) on the right. Tablet/phone: wheel stays the hero on top, cloth stacks below. |
| Ludo | Picture-style geometry in the casino palette: octagonal coloured yards with white sockets, blue TL / red TR / yellow BR / green BL, matching home lanes with ring detail, solid start squares + entry arrows, centre triangles re-oriented, pip dice; legal destination cells pulse; movable tokens can be dragged and dropped onto a destination (snap radius, `.dragging` state, click/tap still works). View-only colour remap keeps all logic/unit tests untouched. |
| Tetris | `W` rotates clockwise; `A/D` move; `S` soft drop; WASD added to preventDefault list; soft drop now has its own accumulator (banked gravity time is discarded while ↓/S is held) so it falls at a steady 34 ms/cell instead of occasional burst drops. Controls copy updated EN/BG. New unit test proves no burst after banking gravity and identical repeat windows. |
| Solitaire | Solid opaque card faces (`#fff`) and backs (`#2f5aa8`) so no translucent artifacts; waste slivers left as-is per user instruction. |
| Deslop | `--ease-spring` overshoot replaced with a smooth expo ease-out (`--ease-out-expo`); Home eyebrow/kicker line removed; detector now reports only the intentional Ludo dice wobble. |

New e2e in `features.spec.ts` (× desktop/mobile unless noted): Ludo drag-and-drop onto a glowing
destination, logo → main menu from mid-game, table-layout assertions (hands inside tables, roulette
two-column grid on desktop, fixed floating header), Tetris WASD smoke.

## Known limitations / not done

- Ludo optional turn timer and rematch button were not added (the results modal already offers
  "Play again", which restarts the game).
- Blackjack split is fully covered by unit tests; the e2e suite checks the Split control and
  shortcuts but does not force a dealt pair (the shuffle is random and Vite consumes `Math.random`).
- The room e2e needs internet access to the public PeerJS broker.
- Screenshots for the existing smoke/Solitaire suites are stored under
  `tests/e2e/screenshots/` (gitignored) and refreshed by the smoke run.
