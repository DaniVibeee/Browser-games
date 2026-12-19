import { describe, expect, it } from 'vitest';
import {
  RANKS,
  SUITS,
  autoCompleteStep,
  canAutoComplete,
  canDrop,
  canPlaceOnFoundation,
  canPlaceOnTableau,
  cardId,
  dealSolvable,
  draw,
  findAutoMove,
  findHint,
  foundationFor,
  initialScore,
  isSolvable,
  isWon,
  makeDeck,
  move,
  newGame,
  pickUp,
  popUndo,
  pushUndo,
  rankLabel,
  scoreForMove,
  shuffle,
  top,
  wasteFan,
  type DeckCard,
  type DrawCount,
  type ScoreMode,
  type SolCard,
  type SolState,
  type Suit,
} from '../../src/games/solitaire/logic';

const card = (r: number, s: Suit = 's', faceUp = true): SolCard => ({ id: cardId(s, r), r, s, faceUp });
const blank = (): SolState => ({
  stock: [],
  waste: [],
  foundations: [[], [], [], []],
  tableau: [[], [], [], [], [], [], []],
  passes: 0,
});

/** K at the bottom → A on top, all face up (ready to be played to a foundation). */
const ladderDesc = (suit: Suit): SolCard[] =>
  Array.from({ length: 13 }, (_, i) => card(13 - i, suit, true));

/** A..K ascending (the order of a completed foundation pile). */
const ladderAsc = (suit: Suit): SolCard[] => Array.from({ length: 13 }, (_, i) => card(i + 1, suit, true));

const ids = (cards: { id: string }[]) => cards.map((c) => c.id);

/** Every revealed card in four neat columns, stock and waste empty. */
function revealedLadder(): SolState {
  const s = blank();
  SUITS.forEach((suit, index) => {
    s.tableau[index] = ladderDesc(suit);
  });
  return s;
}

function seeded(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0xffffffff;
  };
}

/* ============================== deck & deal ============================== */

describe('deck, ranks and deal', () => {
  it('uses ranks 1..13 with one RANKS label table', () => {
    expect(RANKS).toHaveLength(13);
    expect(RANKS[0]).toBe('A');
    expect(RANKS[12]).toBe('K');
    expect(rankLabel(1)).toBe('A');
    expect(rankLabel(10)).toBe('10');
    expect(rankLabel(11)).toBe('J');
    expect(rankLabel(12)).toBe('Q');
    expect(rankLabel(13)).toBe('K');
  });

  it('makeDeck produces 52 unique cards, A through K in every suit', () => {
    const deck = makeDeck();
    expect(deck).toHaveLength(52);
    expect(new Set(deck.map((c) => cardId(c.s, c.r))).size).toBe(52);
    for (const suit of SUITS) {
      const ranks = deck.filter((c) => c.s === suit).map((c) => c.r).sort((a, b) => a - b);
      expect(ranks).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    }
  });

  it('deals 28 cards into the tableau (1..7) and leaves 24 face down in the stock', () => {
    const s = newGame();
    expect(s.tableau.map((p) => p.length)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(s.tableau.reduce((n, p) => n + p.length, 0)).toBe(28);
    for (const pile of s.tableau) {
      pile.forEach((c, i) => expect(c.faceUp).toBe(i === pile.length - 1));
    }
    expect(s.stock).toHaveLength(24);
    expect(s.stock.every((c) => !c.faceUp)).toBe(true);
    expect(s.waste).toEqual([]);
    expect(s.foundations).toEqual([[], [], [], []]);
    expect(s.passes).toBe(0);
    const all = [...s.stock, ...s.tableau.flat()].map((c) => c.id);
    expect(new Set(all).size).toBe(52);
  });

  it('newGame(deck) replays the exact same deal and does not mutate the deck', () => {
    const deck = shuffle(makeDeck(), seeded(42));
    const a = newGame(deck);
    const b = newGame(deck);
    expect(a).toEqual(b);
    expect(deck).toHaveLength(52);
    const c = newGame(shuffle(makeDeck(), seeded(43)));
    expect(c).not.toEqual(a);
  });
});

/* ================================= tableau ================================= */

describe('tableau rules', () => {
  it('builds down in alternating colours only', () => {
    const red8 = card(8, 'h');
    const black9 = card(9, 's');
    const red9 = card(9, 'd');
    const black7 = card(7, 'c');
    expect(canPlaceOnTableau(red8, [black9])).toBe(true);
    expect(canPlaceOnTableau(red8, [red9])).toBe(false); // same colour
    expect(canPlaceOnTableau(black7, [black9])).toBe(false); // wrong rank
    expect(canPlaceOnTableau(black9, [black7])).toBe(false); // wrong direction
    expect(canPlaceOnTableau(red8, [card(9, 's', false)])).toBe(false); // face down
  });

  it('only a King may start an empty column', () => {
    expect(canPlaceOnTableau(card(13, 's'), [])).toBe(true);
    expect(canPlaceOnTableau(card(13, 'h'), [])).toBe(true);
    expect(canPlaceOnTableau(card(12, 's'), [])).toBe(false);
    expect(canPlaceOnTableau(card(1, 's'), [])).toBe(false);
  });

  it('moves a face-up run as a stack and auto-flips the card underneath', () => {
    const s = blank();
    s.tableau[0] = [card(7, 'd', false), card(4, 'h'), card(3, 's')];
    s.tableau[1] = [card(5, 'c')];

    const source = { pile: 'tableau' as const, index: 0, cardIndex: 1 };
    expect(pickUp(s, source)?.map((c) => c.r)).toEqual([4, 3]);
    expect(canDrop(s, source, { pile: 'tableau', index: 1 })).toBe(true);

    const next = move(s, source, { pile: 'tableau', index: 1 })!;
    expect(next.tableau[1].map((c) => c.r)).toEqual([5, 4, 3]);
    expect(next.tableau[0].map((c) => [c.r, c.faceUp])).toEqual([[7, true]]); // flipped

    // The original state is untouched.
    expect(s.tableau[0]).toHaveLength(3);
    expect(s.tableau[0][0].faceUp).toBe(false);
  });

  it('rejects illegal stacks, face-down picks and same-column moves', () => {
    const s = blank();
    s.tableau[0] = [card(7, 'd', false), card(4, 'h'), card(3, 's')];
    s.tableau[1] = [card(5, 'c')];
    expect(pickUp(s, { pile: 'tableau', index: 0, cardIndex: 0 })).toBeNull(); // face down
    expect(pickUp(s, { pile: 'tableau', index: 0, cardIndex: 9 })).toBeNull();
    expect(canDrop(s, { pile: 'tableau', index: 0, cardIndex: 1 }, { pile: 'tableau', index: 0 })).toBe(false);
    expect(move(s, { pile: 'tableau', index: 0, cardIndex: 1 }, { pile: 'tableau', index: 0 })).toBeNull();
    s.tableau[2] = [card(9, 's')];
    expect(canDrop(s, { pile: 'tableau', index: 0, cardIndex: 0 }, { pile: 'tableau', index: 2 })).toBe(false);
    // 4♥ does not fit on 9♠ (5 is needed), so the whole stack is rejected.
    expect(canDrop(s, { pile: 'tableau', index: 0, cardIndex: 1 }, { pile: 'tableau', index: 2 })).toBe(false);
  });

  it('moves a King onto an empty column', () => {
    const s = blank();
    s.tableau[0] = [card(3, 'h', false), card(13, 'd')];
    const next = move(s, { pile: 'tableau', index: 0, cardIndex: 1 }, { pile: 'tableau', index: 2 })!;
    expect(next.tableau[2].map((c) => c.id)).toEqual(['d13']);
    expect(next.tableau[0][0].faceUp).toBe(true);
  });
});

/* ================================ foundations ================================ */

describe('foundations', () => {
  it('an empty foundation accepts only an Ace, and the Ace claims it for its suit', () => {
    const s = blank();
    expect(canPlaceOnFoundation(card(1, 's'), [])).toBe(true);
    expect(canPlaceOnFoundation(card(2, 's'), [])).toBe(false); // a 2 can never start a pile
    expect(canPlaceOnFoundation(card(13, 's'), [])).toBe(false);

    expect(foundationFor(s, card(1, 's'))).toBe(0);
    expect(foundationFor(s, card(1, 'h'))).toBe(0); // still the first empty pile
    expect(foundationFor(s, card(2, 's'))).toBe(-1);

    s.tableau[0] = [card(1, 's')];
    const withAce = move(s, { pile: 'tableau', index: 0, cardIndex: 0 }, { pile: 'foundation', index: 0 })!;
    expect(withAce.foundations[0].map((c) => c.id)).toEqual(['s1']);
    expect(foundationFor(withAce, card(1, 'h'))).toBe(1); // next empty pile
    expect(foundationFor(withAce, card(2, 's'))).toBe(0); // same suit pile
    expect(foundationFor(withAce, card(2, 'h'))).toBe(-1); // hearts not started
  });

  it('accepts only the same suit, exactly one rank higher', () => {
    const pile = [card(1, 's'), card(2, 's')];
    expect(canPlaceOnFoundation(card(3, 's'), pile)).toBe(true);
    expect(canPlaceOnFoundation(card(3, 'h'), pile)).toBe(false); // wrong suit
    expect(canPlaceOnFoundation(card(4, 's'), pile)).toBe(false); // skipped rank
    expect(canPlaceOnFoundation(card(2, 's'), pile)).toBe(false); // duplicate
    expect(canPlaceOnFoundation(card(1, 's'), pile)).toBe(false);
  });

  it('builds a full ladder A → K and K completes the pile', () => {
    let s = blank();
    s.tableau[0] = ladderDesc('s');
    for (let step = 0; step < 13; step++) {
      const pile = s.tableau[0];
      const next = move(s, { pile: 'tableau', index: 0, cardIndex: pile.length - 1 }, { pile: 'foundation', index: 0 });
      expect(next, `step ${step}`).not.toBeNull();
      s = next!;
    }
    expect(s.foundations[0].map((c) => c.id)).toEqual(ladderAsc('s').map((c) => c.id));
    expect(s.tableau[0]).toEqual([]);
    // Nothing can follow a King.
    expect(canPlaceOnFoundation(card(1, 's'), s.foundations[0])).toBe(false);
    expect(canPlaceOnFoundation(card(13, 'h'), s.foundations[0])).toBe(false);
    expect(canPlaceOnFoundation(card(13, 's'), [card(12, 's')])).toBe(true);
  });

  it('a 2 cannot go on an empty foundation and multi-card runs cannot go to a foundation', () => {
    const s = blank();
    s.tableau[0] = [card(9, 'c'), card(8, 'h')];
    expect(canDrop(s, { pile: 'tableau', index: 0, cardIndex: 0 }, { pile: 'foundation', index: 0 })).toBe(false);
    s.waste = [card(2, 'd')];
    expect(canDrop(s, { pile: 'waste', index: 0, cardIndex: 0 }, { pile: 'foundation', index: 0 })).toBe(false);
  });

  it('the top card of a foundation can be dragged back to a tableau column', () => {
    const s = blank();
    s.foundations[0] = [card(1, 's'), card(2, 's')];
    s.tableau[0] = [card(3, 'h')];
    const source = { pile: 'foundation' as const, index: 0, cardIndex: 1 };
    expect(canDrop(s, source, { pile: 'tableau', index: 0 })).toBe(true);
    expect(canDrop(s, source, { pile: 'tableau', index: 1 })).toBe(false); // empty column rejects a 2
    expect(canDrop(s, source, { pile: 'foundation', index: 1 })).toBe(false);
    const next = move(s, source, { pile: 'tableau', index: 0 })!;
    expect(next.foundations[0].map((c) => c.id)).toEqual(['s1']);
    expect(next.tableau[0].map((c) => c.id)).toEqual(['h3', 's2']);
  });
});

/* ============================ waste fan & drawing ============================ */

describe('waste fan, draw 1 / draw 3 and recycling', () => {
  it('shows at most the last three drawn cards, oldest first, with only the top playable', () => {
    const s = blank();
    s.waste = [card(1, 'h'), card(2, 'h'), card(3, 'h'), card(4, 'h'), card(5, 'h')];
    expect(ids(wasteFan(s))).toEqual(['h3', 'h4', 'h5']);
    expect(wasteFan({ ...s, waste: [card(1, 'c')] }).map((c) => c.id)).toEqual(['c1']);
    expect(wasteFan(blank())).toEqual([]);

    // pickUp on the waste always gives only the top card, whatever is requested.
    expect(pickUp(s, { pile: 'waste', index: 0, cardIndex: 0 })).toEqual([card(5, 'h')]);
    expect(pickUp(s, { pile: 'waste', index: 0, cardIndex: 99 })).toEqual([card(5, 'h')]);

    // The card under the top is not playable even when it would fit a foundation.
    const buried = blank();
    buried.foundations[0] = [card(1, 'h')];
    buried.waste = [card(2, 'h'), card(3, 'h')]; // top is 3♥ while the needed 2♥ is underneath
    expect(move(buried, { pile: 'waste', index: 0, cardIndex: 0 }, { pile: 'foundation', index: 0 })).toBeNull();

    // Playing the top card exposes the card under it, which becomes the new top.
    const s2 = blank();
    s2.foundations[0] = [card(1, 'h')];
    s2.waste = [card(4, 'h'), card(3, 'h'), card(2, 'h')];
    const moved = move(s2, { pile: 'waste', index: 0, cardIndex: 2 }, { pile: 'foundation', index: 0 })!;
    expect(moved.foundations[0].map((c) => c.r)).toEqual([1, 2]);
    expect(wasteFan(moved).map((c) => c.r)).toEqual([4, 3]);
    const again = move(moved, { pile: 'waste', index: 0, cardIndex: 1 }, { pile: 'foundation', index: 0 })!;
    expect(again.foundations[0].map((c) => c.r)).toEqual([1, 2, 3]);
    expect(wasteFan(again).map((c) => c.r)).toEqual([4]);
  });

  it('draw 1 takes one card face up from the stock', () => {
    const s = blank();
    s.stock = [card(5, 's', false), card(6, 's', false)];
    const next = draw(s, 1);
    expect(ids(next.waste)).toEqual(['s6']);
    expect(next.waste[0].faceUp).toBe(true);
    expect(ids(next.stock)).toEqual(['s5']);
    const again = draw(next, 1);
    expect(ids(again.waste)).toEqual(['s6', 's5']);
    expect(again.stock).toEqual([]);
  });

  it('draw 3 takes three cards and draws what is left when the stock runs low', () => {
    const make = (n: number): SolState => {
      const s = blank();
      s.stock = Array.from({ length: n }, (_, i) => card(i + 2, 'd', false));
      return s;
    };
    const a = draw(make(5), 3);
    expect(a.waste).toHaveLength(3);
    expect(ids(a.waste)).toEqual(['d6', 'd5', 'd4']); // top of the stock (6♦) is drawn first
    expect(a.stock).toHaveLength(2);

    const b = draw(a, 3);
    expect(b.waste).toHaveLength(5);
    expect(b.stock).toHaveLength(0);

    // Only a 2 at the bottom of the stock: draw 3 still draws just the one card.
    const one = draw(make(1), 3);
    expect(one.waste).toHaveLength(1);
    expect(ids(one.waste)).toEqual(['d2']);
  });

  it('recycles the waste back to the stock face down in the original order and counts a pass', () => {
    let s = blank();
    s.stock = [card(2, 'c', false), card(3, 'c', false), card(4, 'c', false)];
    s = draw(s, 1); // waste [c4], stock [c2, c3]
    s = draw(s, 1); // waste [c4, c3], stock [c2]
    s = draw(s, 1); // waste [c4, c3, c2], stock []
    expect(s.stock).toEqual([]);
    expect(s.passes).toBe(0);

    const recycled = draw(s, 1);
    expect(recycled.waste).toEqual([]);
    expect(recycled.passes).toBe(1);
    expect(recycled.stock.every((c) => !c.faceUp)).toBe(true);
    // Reversed waste: the card that was on top of the waste is back on top of the stock.
    expect(ids(recycled.stock)).toEqual(['c2', 'c3', 'c4']);
    expect(top(recycled.stock)?.id).toBe('c4');
    expect(ids(draw(recycled, 1).waste)).toEqual(['c4']);
  });

  it('recycling in draw-3 mode also counts one pass; empty stock+waste is a no-op', () => {
    let s = blank();
    s.stock = [card(2, 's', false), card(3, 's', false), card(4, 's', false), card(5, 's', false)];
    s = draw(s, 3);
    s = draw(s, 3);
    s = draw(s, 3); // recycle
    expect(s.passes).toBe(1);
    expect(s.waste).toEqual([]);
    expect(s.stock).toHaveLength(4);

    const empty = blank();
    expect(draw(empty, 1)).toBe(empty);
    expect(draw(empty, 3)).toBe(empty);
  });
});

/* =================================== undo =================================== */

describe('undo of every move type', () => {
  interface Entry {
    state: SolState;
    score: number;
  }

  function harness(mode: ScoreMode, drawMode: DrawCount) {
    let history: Entry[] = [];
    let state = blank();
    let score = initialScore(mode);

    return {
      get state() {
        return state;
      },
      get score() {
        return score;
      },
      get history() {
        return history;
      },
      set(next: SolState) {
        state = next;
      },
      apply(next: SolState | null) {
        if (!next) throw new Error('illegal move in test setup');
        history = pushUndo(history, { state, score });
        score += scoreForMove(state, next, mode, drawMode);
        state = next;
      },
      undo() {
        const popped = popUndo(history);
        if (!popped) return false;
        history = popped.history;
        state = popped.entry.state;
        score = popped.entry.score;
        return true;
      },
    };
  }

  it('reverts waste→foundation, tableau→foundation, waste→tableau, tableau→tableau, foundation→tableau, draw and recycle', () => {
    const testMove = (
      setup: (s: SolState) => void,
      play: (s: SolState) => {
        source: Parameters<typeof move>[1];
        target: Parameters<typeof move>[2];
      },
    ) => {
      const box = harness('standard', 1);
      const start = blank();
      setup(start);
      box.set(start);
      const before = box.state;
      const beforeScore = box.score;
      const { source, target } = play(box.state);
      const next = move(box.state, source, target);
      expect(next).not.toBeNull();
      box.apply(next);
      expect(box.state).not.toEqual(before);
      expect(box.score).not.toBe(beforeScore);
      expect(box.undo()).toBe(true);
      expect(box.state).toEqual(before);
      expect(box.score).toBe(beforeScore);
      expect(popUndo(box.history)).toBeNull();
    };

    testMove(
      (s) => {
        s.waste = [card(1, 'd')];
      },
      () => ({ source: { pile: 'waste', index: 0, cardIndex: 0 }, target: { pile: 'foundation', index: 0 } }),
    );

    testMove(
      (s) => {
        s.tableau[0] = [card(3, 'c', false), card(1, 'h')];
      },
      () => ({ source: { pile: 'tableau', index: 0, cardIndex: 1 }, target: { pile: 'foundation', index: 2 } }),
    );

    testMove(
      (s) => {
        s.waste = [card(7, 'h')];
        s.tableau[0] = [card(8, 's')];
      },
      () => ({ source: { pile: 'waste', index: 0, cardIndex: 0 }, target: { pile: 'tableau', index: 0 } }),
    );

    testMove(
      (s) => {
        s.tableau[0] = [card(4, 'c', false), card(6, 'h'), card(5, 's')];
        s.tableau[1] = [card(7, 's')];
      },
      () => ({ source: { pile: 'tableau', index: 0, cardIndex: 1 }, target: { pile: 'tableau', index: 1 } }),
    );

    testMove(
      (s) => {
        s.foundations[0] = [card(1, 's'), card(2, 's')];
        s.tableau[0] = [card(3, 'h')];
      },
      () => ({ source: { pile: 'foundation', index: 0, cardIndex: 1 }, target: { pile: 'tableau', index: 0 } }),
    );

    // Draw and recycle through the same undo stack (they change state but not the score).
    const box = harness('standard', 1);
    const start = blank();
    start.stock = [card(2, 'c', false)];
    box.set(start);
    const drawn = draw(box.state, 1);
    box.apply(drawn);
    expect(box.state.waste).toHaveLength(1);
    expect(box.undo()).toBe(true);
    expect(box.state).toEqual(start);

    const recycled = draw(drawn, 1);
    expect(recycled.passes).toBe(1);
    box.apply(recycled);
    expect(box.undo()).toBe(true);
    expect(box.state).toEqual(start);
    expect(box.history).toHaveLength(0);
  });

  it('keeps an unlimited stack of snapshots', () => {
    let history: Entry[] = [];
    const s = blank();
    for (let i = 0; i < 300; i++) history = pushUndo(history, { state: s, score: i });
    expect(history).toHaveLength(300);
    let count = 0;
    while (popUndo(history)) {
      const popped = popUndo(history)!;
      history = popped.history;
      count++;
    }
    expect(count).toBe(300);
  });
});

/* ============================== win detection ============================== */

describe('win detection', () => {
  it('wins only when all four foundations hold thirteen cards', () => {
    expect(isWon(newGame())).toBe(false);

    const s = blank();
    SUITS.forEach((suit, index) => {
      s.foundations[index] = ladderAsc(suit);
    });
    expect(isWon(s)).toBe(true);

    s.foundations[3].pop();
    expect(isWon(s)).toBe(false);

    // A King moved back down to an empty tableau column un-wins the game.
    const playable = blank();
    SUITS.forEach((suit, index) => {
      playable.foundations[index] = ladderAsc(suit);
    });
    const moved = move(playable, { pile: 'foundation', index: 3, cardIndex: 12 }, { pile: 'tableau', index: 0 })!;
    expect(moved).not.toBeNull();
    expect(moved.foundations[3]).toHaveLength(12);
    expect(isWon(moved)).toBe(false);
  });
});

/* ============================ auto-move (click) ============================ */

describe('findAutoMove (click auto-move)', () => {
  it('sends an Ace to the first empty foundation and later Aces to the next empty one', () => {
    const s = blank();
    s.tableau[0] = [card(1, 'h')];
    expect(findAutoMove(s, { pile: 'tableau', index: 0, cardIndex: 0 })).toEqual({ pile: 'foundation', index: 0 });

    s.foundations[0] = [card(1, 's')];
    s.tableau[0] = [card(1, 'h')];
    expect(findAutoMove(s, { pile: 'tableau', index: 0, cardIndex: 0 })).toEqual({ pile: 'foundation', index: 1 });
  });

  it('sends a card to the foundation that matches its suit', () => {
    const s = blank();
    s.foundations[1] = [card(1, 'h'), card(2, 'h')];
    s.waste = [card(3, 'h')];
    expect(findAutoMove(s, { pile: 'waste', index: 0, cardIndex: 0 })).toEqual({ pile: 'foundation', index: 1 });
  });

  it('prefers a real tableau pile over an empty column and respects colours', () => {
    const s = blank();
    s.waste = [card(8, 'd')]; // red 8
    s.tableau[0] = [];
    s.tableau[1] = [card(9, 'h')]; // red 9: colour clash
    s.tableau[2] = [card(9, 's')]; // black 9: fits
    expect(findAutoMove(s, { pile: 'waste', index: 0, cardIndex: 0 })).toEqual({ pile: 'tableau', index: 2 });
  });

  it('sends a King to an empty column only when that is useful', () => {
    const s = blank();
    s.waste = [card(13, 'h')];
    s.tableau[0] = [card(5, 'c')];
    s.tableau[1] = [card(9, 's')];
    s.tableau[2] = [card(9, 'h')];
    s.tableau[3] = [];
    expect(findAutoMove(s, { pile: 'waste', index: 0, cardIndex: 0 })).toEqual({ pile: 'tableau', index: 3 });

    // A lone King that is the whole column should not shuffle into another empty column.
    const whole = blank();
    whole.tableau[0] = [card(13, 'h')];
    whole.tableau[1] = [];
    expect(findAutoMove(whole, { pile: 'tableau', index: 0, cardIndex: 0 })).toBeNull();

    // A King covering a face-down card is worth moving to an empty column.
    const covering = blank();
    covering.tableau[0] = [card(4, 'c', false), card(13, 'h')];
    covering.tableau[1] = [];
    expect(findAutoMove(covering, { pile: 'tableau', index: 0, cardIndex: 1 })).toEqual({ pile: 'tableau', index: 1 });
  });

  it('moves a whole run as a stack when a legal destination exists', () => {
    const s = blank();
    s.tableau[0] = [card(9, 'c', false), card(6, 'h'), card(5, 's')];
    s.tableau[1] = [card(7, 's')];
    expect(findAutoMove(s, { pile: 'tableau', index: 0, cardIndex: 1 })).toEqual({ pile: 'tableau', index: 1 });
    const next = move(s, { pile: 'tableau', index: 0, cardIndex: 1 }, { pile: 'tableau', index: 1 })!;
    expect(ids(next.tableau[1])).toEqual(['s7', 'h6', 's5']);
    expect(next.tableau[0][0].faceUp).toBe(true);
  });

  it('also works from the top of a foundation and returns null when nothing is legal', () => {
    const s = blank();
    s.foundations[0] = [card(1, 's'), card(2, 's')];
    s.tableau[0] = [card(3, 'd')];
    expect(findAutoMove(s, { pile: 'foundation', index: 0, cardIndex: 1 })).toEqual({
      pile: 'tableau',
      index: 0,
    });

    const stuck = blank();
    stuck.tableau[0] = [card(4, 'c', false), card(5, 'h')];
    stuck.tableau[1] = [card(9, 's')];
    expect(findAutoMove(stuck, { pile: 'tableau', index: 0, cardIndex: 1 })).toBeNull();
  });
});

/* =================================== hints =================================== */

describe('hints', () => {
  it('prefers a foundation move', () => {
    const s = blank();
    s.tableau[0] = [card(1, 's')];
    s.stock = [card(9, 's', false)];
    expect(findHint(s)).toEqual({
      kind: 'move',
      source: { pile: 'tableau', index: 0, cardIndex: 0 },
      target: { pile: 'foundation', index: 0 },
    });
  });

  it('suggests a run that uncovers a face-down card', () => {
    const s = blank();
    s.tableau[0] = [card(9, 'c', false), card(8, 'd')];
    s.tableau[1] = [card(9, 's')];
    expect(findHint(s)).toEqual({
      kind: 'move',
      source: { pile: 'tableau', index: 0, cardIndex: 1 },
      target: { pile: 'tableau', index: 1 },
    });
  });

  it('moves the waste onto a valid tableau pile', () => {
    const s = blank();
    s.waste = [card(7, 'h')];
    s.tableau[0] = [card(8, 's', false), card(8, 'c')];
    expect(findHint(s)).toEqual({
      kind: 'move',
      source: { pile: 'waste', index: 0, cardIndex: 0 },
      target: { pile: 'tableau', index: 0 },
    });
  });

  it('falls back to drawing, and returns null when nothing can help', () => {
    const s = blank();
    s.tableau[0] = [card(5, 's', false)];
    s.stock = [card(2, 'c', false)];
    expect(findHint(s)).toEqual({ kind: 'draw' });

    const stuck = blank();
    stuck.tableau[0] = [card(5, 's', false)];
    expect(findHint(stuck)).toBeNull();
  });

  it('following hints wins a fully revealed layout', () => {
    let s = revealedLadder();
    let guard = 0;
    while (!isWon(s) && guard++ < 200) {
      const hint = findHint(s);
      expect(hint).not.toBeNull();
      if (hint && hint.kind === 'move') {
        const next = move(s, hint.source, hint.target);
        expect(next).not.toBeNull();
        s = next!;
      } else {
        s = draw(s, 1);
      }
    }
    expect(isWon(s)).toBe(true);
  });
});

/* ================================ auto-complete ================================ */

describe('auto-complete', () => {
  it('is offered only when the stock is empty and every tableau card is face up', () => {
    expect(canAutoComplete(newGame())).toBe(false);

    const hidden = revealedLadder();
    hidden.tableau[4] = [card(5, 'c', false), card(4, 'd')];
    expect(canAutoComplete(hidden)).toBe(false);

    const withStock = revealedLadder();
    withStock.stock = [card(2, 'c', false)];
    expect(canAutoComplete(withStock)).toBe(false);

    expect(canAutoComplete(revealedLadder())).toBe(true);
  });

  it('is not offered when already won or when the greedy finish would stall', () => {
    const won = blank();
    SUITS.forEach((suit, index) => {
      won.foundations[index] = ladderAsc(suit);
    });
    expect(isWon(won)).toBe(true);
    expect(canAutoComplete(won)).toBe(false);

    // All cards are face up and the stock is empty, but 5♥ is buried under 4♠
    // which cannot be played anywhere: the greedy finish cannot work.
    const blocked = blank();
    blocked.foundations[0] = [card(1, 's')]; // needs 2♠ next
    blocked.foundations[1] = [card(1, 'h'), card(2, 'h'), card(3, 'h'), card(4, 'h')]; // needs 5♥ next
    blocked.tableau[0] = [card(5, 'h'), card(4, 's')];
    expect(canAutoComplete(blocked, 1)).toBe(false);
  });

  it('plays the revealed ladder to a win step by step', () => {
    let s = revealedLadder();
    expect(canAutoComplete(s)).toBe(true);
    let guard = 0;
    while (!isWon(s) && guard++ < 200) {
      const next = autoCompleteStep(s, 1);
      expect(next).not.toBeNull();
      s = next!;
    }
    expect(isWon(s)).toBe(true);
    expect(s.foundations.every((pile) => pile.length === 13)).toBe(true);
  });
});

/* ================================== scoring ================================== */

describe('scoring', () => {
  it('none: always 0 and starts at 0', () => {
    expect(initialScore('none')).toBe(0);
    const s = blank();
    s.waste = [card(1, 's')];
    expect(scoreForMove(s, move(s, { pile: 'waste', index: 0, cardIndex: 0 }, { pile: 'foundation', index: 0 })!, 'none', 1)).toBe(0);
  });

  it('standard: +10 to foundation, +5 waste→tableau, +5 flip, −15 off the foundation, −20 recycle in draw-3', () => {
    expect(initialScore('standard')).toBe(0);

    const s = blank();
    s.waste = [card(1, 's')];
    expect(
      scoreForMove(s, move(s, { pile: 'waste', index: 0, cardIndex: 0 }, { pile: 'foundation', index: 0 })!, 'standard', 1),
    ).toBe(10);

    const t = blank();
    t.tableau[0] = [card(1, 'h')];
    expect(
      scoreForMove(t, move(t, { pile: 'tableau', index: 0, cardIndex: 0 }, { pile: 'foundation', index: 0 })!, 'standard', 1),
    ).toBe(10);

    const w = blank();
    w.waste = [card(7, 'h')];
    w.tableau[0] = [card(8, 's')];
    expect(
      scoreForMove(w, move(w, { pile: 'waste', index: 0, cardIndex: 0 }, { pile: 'tableau', index: 0 })!, 'standard', 1),
    ).toBe(5);

    const f = blank();
    f.tableau[0] = [card(4, 'c', false), card(6, 'h'), card(5, 's')];
    f.tableau[1] = [card(7, 's')];
    expect(
      scoreForMove(f, move(f, { pile: 'tableau', index: 0, cardIndex: 1 }, { pile: 'tableau', index: 1 })!, 'standard', 1),
    ).toBe(5);

    const back = blank();
    back.foundations[0] = [card(1, 's'), card(2, 's')];
    back.tableau[0] = [card(3, 'h')];
    expect(
      scoreForMove(back, move(back, { pile: 'foundation', index: 0, cardIndex: 1 }, { pile: 'tableau', index: 0 })!, 'standard', 1),
    ).toBe(-15);

    const recycle = blank();
    recycle.waste = [card(2, 's'), card(3, 's')];
    expect(scoreForMove(recycle, draw(recycle, 3), 'standard', 3)).toBe(-20);
    expect(scoreForMove(recycle, draw(recycle, 1), 'standard', 1)).toBe(0);
  });

  it('vegas: starts at −52 and pays +5 for each card placed on a foundation', () => {
    expect(initialScore('vegas')).toBe(-52);

    const s = blank();
    s.waste = [card(1, 's')];
    expect(
      scoreForMove(s, move(s, { pile: 'waste', index: 0, cardIndex: 0 }, { pile: 'foundation', index: 0 })!, 'vegas', 1),
    ).toBe(5);

    const w = blank();
    w.waste = [card(7, 'h')];
    w.tableau[0] = [card(8, 's')];
    expect(
      scoreForMove(w, move(w, { pile: 'waste', index: 0, cardIndex: 0 }, { pile: 'tableau', index: 0 })!, 'vegas', 1),
    ).toBe(0);
  });
});

/* ================================ solvability ================================ */

describe('always-solvable deals', () => {
  it('recognises a solvable layout and an obviously stuck one', () => {
    expect(isSolvable(revealedLadder(), 1, 500)).toBe(true);

    const stuck = blank();
    stuck.tableau[0] = [card(5, 's', false), card(4, 'h')];
    expect(isSolvable(stuck, 1, 500)).toBe(false);
  });

  it('dealSolvable returns a deck whose deal the solver can win', () => {
    const { deck, state } = dealSolvable(1, { rng: seeded(7), maxAttempts: 8, maxMs: 2000, budget: 1600 });
    expect(deck).toHaveLength(52);
    const deckIds: DeckCard[] = deck;
    expect(new Set(deckIds.map((c) => cardId(c.s, c.r))).size).toBe(52);
    expect(newGame(deck)).toEqual(state);
    expect(isSolvable(state, 1, 1600)).toBe(true);
  }, 20000);
});
