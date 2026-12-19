import type { Card } from '../core/cards';

/**
 * Hand scores are arrays compared lexicographically: [category, ...tiebreakers].
 * Categories: 9 straight flush, 8 quads, 7 full house, 6 flush, 5 straight,
 * 4 trips, 3 two pair, 2 pair, 1 high card.
 */
export type HandScore = number[];

export const CATEGORY_KEYS = [
  '',
  'poker.hand.high',
  'poker.hand.pair',
  'poker.hand.twoPair',
  'poker.hand.trips',
  'poker.hand.straight',
  'poker.hand.flush',
  'poker.hand.fullHouse',
  'poker.hand.quads',
  'poker.hand.straightFlush',
];

export function categoryKey(score: HandScore): string {
  return CATEGORY_KEYS[score[0]] ?? CATEGORY_KEYS[1];
}

export function compareScores(a: HandScore, b: HandScore): number {
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (left !== right) return left - right;
  }
  return 0;
}

export function evaluate5(cards: Card[]): HandScore {
  const ranks = cards.map((card) => card.r).sort((a, b) => b - a);
  const flush = cards.every((card) => card.s === cards[0].s);

  const counts = new Map<number, number>();
  for (const rank of ranks) counts.set(rank, (counts.get(rank) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  const unique = [...new Set(ranks)].sort((a, b) => b - a);
  let straightHigh = 0;
  if (unique.length === 5) {
    if (unique[0] - unique[4] === 4) straightHigh = unique[0];
    else if (unique[0] === 14 && unique[1] === 5) straightHigh = 5; // A-2-3-4-5
  }

  if (flush && straightHigh) return [9, straightHigh];
  if (groups[0][1] === 4) return [8, groups[0][0], groups[1][0]];
  if (groups[0][1] === 3 && groups[1][1] === 2) return [7, groups[0][0], groups[1][0]];
  if (flush) return [6, ...ranks];
  if (straightHigh) return [5, straightHigh];
  if (groups[0][1] === 3) return [4, groups[0][0], groups[1][0], groups[2][0]];
  if (groups[0][1] === 2 && groups[1][1] === 2) {
    return [3, groups[0][0], groups[1][0], groups[2][0]];
  }
  if (groups[0][1] === 2) return [2, groups[0][0], groups[1][0], groups[2][0], groups[3][0]];
  return [1, ...ranks];
}

function combinations5(cards: Card[]): Card[][] {
  const out: Card[][] = [];
  const n = cards.length;
  for (let a = 0; a < n - 4; a++) {
    for (let b = a + 1; b < n - 3; b++) {
      for (let c = b + 1; c < n - 2; c++) {
        for (let d = c + 1; d < n - 1; d++) {
          for (let e = d + 1; e < n; e++) {
            out.push([cards[a], cards[b], cards[c], cards[d], cards[e]]);
          }
        }
      }
    }
  }
  return out;
}

/** Best five-card score from 5–7 cards. */
export function bestScore(cards: Card[]): HandScore {
  if (cards.length < 5) {
    // Pre-flop helper: rank the hole cards only.
    const ranks = cards.map((card) => card.r).sort((a, b) => b - a);
    const pair = ranks.length === 2 && ranks[0] === ranks[1];
    return [pair ? 2 : 1, ...ranks];
  }
  let best: HandScore = [0];
  for (const combo of combinations5(cards)) {
    const score = evaluate5(combo);
    if (compareScores(score, best) > 0) best = score;
  }
  return best;
}

/** Rough 0..1 strength used by the bots. */
export function strengthOf(hole: Card[], board: Card[]): number {
  if (board.length === 0) {
    const [a, b] = hole;
    if (!a || !b) return 0;
    if (a.r === b.r) return a.r >= 10 ? 0.85 : 0.62;
    const high = Math.max(a.r, b.r);
    const low = Math.min(a.r, b.r);
    const suited = a.s === b.s ? 0.06 : 0;
    const connected = Math.abs(high - low) === 1 ? 0.05 : 0;
    return Math.min(0.8, 0.16 + (high - 5) * 0.045 + (low - 5) * 0.02 + suited + connected);
  }
  const score = bestScore([...hole, ...board]);
  const category = score[0];
  const base = [0, 0.18, 0.42, 0.6, 0.72, 0.8, 0.86, 0.93, 0.97, 1][category] ?? 0.2;
  return base;
}
