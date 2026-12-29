import { describe, expect, it } from 'vitest';
import {
  apply,
  betKey,
  betTotal,
  CALL_NUMBERS,
  CALL_UNITS,
  callNumbers,
  callPackReturn,
  colorOf,
  create,
  module,
  neighborNumbers,
  payoutOf,
  validBet,
  WHEEL_ORDER,
  type RAction,
  type RBet,
  type RState,
} from '../../src/games/roulette/logic';

function oneSeat(chips = 100) {
  return [{ name: 'You', chips, bot: false }];
}

describe('roulette payouts', () => {
  it('colours the numbers like a European wheel', () => {
    expect(colorOf(0)).toBe('green');
    expect(colorOf(1)).toBe('red');
    expect(colorOf(2)).toBe('black');
    expect(colorOf(32)).toBe('red');
    expect(colorOf(36)).toBe('red');
    expect(colorOf(17)).toBe('black');
  });

  it('pays each bet type correctly', () => {
    const bet = (kind: RBet['kind'], n?: number, amount = 10): RBet => ({ kind, n, amount });
    expect(payoutOf(bet('straight', 17), 17)).toBe(360);
    expect(payoutOf(bet('straight', 17), 18)).toBe(0);
    expect(payoutOf(bet('red'), 1)).toBe(20);
    expect(payoutOf(bet('red'), 2)).toBe(0);
    expect(payoutOf(bet('black'), 2)).toBe(20);
    expect(payoutOf(bet('odd'), 17)).toBe(20);
    expect(payoutOf(bet('odd'), 2)).toBe(0);
    expect(payoutOf(bet('even'), 2)).toBe(20);
    expect(payoutOf(bet('even'), 0)).toBe(0);
    expect(payoutOf(bet('dozen', 2), 13)).toBe(30);
    expect(payoutOf(bet('dozen', 2), 24)).toBe(30);
    expect(payoutOf(bet('dozen', 2), 25)).toBe(0);
    expect(payoutOf(bet('dozen', 1), 0)).toBe(0);

    // Zero kills every outside bet.
    expect(payoutOf(bet('red'), 0)).toBe(0);
    expect(payoutOf(bet('black'), 0)).toBe(0);
    expect(payoutOf(bet('odd'), 0)).toBe(0);
    expect(payoutOf(bet('even'), 0)).toBe(0);
    expect(payoutOf(bet('straight', 0), 0)).toBe(360);
  });

  it('builds stable bet keys and totals', () => {
    expect(betKey({ kind: 'straight', n: 7 })).toBe('s7');
    expect(betKey({ kind: 'dozen', n: 3 })).toBe('d3');
    expect(betKey({ kind: 'red' })).toBe('red');
    expect(betTotal([{ kind: 'red', amount: 5 }, { kind: 'straight', n: 0, amount: 10 }])).toBe(15);
  });
});

describe('roulette betting', () => {
  it('places, stacks, undoes and clears bets with exact chip handling', () => {
    let s = create(oneSeat(100));
    s = apply(s, 0, { t: 'bet', bet: { kind: 'red', amount: 10 } });
    expect(s.seats[0].chips).toBe(90);
    expect(s.seats[0].bets).toEqual([{ kind: 'red', amount: 10 }]);
    s = apply(s, 0, { t: 'bet', bet: { kind: 'red', amount: 5 } });
    expect(s.seats[0].bets[0].amount).toBe(15);
    expect(s.seats[0].chips).toBe(85);

    s = apply(s, 0, { t: 'bet', bet: { kind: 'straight', n: 7, amount: 10 } });
    expect(s.seats[0].bets.length).toBe(2);
    s = apply(s, 0, { t: 'undo' });
    expect(s.seats[0].bets.map((b) => betKey(b))).toEqual(['red']);
    expect(s.seats[0].chips).toBe(85);
    s = apply(s, 0, { t: 'clear' });
    expect(s.seats[0].bets).toEqual([]);
    expect(s.seats[0].chips).toBe(100);
  });

  it('rejects invalid bets', () => {
    const s = create(oneSeat(30));
    expect(apply(s, 0, { t: 'bet', bet: { kind: 'red', amount: 0 } })).toBe(s);
    expect(apply(s, 0, { t: 'bet', bet: { kind: 'red', amount: 31 } })).toBe(s);
    expect(apply(s, 0, { t: 'bet', bet: { kind: 'straight', n: 37, amount: 5 } })).toBe(s);
    expect(apply(s, 0, { t: 'bet', bet: { kind: 'dozen', n: 4, amount: 5 } })).toBe(s);
    // Fractional input is floored so chips always stay integers.
    const floored = apply(s, 0, { t: 'bet', bet: { kind: 'red', amount: 1.5 } });
    expect(floored.seats[0].chips).toBe(29);
    expect(floored.seats[0].bets[0].amount).toBe(1);
  });

  it('only the host seat spins, and spinning pays exactly the winning bets', () => {
    let s = create([
      { name: 'Host', chips: 100, bot: false },
      { name: 'Guest', chips: 100, bot: false },
    ]);
    s = apply(s, 0, { t: 'bet', bet: { kind: 'red', amount: 10 } });
    expect(apply(s, 1, { t: 'spin' })).toBe(s); // guest may not spin

    const chipsBeforeSpin = s.seats[0].chips;
    s = apply(s, 0, { t: 'spin' });
    expect(s.phase).toBe('result');
    expect(s.result).not.toBeNull();
    expect(s.result!).toBeGreaterThanOrEqual(0);
    expect(s.result!).toBeLessThanOrEqual(36);
    expect(s.history[0]).toBe(s.result);

    const expected = s.seats.flatMap((seat) => seat.bets).reduce((sum, bet) => sum + payoutOf(bet, s.result!), 0);
    expect(s.seats[0].chips).toBe(chipsBeforeSpin + expected);
    expect(s.seats[0].lastWin).toBe(expected);
    expect(Number.isInteger(s.seats[0].chips)).toBe(true);
    expect(s.seats[0].chips).toBeGreaterThanOrEqual(0);

    // Next round clears the table and increments the round counter.
    s = apply(s, 0, { t: 'next' });
    expect(s.phase).toBe('betting');
    expect(s.round).toBe(2);
    expect(s.seats[0].bets).toEqual([]);
    expect(s.result).toBeNull();
  });

  it('end refunds open bets and closes the table', () => {
    let s = create(oneSeat(100));
    s = apply(s, 0, { t: 'bet', bet: { kind: 'black', amount: 25 } });
    s = apply(s, 0, { t: 'end' });
    expect(s.phase).toBe('over');
    expect(s.seats[0].chips).toBe(100);
    expect(s.seats[0].bets).toEqual([]);
  });

  it('removeSeat refunds the leaver and marks them gone', () => {
    let s = create([
      { name: 'A', chips: 100, bot: false },
      { name: 'B', chips: 100, bot: false },
    ]);
    s = apply(s, 1, { t: 'bet', bet: { kind: 'red', amount: 10 } });
    s = module.removeSeat!(s, 1);
    expect(s.seats[1].gone).toBe(true);
    expect(s.seats[1].chips).toBe(100);
    expect(s.seats[1].bets).toEqual([]);
  });
});

describe('roulette racetrack & call bets', () => {
  it('wheel order has all 37 numbers and neighbours cover 5 consecutive pockets', () => {
    expect(WHEEL_ORDER).toHaveLength(37);
    expect(new Set(WHEEL_ORDER).size).toBe(37);
    expect(WHEEL_ORDER.every((n) => n >= 0 && n <= 36)).toBe(true);
    // 17 sits between 25 and 34; its two neighbours each side are 25, 34 and 2, 6.
    expect(neighborNumbers(17).sort((a, b) => a - b)).toEqual([2, 6, 17, 25, 34]);
    // Wrap-around: around 0 the wheel reads …26, 0, 32, 15, 19… so its 5-pocket set is 26, 3, 0, 32, 15.
    expect(neighborNumbers(0).sort((a, b) => a - b)).toEqual([0, 3, 15, 26, 32]);
    expect(neighborNumbers(99)).toEqual([]);
  });

  it('call bets cover the classic French number sets', () => {
    expect(CALL_NUMBERS.voisins).toHaveLength(17);
    expect(CALL_NUMBERS.voisins).toContain(0);
    expect(CALL_NUMBERS.tiers).toHaveLength(12);
    expect(CALL_NUMBERS.orphelins).toHaveLength(8);
    expect(callNumbers({ call: 'voisins' })).toEqual(CALL_NUMBERS.voisins);
    expect(callNumbers({ call: 'neighbors', n: 17 })).toHaveLength(5);
  });

  it('every call bet has the same house edge as a single-number bet (1/37)', () => {
    const bets: RBet[] = [
      { kind: 'call', call: 'voisins', amount: CALL_UNITS.voisins * 10 },
      { kind: 'call', call: 'tiers', amount: CALL_UNITS.tiers * 10 },
      { kind: 'call', call: 'orphelins', amount: CALL_UNITS.orphelins * 10 },
      { kind: 'call', call: 'neighbors', n: 17, amount: CALL_UNITS.neighbors * 10 },
    ];
    for (const bet of bets) {
      const staked = bet.amount;
      let returned = 0;
      for (let n = 0; n <= 36; n++) returned += payoutOf(bet, n);
      // Expected value = staked * 36/37, i.e. the sum over all 37 outcomes = 36 * staked.
      expect(returned).toBe(36 * staked);
    }
  });

  it('pays call bets per the standard chip placements', () => {
    // 1 chip per unit (10 per unit -> pack of 90 for Voisins).
    const voisins: RBet = { kind: 'call', call: 'voisins', amount: 90 };
    expect(payoutOf(voisins, 0)).toBe(240); // 0-2-3 trio pays
    expect(payoutOf(voisins, 2)).toBe(240);
    expect(payoutOf(voisins, 3)).toBe(240);
    expect(payoutOf(voisins, 4)).toBe(180); // 4/7 split pays
    expect(payoutOf(voisins, 35)).toBe(180);
    expect(payoutOf(voisins, 1)).toBe(0);
    expect(payoutOf(voisins, 17)).toBe(0);

    const tiers: RBet = { kind: 'call', call: 'tiers', amount: 60 };
    expect(payoutOf(tiers, 5)).toBe(180);
    expect(payoutOf(tiers, 36)).toBe(180);
    expect(payoutOf(tiers, 17)).toBe(0);

    const orphelins: RBet = { kind: 'call', call: 'orphelins', amount: 50 };
    expect(payoutOf(orphelins, 1)).toBe(360); // straight 1
    expect(payoutOf(orphelins, 17)).toBe(360); // in two splits (14/17 and 17/20)
    expect(payoutOf(orphelins, 6)).toBe(180); // 6/9 split
    expect(payoutOf(orphelins, 34)).toBe(180); // 31/34 split
    expect(payoutOf(orphelins, 0)).toBe(0);

    const neighbors: RBet = { kind: 'call', call: 'neighbors', n: 17, amount: 50 };
    for (const n of [2, 6, 17, 25, 34]) expect(payoutOf(neighbors, n)).toBe(360);
    expect(payoutOf(neighbors, 0)).toBe(0);
    expect(callPackReturn({ call: 'voisins' }, 0)).toBe(24);
  });

  it('validates and places call bets with exact chip handling', () => {
    let s = create(oneSeat(500));
    // Not a multiple of the 9-chip pack -> rejected.
    expect(apply(s, 0, { t: 'bet', bet: { kind: 'call', call: 'voisins', amount: 10 } })).toBe(s);
    // Unknown call -> rejected.
    expect(apply(s, 0, { t: 'bet', bet: { kind: 'call', call: 'nope' as never, amount: 90 } })).toBe(s);
    // Neighbours without a target -> rejected.
    expect(apply(s, 0, { t: 'bet', bet: { kind: 'call', call: 'neighbors', amount: 50 } })).toBe(s);

    s = apply(s, 0, { t: 'bet', bet: { kind: 'call', call: 'voisins', amount: 90 } });
    expect(s.seats[0].chips).toBe(410);
    expect(s.seats[0].bets).toEqual([{ kind: 'call', call: 'voisins', n: undefined, amount: 90 }]);
    expect(betKey(s.seats[0].bets[0])).toBe('c:voisins:');
    // Stacking another pack on the same call works.
    s = apply(s, 0, { t: 'bet', bet: { kind: 'call', call: 'voisins', amount: 90 } });
    expect(s.seats[0].bets[0].amount).toBe(180);
    expect(s.seats[0].chips).toBe(320);
    // Neighbours key includes the target number.
    s = apply(s, 0, { t: 'bet', bet: { kind: 'call', call: 'neighbors', n: 17, amount: 50 } });
    expect(betKey(s.seats[0].bets[1])).toBe('c:neighbors:17');
    expect(validBet(s, { kind: 'call', call: 'tiers', amount: 60 }, s.seats[0].chips)).toBe(true);
    expect(validBet(s, { kind: 'call', call: 'tiers', amount: 61 }, s.seats[0].chips)).toBe(false);
  });

  it('a winning call bet pays exactly once and keeps chips conserved', () => {
    const originalRandom = Math.random;
    Math.random = () => 0; // spin result 0 (Voisins at 2:1-ish trio return 24 per pack)
    try {
      let s = create(oneSeat(500));
      s = apply(s, 0, { t: 'bet', bet: { kind: 'call', call: 'voisins', amount: 90 } });
      s = apply(s, 0, { t: 'spin' });
      expect(s.result).toBe(0);
      // 500 − 90 + 240 = 650
      expect(s.seats[0].chips).toBe(650);
      expect(s.seats[0].lastWin).toBe(240);
    } finally {
      Math.random = originalRandom;
    }
  });
});

describe('roulette invariants with bots', () => {
  it('chips stay integer, never negative, and the house only pays winning bets', () => {
    for (let run = 0; run < 10; run++) {
      let s: RState = create([
        { name: 'You', chips: 200, bot: false },
        { name: 'Bot1', chips: 200, bot: true },
        { name: 'Bot2', chips: 200, bot: true },
      ]);

      for (let round = 0; round < 12 && s.phase !== 'over'; round++) {
        // Human bets red + a straight.
        s = apply(s, 0, { t: 'bet', bet: { kind: 'red', amount: 5 } });
        s = apply(s, 0, { t: 'bet', bet: { kind: 'straight', n: round % 3, amount: 5 } });
        // Bots place their bets via next().
        let guard = 0;
        while (guard++ < 20) {
          const next = module.next!(s);
          if (!next) break;
          s = apply(s, next.seat, next.action as RAction);
        }
        for (const seat of s.seats) {
          if (seat.bot || seat.gone) continue;
          expect(Number.isInteger(seat.chips)).toBe(true);
          expect(seat.chips).toBeGreaterThanOrEqual(0);
        }
        expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBeGreaterThanOrEqual(0);

        if (s.phase === 'betting') {
          // Bots have bet; the host spins.
          const before = s.seats.map((seat) => seat.chips);
          s = apply(s, 0, { t: 'spin' });
          const result = s.result!;
          s.seats.forEach((seat, i) => {
            const returns = seat.bets.reduce((sum, bet) => sum + payoutOf(bet, result), 0);
            expect(seat.chips).toBe(before[i] + returns);
          });
          s = apply(s, 0, { t: 'next' });
        }
        for (const seat of s.seats) {
          expect(Number.isInteger(seat.chips)).toBe(true);
          expect(seat.chips).toBeGreaterThanOrEqual(0);
          expect(Number.isNaN(seat.chips)).toBe(false);
        }
      }
    }
  });
});
