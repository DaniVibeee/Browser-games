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

- **Tetris** — fixed 120 Hz simulation loop, own key handling with DAS/ARR (adjustable), soft drop,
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
- **Ludo** — dice shake, pieces travel hop-by-hop along the path (captures arc back to the yard),
  movable pieces pulse.
- **Solitaire** — rebuilt Klondike: board sized from CSS variables so 7 columns fit any screen (390px included), self-drawn SVG cards (classic pip layouts, court figures, blue patterned back), 3-card waste fan with only the top card playable, unassigned foundations (first Ace claims a pile), pointer-capture drag with grab offset kept under the cursor and a fixed rAF overlay (stacks keep their spacing, snap back on invalid drops), click auto-move (single / double / off) with shake on no legal move, draw 1 / draw 3, unlimited undo (Ctrl+Z) with fly-back animation, hint, auto-complete, deal/draw/flip animations, K-completes-foundation glow, optional Standard/Vegas scoring, always-solvable deals (bounded solver), restart this deal, timer that pauses on a hidden tab, saved game in `localStorage`, stats, and a canvas win cascade with bouncing cards and a results card.
- **Fishing** — cast arc, bobber ripples, bite shake, reel timing.
- **Money** — no shared wallet; each session shows a per-player results table (start / end / profit),
  lifetime stats per game, a hero count-up, win/lose sound and a subtle spark burst.

## Development

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production bundle in dist/
npm run preview
```

Deploy: import the repo into Vercel, framework preset **Vite**, build `npm run build`, output `dist`.
No environment variables, no server. PeerJS uses the public PeerJS broker for signalling only;
game traffic is direct WebRTC.

## Language

UI is Bulgarian and English (Bulgarian by default), switched from the header and remembered in
`localStorage`.
