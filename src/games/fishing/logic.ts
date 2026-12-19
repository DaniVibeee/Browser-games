/** Fishing rules: which fish bites, how the meters move, what it pays. */

export interface Fish {
  id: string;
  nameKey: string;
  value: number;
  /** Relative chance of biting. */
  weight: number;
  /** Sweep period of the reel marker in ms (smaller = harder). */
  period: number;
  /** Hits needed inside the zone. */
  hits: number;
  color: string;
}

export const FISH: Fish[] = [
  {
    id: 'sardine',
    nameKey: 'fish.sardine',
    value: 6,
    weight: 46,
    period: 1500,
    hits: 2,
    color: '#7fb7d9',
  },
  {
    id: 'carp',
    nameKey: 'fish.carp',
    value: 16,
    weight: 28,
    period: 1280,
    hits: 3,
    color: '#8fd694',
  },
  {
    id: 'salmon',
    nameKey: 'fish.salmon',
    value: 42,
    weight: 18,
    period: 1080,
    hits: 3,
    color: '#f39c7a',
  },
  {
    id: 'sturgeon',
    nameKey: 'fish.sturgeon',
    value: 110,
    weight: 8,
    period: 900,
    hits: 4,
    color: '#f3c65a',
  },
];

/** Triangle wave 0 → 1 → 0 over `seconds` (used by the power meter). */
export function triangle(seconds: number): number {
  const x = ((seconds % 1) + 1) % 1;
  return x < 0.5 ? x * 2 : 2 - x * 2;
}

/** Better casts slightly favour the rarer fish. */
export function pickFish(power: number, rng: () => number = Math.random): Fish {
  const weights = FISH.map((fish, index) => fish.weight * (1 + power * index * 0.35));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = rng() * total;
  for (let i = 0; i < FISH.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return FISH[i];
  }
  return FISH[0];
}

export function randomZone(width = 22): { start: number; width: number } {
  const start = 6 + Math.random() * (94 - width - 6);
  return { start, width };
}

export function inZone(position: number, zone: { start: number; width: number }): boolean {
  return position >= zone.start && position <= zone.start + zone.width;
}

export const POWER_PERIOD_MS = 1250;
export const BITE_WINDOW_MS = 950;
export const MAX_STRIKES = 3;
