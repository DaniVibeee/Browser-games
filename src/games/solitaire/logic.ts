/**
 * Solitaire (Klondike) — pure rules.
 * No DOM, no React: state + action → new state.
 *
 * Ranks are 1..13 (A = 1 … K = 13) and RANKS is the single source of labels.
 * See RANKS below; never use the helpers from ../core/cards here (those use
 * a different rank encoding for the other games).
 */

export type Suit = 's' | 'h' | 'd' | 'c';
export const SUITS: Suit[] = ['s', 'h', 'd', 'c'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;

export const rankLabel = (r: number): string => RANKS[r - 1] ?? '?';
export const isRed = (s: Suit): boolean => s === 'h' || s === 'd';
export const cardId = (suit: Suit, rank: number): string => `${suit}${rank}`;

export interface SolCard {
  id: string;
  /** 1 = Ace … 13 = King */
  r: number;
  s: Suit;
  faceUp: boolean;
}

/** A card in a deck (no face state). */
export interface DeckCard {
  r: number;
  s: Suit;
}

export interface SolState {
  /** face down, top of the stack is the last element */
  stock: SolCard[];
  /** face up, playable card is the last element */
  waste: SolCard[];
  /** four piles; not assigned to suits — the first Ace claims a pile */
  foundations: SolCard[][];
  /** seven columns; column i starts with i + 1 cards */
  tableau: SolCard[][];
  /** how many times the waste has been turned back into the stock */
  passes: number;
}

export type DrawCount = 1 | 3;
export type ClickMode = 'single' | 'double' | 'off';
export type ScoreMode = 'none' | 'standard' | 'vegas';

export type Source =
  | { pile: 'tableau'; index: number; cardIndex: number }
  | { pile: 'waste'; index: 0; cardIndex: number }
  | { pile: 'foundation'; index: number; cardIndex: number };

export type Target = { pile: 'tableau' | 'foundation'; index: number };

export type Hint =
  | { kind: 'move'; source: Source; target: Target }
  | { kind: 'draw' }
  | null;

/* --------------------------------- deck ---------------------------------- */

export function makeDeck(): DeckCard[] {
  const deck: DeckCard[] = [];
  for (const s of SUITS) {
    for (let r = 1; r <= 13; r++) deck.push({ r, s });
  }
  return deck;
}

/** Fisher–Yates shuffle. A custom rng makes it testable. */
export function shuffle<T>(items: T[], rng: () => number = Math.random): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const toCard = (d: DeckCard, faceUp = false): SolCard => ({
  id: cardId(d.s, d.r),
  r: d.r,
  s: d.s,
  faceUp,
});

/** Shuffles a fresh deck and deals a new game. Pass a deck to replay a deal. */
export function newGame(deck?: DeckCard[], rng: () => number = Math.random): SolState {
  const source = deck ? deck.slice() : shuffle(makeDeck(), rng);
  const cards: SolCard[] = source.map((d) => toCard(d, false));
  const tableau: SolCard[][] = [[], [], [], [], [], [], []];
  for (let col = 0; col < 7; col++) {
    for (let row = 0; row <= col; row++) {
      const card = cards.pop() as SolCard;
      tableau[col].push({ ...card, faceUp: row === col });
    }
  }
  return {
    stock: cards,
    waste: [],
    foundations: [[], [], [], []],
    tableau,
    passes: 0,
  };
}

/* --------------------------------- helpers -------------------------------- */

export const top = (cards: SolCard[]): SolCard | undefined => cards[cards.length - 1];

function clone(state: SolState): SolState {
  return {
    stock: state.stock.slice(),
    waste: state.waste.slice(),
    foundations: state.foundations.map((pile) => pile.slice()),
    tableau: state.tableau.map((pile) => pile.slice()),
    passes: state.passes,
  };
}

/** Up to the three most recently drawn cards, oldest first (top of waste is last). */
export function wasteFan(state: SolState): SolCard[] {
  return state.waste.slice(-3);
}

export function isWon(state: SolState): boolean {
  return state.foundations.every((pile) => pile.length === 13);
}

/* --------------------------------- rules --------------------------------- */

export function canPlaceOnTableau(card: SolCard, pile: SolCard[]): boolean {
  const last = top(pile);
  if (!last) return card.r === 13; // only a King may start an empty column
  return last.faceUp && isRed(last.s) !== isRed(card.s) && last.r === card.r + 1;
}

export function canPlaceOnFoundation(card: SolCard, pile: SolCard[]): boolean {
  const last = top(pile);
  if (!last) return card.r === 1; // an Ace claims an empty foundation
  return last.s === card.s && card.r === last.r + 1;
}

/** Index of the foundation pile that accepts `card`, or -1. */
export function foundationFor(state: SolState, card: SolCard): number {
  let empty = -1;
  for (let i = 0; i < state.foundations.length; i++) {
    const pile = state.foundations[i];
    const last = top(pile);
    if (!last) {
      if (empty < 0) empty = i;
      continue;
    }
    if (last.s === card.s && last.r + 1 === card.r) return i;
  }
  return card.r === 1 ? empty : -1;
}

/** Cards picked up from a source: a tableau run, the waste top, or a foundation top. */
export function pickUp(state: SolState, source: Source): SolCard[] | null {
  if (source.pile === 'waste') {
    const card = top(state.waste);
    return card ? [card] : null;
  }
  if (source.pile === 'foundation') {
    const pile = state.foundations[source.index];
    const card = pile ? top(pile) : undefined;
    return card ? [card] : null;
  }
  const pile = state.tableau[source.index];
  if (!pile) return null;
  if (source.cardIndex < 0 || source.cardIndex >= pile.length) return null;
  if (!pile[source.cardIndex].faceUp) return null;
  return pile.slice(source.cardIndex);
}

export function canDrop(state: SolState, source: Source, target: Target): boolean {
  const cards = pickUp(state, source);
  if (!cards || !cards.length) return false;

  if (target.pile === 'foundation') {
    if (cards.length !== 1) return false;
    if (source.pile === 'foundation') return false;
    const pile = state.foundations[target.index];
    return !!pile && canPlaceOnFoundation(cards[0], pile);
  }

  const pile = state.tableau[target.index];
  if (!pile) return false;
  if (source.pile === 'tableau' && source.index === target.index) return false;
  return canPlaceOnTableau(cards[0], pile);
}

/** Applies a move. Returns null when the move is illegal. Auto-flips the exposed card. */
export function move(state: SolState, source: Source, target: Target): SolState | null {
  if (!canDrop(state, source, target)) return null;
  const cards = pickUp(state, source);
  if (!cards) return null;
  const s = clone(state);

  if (source.pile === 'waste') {
    s.waste.pop();
  } else if (source.pile === 'foundation') {
    s.foundations[source.index].pop();
  } else {
    const pile = s.tableau[source.index];
    pile.splice(source.cardIndex);
    const exposed = top(pile);
    if (exposed && !exposed.faceUp) pile[pile.length - 1] = { ...exposed, faceUp: true };
  }

  if (target.pile === 'foundation') {
    s.foundations[target.index].push(cards[0]);
  } else {
    s.tableau[target.index].push(...cards);
  }
  return s;
}

/**
 * Draws `count` cards (1 or 3) from the stock to the waste.
 * With an empty stock the waste is reversed back into the stock face down and
 * `passes` is incremented (no card is drawn on that click).
 */
export function draw(state: SolState, count: DrawCount = 1): SolState {
  if (state.stock.length === 0) {
    if (state.waste.length === 0) return state;
    const s = clone(state);
    s.stock = s.waste
      .slice()
      .reverse()
      .map((card) => ({ ...card, faceUp: false }));
    s.waste = [];
    s.passes += 1;
    return s;
  }
  const s = clone(state);
  const n = Math.min(count, s.stock.length);
  for (let i = 0; i < n; i++) {
    const card = s.stock.pop() as SolCard;
    s.waste.push({ ...card, faceUp: true });
  }
  return s;
}

/* ------------------------------- auto-move -------------------------------- */

/**
 * Best legal destination for a click on `source`:
 * 1. a foundation pile when a single card fits;
 * 2. otherwise the best tableau column — preferring moves that uncover a
 *    face-down card, then real piles, then empty columns for a King.
 */
export function findAutoMove(state: SolState, source: Source): Target | null {
  const cards = pickUp(state, source);
  if (!cards || !cards.length) return null;
  const first = cards[0];

  if (cards.length === 1 && source.pile !== 'foundation') {
    const f = foundationFor(state, first);
    if (f >= 0) return { pile: 'foundation', index: f };
  }

  let best: Target | null = null;
  let bestScore = -Infinity;

  for (let col = 0; col < state.tableau.length; col++) {
    if (source.pile === 'tableau' && source.index === col) continue;
    const pile = state.tableau[col];
    if (!canPlaceOnTableau(first, pile)) continue;

    const destEmpty = pile.length === 0;
    const reveals =
      source.pile === 'tableau' &&
      source.cardIndex > 0 &&
      !state.tableau[source.index][source.cardIndex - 1].faceUp;
    const emptiesSource = source.pile === 'tableau' && source.cardIndex === 0;

    // Shuffling an entire column from one empty column into another is pointless.
    if (destEmpty && source.pile === 'tableau' && source.cardIndex === 0) continue;

    let score = destEmpty ? 0 : 2;
    if (reveals) score += 10;
    if (emptiesSource && !destEmpty) score += 3;
    if (source.pile === 'waste' && destEmpty) score += 0;

    if (score > bestScore) {
      bestScore = score;
      best = { pile: 'tableau', index: col };
    }
  }

  return best;
}

/* ---------------------------------- hints --------------------------------- */

/** Suggests the next helpful action with a simple heuristic. */
export function findHint(state: SolState): Hint {
  const wasteTop = top(state.waste);
  if (wasteTop) {
    const f = foundationFor(state, wasteTop);
    if (f >= 0) {
      return {
        kind: 'move',
        source: { pile: 'waste', index: 0, cardIndex: state.waste.length - 1 },
        target: { pile: 'foundation', index: f },
      };
    }
  }
  for (let col = 0; col < state.tableau.length; col++) {
    const pile = state.tableau[col];
    const card = top(pile);
    if (!card || !card.faceUp) continue;
    const f = foundationFor(state, card);
    if (f >= 0) {
      return {
        kind: 'move',
        source: { pile: 'tableau', index: col, cardIndex: pile.length - 1 },
        target: { pile: 'foundation', index: f },
      };
    }
  }

  const emptyColumns: number[] = [];
  state.tableau.forEach((pile, index) => {
    if (pile.length === 0) emptyColumns.push(index);
  });

  // A run that uncovers a face-down card (or a lone King covering one).
  for (let col = 0; col < state.tableau.length; col++) {
    const pile = state.tableau[col];
    if (!pile.length) continue;
    const firstFaceUp = pile.findIndex((card) => card.faceUp);
    if (firstFaceUp <= 0) continue;
    const first = pile[firstFaceUp];
    for (let to = 0; to < state.tableau.length; to++) {
      if (to === col) continue;
      const dest = state.tableau[to];
      if (dest.length > 0 && canPlaceOnTableau(first, dest)) {
        return {
          kind: 'move',
          source: { pile: 'tableau', index: col, cardIndex: firstFaceUp },
          target: { pile: 'tableau', index: to },
        };
      }
    }
    const isLoneKing = pile.length - firstFaceUp === 1 && first.r === 13;
    if (isLoneKing && emptyColumns.length) {
      return {
        kind: 'move',
        source: { pile: 'tableau', index: col, cardIndex: firstFaceUp },
        target: { pile: 'tableau', index: emptyColumns[0] },
      };
    }
  }

  // The waste top can go onto a real pile (or a King into an empty column).
  if (wasteTop) {
    const source: Source = { pile: 'waste', index: 0, cardIndex: state.waste.length - 1 };
    for (let to = 0; to < state.tableau.length; to++) {
      const dest = state.tableau[to];
      if (dest.length > 0 && canPlaceOnTableau(wasteTop, dest)) {
        return { kind: 'move', source, target: { pile: 'tableau', index: to } };
      }
    }
    if (wasteTop.r === 13 && emptyColumns.length) {
      return { kind: 'move', source, target: { pile: 'tableau', index: emptyColumns[0] } };
    }
  }

  if (state.stock.length > 0 || state.waste.length > 0) return { kind: 'draw' };
  return null;
}

/* ------------------------------ auto-complete ------------------------------ */

/** One greedy step towards finishing: a foundation move, else a draw. */
export function autoCompleteStep(state: SolState, drawCount: DrawCount = 1): SolState | null {
  const wasteTop = top(state.waste);
  if (wasteTop) {
    const f = foundationFor(state, wasteTop);
    if (f >= 0) {
      return move(state, { pile: 'waste', index: 0, cardIndex: state.waste.length - 1 }, { pile: 'foundation', index: f });
    }
  }
  for (let col = 0; col < state.tableau.length; col++) {
    const pile = state.tableau[col];
    const card = top(pile);
    if (!card || !card.faceUp) continue;
    const f = foundationFor(state, card);
    if (f >= 0) {
      return move(state, { pile: 'tableau', index: col, cardIndex: pile.length - 1 }, { pile: 'foundation', index: f });
    }
  }
  if (state.stock.length > 0 || state.waste.length > 0) return draw(state, drawCount);
  return null;
}

/**
 * True when finishing can be offered: the stock is empty, every tableau card
 * is face up, and the greedy finish (foundation moves + drawing through the
 * waste) is guaranteed to reach a win.
 */
export function canAutoComplete(state: SolState, drawCount: DrawCount = 1): boolean {
  if (isWon(state)) return false;
  if (state.stock.length > 0) return false;
  if (state.tableau.some((pile) => pile.some((card) => !card.faceUp))) return false;
  let current = state;
  for (let step = 0; step < 600; step++) {
    const next = autoCompleteStep(current, drawCount);
    if (!next) return false;
    current = next;
    if (isWon(current)) return true;
  }
  return false;
}

/* --------------------------------- scoring -------------------------------- */

export function initialScore(mode: ScoreMode): number {
  if (mode === 'vegas') return -52;
  return 0;
}

function locationMap(state: SolState): Map<string, string> {
  const map = new Map<string, string>();
  for (const c of state.stock) map.set(c.id, 'stock');
  for (const c of state.waste) map.set(c.id, 'waste');
  for (const pile of state.foundations) for (const c of pile) map.set(c.id, 'foundation');
  for (const pile of state.tableau) for (const c of pile) map.set(c.id, 'tableau');
  return map;
}

/**
 * Score change for one action (prev → next).
 * Standard: waste→foundation +10, tableau→foundation +10, waste→tableau +5,
 * tableau card flipped +5, foundation→tableau −15, recycle −20 in draw-3.
 * Vegas: each card on a foundation +5, −5 when it leaves a foundation.
 */
export function scoreForMove(prev: SolState, next: SolState, mode: ScoreMode, drawMode: DrawCount): number {
  if (mode === 'none') return 0;
  let delta = 0;

  const was = locationMap(prev);
  for (const card of next.foundations.flat()) {
    if (was.get(card.id) !== 'foundation') delta += mode === 'vegas' ? 5 : 10;
  }
  for (const card of prev.foundations.flat()) {
    const now = next.foundations.some((pile) => pile.some((c) => c.id === card.id));
    if (!now) delta += mode === 'vegas' ? -5 : -15;
  }
  if (mode === 'standard') {
    for (const pile of next.tableau) {
      for (const card of pile) {
        if (was.get(card.id) === 'waste') delta += 5;
      }
    }
    const prevDown = new Set<string>();
    for (const pile of prev.tableau) for (const card of pile) if (!card.faceUp) prevDown.add(card.id);
    for (const pile of next.tableau) {
      for (const card of pile) if (card.faceUp && prevDown.has(card.id)) delta += 5;
    }
    const recycled =
      prev.stock.length === 0 && prev.waste.length > 0 && next.stock.length > 0 && next.waste.length === 0;
    if (recycled && drawMode === 3) delta -= 20;
  }
  return delta;
}

/* ---------------------------------- undo ---------------------------------- */

export interface UndoEntry {
  state: SolState;
  score: number;
}

export function pushUndo<T extends UndoEntry>(history: T[], entry: T): T[] {
  return [...history, entry];
}

export function popUndo<T extends UndoEntry>(history: T[]): { entry: T; history: T[] } | null {
  if (!history.length) return null;
  return { entry: history[history.length - 1], history: history.slice(0, -1) };
}

/* --------------------------- solvability (solver) -------------------------- */

function stateKey(s: SolState): string {
  const enc = (c: SolCard) => (c.faceUp ? `${c.id}u` : c.id);
  return [
    s.stock.map(enc).join(','),
    s.waste.map(enc).join(','),
    s.foundations.map((p) => p.map(enc).join(',')).join('|'),
    s.tableau.map((p) => p.map(enc).join(',')).join('|'),
  ].join('/');
}

function solverMoves(s: SolState, drawMode: DrawCount): SolState[] {
  const found: SolState[] = [];
  const uncover: SolState[] = [];
  const others: SolState[] = [];
  const push = (list: SolState[], next: SolState | null) => {
    if (next) list.push(next);
  };

  // 1. Foundation moves.
  const wt = top(s.waste);
  if (wt) {
    const f = foundationFor(s, wt);
    if (f >= 0) push(found, move(s, { pile: 'waste', index: 0, cardIndex: s.waste.length - 1 }, { pile: 'foundation', index: f }));
  }
  for (let col = 0; col < s.tableau.length; col++) {
    const pile = s.tableau[col];
    const card = top(pile);
    if (!card || !card.faceUp) continue;
    const f = foundationFor(s, card);
    if (f >= 0) push(found, move(s, { pile: 'tableau', index: col, cardIndex: pile.length - 1 }, { pile: 'foundation', index: f }));
  }

  // 2. Tableau runs: the whole face-up run (uncovers hidden cards first), plus
  //    suffixes whose removal exposes a card that can go straight to a foundation.
  for (let col = 0; col < s.tableau.length; col++) {
    const pile = s.tableau[col];
    if (!pile.length) continue;
    const firstFaceUp = pile.findIndex((c) => c.faceUp);
    if (firstFaceUp < 0) continue;

    for (let start = firstFaceUp; start < pile.length; start++) {
      const first = pile[start];
      const wholeRun = start === firstFaceUp;
      if (!wholeRun) {
        const exposed = pile[start - 1];
        if (!exposed || !exposed.faceUp || foundationFor(s, exposed) < 0) continue;
      }
      const uncoversHidden = wholeRun && firstFaceUp > 0;
      for (let to = 0; to < s.tableau.length; to++) {
        if (to === col) continue;
        const dest = s.tableau[to];
        if (!canPlaceOnTableau(first, dest)) continue;
        if (dest.length === 0 && !uncoversHidden && wholeRun && firstFaceUp === 0) continue; // pointless shuffle
        const next = move(s, { pile: 'tableau', index: col, cardIndex: start }, { pile: 'tableau', index: to });
        if (!next) continue;
        (uncoversHidden ? uncover : others).push(next);
      }
    }
  }

  // 3. Waste → tableau.
  if (wt) {
    for (let to = 0; to < s.tableau.length; to++) {
      const dest = s.tableau[to];
      if (!canPlaceOnTableau(wt, dest)) continue;
      push(others, move(s, { pile: 'waste', index: 0, cardIndex: s.waste.length - 1 }, { pile: 'tableau', index: to }));
    }
  }

  // 4. Draw or recycle last.
  const result = [...found, ...uncover, ...others];
  if (s.stock.length > 0 || s.waste.length > 0) result.push(draw(s, drawMode));
  return result;
}

/** Bounded DFS solver used by the optional "always solvable" deals. */
export function isSolvable(start: SolState, drawMode: DrawCount = 1, budget = 2200): boolean {
  if (isWon(start) || canAutoComplete(start, drawMode)) return true;
  const visited = new Set<string>();
  let nodes = 0;

  const dfs = (s: SolState): boolean => {
    if (isWon(s)) return true;
    if (nodes++ > budget) return false;
    const key = stateKey(s);
    if (visited.has(key)) return false;
    visited.add(key);
    for (const next of solverMoves(s, drawMode)) {
      if (dfs(next)) return true;
      if (nodes > budget) return false;
    }
    return false;
  };

  return dfs(start);
}

export interface SolvableDeal {
  deck: DeckCard[];
  state: SolState;
}

/**
 * Generates random deals until one is proven solvable by the built-in solver.
 * Falls back to the last shuffle when the time/attempt budget runs out.
 */
export function dealSolvable(
  drawMode: DrawCount = 1,
  opts: { rng?: () => number; maxAttempts?: number; maxMs?: number; budget?: number } = {},
): SolvableDeal {
  const rng = opts.rng ?? Math.random;
  const maxAttempts = opts.maxAttempts ?? 16;
  const maxMs = opts.maxMs ?? 900;
  const budget = opts.budget ?? 1600;
  const startedAt = Date.now();
  let last: SolvableDeal | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const deck = shuffle(makeDeck(), rng);
    const state = newGame(deck);
    last = { deck, state };
    if (isSolvable(state, drawMode, budget)) return last;
    if (Date.now() - startedAt > maxMs) break;
  }
  return last as SolvableDeal;
}
