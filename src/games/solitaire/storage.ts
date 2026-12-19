import type { ClickMode, DeckCard, DrawCount, ScoreMode, SolState } from './logic';

const PREFS_KEY = 'cointable.solitaire.prefs.v2';
const STATS_KEY = 'cointable.solitaire.stats.v1';
const GAME_KEY = 'cointable.solitaire.game.v2';

export interface SolPrefs {
  drawMode: DrawCount;
  /** What a click on a card does: auto-move on single click, double click, or nothing. */
  clickMode: ClickMode;
  scoring: ScoreMode;
  /** Deal only solvable games (uses the bounded solver). */
  solvable: boolean;
  showTimer: boolean;
}

export interface SolStats {
  played: number;
  won: number;
  /** milliseconds */
  bestTimeMs: number | null;
  bestMoves: number | null;
}

export interface SavedGame {
  state: SolState;
  /** The shuffled deck of this deal, so "Restart this deal" can replay it. */
  deck: DeckCard[];
  moves: number;
  elapsedMs: number;
  score: number;
  drawMode: DrawCount;
  scoring: ScoreMode;
}

export function defaultPrefs(): SolPrefs {
  return { drawMode: 1, clickMode: 'single', scoring: 'none', solvable: false, showTimer: true };
}

export function defaultStats(): SolStats {
  return { played: 0, won: 0, bestTimeMs: null, bestMoves: null };
}

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable or full: the game still works without persistence */
  }
}

function remove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function loadPrefs(): SolPrefs {
  const base = defaultPrefs();
  const raw = read(PREFS_KEY) as Partial<SolPrefs> | null;
  if (!raw || typeof raw !== 'object') return base;
  return {
    drawMode: raw.drawMode === 3 ? 3 : 1,
    clickMode: raw.clickMode === 'double' || raw.clickMode === 'off' ? raw.clickMode : 'single',
    scoring: raw.scoring === 'standard' || raw.scoring === 'vegas' ? raw.scoring : 'none',
    solvable: raw.solvable === true,
    showTimer: raw.showTimer !== false,
  };
}

export function savePrefs(prefs: SolPrefs) {
  write(PREFS_KEY, prefs);
}

export function loadStats(): SolStats {
  const raw = read(STATS_KEY) as Partial<SolStats> | null;
  return {
    played: Number.isFinite(raw?.played) ? Math.max(0, Math.floor(raw!.played!)) : 0,
    won: Number.isFinite(raw?.won) ? Math.max(0, Math.floor(raw!.won!)) : 0,
    bestTimeMs: typeof raw?.bestTimeMs === 'number' && raw.bestTimeMs > 0 ? raw.bestTimeMs : null,
    bestMoves: typeof raw?.bestMoves === 'number' && raw.bestMoves > 0 ? raw.bestMoves : null,
  };
}

export function saveStats(stats: SolStats) {
  write(STATS_KEY, stats);
}

const SUIT_SET = new Set(['s', 'h', 'd', 'c']);

function validCard(card: unknown): boolean {
  const c = card as { id?: unknown; r?: unknown; s?: unknown; faceUp?: unknown } | null;
  return (
    !!c &&
    typeof c.id === 'string' &&
    typeof c.r === 'number' &&
    c.r >= 1 &&
    c.r <= 13 &&
    typeof c.s === 'string' &&
    SUIT_SET.has(c.s) &&
    typeof c.faceUp === 'boolean'
  );
}

function validPile(pile: unknown): boolean {
  return Array.isArray(pile) && pile.every(validCard);
}

function validState(state: unknown): state is SolState {
  const s = state as Partial<SolState> | null;
  return (
    !!s &&
    validPile(s.stock) &&
    validPile(s.waste) &&
    Array.isArray(s.tableau) &&
    s.tableau.length === 7 &&
    s.tableau.every(validPile) &&
    Array.isArray(s.foundations) &&
    s.foundations.length === 4 &&
    s.foundations.every(validPile) &&
    typeof s.passes === 'number'
  );
}

function validDeck(deck: unknown): deck is DeckCard[] {
  return (
    Array.isArray(deck) &&
    deck.length === 52 &&
    deck.every((card) => {
      const c = card as { r?: unknown; s?: unknown } | null;
      return !!c && typeof c.r === 'number' && c.r >= 1 && c.r <= 13 && typeof c.s === 'string' && SUIT_SET.has(c.s);
    })
  );
}

export function loadGame(): SavedGame | null {
  const raw = read(GAME_KEY) as Partial<SavedGame> | null;
  if (!raw || !validState(raw.state) || !validDeck(raw.deck)) return null;
  return {
    state: raw.state,
    deck: raw.deck,
    moves: Number.isFinite(raw.moves) ? Math.max(0, Math.floor(raw.moves!)) : 0,
    elapsedMs: Number.isFinite(raw.elapsedMs) ? Math.max(0, raw.elapsedMs!) : 0,
    score: Number.isFinite(raw.score) ? Math.round(raw.score!) : 0,
    drawMode: raw.drawMode === 3 ? 3 : 1,
    scoring: raw.scoring === 'standard' || raw.scoring === 'vegas' ? raw.scoring : 'none',
  };
}

export function saveGame(game: SavedGame) {
  write(GAME_KEY, game);
}

export function clearGame() {
  remove(GAME_KEY);
}

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}
