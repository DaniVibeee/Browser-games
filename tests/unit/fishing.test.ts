import { describe, expect, it } from 'vitest';
import {
  BITE_WINDOW_MS,
  FISH,
  inZone,
  MAX_STRIKES,
  pickFish,
  POWER_PERIOD_MS,
  randomZone,
  triangle,
} from '../../src/games/fishing/logic';

describe('fishing rules', () => {
  it('triangle meter moves 0 → 1 → 0 once per period', () => {
    expect(triangle(0)).toBe(0);
    expect(triangle(0.25)).toBeCloseTo(0.5, 5);
    expect(triangle(0.5)).toBe(1);
    expect(triangle(0.75)).toBeCloseTo(0.5, 5);
    expect(triangle(1)).toBe(0);
    expect(triangle(1.25)).toBeCloseTo(0.5, 5);
    for (let t = 0; t < 3; t += 0.03) {
      const v = triangle(t);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('every fish is worth positive coins and the reel gets harder as value rises', () => {
    for (const fish of FISH) {
      expect(fish.value).toBeGreaterThan(0);
      expect(Number.isInteger(fish.value)).toBe(true);
      expect(fish.weight).toBeGreaterThan(0);
      expect(fish.hits).toBeGreaterThanOrEqual(1);
      expect(fish.period).toBeGreaterThanOrEqual(500);
    }
    const values = FISH.map((f) => f.value);
    expect([...values].sort((a, b) => a - b)).toEqual(values);
  });

  it('pickFish always returns a real fish and stronger casts favour rarer ones', () => {
    expect(pickFish(0, () => 0)).toBe(FISH[0]);
    expect(pickFish(1, () => 0.9999)).toBe(FISH[FISH.length - 1]);
    for (let i = 0; i < 200; i++) {
      expect(FISH).toContain(pickFish(Math.random()));
    }
    const expectedValue = (power: number) => {
      let sum = 0;
      for (let i = 1; i < 100; i++) sum += pickFish(power, () => i / 100).value;
      return sum;
    };
    expect(expectedValue(1)).toBeGreaterThan(expectedValue(0));
  });

  it('the reel zone stays inside the bar and inZone is inclusive', () => {
    for (let i = 0; i < 100; i++) {
      const zone = randomZone();
      expect(zone.start).toBeGreaterThanOrEqual(6);
      expect(zone.start + zone.width).toBeLessThanOrEqual(94);
      expect(inZone(zone.start, zone)).toBe(true);
      expect(inZone(zone.start + zone.width, zone)).toBe(true);
      expect(inZone(zone.start - 0.01, zone)).toBe(false);
    }
    expect(inZone(50, { start: 50, width: 20 })).toBe(true);
  });

  it('timing constants are sane', () => {
    expect(POWER_PERIOD_MS).toBeGreaterThanOrEqual(800);
    expect(BITE_WINDOW_MS).toBeGreaterThanOrEqual(600);
    expect(MAX_STRIKES).toBeGreaterThanOrEqual(2);
  });
});
