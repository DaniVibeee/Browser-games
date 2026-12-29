# Coin Table

A static collection of ten browser games played with **fake coins** (no real money, ever).
Built with Vite + React + TypeScript and plain CSS. Deployable to Vercel with zero backend —
multiplayer runs peer-to-peer over WebRTC via PeerJS.

## Games

| # | Game | Mode | Money |
|---|------|------|-------|
| 1 | Blackjack | solo vs bots, multiplayer | bet from session chips |
| 2 | Sixty-six (66) | solo vs bot, 2-player rooms | starting chips + stake → pot |
| 3 | Poker (Texas Hold'em) | solo vs bots (2–6) | session stack |
| 4 | Curling | solo vs bot (2 teams) | free |
| 5 | Solitaire (Klondike) | solo | free |
| 6 | One (UNO-style, own design) | solo vs bots, multiplayer | starting chips + stake → pot |
| 7 | Roulette (European, single zero) | solo (optional bots), multiplayer | bet from session chips |
| 8 | Fishing | solo | earns coins |
| 9 | Tetris | solo | free |
| 10 | Не се сърди човече (Ludo) | solo vs bots, multiplayer | starting chips + stake → pot |

## Money model

- There is **no shared wallet**. Every game has its own independent chips and its own
  lifetime record (`cointable.gamestats.v1` in `localStorage`).
- The host (or the solo player) picks the **starting chips** for the session —
  presets 500 / 1,000 / 5,000 / 10,000 or a custom amount — and the per-game table rules:
  - **Blackjack**: min/max bet, 1–8 decks, dealer stands/hits soft 17, 3:2 or 6:5 blackjack,
    insurance, surrender.
  - **Poker**: small/big blind, blind doubling every N hands, action timer, rebuys.
  - **Roulette**: minimum bet, max per straight-up number, max per outside bet, spin timer.
- **Bet games** (Blackjack, Poker, Roulette): you play with your session stack and can cash out
  between rounds. 0 chips means you sit out as a spectator (Poker can allow rebuys, which are
  counted against the session profit).
- **Pot games** (66, One, Ludo): everyone starts with the starting chips and puts an equal
  **stake** into the pot; the winner takes the pot and every player keeps their remaining stack
  (profit is zero-sum).
- **Fishing** earns chips with no stake.
- Every session ends on a **results screen** with a per-player table (start / end / profit) and
  the game's lifetime total. All chip math is integer and conservation is covered by unit tests.

## Multiplayer

- The host creates a room; PeerJS registers a peer with the id `cointable-XXXXX`, where `XXXXX`
  is a random 5-character code (letters/digits, no look-alikes). Friends join with that code.
- The **host is authoritative**: it owns the game state, the table settings and the starting
  chips (broadcast with the lobby), applies every action through a pure reducer and broadcasts
  the new state. Clients only send actions and render state.
- **Disconnects** get a 20-second grace period: the seat stays in the game, everyone sees a
  “connection lost” banner, and a short network blip recovers on its own. If the grace period
  expires the seat folds/forfeits in the module (remaining players continue; pot games award
  the pot). Clients also wait briefly for a dropped link to recover before settling. If the host
  leaves, clients settle with their last known chips and see the room closed.

## Architecture

```
src/
  main.tsx                 app bootstrap + providers (prefs, i18n, wallet, toasts)
  App.tsx                  screen router (home → setup → play)
  fonts.css                @font-face for the self-hosted variable fonts
  styles.css               design tokens, components, per-game styles, motion
  i18n/                    bg + en dictionaries, useI18n hook (default: bg)
  settings/                PrefsContext (animation speed, sound, volume, Tetris DAS/ARR)
  sound/                   tiny WebAudio synth — all SFX are generated, no audio files
  chips/                   per-game lifetime stats + formatting (no shared wallet)
  net/                     PeerJS transport: HostRoom / ClientRoom + protocol types
  ui/                      Button, Card, Modal, Toast, Tooltip, WalletDisplay,
                           SettingsModal, CountUp, PlayingCard/FlippableCard, GameIcon
  screens/                 Home, Setup, Play (session + results), RoomPlay (lazy-loaded)
  games/
    core/                  shared types, cards, rng, LocalGame (bot driver)
    blackjack/  sixtysix/  poker/  curling/  solitaire/
    one/        roulette/  fishing/  tetris/  ludo/
      logic.ts             pure rules (state + action → new state)
      ui.tsx               rendering + input only
public/fonts/              Inter + Playfair Display (cyrillic / latin / latin-ext)
```

Every game keeps its rules in `logic.ts` as **pure functions** (state + action → new state) with
no React or DOM inside, so the rules can be reasoned about and tested independently of the UI.
`ui.tsx` only renders state and dispatches actions. `core/LocalGame` drives bots for solo play,
`screens/RoomPlay` drives the same reducer across the network — one implementation, two transports.
PeerJS only loads when someone opens or joins a room (code-split chunk).

## Design system & feel

- **Direction:** dark "casino lounge" — deep green-black felt, brass-gold accent, warm neutral type.
- **Tokens** in `styles.css` (`:root`): palette, 4pt spacing scale, radii, elevation, `--dur-*`
  durations and `--ease-*` curves, plus a `--motion` multiplier driven by the animation setting.
- **Type:** Playfair Display (display serif, includes Cyrillic) + Inter (UI), self-hosted as
  variable woff2 subsets with `font-display: swap`; all money/score values use tabular figures.
- **Icons:** one set (`lucide-react`) everywhere, no emojis.
- **Components:** `Button` (primary/gold/danger/ghost, hover/pressed/focus/disabled), `Card`,
  `Modal` (portal, focus trap, Escape to close, scroll lock, focus restore), `Toast`, `Tooltip`,
  `WalletDisplay` (count-up), `CountUp`, `SettingsModal`.
- **Settings** (gear in the header): language, animation speed (full / fast / off — also honours
  `prefers-reduced-motion`), sound + volume, and Tetris DAS/ARR. Stored in `localStorage`.
- **Sound:** generated with WebAudio (deal, flip, chip, dice, line clear, win/lose …), starts only
  after the first user gesture; mute toggle in the header, volume in settings.

### Game feel highlights

- **Tetris** — fixed 120 Hz simulation loop, own key handling with DAS/ARR (adjustable), **WASD + arrows**
  (W/↑/X rotate clockwise, Z/Ctrl counter-clockwise, A/D move, S/↓ soft drop with its own steady
  accumulator so it never bursts, Space hard drop, C/Shift hold),
  SRS wall kicks, 500 ms lock delay with move resets, buffered one-shot inputs during line clears,
  ghost piece, hold, 7-bag; canvas renderer with cell gloss, lock flash, line-clear flash/collapse
  and level-up pulse; touch buttons with press-and-hold plus swipe/tap gestures on the board.
- **Curling** — fixed 120 Hz physics, trajectory preview dotted along the predicted path with a
  landing ring, power ring, sweep button, bot opponent.
- **Cards (Blackjack / Poker / 66 / One)** — staggered deals, 3D hole-card flip, flipping board
  cards, slide-in tricks, winning-hand glow, hand fan with hover lift, action-card flash, wild
  colour picker modal. Room clients apply deterministic actions optimistically.
- **Roulette** — eased wheel spin with a ball that orbits and drops into the pocket, bouncing
  chips, winning bets highlighted.
- **Ludo** — reference-picture board geometry in the casino palette (octagonal coloured yards with
  white sockets, blue TL / red TR / yellow BR / green BL, matching coloured home lanes, entry arrows,
  pip dice), dice shake, pieces travel hop-by-hop along the path (captures arc back to the yard),
  legal destinations pulse, and movable pieces can be **dragged and dropped** onto a glowing
  destination (or tapped).
- **Solitaire** — rebuilt Klondike: board sized from CSS variables so 7 columns fit any screen (390px included), self-drawn SVG cards (classic pip layouts, court figures, blue patterned back), 3-card waste fan with only the top card playable, unassigned foundations (first Ace claims a pile), pointer-capture drag with grab offset kept under the cursor and a fixed rAF overlay (stacks keep their spacing, snap back on invalid drops), click auto-move (single / double / off) with shake on no legal move, draw 1 / draw 3, unlimited undo (Ctrl+Z) with fly-back animation, hint, auto-complete, deal/draw/flip animations, K-completes-foundation glow, optional Standard/Vegas scoring, always-solvable deals (bounded solver), restart this deal, timer that pauses on a hidden tab, saved game in `localStorage`, stats, and a canvas win cascade with bouncing cards and a results card.
- **Fishing** — cast arc, bobber ripples, bite shake, reel timing.
- **Money** — no shared wallet; each session shows a per-player results table (start / end / profit),
  lifetime stats per game, a hero count-up, win/lose sound and a subtle spark burst.

### Table layout pass

- **Floating chrome everywhere** — the old full-width sticky header is gone. The logo floats in the
  top-left corner (clicking it always returns to the main menu, even mid-game) and sound / settings /
  language float in the top-right; the in-game title line is a compact single row so the table gets
  the height.
- **Real-table card layouts** — Poker is an oval felt table (wooden rail, seats across the top,
  board and pot in the centre, your hole cards big at the bottom-centre, controls below). Blackjack
  is a tall felt table with the arched dealer area on top and your hand big at the bottom. 66 shows
  the opponent's fan on top, stock/trump/trick in the middle and your cards large at the bottom.
  One puts the opponents on top, pile/deck in the centre and your hand inside the table.
- **Roulette** — big wheel on the left with balance, stake, history, last result and the spin button
  under it; the full betting cloth (numbers, outside bets, racetrack, call bets, favourites, chip
  selector and Undo/Clear/Rebet/Double) on the right; on narrow screens the wheel stays the hero and
  the cloth stacks below it.
- **Solitaire** — card faces and backs are solid opaque surfaces (no peeking edges).

### Completeness pass — table features

- **Blackjack** — staged bet tray with casino chips (tap to add), **Clear / Undo / Double bet / Rebet**,
  **Split** (pairs and any two ten-value cards, up to four hands, split aces get one card each and stand,
  double after split, a 21 after a split pays even money), per-hand totals/results, **H/S/D/P keyboard
  shortcuts**, and a session stats strip (rounds, wins, losses, pushes, blackjacks).
- **Poker** — real **four-color deck** (hearts red, diamonds blue, clubs green, spades black — a lobby
  deck-style setting), **sit-out / sit back in** (keeps chips, skips hands, folds the current hand),
  host-authoritative **quick emote reactions**, and **chip-flight animations** from bets to the pot and
  from the pot to the winner. Seeded test RNG removes the old random-tie flake.
- **Roulette** — **racetrack** strip in true wheel order (tap a number for a 5-chip neighbour bet),
  **call bets** (Voisins du Zéro 9 chips, Tiers du Cylindre 6, Orphelins 5) with the exact classic
  chip placements and house edge (1/37, unit-tested), **favourites** saved in `localStorage`, and
  **Rebet / Double**.
- **66 (Santase)** — full **match play to 11 game points**: each hand awards 1/2/3 game points, the
  lead alternates, the host deals the next hand, and the pot is paid once to the match winner.
  Match scoreboard on the table, match format (match to 11 / single hand) and marriage-declaration
  mode in the lobby.
- **One** — four host **house rules**: draw stacking (+2 on +2, +4 on +4, count badge on the draw pile),
  jump-in with an identical card, 7-0 (a 7 swaps hands with a chosen player, a 0 rotates every hand),
  and Wild +4 challenge (guilty player draws 4, honest player makes the doubter draw 6). The **ONE!**
  call now has a real **5-second window** with a draining timer: opponents can catch you (and you can
  catch bots) before the window closes, otherwise the forgetful player draws 2.
- **Ludo** — pip dice (a die sits in every base; the active one wobbles), directional entry arrows on
  the start squares, and a home-progress pip strip per seat.
- **Polish** — setup house-rule toggles, larger touch targets on the new controls, tabular figures,
  motion-aware (reduced-motion disables the new animations), corrected Bulgarian copy.

## Development

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production bundle in dist/
npm run preview
```

Tests: `npm run test:unit` (Vitest, pure rules + invariants for every game) and `npm run test:e2e`
(Playwright on Chrome, desktop 1280×800 + mobile 390×844; includes a two-context PeerJS room test
that needs internet access to the public broker). See `tests/phase5-report.md` for the full
feature → pass/fail matrix.

Deploy: import the repo into Vercel, framework preset **Vite**, build `npm run build`, output `dist`.
No environment variables, no server. PeerJS uses the public PeerJS broker for signalling only;
game traffic is direct WebRTC.

## Language

UI is Bulgarian and English (Bulgarian by default), switched from the header and remembered in
`localStorage`.
