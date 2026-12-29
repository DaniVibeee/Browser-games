/** Shared domain types for the whole app. */

export type GameId =
  | 'blackjack'
  | 'sixtysix'
  | 'poker'
  | 'curling'
  | 'solitaire'
  | 'one'
  | 'roulette'
  | 'fishing'
  | 'tetris'
  | 'ludo';

/** How a game handles chips. */
export type MoneyKind =
  | 'bet' // session chips you bet with (blackjack, roulette, poker)
  | 'pot' // starting chips + a stake each, stakes form the pot (66, One, Ludo)
  | 'earn' // no stake, gameplay earns chips (fishing)
  | 'none'; // free games

export type Mode = 'solo' | 'host' | 'join';

/* --------------------------- per-game settings --------------------------- */

export interface BlackjackSettings {
  minBet: number;
  maxBet: number;
  /** 1, 2, 4, 6 or 8 decks in the shoe. */
  decks: number;
  /** 'stand' = dealer stands on all 17s, 'hit' = dealer hits soft 17. */
  dealerSoft17: 'stand' | 'hit';
  blackjackPayout: '3:2' | '6:5';
  insurance: boolean;
  surrender: boolean;
}

export interface PokerSettings {
  smallBlind: number;
  bigBlind: number;
  /** Double the blinds every N hands (0 = never). */
  blindIncreaseEvery: number;
  /** Seconds per action before auto check/fold (0 = off). */
  actionTimer: number;
  rebuy: boolean;
  /** Deck style: 'four' colours every suit differently (spades black, hearts red, diamonds blue, clubs green). */
  deckStyle: 'standard' | 'four';
}

export interface RouletteSettings {
  minBet: number;
  /** Maximum total on a single straight-up number. */
  maxStraight: number;
  /** Maximum total on an outside/dozen bet. */
  maxOutside: number;
  /** Seconds before the host auto-spins (0 = off). */
  spinTimer: number;
}

/** Uno-style house rules for One. All off = the classic game. */
export interface OneSettings {
  /** Draw 2 / Draw 4 stack: the victim may answer with a matching draw card instead of drawing. */
  stacking: boolean;
  /** Play an identical card out of turn. */
  jumpIn: boolean;
  /** Playing a 7 swaps hands with a chosen player; playing a 0 rotates all hands. */
  sevenZero: boolean;
  /** A Wild Draw Four may be challenged; a guilty player draws the penalty instead. */
  wildChallenge: boolean;
}

/** Santase settings: a match is played to 11 game points. */
export interface SixtysixSettings {
  /** Play a full match to 11 game points; the pot goes to the match winner. */
  matchTo11: boolean;
  /** Marriages may only be declared when leading the Queen (not the King). */
  declareQueenOnly: boolean;
}

export type GameSettings =
  | BlackjackSettings
  | PokerSettings
  | RouletteSettings
  | OneSettings
  | SixtysixSettings
  | Record<string, never>;

export interface GameMeta {
  id: GameId;
  /** i18n keys */
  titleKey: string;
  descKey: string;
  money: MoneyKind;
  minPlayers: number;
  maxPlayers: number;
  /** Whether rooms (PeerJS) are supported for this game. */
  multiplayer: boolean;
  /** Whether solo play against bots is possible. */
  bots: boolean;
  /** Accent colour used on the home card and badges. */
  accent: string;
}

export interface SessionConfig {
  gameId: GameId;
  mode: Mode;
  /** Chips every seat starts the session with (set by the host / solo player). */
  startingChips: number;
  /** Pot games: each seat's stake taken from the starting chips into the pot. */
  stake: number;
  /** Per-game host settings (see src/games/settings.ts for defaults). */
  settings?: GameSettings;
  /** Total seats at the table (solo bots + me, or room size). */
  seats: number;
  /** Room code, for join mode. */
  code?: string;
  /** Display name of the local player. */
  name: string;
}

/** One player's row on the results screen. */
export interface PlayerResult {
  seat: number;
  name: string;
  /** Chips the player started the session with. */
  start: number;
  /** Chips the player ends the session with. */
  end: number;
  /** Extra chips added mid-session (rebuys). */
  addOn: number;
  /** end − start − addOn */
  profit: number;
  bot?: boolean;
  gone?: boolean;
}

/** What a game reports back when its session ends. */
export interface GameOutcome {
  /** Chips the local player ends with (kept for simple solo games). */
  chips?: number;
  /** Extra chips earned during the session (fishing). */
  earned?: number;
  /** Localized summary line, e.g. "Dealer busts — you win 200". */
  summary?: { key: string; vars?: Record<string, string | number> } | null;
  /** Per-player start / end / profit rows for chip games. */
  results?: PlayerResult[];
  /** The local player's seat (0 in solo, their room seat in multiplayer). */
  localSeat?: number;
}
