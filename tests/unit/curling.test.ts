import { describe, expect, it } from 'vitest';
import {
  allStopped,
  BASE_DECEL,
  botThrow,
  HACK,
  HOUSE,
  launchVelocity,
  MAX_SPEED,
  predictPath,
  scoreStones,
  STONE_R,
  stepStones,
  type Stone,
} from '../../src/games/curling/logic';

const stone = (x: number, y: number, team: 0 | 1 = 0, vx = 0, vy = 0): Stone => ({
  id: Math.random(),
  team,
  x,
  y,
  vx,
  vy,
});

describe('curling physics & scoring', () => {
  it('launchVelocity aims from the hack and caps at max speed', () => {
    expect(launchVelocity({ x: HACK.x, y: HACK.y - 2 })).toEqual({ vx: 0, vy: 0 });
    const full = launchVelocity({ x: HACK.x, y: HACK.y - 400 });
    expect(Math.hypot(full.vx, full.vy)).toBeCloseTo(MAX_SPEED, 5);
    expect(full.vy).toBeLessThan(0);
    const quarter = launchVelocity({ x: HACK.x, y: HACK.y - 32.5 });
    expect(Math.hypot(quarter.vx, quarter.vy)).toBeCloseTo(MAX_SPEED / 4, 4);
  });

  it('a sliding stone decelerates to a stop and never moves further than predicted', () => {
    let stones = [stone(HACK.x, HACK.y, 0, 0, -50)];
    let steps = 0;
    while (!allStopped(stones) && steps < 5000) {
      stones = stepStones(stones, 1 / 120, false);
      steps++;
    }
    expect(allStopped(stones)).toBe(true);
    expect(stones[0].y).toBeLessThan(HACK.y - 40);

    // Stopping distance matches v² / 2a (semi-implicit integration is close).
    const expected = (50 * 50) / (2 * BASE_DECEL);
    const travelled = HACK.y - stones[0].y;
    expect(Math.abs(travelled - expected)).toBeLessThan(3);

    const path = predictPath(0, -50);
    const end = path[path.length - 1];
    expect(Math.abs(end.y - stones[0].y)).toBeLessThan(2.5);
  });

  it('sweeping reduces deceleration and carries the stone further', () => {
    let swept = [stone(HACK.x, HACK.y, 0, 0, -40)];
    let normal = [stone(HACK.x, HACK.y, 0, 0, -40)];
    for (let i = 0; i < 600; i++) {
      swept = stepStones(swept, 1 / 120, true);
      normal = stepStones(normal, 1 / 120, false);
    }
    expect(swept[0].y).toBeLessThan(normal[0].y);
  });

  it('stones collide, separate and transfer momentum', () => {
    let a = stone(HOUSE.x, 60, 0, 0, -30);
    const b = stone(HOUSE.x, 50, 1, 0, 0);
    let stones = [a, b];
    for (let i = 0; i < 60; i++) stones = stepStones(stones, 1 / 120, false);
    expect(stones.length).toBe(2);
    const dist = Math.hypot(stones[0].x - stones[1].x, stones[0].y - stones[1].y);
    expect(dist).toBeGreaterThanOrEqual(STONE_R * 2 - 0.01);
    // The struck stone moved away from the shooter.
    expect(stones[1].y).toBeLessThan(50);
  });

  it('scores only the team with the closest stone in the house', () => {
    expect(scoreStones([stone(HOUSE.x + 40, HOUSE.y)])).toBeNull();
    expect(scoreStones([stone(HOUSE.x, HOUSE.y + 1, 1), stone(HOUSE.x, HOUSE.y, 0), stone(HOUSE.x + 0.5, HOUSE.y, 0)])).toEqual({
      team: 0,
      points: 2,
    });
    expect(scoreStones([stone(HOUSE.x, HOUSE.y, 1), stone(HOUSE.x, HOUSE.y + 10, 0)])).toEqual({ team: 1, points: 1 });
    expect(scoreStones([stone(HOUSE.x, HOUSE.y, 0), stone(HOUSE.x, HOUSE.y + 1, 1)])).toEqual({ team: 0, points: 1 });
  });

  it('bot throws toward the house', () => {
    const throwVelocity = botThrow([]);
    expect(throwVelocity.vy).toBeLessThan(0);
    expect(Math.hypot(throwVelocity.vx, throwVelocity.vy)).toBeGreaterThan(20);
    const target = HACK.y + throwVelocity.vy * 3;
    expect(target).toBeLessThan(HACK.y - 40);
  });
});
