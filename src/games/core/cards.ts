/** Card primitives shared by blackjack, poker and sixty-six. */

export type Suit = 's' | 'h' | 'd' | 'c';

export interface Card {
  /** 2..14, where 11=J, 12=Q, 13=K, 14=A */
  r: number;
  s: Suit;
}

export const SUITS: Suit[] = ['s', 'h', 'd', 'c'];

export const RANK_LABEL: Record<number, string> = {
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
  14: 'A',
};

export const SUIT_CHAR: Record<Suit, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };

export const isRed = (s: Suit) => s === 'h' || s === 'd';

/** Text colour of a suit. Four-colour decks give every suit its own hue. */
export type CardColor = 'red' | 'black' | 'blue' | 'green';
export function suitColor(s: Suit, fourColor = false): CardColor {
  if (fourColor) {
    if (s === 'h') return 'red';
    if (s === 'd') return 'blue';
    if (s === 'c') return 'green';
    return 'black';
  }
  return isRed(s) ? 'red' : 'black';
}

/** Full 52 card deck, optionally limited to a set of ranks. */
export function makeDeck(ranks?: number[]): Card[] {
  const deck: Card[] = [];
  for (const s of SUITS) {
    for (let r = 2; r <= 14; r++) {
      if (ranks && !ranks.includes(r)) continue;
      deck.push({ r, s });
    }
  }
  return deck;
}

/** Fisher-Yates shuffle. A custom rng makes it testable. */
export function shuffle<T>(items: T[], rng: () => number = Math.random): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const cardKey = (c: Card) => `${RANK_LABEL[c.r]}${c.s}`;

/** 600ms style delay helper used by bot drivers. */
export const sleep = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

export function makeRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0xffffffff;
  };
}
