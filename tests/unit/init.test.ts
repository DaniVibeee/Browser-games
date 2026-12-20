import { describe, expect, it } from 'vitest';
import { GAMES } from '../../src/games/registry';
import { defaultSettings } from '../../src/games/settings';
import type { SeatSeed } from '../../src/games/core/types';

/**
 * Every turn-based (module) game initializes a defined state for default
 * settings, custom host settings, and old/missing persisted settings, and
 * actor() must never throw on that state. The standalone solo games
 * (curling/fishing/tetris/solitaire) have no reducer/actor and are covered by
 * the Playwright "start every game" spec instead.
 */

const seeds: SeatSeed[] = [
  { name: 'You', chips: 1000, bot: false },
  { name: 'Bot 1', chips: 1000, bot: true },
  { name: 'Bot 2', chips: 1000, bot: true },
];

const moduleGames = GAMES.filter((entry) => entry.module);

describe.each(moduleGames)('init: $meta.id', (entry) => {
  const mod = entry.module!;
  const id = entry.meta.id;

  it('creates a defined state with valid phase/seats for default settings', () => {
    const settings = defaultSettings(id);
    const state = mod.create(seeds, { pot: 0, settings });
    expect(state).toBeDefined();
    expect(state).not.toBeNull();
    expect(typeof (state as { phase?: unknown }).phase).toBe('string');
    expect((state as { phase: string }).phase.length).toBeGreaterThan(0);
    const seats = (state as { seats?: unknown[] }).seats;
    expect(Array.isArray(seats)).toBe(true);
    expect(seats).toHaveLength(seeds.length);
  });

  it('accepts custom host settings without returning undefined', () => {
    const base = defaultSettings(id) as Record<string, unknown>;
    const custom = {
      ...base,
      ...(id === 'blackjack' ? { minBet: 25, maxBet: 1000, decks: 2 } : {}),
      ...(id === 'poker' ? { smallBlind: 25, bigBlind: 50, actionTimer: 15 } : {}),
      ...(id === 'roulette' ? { minBet: 5, spinTimer: 30 } : {}),
    };
    const state = mod.create(seeds, { pot: 200, settings: custom as never });
    expect(state).toBeDefined();
    expect((state as { seats: unknown[] }).seats).toHaveLength(seeds.length);
  });

  it('migrates old/missing persisted settings (undefined, {}, partial) to a valid state', () => {
    const variants: Array<unknown> = [undefined, {}, { minBet: 5 }, { decks: 4 }];
    for (const settings of variants) {
      const state = mod.create(seeds, { pot: 0, settings: settings as never });
      expect(state).toBeDefined();
      expect(state).not.toBeNull();
      expect(typeof (state as { phase?: unknown }).phase).toBe('string');
      // actor() is what crashed with "state is undefined"; it must be safe.
      if (mod.actor) {
        expect(() => mod.actor!(state)).not.toThrow();
      }
      if (mod.isOver) {
        expect(() => mod.isOver(state)).not.toThrow();
      }
    }
  });
});
