import { describe, expect, it } from 'vitest';
import { deckForStyle } from '../../src/games/poker/logic';
import { makeDeck, suitColor, type Card } from '../../src/games/core/cards';

/**
 * Deck-style guard: every supported style produces a full valid 52-card deck
 * (real `r`/`s` Card fields) and the four-colour style really colours each
 * suit differently in the UI helper.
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

      expect(ids.size).toBe(52);
    });
  }

  it('four-colour deck has the exact same cards as a standard deck (it is a rendering style)', () => {
    const key = (c: Card) => `${c.r}${c.s}`;
    expect(deckForStyle('four').map(key).sort()).toEqual(makeDeck().map(key).sort());
  });

  it('four-colour palette gives every suit its own colour', () => {
    expect(suitColor('s', true)).toBe('black');
    expect(suitColor('h', true)).toBe('red');
    expect(suitColor('d', true)).toBe('blue');
    expect(suitColor('c', true)).toBe('green');
    // All four suits are distinct.
    expect(new Set((['s', 'h', 'd', 'c'] as const).map((s) => suitColor(s, true))).size).toBe(4);
  });

  it('standard palette only uses red and black', () => {
    expect(suitColor('s')).toBe('black');
    expect(suitColor('c')).toBe('black');
    expect(suitColor('h')).toBe('red');
    expect(suitColor('d')).toBe('red');
  });
});
