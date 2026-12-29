import type { GameModule, SeatSeed } from '../core/types';
import type { RouletteSettings } from '../../types';
import { sanitizeSettings } from '../settings';

export const RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export type Color = 'red' | 'black' | 'green';

export const colorOf = (n: number): Color => (n === 0 ? 'green' : RED_NUMBERS.has(n) ? 'red' : 'black');

export type BetKind = 'straight' | 'red' | 'black' | 'odd' | 'even' | 'dozen';
export type CallId = 'voisins' | 'tiers' | 'orphelins' | 'neighbors';
export type RBetKind = BetKind | 'call';

export interface RBet {
  kind: RBetKind;
  /** straight: 0..36, dozen: 1..3, call+neighbors: the number whose neighbours are covered */
  n?: number;
  /** Call-bet id (only when kind === 'call'). */
  call?: CallId;
  amount: number;
}

/** Physical order of numbers around a European single-zero wheel. */
export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31,
  9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

/** Chips needed for one standard unit-pack of each call bet. */
export const CALL_UNITS: Record<CallId, number> = {
  voisins: 9,
  tiers: 6,
  orphelins: 5,
  neighbors: 5,
};

/** Numbers covered by the fixed call bets. */
export const CALL_NUMBERS: Record<Exclude<CallId, 'neighbors'>, number[]> = {
  // 0-2-3 trio + splits 4/7, 12/15, 18/21, 19/22, 25/28, 26/29, 32/35
  voisins: [0, 2, 3, 4, 7, 12, 15, 18, 21, 19, 22, 25, 28, 26, 29, 32, 35],
  // 5/8, 10/11, 13/16, 23/24, 27/30, 33/36
  tiers: [5, 8, 10, 11, 13, 16, 23, 24, 27, 30, 33, 36],
  // 1 straight + 6/9, 14/17, 17/20, 31/34
  orphelins: [1, 6, 9, 14, 17, 20, 31, 34],
};

/** The target number and its two wheel neighbours on each side (5 numbers). */
export function neighborNumbers(target: number, span = 2): number[] {
  const index = WHEEL_ORDER.indexOf(target);
  if (index < 0) return [];
  const out: number[] = [];
  for (let offset = -span; offset <= span; offset++) {
    out.push(WHEEL_ORDER[(index + offset + WHEEL_ORDER.length) % WHEEL_ORDER.length]);
  }
  return out;
}

/** Every number covered by a call bet. */
export function callNumbers(bet: Pick<RBet, 'call' | 'n'>): number[] {
  if (!bet.call) return [];
  if (bet.call === 'neighbors') return bet.n === undefined ? [] : neighborNumbers(bet.n);
  return CALL_NUMBERS[bet.call];
}

/**
 * Chips returned for ONE full unit-pack when `result` hits (0 = loses).
 * Derived from the classic French table placements, so the house edge of every
 * call bet stays the same 1/37 as single-number bets:
 *  - Voisins: 2 chips on the 0-2-3 trio (11:1 -> 24) and 1 chip on seven splits (17:1 -> 18)
 *  - Tiers: 1 chip on six splits (17:1 -> 18)
 *  - Orphelins: 1 chip straight on 1 (35:1 -> 36), 1 chip on four splits (17:1 -> 18);
 *    17 lies in two splits so it returns 36
 *  - Neighbours: 1 chip straight on each of the 5 numbers (35:1 -> 36)
 */
export function callPackReturn(bet: Pick<RBet, 'call' | 'n'>, result: number): number {
  if (bet.call === 'voisins') {
    if (result === 0 || result === 2 || result === 3) return 24;
    if ([4, 7, 12, 15, 18, 21, 19, 22, 25, 28, 26, 29, 32, 35].includes(result)) return 18;
    return 0;
  }
  if (bet.call === 'tiers') return CALL_NUMBERS.tiers.includes(result) ? 18 : 0;
  if (bet.call === 'orphelins') {
    if (result === 1 || result === 17) return 36;
    if ([6, 9, 14, 20, 31, 34].includes(result)) return 18;
    return 0;
  }
  if (bet.call === 'neighbors') {
    return bet.n !== undefined && neighborNumbers(bet.n).includes(result) ? 36 : 0;
  }
  return 0;
}

export interface RSeat {
  name: string;
  chips: number;
  bets: RBet[];
  bot: boolean;
  gone: boolean;
  lastWin: number;
}

export interface RState {
  phase: 'betting' | 'result' | 'over';
  seats: RSeat[];
  round: number;
  result: number | null;
  /** Increments per spin; drives the wheel animation. */
  spinSeq: number;
  history: number[];
  /** Bet limits from the host settings. */
  minBet: number;
  maxStraight: number;
  maxOutside: number;
  spinTimer: number;
}

export type RAction =
  | { t: 'bet'; bet: RBet }
  | { t: 'undo' }
  | { t: 'clear' }
  | { t: 'spin' }
  | { t: 'next' }
  | { t: 'end' };

export const betKey = (bet: Pick<RBet, 'kind' | 'n' | 'call'>) =>
  bet.kind === 'straight'
    ? `s${bet.n}`
    : bet.kind === 'dozen'
      ? `d${bet.n}`
      : bet.kind === 'call'
        ? `c:${bet.call ?? ''}:${bet.n ?? ''}`
        : bet.kind;

export function betTotal(bets: RBet[]): number {
  return bets.reduce((sum, bet) => sum + bet.amount, 0);
}

/** Total chips returned by a bet (stake included) for the drawn number. */
export function payoutOf(bet: RBet, n: number): number {
  if (bet.kind === 'call') {
    if (!bet.call) return 0;
    const units = CALL_UNITS[bet.call];
    const packs = Math.floor(bet.amount / units);
    if (packs <= 0) return 0;
    return packs * callPackReturn(bet, n);
  }
  if (bet.kind === 'straight') return bet.n === n ? bet.amount * 36 : 0;
  if (bet.kind === 'red') return colorOf(n) === 'red' ? bet.amount * 2 : 0;
  if (bet.kind === 'black') return colorOf(n) === 'black' ? bet.amount * 2 : 0;
  if (bet.kind === 'odd') return n !== 0 && n % 2 === 1 ? bet.amount * 2 : 0;
  if (bet.kind === 'even') return n !== 0 && n % 2 === 0 ? bet.amount * 2 : 0;
  if (bet.kind === 'dozen') {
    const bracket = Math.floor((n - 1) / 12) + 1;
    return n !== 0 && bracket === bet.n ? bet.amount * 3 : 0;
  }
  return 0;
}

const clone = (s: RState): RState => structuredClone(s);

export function create(seeds: SeatSeed[], rawSettings?: Partial<RouletteSettings>): RState {
  const cfg = sanitizeSettings('roulette', rawSettings) as RouletteSettings;
  return {
    phase: 'betting',
    seats: seeds.map((seed) => ({
      name: seed.name,
      chips: Math.max(0, Math.floor(seed.chips)),
      bets: [],
      bot: !!seed.bot,
      gone: !!seed.gone,
      lastWin: 0,
    })),
    round: 1,
    result: null,
    spinSeq: 0,
    history: [],
    minBet: cfg.minBet,
    maxStraight: cfg.maxStraight,
    maxOutside: cfg.maxOutside,
    spinTimer: cfg.spinTimer,
  };
}

/** Maximum total allowed on one bet key of this kind. */
export function betCap(state: RState, kind: RBetKind): number {
  return kind === 'straight' ? state.maxStraight : state.maxOutside;
}

/** Validates a bet payload (shape + limits + call-pack divisibility). */
export function validBet(state: RState, bet: RBet, seatChips: number): boolean {
  if (bet.kind === 'call') {
    if (!bet.call || !(bet.call in CALL_UNITS)) return false;
    if (bet.call === 'neighbors') {
      if (bet.n === undefined || bet.n < 0 || bet.n > 36 || !Number.isInteger(bet.n)) return false;
    } else if (bet.n !== undefined) {
      return false;
    }
    const units = CALL_UNITS[bet.call];
    if (bet.amount % units !== 0) return false;
  }
  return Number.isFinite(bet.amount) && bet.amount >= state.minBet && bet.amount <= seatChips;
}

function resolve(state: RState): RState {
  const s = clone(state);
  s.result = Math.floor(Math.random() * 37);
  s.spinSeq += 1;
  s.history = [s.result, ...s.history].slice(0, 12);
  for (const seat of s.seats) {
    let win = 0;
    for (const bet of seat.bets) win += payoutOf(bet, s.result);
    seat.chips += win;
    seat.lastWin = win;
  }
  s.phase = 'result';
  return s;
}

export function apply(state: RState, seatIndex: number, action: RAction): RState {
  const seat = state.seats[seatIndex];
  if (!seat) return state;

  switch (action.t) {
    case 'bet': {
      if (state.phase !== 'betting' || seat.gone) return state;
      const amount = Math.floor(action.bet.amount);
      const { kind, n, call } = action.bet;
      if (!Number.isFinite(amount) || amount < state.minBet || amount > seat.chips) return state;
      if (kind === 'straight' && (n === undefined || n < 0 || n > 36)) return state;
      if (kind === 'dozen' && (n === undefined || n < 1 || n > 3)) return state;
      if (kind === 'call' && !call) return state;
      if (!validBet(state, { kind, n, call, amount }, seat.chips)) return state;
      const key = betKey({ kind, n, call });
      const onKey = seat.bets.find((bet) => betKey(bet) === key)?.amount ?? 0;
      if (onKey + amount > betCap(state, kind)) return state;
      const s = clone(state);
      const target = s.seats[seatIndex];
      target.chips -= amount;
      const existing = target.bets.find((bet) => betKey(bet) === key);
      if (existing) existing.amount += amount;
      else target.bets.push({ kind, n, call, amount });
      return s;
    }
    case 'undo': {
      if (state.phase !== 'betting') return state;
      const s = clone(state);
      const target = s.seats[seatIndex];
      const last = target.bets.pop();
      if (!last) return state;
      target.chips += last.amount;
      return s;
    }
    case 'clear': {
      if (state.phase !== 'betting') return state;
      const s = clone(state);
      const target = s.seats[seatIndex];
      target.chips += betTotal(target.bets);
      target.bets = [];
      return s;
    }
    case 'spin': {
      if (state.phase !== 'betting') return state;
      if (seatIndex !== 0) return state; // the table host spins
      const anyBet = state.seats.some((s) => !s.gone && betTotal(s.bets) > 0);
      if (!anyBet) return state;
      return resolve(state);
    }
    case 'next': {
      if (state.phase !== 'result') return state;
      if (seatIndex !== 0) return state;
      const s = clone(state);
      for (const target of s.seats) {
        target.bets = [];
        target.lastWin = 0;
      }
      s.result = null;
      s.round += 1;
      s.phase = 'betting';
      if (!s.seats.some((target) => !target.gone && target.chips > 0)) s.phase = 'over';
      return s;
    }
    case 'end': {
      if (seatIndex !== 0 || state.phase === 'over') return state;
      const s = clone(state);
      if (s.phase === 'betting') {
        for (const target of s.seats) {
          target.chips += betTotal(target.bets);
          target.bets = [];
        }
      }
      s.phase = 'over';
      return s;
    }
  }
  return state;
}

/** A bot places a couple of small bets (respecting the limits), then leaves the spin to the human. */
function botBet(state: RState, index: number): RAction | null {
  const seat = state.seats[index];
  if (seat.gone || seat.bets.length >= 2 || seat.chips < state.minBet) return null;

  let kind: BetKind;
  let n: number | undefined;
  const roll = Math.random();
  if (roll < 0.35) {
    kind = Math.random() < 0.5 ? 'red' : 'black';
  } else if (roll < 0.6) {
    kind = Math.random() < 0.5 ? 'odd' : 'even';
  } else if (roll < 0.8) {
    kind = 'dozen';
    n = 1 + Math.floor(Math.random() * 3);
  } else {
    kind = 'straight';
    n = Math.floor(Math.random() * 37);
  }

  const key = betKey({ kind, n });
  const onKey = seat.bets.find((bet) => betKey(bet) === key)?.amount ?? 0;
  const cap = betCap(state, kind) - onKey;
  const target = Math.min(seat.chips, Math.max(state.minBet, seat.chips >= 50 ? 10 : 5), cap);
  if (target < state.minBet) return null;
  return { t: 'bet', bet: { kind, n, amount: target } };
}

export const module: GameModule<RState, RAction> = {
  id: 'roulette',
  optimistic: true,
  canCashOut: true,
  create(seeds, opts) {
    return create(seeds, opts.settings as Partial<RouletteSettings> | undefined);
  },
  apply,
  isOver(state) {
    if (state.phase === 'over') return true;
    return !state.seats.some((seat) => !seat.gone && seat.chips > 0);
  },
  cash(state, seat) {
    return state.seats[seat]?.chips ?? 0;
  },
  actor(state) {
    return state.phase === 'result' ? 0 : null;
  },
  timeoutAction(state) {
    if (state.phase === 'betting') {
      const anyBet = state.seats.some((seat) => !seat.gone && betTotal(seat.bets) > 0);
      return anyBet ? { seat: 0, action: { t: 'spin' } } : null;
    }
    if (state.phase === 'result') return { seat: 0, action: { t: 'next' } };
    return null;
  },
  next(state) {
    if (state.phase !== 'betting') return null;
    for (let i = 0; i < state.seats.length; i++) {
      const seat = state.seats[i];
      if (!seat.bot || seat.gone) continue;
      const action = botBet(state, i);
      if (action) return { seat: i, action };
    }
    return null;
  },
  removeSeat(state, seatIndex) {
    if (!state.seats[seatIndex]) return state;
    const s = clone(state);
    const seat = s.seats[seatIndex];
    seat.chips += betTotal(seat.bets);
    seat.bets = [];
    seat.gone = true;
    return s;
  },
};
