import { describe, expect, it } from 'vitest';
import { deckForStyle } from '../../src/games/poker/logic';
import type { Card } from '../../src/games/core/cards';

/**
 * Phase 3 deck-style guard: every supported deck style must produce a full,
 * valid 52-card deck using the real Card fields (`r` rank, `s` suit). This
 * catches the { rank, s } field-name mistake that broke the four-color builder.
 */
describe('poker deck styles', () => {
  for (const style of ['standard', 'four'] as const) {
    it(`${style}: a fresh deck has exactly 52 unique cards with defined rank and suit`, () => {
      const deck: Card[] = deckForStyle(style);

      expect(Array.isArray(deck)).toBe(true);
      expect(deck).toHaveLength(52);

      const ids = new Set<string>();
      for (const card of deck) {
        expect(typeof card.r).toBe('number');
        expect(Number.isFinite(card.r)).toBe(true);
        expect(card.r).toBeGreaterThanOrEqual(2);
        expect(card.r).toBeLessThanOrEqual(14);

        expect(typeof card.s).toBe('string');
        expect(['s', 'h', 'd', 'c']).toContain(card.s);

        ids.add(`${card.r}${card.s}`);
      }

      // 52 distinct rank+suit combinations (no duplicates / no missing cards).
      expect(ids.size).toBe(52);
    });
  }
});
