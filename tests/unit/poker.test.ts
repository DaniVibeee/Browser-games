import { describe, expect, it } from 'vitest';
import type { Card, Suit } from '../../src/games/core/cards';
import { makeRng } from '../../src/games/core/cards';
import { bestScore, categoryKey, compareScores, evaluate5, strengthOf } from '../../src/games/poker/eval';
import {
  __setPokerRngForTest,
  apply,
  BIG_BLIND,
  create,
  module,
  POKER_EMOTES,
  potTotal,
  SMALL_BLIND,
  type PkAction,
  type PkState,
} from '../../src/games/poker/logic';

const c = (r: number, s: Suit = 's'): Card => ({ r, s });
const hand = (list: Array<[number, Suit]>) => list.map(([r, s]) => c(r, s));

describe('poker hand evaluator', () => {
  it('ranks all categories correctly', () => {
    const straightFlush = evaluate5(hand([[9, 's'], [10, 's'], [11, 's'], [12, 's'], [13, 's']]));
    const quads = evaluate5(hand([[7, 's'], [7, 'h'], [7, 'd'], [7, 'c'], [2, 's']]));
    const fullHouse = evaluate5(hand([[7, 's'], [7, 'h'], [7, 'd'], [4, 'c'], [4, 's']]));
    const flush = evaluate5(hand([[2, 'h'], [5, 'h'], [8, 'h'], [11, 'h'], [13, 'h']]));
    const straight = evaluate5(hand([[5, 's'], [6, 'h'], [7, 'd'], [8, 'c'], [9, 's']]));
    const trips = evaluate5(hand([[9, 's'], [9, 'h'], [9, 'd'], [4, 'c'], [2, 's']]));
    const twoPair = evaluate5(hand([[9, 's'], [9, 'h'], [4, 'd'], [4, 'c'], [2, 's']]));
    const pair = evaluate5(hand([[9, 's'], [9, 'h'], [7, 'd'], [4, 'c'], [2, 's']]));
    const high = evaluate5(hand([[14, 's'], [12, 'h'], [9, 'd'], [4, 'c'], [2, 's']]));

    expect(straightFlush[0]).toBe(9);
    expect(quads[0]).toBe(8);
    expect(fullHouse[0]).toBe(7);
    expect(flush[0]).toBe(6);
    expect(straight[0]).toBe(5);
    expect(trips[0]).toBe(4);
    expect(twoPair[0]).toBe(3);
    expect(pair[0]).toBe(2);
    expect(high[0]).toBe(1);
    expect(categoryKey(straightFlush)).toBe('poker.hand.straightFlush');
    expect(categoryKey(high)).toBe('poker.hand.high');

    const ordered = [straightFlush, quads, fullHouse, flush, straight, trips, twoPair, pair, high];
    for (let i = 0; i < ordered.length - 1; i++) {
      expect(compareScores(ordered[i], ordered[i + 1])).toBeGreaterThan(0);
    }
  });

  it('handles the wheel straight and kicker tie-breaks', () => {
    const wheel = evaluate5(hand([[14, 's'], [2, 'h'], [3, 'd'], [4, 'c'], [5, 's']]));
    expect(wheel[0]).toBe(5);
    expect(wheel[1]).toBe(5);

    const pairA = evaluate5(hand([[14, 's'], [14, 'h'], [10, 'd'], [4, 'c'], [2, 's']]));
    const pairB = evaluate5(hand([[14, 'd'], [14, 'c'], [9, 'd'], [4, 's'], [2, 'h']]));
    expect(compareScores(pairA, pairB)).toBeGreaterThan(0);
  });

  it('picks the best five of seven cards', () => {
    const royal = hand([[10, 's'], [11, 's'], [12, 's'], [13, 's'], [14, 's'], [2, 'h'], [3, 'd']]);
    expect(bestScore(royal)[0]).toBe(9); // royal flush

    const trips = hand([[8, 'h'], [9, 'h'], [10, 'h'], [2, 'c'], [3, 'd'], [3, 's'], [3, 'c']]);
    expect(bestScore(trips)[0]).toBe(4);
  });

  it('strengthOf stays in a sane range', () => {
    expect(strengthOf([c(14), c(14)], [])).toBeGreaterThan(0.8);
    expect(strengthOf([c(2), c(7)], [])).toBeLessThan(0.3);
    expect(strengthOf([c(14), c(14)], hand([[14, 'd'], [14, 'c'], [2, 's'], [3, 'd'], [4, 'h']]))).toBeGreaterThan(0.9);
  });
});

function threeBots(stack = 1000) {
  return Array.from({ length: 3 }, (_, i) => ({ name: `Bot${i}`, chips: stack, bot: true }));
}

describe('poker betting engine', () => {
  it('posts blinds and sets the first actor correctly (3 players and heads-up)', () => {
    const three = create(threeBots());
    expect(three.phase).toBe('preflop');
    expect(three.smallBlind).toBe(SMALL_BLIND);
    expect(three.bigBlind).toBe(BIG_BLIND);
    // dealer 0 -> SB 1, BB 2, first to act 0
    expect(three.seats[1].bet).toBe(SMALL_BLIND);
    expect(three.seats[2].bet).toBe(BIG_BLIND);
    expect(three.turn).toBe(0);
    expect(three.seats.every((s) => s.cards.length === 2)).toBe(true);

    const heads = create([
      { name: 'A', chips: 1000, bot: true },
      { name: 'B', chips: 1000, bot: true },
    ]);
    // Heads-up: dealer is SB and acts first preflop.
    expect(heads.seats[heads.dealer].bet).toBe(SMALL_BLIND);
    expect(heads.turn).toBe(heads.dealer);
  });

  it('folds, calls and checks through a full hand with showdown', () => {
    let s = create([
      { name: 'A', chips: 1000, bot: false },
      { name: 'B', chips: 1000, bot: false },
    ]);
    const startTotal = 2000;
    // seat 0 (SB) calls, seat 1 (BB) checks -> flop
    s = apply(s, s.turn, { t: 'call' });
    s = apply(s, s.turn, { t: 'check' });
    expect(s.phase).toBe('flop');
    expect(s.board.length).toBe(3);
    expect(potTotal(s)).toBe(40);

    // check both to the turn, then river
    s = apply(s, s.turn, { t: 'check' });
    s = apply(s, s.turn, { t: 'check' });
    expect(s.phase).toBe('turn');
    expect(s.board.length).toBe(4);
    s = apply(s, s.turn, { t: 'check' });
    s = apply(s, s.turn, { t: 'check' });
    expect(s.phase).toBe('river');
    s = apply(s, s.turn, { t: 'check' });
    s = apply(s, s.turn, { t: 'check' });
    expect(s.phase).toBe('handOver');
    expect(s.showdown).not.toBeNull();
    expect(s.winners.length).toBeGreaterThanOrEqual(1);
    expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBe(startTotal);
  });

  it('awards the pot when everyone else folds', () => {
    let s = create([
      { name: 'A', chips: 1000, bot: false },
      { name: 'B', chips: 1000, bot: false },
    ]);
    const seatToAct = s.turn;
    const other = 1 - seatToAct;
    s = apply(s, seatToAct, { t: 'fold' });
    expect(s.phase).toBe('handOver');
    expect(s.winners).toEqual([other]);
    // The winner gets their own blind back plus the folder's blind.
    expect(s.seats[other].chips).toBe(1010);
    expect(s.seats[seatToAct].chips).toBe(990);
    expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBe(2000);
  });

  it('all-in heads-up runs the board out and pays exactly the pot', () => {
    // Seeded RNG so the runout is deterministic (no random board tie flake).
    __setPokerRngForTest(makeRng(7));
    try {
      let s = create([
        { name: 'A', chips: 500, bot: false },
        { name: 'B', chips: 500, bot: false },
      ]);
      s = apply(s, s.turn, { t: 'allin' });
      expect(s.seats[s.turn === 0 ? 0 : 1].allIn || s.seats[0].allIn || s.seats[1].allIn).toBe(true);
      // The other seat calls all-in.
      s = apply(s, s.turn, { t: 'call' });
      // Both are all-in, so the board runs out automatically to showdown.
      expect(s.phase).toBe('handOver');
      expect(s.board.length).toBe(5);
      expect(s.showdown).not.toBeNull();
      expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBe(1000);
      expect(Math.max(...s.seats.map((seat) => seat.chips))).toBe(1000);
    } finally {
      __setPokerRngForTest(null);
    }
  });

  it('rejects raises below the minimum and over-stacked calls cap at all-in', () => {
    const s = create([
      { name: 'A', chips: 25, bot: false },
      { name: 'B', chips: 1000, bot: false },
    ]);
    const actor = s.turn;
    expect(apply(s, actor, { t: 'raise', to: s.currentBet + 1 })).toBe(s);
    // Calling with a short stack puts the player all-in instead of going negative.
    const called = apply(s, actor, { t: 'call' });
    expect(called.seats[actor].chips).toBeGreaterThanOrEqual(0);
  });

  it('invariant: chips + bets are conserved on every action and across many bot hands', () => {
    for (let run = 0; run < 3; run++) {
      let s = create(threeBots(800));
      const total = 2400;
      let handsPlayed = 0;
      let guard = 0;
      while (handsPlayed < 12 && guard++ < 4000) {
        expect(s.seats.every((seat) => Number.isInteger(seat.chips) && seat.chips >= 0)).toBe(true);
        expect(s.seats.every((seat) => Number.isInteger(seat.totalBet) && seat.totalBet >= 0)).toBe(true);
        expect(Number.isNaN(potTotal(s))).toBe(false);
        expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0) + potTotal(s)).toBe(total);

        if (s.phase === 'handOver') {
          if (s.seats.some((seat) => seat.chips <= 0)) break; // someone busted: stop this run
          handsPlayed++;
          s = apply(s, 0, { t: 'next' });
          continue;
        }
        const next = module.next!(s);
        if (!next) break;
        s = apply(s, next.seat, next.action as PkAction);
        expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0) + potTotal(s)).toBe(total);
      }
      expect(handsPlayed).toBeGreaterThan(0);
    }
  });

  it('sit-out folds the current hand, skips the seat while out, and deals them back in on return', () => {
    __setPokerRngForTest(makeRng(21));
    try {
      let s = create([
        { name: 'Me', chips: 1000, bot: false },
        { name: 'B', chips: 1000, bot: true },
        { name: 'C', chips: 1000, bot: true },
      ]);
      s = apply(s, 0, { t: 'sitOut', value: true });
      expect(s.seats[0].sittingOut).toBe(true);
      expect(s.seats[0].folded).toBe(true);
      expect(s.seats[0].chips).toBeGreaterThan(0);
      // Play the hand out with the bots.
      let guard = 0;
      while (s.phase !== 'handOver' && guard++ < 300) {
        const next = module.next!(s);
        if (!next) break;
        s = apply(s, next.seat, next.action as PkAction);
      }
      expect(s.phase).toBe('handOver');
      expect(module.isOver(s)).toBe(false); // sitting out keeps the session open
      // Next hand: the sitting-out seat is not dealt in.
      s = apply(s, 0, { t: 'next' });
      expect(s.handNo).toBe(2);
      expect(s.seats[0].cards).toHaveLength(0);
      expect(s.seats[1].cards).toHaveLength(2);
      expect(s.seats[2].cards).toHaveLength(2);
      expect(s.turn).not.toBe(0);
      // Return: play the bots' hand, then the next hand deals seat 0 in again.
      guard = 0;
      while (s.phase !== 'handOver' && guard++ < 300) {
        const next = module.next!(s);
        if (!next) break;
        s = apply(s, next.seat, next.action as PkAction);
      }
      s = apply(s, 0, { t: 'sitOut', value: false });
      expect(s.seats[0].sittingOut).toBe(false);
      s = apply(s, 0, { t: 'next' });
      expect(s.seats[0].cards).toHaveLength(2);
    } finally {
      __setPokerRngForTest(null);
    }
  });

  it('next hand is refused while fewer than two players are eligible', () => {
    let s = create([
      { name: 'Me', chips: 1000, bot: false },
      { name: 'B', chips: 1000, bot: true },
    ]);
    // Fold / sit out both seats' current hand.
    s = apply(s, 0, { t: 'sitOut', value: true });
    let guard = 0;
    while (s.phase !== 'handOver' && guard++ < 100) {
      const next = module.next!(s);
      if (!next) break;
      s = apply(s, next.seat, next.action as PkAction);
    }
    if (s.phase === 'handOver') {
      // Only the bot is eligible now, so the host cannot deal a heads-up hand.
      const before = s;
      expect(apply(before, 0, { t: 'next' })).toBe(before);
    }
  });

  it('emotes are stored as the latest reaction and unknown emoji are rejected', () => {
    const s = create(threeBots(1000));
    const one = apply(s, 0, { t: 'emote', emoji: POKER_EMOTES[0] });
    expect(one.emote).toEqual({ seat: 0, emoji: POKER_EMOTES[0], seq: 1 });
    const two = apply(one, 2, { t: 'emote', emoji: POKER_EMOTES[1] });
    expect(two.emote).toEqual({ seat: 2, emoji: POKER_EMOTES[1], seq: 2 });
    expect(apply(two, 1, { t: 'emote', emoji: '💀' })).toBe(two);
  });

  it('removeSeat folds the seat and keeps the hand consistent', () => {
    let s: PkState = create(threeBots(1000));
    s = module.removeSeat!(s, 0);
    expect(s.seats[0].folded).toBe(true);
    expect(s.seats[0].gone).toBe(true);
    let guard = 0;
    while (s.phase !== 'handOver' && guard++ < 100) {
      const next = module.next!(s);
      if (!next) break;
      s = apply(s, next.seat, next.action as PkAction);
    }
    expect(s.phase).toBe('handOver');
    expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBe(3000);
  });
});
