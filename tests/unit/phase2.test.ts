import { beforeEach, describe, expect, it } from 'vitest';
import type { Card } from '../../src/games/core/cards';
import type { BlackjackSettings } from '../../src/types';
import {
  apply as bjApply,
  create as bjCreate,
  module as bjModule,
  type BjState,
} from '../../src/games/blackjack/logic';
import { apply as pkApply, create as pkCreate, module as pkModule, type PkState } from '../../src/games/poker/logic';
import {
  apply as rtApply,
  betTotal,
  create as rtCreate,
  module as rtModule,
} from '../../src/games/roulette/logic';
import { create as ludoCreate, module as ludoModule } from '../../src/games/ludo/logic';
import { computeResults } from '../../src/games/core/results';
import {
  defaultSettings,
  describeSettings,
  sanitizeSettings,
  timerSecondsFor,
} from '../../src/games/settings';
import { formatCoins, formatSigned, getGameStat, recordSession } from '../../src/chips/stats';

const card = (r: number, s: Card['s'] = 's'): Card => ({ r, s });
const filler = (n = 30): Card[] => Array.from({ length: n }, () => card(2, 'c'));

/* ============================ settings module ============================ */

describe('per-game settings', () => {
  it('provides defaults for each game family', () => {
    expect(defaultSettings('blackjack')).toMatchObject({ minBet: 10, maxBet: 500, decks: 6, blackjackPayout: '3:2' });
    expect(defaultSettings('poker')).toMatchObject({ smallBlind: 10, bigBlind: 20, blindIncreaseEvery: 0, rebuy: false });
    expect(defaultSettings('roulette')).toMatchObject({ minBet: 1, maxStraight: 500, maxOutside: 1000, spinTimer: 0 });
    expect(defaultSettings('ludo')).toEqual({});
  });

  it('sanitizes invalid values and keeps min ≤ max', () => {
    const bj = sanitizeSettings('blackjack', { minBet: 0, maxBet: 5, decks: 3, insurance: false }) as BlackjackSettings;
    expect(bj.minBet).toBe(1);
    expect(bj.maxBet).toBeGreaterThanOrEqual(bj.minBet);
    expect(bj.decks).toBe(6); // 3 is not an allowed deck count
    expect(bj.insurance).toBe(false);

    const pk = sanitizeSettings('poker', { smallBlind: 50, bigBlind: 10, actionTimer: 999 });
    expect(pk).toMatchObject({ smallBlind: 50, bigBlind: 50, actionTimer: 300 });

    const rt = sanitizeSettings('roulette', { minBet: 25, maxStraight: 10 });
    expect(rt).toMatchObject({ minBet: 25, maxStraight: 25 });
  });

  it('exposes the action timer and human-readable lobby summaries', () => {
    expect(timerSecondsFor('poker', { ...(defaultSettings('poker') as object), actionTimer: 20 } as never)).toBe(20);
    expect(timerSecondsFor('roulette', { ...(defaultSettings('roulette') as object), spinTimer: 15 } as never)).toBe(15);
    expect(timerSecondsFor('blackjack', defaultSettings('blackjack'))).toBe(0);

    const t = (key: string, vars?: Record<string, string | number>) =>
      vars ? `${key}:${Object.values(vars).join(',')}` : key;
    const lines = describeSettings('blackjack', defaultSettings('blackjack'), t);
    expect(lines.length).toBe(6);
    expect(lines[0]).toContain('room.sum.bjLimits');
    expect(describeSettings('poker', defaultSettings('poker'), t).length).toBeGreaterThan(0);
    expect(describeSettings('roulette', defaultSettings('roulette'), t).length).toBeGreaterThan(0);
    expect(describeSettings('ludo', {}, t)).toEqual([]);
  });
});

/* ============================ lifetime stats ============================ */

describe('per-game lifetime stats (localStorage)', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, String(value)),
      removeItem: (key: string) => void store.delete(key),
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    } as Storage;
  });

  it('tracks profit, sessions, wins and best per game independently', () => {
    expect(getGameStat('poker')).toEqual({ sessions: 0, profit: 0, best: 0, wins: 0 });
    recordSession('poker', 250);
    recordSession('poker', -100);
    recordSession('poker', 0);
    recordSession('blackjack', -40);

    expect(getGameStat('poker')).toEqual({ sessions: 3, profit: 150, best: 250, wins: 1 });
    expect(getGameStat('blackjack')).toEqual({ sessions: 1, profit: -40, best: 0, wins: 0 });
    expect(getGameStat('roulette')).toEqual({ sessions: 0, profit: 0, best: 0, wins: 0 });
  });

  it('formats chips and signed profits', () => {
    expect(formatCoins(1250)).toBe('1,250');
    expect(formatSigned(1250)).toBe('+1,250');
    expect(formatSigned(-300)).toBe('−300');
    expect(formatSigned(0)).toBe('0');
  });
});

/* ============================== blackjack ============================== */

function bjPlaying(
  rules: Partial<BlackjackSettings>,
  opts: { player: Card[]; dealer: Card[]; rest?: Card[]; chips?: number; bet?: number },
): BjState {
  const s = bjCreate(
    Array.from({ length: 2 }, (_, i) => ({ name: `P${i}`, chips: opts.chips ?? 100, bot: false })),
    { decks: 1, insurance: false, ...rules },
  );
  const st = structuredClone(s);
  st.phase = 'playing';
  st.turn = 0;
  st.dealer = opts.dealer;
  st.seats[0].cards = opts.player;
  st.seats[0].bet = opts.bet ?? 10;
  st.seats[0].chips = (opts.chips ?? 100) - (opts.bet ?? 10);
  st.seats[0].status = 'playing';
  st.seats[1].status = 'stood';
  st.deck = [...(opts.rest ?? []), ...filler()];
  return st;
}

describe('blackjack host settings', () => {
  it('builds the shoe from the configured number of decks', () => {
    const two = bjCreate([{ name: 'A', chips: 100 }], { decks: 2 });
    expect(two.deck).toHaveLength(104);
    expect(two.rules.decks).toBe(2);
    const one = bjCreate([{ name: 'A', chips: 100 }], { decks: 1 });
    expect(one.deck).toHaveLength(52);
  });

  it('enforces the min/max bet limits', () => {
    const s = bjCreate(
      [
        { name: 'A', chips: 1000 },
        { name: 'B', chips: 1000 },
      ],
      { minBet: 25, maxBet: 100, insurance: false },
    );
    expect(bjApply(s, 0, { t: 'bet', amount: 10 })).toBe(s);
    expect(bjApply(s, 0, { t: 'bet', amount: 150 })).toBe(s);
    const ok = bjApply(s, 0, { t: 'bet', amount: 25 });
    expect(ok.phase).toBe('betting');
    expect(ok.seats[0].chips).toBe(975);
    expect(bjApply(ok, 1, { t: 'bet', amount: 101 })).toBe(ok);
    const dealt = bjApply(ok, 1, { t: 'bet', amount: 100 });
    expect(['playing', 'roundEnd']).toContain(dealt.phase);
  });

  it('dealer stands on soft 17 or hits it depending on the rule', () => {
    // Player 19 vs dealer A+6 (soft 17).
    const stand = bjApply(
      bjPlaying({ dealerSoft17: 'stand' }, { player: [card(10, 'h'), card(9, 'd')], dealer: [card(14, 's'), card(6, 'c')] }),
      0,
      { t: 'stand' },
    );
    expect(stand.phase).toBe('roundEnd');
    expect(stand.dealer).toHaveLength(2);
    expect(stand.seats[0].result).toBe('win');
    expect(stand.seats[0].chips).toBe(110);

    const hit = bjApply(
      bjPlaying(
        { dealerSoft17: 'hit' },
        { player: [card(10, 'h'), card(9, 'd')], dealer: [card(14, 's'), card(6, 'c')], rest: [card(4, 'c'), card(5, 'c')] },
      ),
      0,
      { t: 'stand' },
    );
    expect(hit.dealer).toHaveLength(3); // drew a 4 → 21
    expect(hit.seats[0].result).toBe('lose');
    expect(hit.seats[0].chips).toBe(90);
  });

  it('pays a natural blackjack 3:2 or 6:5', () => {
    const base = (payout: '3:2' | '6:5'): BjState => {
      const s = bjPlaying(
        { blackjackPayout: payout },
        { player: [card(14, 's'), card(13, 's')], dealer: [card(10, 'h'), card(8, 'd')] },
      );
      const st = structuredClone(s);
      st.seats[0].status = 'blackjack';
      st.seats[1].cards = [card(9, 'c'), card(8, 'c')];
      st.seats[1].bet = 10;
      st.seats[1].chips = 90;
      st.seats[1].status = 'playing';
      st.turn = 1;
      return st;
    };
    const a = bjApply(base('3:2'), 1, { t: 'stand' });
    expect(a.seats[0].result).toBe('win');
    expect(a.seats[0].chips).toBe(90 + 10 + 15);
    expect(a.seats[1].result).toBe('lose');

    const b = bjApply(base('6:5'), 1, { t: 'stand' });
    expect(b.seats[0].result).toBe('win');
    expect(b.seats[0].chips).toBe(90 + 10 + 12);
  });

  function insuranceState(dealerHole: Card): BjState {
    const s = bjPlaying(
      { insurance: true },
      { player: [card(10, 's'), card(9, 'c')], dealer: [card(14, 'h'), dealerHole], rest: [card(8, 'c')] },
    );
    const st = structuredClone(s);
    st.phase = 'insurance';
    st.rules.insurance = true;
    st.seats[0].cards = [card(10, 's'), card(9, 'c')];
    st.seats[0].bet = 10;
    st.seats[0].chips = 90;
    st.seats[0].status = 'playing';
    st.seats[0].insurance = 0;
    st.seats[0].insuranceDecided = false;
    st.seats = [st.seats[0]];
    return st;
  }

  it('insurance pays 2:1 against a dealer blackjack and loses otherwise', () => {
    const bj = insuranceState(card(13, 'd')); // dealer A + K = blackjack
    const paid = bjApply(bj, 0, { t: 'insurance', take: true });
    expect(paid.phase).toBe('roundEnd');
    expect(paid.seats[0].result).toBe('lose'); // the main bet loses
    expect(paid.seats[0].chips).toBe(90 - 5 + 15); // 90 − 5 insurance + 15 payout (2:1)

    const noBj = insuranceState(card(9, 'd')); // dealer A + 9 = 20
    const played = bjApply(noBj, 0, { t: 'insurance', take: true });
    expect(played.phase).toBe('playing');
    expect(played.seats[0].chips).toBe(85); // insurance stake taken
    const settled = bjApply(played, 0, { t: 'stand' });
    expect(settled.phase).toBe('roundEnd');
    expect(settled.seats[0].result).toBe('lose'); // 19 vs dealer 20; insurance lost too
    expect(settled.seats[0].chips).toBe(85);

    const declined = bjApply(noBj, 0, { t: 'insurance', take: false });
    expect(declined.phase).toBe('playing');
    expect(declined.seats[0].chips).toBe(90);
    expect(declined.seats[0].insurance).toBe(0);
    // Declining vs a dealer blackjack loses the bet without any insurance payout.
    const declinedBj = bjApply(insuranceState(card(13, 'd')), 0, { t: 'insurance', take: false });
    expect(declinedBj.phase).toBe('roundEnd');
    expect(declinedBj.seats[0].result).toBe('lose');
    expect(declinedBj.seats[0].chips).toBe(90);
  });

  it('surrender returns half the bet and is rejected when disabled or after hitting', () => {
    const s = bjPlaying(
      { surrender: true },
      { player: [card(10, 'h'), card(6, 'c')], dealer: [card(10, 's'), card(9, 'd')] },
    );
    const done = bjApply(s, 0, { t: 'surrender' });
    expect(done.phase).toBe('roundEnd');
    expect(done.seats[0].result).toBe('surrender');
    expect(done.seats[0].chips).toBe(90 + 5); // half of the 10 bet returned

    const disabled = bjPlaying(
      { surrender: false },
      { player: [card(10, 'h'), card(6, 'c')], dealer: [card(10, 's'), card(9, 'd')] },
    );
    expect(bjApply(disabled, 0, { t: 'surrender' })).toBe(disabled);

    const afterHit = structuredClone(s);
    afterHit.seats[0].cards = [card(10, 'h'), card(6, 'c'), card(2, 'd')];
    expect(bjApply(afterHit, 0, { t: 'surrender' })).toBe(afterHit);
  });

  it('timeoutAction stands the acting seat and declines pending insurance', () => {
    const playing = bjPlaying({}, { player: [card(10, 'h'), card(7, 'c')], dealer: [card(10, 's'), card(9, 'd')] });
    expect(bjModule.timeoutAction?.(playing)).toEqual({ seat: 0, action: { t: 'stand' } });
    const ins = insuranceState(card(9, 'd'));
    expect(bjModule.timeoutAction?.(ins)).toEqual({ seat: 0, action: { t: 'insurance', take: false } });
  });
});

/* ================================ poker ================================ */

function finishPokerHand(state: PkState): PkState {
  let s = state;
  let guard = 0;
  while (s.phase !== 'handOver' && guard++ < 200) {
    const next = pkModule.next?.(s);
    if (!next) break;
    s = pkApply(s, next.seat, next.action);
  }
  expect(s.phase).toBe('handOver');
  return s;
}

const pokerBots = (chips: number, count = 2) =>
  Array.from({ length: count }, (_, i) => ({ name: `B${i}`, chips, bot: true }));

describe('poker host settings', () => {
  it('uses the configured blinds', () => {
    const s = pkCreate(pokerBots(1000), { smallBlind: 25, bigBlind: 50 });
    expect(s.smallBlind).toBe(25);
    expect(s.bigBlind).toBe(50);
    expect(s.currentBet).toBe(50);
    expect(pkModule.cash(s, 0) + pkModule.cash(s, 1)).toBe(2000 - 75); // blinds are on the table
  });

  it('doubles the blinds every N hands', () => {
    let s = pkCreate(pokerBots(5000), { smallBlind: 5, bigBlind: 10, blindIncreaseEvery: 2 });
    expect([s.smallBlind, s.bigBlind]).toEqual([5, 10]); // hand 1
    s = pkApply(finishPokerHand(s), 0, { t: 'next' });
    expect(s.handNo).toBe(2);
    expect([s.smallBlind, s.bigBlind]).toEqual([5, 10]); // hand 2: no increase yet
    s = pkApply(finishPokerHand(s), 0, { t: 'next' });
    expect(s.handNo).toBe(3);
    expect([s.smallBlind, s.bigBlind]).toEqual([10, 20]); // hand 3: doubled
  });

  it('lets a busted seat rebuy when enabled and counts it as an add-on', () => {
    const start = pkCreate(pokerBots(100, 2), { rebuy: true });
    const busted = structuredClone(start);
    busted.phase = 'handOver';
    busted.seats[0].chips = 0;
    const rebought = pkApply(busted, 0, { t: 'rebuy' });
    expect(rebought.seats[0].chips).toBe(100);
    expect(pkModule.addOn?.(rebought, 0)).toBe(100);

    // Not offered when disabled, or when the seat still has chips.
    const disabled = structuredClone(start);
    disabled.phase = 'handOver';
    disabled.seats[0].chips = 0;
    disabled.settings.rebuy = false;
    expect(pkApply(disabled, 0, { t: 'rebuy' })).toBe(disabled);
    const solvent = structuredClone(rebought);
    expect(pkApply(solvent, 0, { t: 'rebuy' })).toBe(solvent);
  });

  it('a zero-chip player sits out while rebuys are on, and the session ends without them', () => {
    const s = pkCreate(pokerBots(500, 3), { rebuy: true });
    const over = structuredClone(s);
    over.phase = 'handOver';
    over.seats[0].chips = 0;
    expect(pkModule.isOver(over)).toBe(false); // may still rebuy
    over.settings.rebuy = false;
    expect(pkModule.isOver(over)).toBe(true);
  });

  it('timeoutAction folds when facing a bet and checks when not', () => {
    const s = pkCreate(pokerBots(1000, 2));
    // Heads-up: seat 0 posts the small blind and faces the big blind.
    const actor = s.turn;
    const toCall = s.currentBet - s.seats[actor].bet;
    const timeout = pkModule.timeoutAction?.(s);
    expect(timeout?.seat).toBe(actor);
    expect(timeout?.action).toEqual(toCall > 0 ? { t: 'fold' } : { t: 'check' });
  });

  it('keeps chips conserved across hands with blinds and rebuys', () => {
    let s = pkCreate(pokerBots(500, 3), { smallBlind: 5, bigBlind: 10, blindIncreaseEvery: 3 });
    const startTotal = 1500;
    for (let hand = 0; hand < 4; hand++) {
      s = finishPokerHand(s);
      expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBe(startTotal);
      for (const seat of s.seats) {
        expect(Number.isInteger(seat.chips)).toBe(true);
        expect(seat.chips).toBeGreaterThanOrEqual(0);
      }
      s = pkApply(s, 0, { t: 'next' });
    }
  });
});

/* =============================== roulette =============================== */

describe('roulette host settings', () => {
  const one = [{ name: 'You', chips: 500, bot: false }];

  it('enforces the minimum bet and the caps per bet type', () => {
    const s = rtCreate(one, { minBet: 5, maxStraight: 20, maxOutside: 50 });
    expect(rtApply(s, 0, { t: 'bet', bet: { kind: 'red', amount: 4 } })).toBe(s);
    const red = rtApply(s, 0, { t: 'bet', bet: { kind: 'red', amount: 5 } });
    expect(betTotal(red.seats[0].bets)).toBe(5);
    // Outside cap: 50 total on red.
    expect(rtApply(red, 0, { t: 'bet', bet: { kind: 'red', amount: 46 } })).toBe(red);
    const capped = rtApply(red, 0, { t: 'bet', bet: { kind: 'red', amount: 45 } });
    expect(betTotal(capped.seats[0].bets)).toBe(50);
    // Straight cap: 20 on a single number.
    expect(rtApply(s, 0, { t: 'bet', bet: { kind: 'straight', n: 7, amount: 21 } })).toBe(s);
    const straight = rtApply(s, 0, { t: 'bet', bet: { kind: 'straight', n: 7, amount: 20 } });
    expect(straight.seats[0].chips).toBe(480);
    expect(rtApply(straight, 0, { t: 'bet', bet: { kind: 'straight', n: 7, amount: 5 } })).toBe(straight);
  });

  it('timeoutAction spins when there is a bet and advances after a result', () => {
    const s = rtCreate(one, { spinTimer: 10 });
    expect(rtModule.timeoutAction?.(s)).toBeNull(); // nobody has bet yet
    const bet = rtApply(s, 0, { t: 'bet', bet: { kind: 'even', amount: 10 } });
    expect(rtModule.timeoutAction?.(bet)).toEqual({ seat: 0, action: { t: 'spin' } });
    const spun = rtApply(bet, 0, { t: 'spin' });
    expect(spun.phase).toBe('result');
    expect(rtModule.timeoutAction?.(spun)).toEqual({ seat: 0, action: { t: 'next' } });
  });
});

/* ======================== results & pot conservation ======================== */

describe('per-player results and pot conservation', () => {
  it('computes start / end / profit and subtracts rebuys', () => {
    const mod = {
      cash: (s: { seats: { chips: number }[] }, seat: number) => s.seats[seat].chips,
      addOn: (s: { seats: { addOn?: number }[] }, seat: number) => s.seats[seat].addOn ?? 0,
    };
    const state = {
      seats: [
        { name: 'You', chips: 650, addOn: 500 },
        { name: 'Bot 1', chips: 350, addOn: 0 },
      ],
    };
    const rows = computeResults(mod, state, 1000);
    expect(rows[0]).toMatchObject({ seat: 0, name: 'You', start: 1000, end: 650, addOn: 500, profit: -850 });
    expect(rows[1]).toMatchObject({ seat: 1, name: 'Bot 1', start: 1000, end: 350, addOn: 0, profit: -650 });
  });

  it('pot games: starting chips + stake → zero-sum profit, all chips conserved', () => {
    const startingChips = 1000;
    const stake = 100;
    const seats = [
      { name: 'You', chips: startingChips - stake, bot: false },
      { name: 'Bot 1', chips: startingChips - stake, bot: true },
    ];
    const s = ludoCreate(seats, stake * seats.length);
    expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0) + s.pot).toBe(startingChips * seats.length);

    const done = ludoModule.removeSeat!(s, 1); // bot forfeits → seat 0 wins the pot
    const rows = computeResults(ludoModule, done, startingChips);
    expect(rows[0]).toMatchObject({ start: 1000, end: 1100, addOn: 0, profit: 100 });
    expect(rows[1]).toMatchObject({ start: 1000, end: 900, addOn: 0, profit: -100 });
    expect(rows.reduce((sum, row) => sum + row.profit, 0)).toBe(0);
    expect(rows.reduce((sum, row) => sum + row.end, 0)).toBe(1000 * 2);
  });
});
