/** Curling: top-down sheet, circle physics, house scoring. All units are "sheet units". */

export const SHEET = { w: 100, h: 150 };

export const HACK = { x: 50, y: 140 };
export const HOUSE = { x: 50, y: 34, r4: 18, r3: 12, r2: 7, r1: 3.4 };
export const STONE_R = 3.6;

export const MAX_SPEED = 56;
export const BASE_DECEL = 12;
export const SWEEP_DECEL = 8.4;
export const STONES_PER_TEAM = 4;

export interface Stone {
  id: number;
  team: 0 | 1;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export const distanceToButton = (stone: Stone) =>
  Math.hypot(stone.x - HOUSE.x, stone.y - HOUSE.y);

/** Velocity for a throw from the hack toward a point, scaled by drag distance. */
export function launchVelocity(pointer: { x: number; y: number }): { vx: number; vy: number } {
  const dx = pointer.x - HACK.x;
  const dy = pointer.y - HACK.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 4) return { vx: 0, vy: 0 };
  const power = Math.min(1, dist / 130) * MAX_SPEED;
  return { vx: (dx / dist) * power, vy: (dy / dist) * power };
}

/** Advances the stones one step. Pure: returns a new array. */
export function stepStones(stones: Stone[], dt: number, sweeping: boolean): Stone[] {
  const next = stones.map((stone) => ({ ...stone }));
  const decel = sweeping ? SWEEP_DECEL : BASE_DECEL;

  for (const stone of next) {
    const speed = Math.hypot(stone.vx, stone.vy);
    if (speed < 0.4) {
      stone.vx = 0;
      stone.vy = 0;
      continue;
    }
    const slowed = Math.max(0, speed - decel * dt);
    const scale = slowed / speed;
    stone.vx *= scale;
    stone.vy *= scale;
    stone.x += stone.vx * dt;
    stone.y += stone.vy * dt;
  }

  // Equal-mass collisions with restitution.
  for (let i = 0; i < next.length; i++) {
    for (let j = i + 1; j < next.length; j++) {
      const a = next[i];
      const b = next[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      if (dist === 0) {
        dx = 0.01;
        dy = 0;
        dist = 0.01;
      }
      if (dist >= STONE_R * 2) continue;

      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = STONE_R * 2 - dist;
      a.x -= nx * overlap * 0.5;
      a.y -= ny * overlap * 0.5;
      b.x += nx * overlap * 0.5;
      b.y += ny * overlap * 0.5;

      const av = a.vx * nx + a.vy * ny;
      const bv = b.vx * nx + b.vy * ny;
      const diff = bv - av;
      if (diff < 0) {
        const impulse = diff * 0.92;
        a.vx += nx * impulse;
        a.vy += ny * impulse;
        b.vx -= nx * impulse;
        b.vy -= ny * impulse;
      }
    }
  }

  return next.filter((stone) => stone.x > -6 && stone.x < SHEET.w + 6 && stone.y > -6 && stone.y < SHEET.h + 6);
}

export function allStopped(stones: Stone[]): boolean {
  return stones.every((stone) => Math.hypot(stone.vx, stone.vy) < 0.4);
}

/**
 * Dotted preview of where a stone would come to rest for a launch velocity
 * (ignores other stones — collisions are the player's problem).
 */
export function predictPath(vx: number, vy: number, decel = BASE_DECEL): Array<{ x: number; y: number }> {
  const points: Array<{ x: number; y: number }> = [];
  let x = HACK.x;
  let y = HACK.y;
  let lvx = vx;
  let lvy = vy;
  const dt = 1 / 120;
  let elapsed = 0;
  let nextSample = 0;

  for (let i = 0; i < 1400; i++) {
    const speed = Math.hypot(lvx, lvy);
    if (speed < 0.4) break;
    const slowed = Math.max(0, speed - decel * dt);
    const scale = slowed / speed;
    lvx *= scale;
    lvy *= scale;
    x += lvx * dt;
    y += lvy * dt;
    elapsed += dt;
    if (elapsed >= nextSample) {
      points.push({ x, y });
      nextSample += 0.12;
    }
    if (x < -4 || x > SHEET.w + 4 || y < -4 || y > SHEET.h + 4) break;
  }
  points.push({ x, y });
  return points;
}

/** Which team scores and how many stones are closer than the opponent's best. */
export function scoreStones(stones: Stone[]): { team: 0 | 1; points: number } | null {
  const inHouse = stones
    .filter((stone) => distanceToButton(stone) <= HOUSE.r4)
    .sort((a, b) => distanceToButton(a) - distanceToButton(b));
  if (!inHouse.length) return null;

  const team = inHouse[0].team;
  let points = 0;
  for (const stone of inHouse) {
    if (stone.team === team) points++;
    else break;
  }
  return { team, points };
}

/** Bot aim: near the button with a little spread, biased to knock the closest stone. */
export function botThrow(stones: Stone[]): { vx: number; vy: number } {
  const opponentBest = stones
    .filter((stone) => stone.team === 0)
    .sort((a, b) => distanceToButton(a) - distanceToButton(b))[0];

  let target = {
    x: HOUSE.x + (Math.random() - 0.5) * 11,
    y: HOUSE.y + (Math.random() - 0.5) * 9,
  };

  // Sometimes try a takeout on the player's best stone.
  if (opponentBest && distanceToButton(opponentBest) < HOUSE.r4 && Math.random() < 0.45) {
    target = {
      x: opponentBest.x + (Math.random() - 0.5) * 2,
      y: opponentBest.y + (Math.random() - 0.5) * 2,
    };
  }

  const dx = target.x - HACK.x;
  const dy = target.y - HACK.y;
  const dist = Math.hypot(dx, dy);
  const needed = Math.sqrt(2 * BASE_DECEL * dist) * (0.96 + Math.random() * 0.1);
  return { vx: (dx / dist) * needed, vy: (dy / dist) * needed };
}
