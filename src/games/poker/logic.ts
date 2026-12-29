import type { Card } from '../core/cards';
import { makeDeck, shuffle } from '../core/cards';
import type { GameModule, SeatSeed } from '../core/types';
import type { PokerSettings } from '../../types';
import { sanitizeSettings } from '../settings';
import type { HandScore } from './eval';
import { bestScore, categoryKey, compareScores, strengthOf } from './eval';

export const SMALL_BLIND = 10;
export const BIG_BLIND = 20;

export interface PkSeat {
  name: string;
  chips: number;
  cards: Card[];
  /** Chips committed on the current street. */
  bet: number;
  /** Chips committed during the whole hand (drives side pots). */
  totalBet: number;
  folded: boolean;
  allIn: boolean;
  acted: boolean;
  bot: boolean;
  gone: boolean;
  /** Voluntarily skipping hands; keeps their chips and is dealt in again when they return. */
  sittingOut: boolean;
  /** Extra chips added via rebuys during this session. */
  addOn: number;
  lastAction?: 'fold' | 'check' | 'call' | 'raise' | 'allin';
}

export interface PkShowdown {
  seat: number;
  score: HandScore;
  key: string;
}

export interface PkLog {
  key: string;
  vars?: Record<string, string | number>;
}

export interface PkState {
  phase: 'preflop' | 'flop' | 'turn' | 'river' | 'handOver';
  deck: Card[];
  board: Card[];
  seats: PkSeat[];
  currentBet: number;
  minRaise: number;
  turn: number;
  dealer: number;
  smallBlind: number;
  bigBlind: number;
  log: PkLog | null;
  winners: number[];
  showdown: PkShowdown[] | null;
  handNo: number;
  potWon: number;
  /** Log entries for the hand history panel. */
  history: PkLog[];
  /** Starting stack of the session (also the rebuy size). */
  initialChips: number;
  /** Latest quick reaction from the table (host-authoritative, synced to rooms). */
  emote: { seat: number; emoji: string; seq: number } | null;
  settings: {
    blindIncreaseEvery: number;
    actionTimer: number;
    rebuy: boolean;
    deckStyle?: 'standard' | 'four';
  };
}

export type PkAction =
  | { t: 'fold' }
  | { t: 'check' }
  | { t: 'call' }
  | { t: 'raise'; to: number }
  | { t: 'allin' }
  | { t: 'rebuy' }
  | { t: 'sitOut'; value: boolean }
  | { t: 'emote'; emoji: string }
  | { t: 'next' };

/** Quick reactions allowed at the poker table. */
export const POKER_EMOTES = ['👍', '🔥', '😂', '😱', '🎉', '🤔'] as const;

/** Test seam: replace Math.random for shuffles and bot decisions. */
let pokerRng: () => number = Math.random;
export function __setPokerRngForTest(rng: (() => number) | null) {
  pokerRng = rng ?? Math.random;
}

const clone = (s: PkState): PkState => structuredClone(s);
const liveSeats = (s: PkState) => s.seats.filter((seat) => !seat.folded && !seat.gone);
export const potTotal = (s: PkState) => s.seats.reduce((sum, seat) => sum + seat.totalBet, 0);

function nextIndex(s: PkState, from: number, predicate: (seat: PkSeat) => boolean): number {
  for (let step = 1; step <= s.seats.length; step++) {
    const index = ((from + step) % s.seats.length + s.seats.length) % s.seats.length;
    if (predicate(s.seats[index])) return index;
  }
  return -1;
}

function nextActor(s: PkState, from: number): number {
  return nextIndex(
    s,
    from,
    (seat) =>
      !seat.folded && !seat.gone && !seat.allIn && (!seat.acted || seat.bet < s.currentBet),
  );
}

function drawN(s: PkState, n: number): Card[] {
  const out: Card[] = [];
  for (let i = 0; i < n; i++) {
    const card = s.deck.pop();
    if (card) out.push(card);
  }
  return out;
}

/**
 * The deck contents are identical for both styles — the "four" style only
 * changes how suits are coloured in the UI (see suitColor in core/cards).
 */
export function deckForStyle(_style?: 'standard' | 'four'): Card[] {
  return makeDeck();
}

function postBlind(s: PkState, index: number, amount: number) {
  const seat = s.seats[index];
  if (!seat) return;
  const pay = Math.min(amount, seat.chips);
  seat.chips -= pay;
  seat.bet += pay;
  seat.totalBet += pay;
  if (seat.chips === 0) seat.allIn = true;
}

function streetComplete(s: PkState): boolean {
  if (liveSeats(s).length <= 1) return true;
  const canAct = liveSeats(s).filter((seat) => !seat.allIn);
  if (canAct.length === 0) return true;
  if (canAct.length === 1) return canAct[0].bet >= s.currentBet;
  return canAct.every((seat) => seat.acted && seat.bet === s.currentBet);
}

function startHand(state: PkState): PkState {
  const s = clone(state);
  s.handNo += 1;
  // Blinds go up every N hands when configured (0 = fixed blinds).
  if (
    s.settings.blindIncreaseEvery > 0 &&
    s.handNo > 1 &&
    (s.handNo - 1) % s.settings.blindIncreaseEvery === 0
  ) {
    s.smallBlind *= 2;
    s.bigBlind *= 2;
  }
  s.deck = shuffle(deckForStyle(s.settings.deckStyle), pokerRng);
  s.board = [];
  s.showdown = null;
  s.winners = [];
  s.potWon = 0;
  s.phase = 'preflop';
  s.currentBet = 0;
  s.minRaise = s.bigBlind;

  for (const seat of s.seats) {
    seat.cards = [];
    seat.bet = 0;
    seat.totalBet = 0;
    seat.allIn = false;
    seat.acted = false;
    seat.lastAction = undefined;
    seat.folded = seat.gone || seat.chips <= 0 || seat.sittingOut;
  }

  const live = s.seats.map((_, index) => index).filter((index) => !s.seats[index].folded);
  if (live.length < 2) {
    s.log = { key: 'poker.log.notEnough' };
    return s;
  }

  s.dealer = nextIndex(s, s.dealer, (seat) => !seat.folded);

  for (let pass = 0; pass < 2; pass++) {
    for (const index of live) {
      const card = s.deck.pop();
      if (card) s.seats[index].cards.push(card);
    }
  }

  const headsUp = live.length === 2;
  const sb = headsUp ? s.dealer : nextIndex(s, s.dealer, (seat) => !seat.folded);
  const bb = nextIndex(s, sb, (seat) => !seat.folded);

  postBlind(s, sb, s.smallBlind);
  postBlind(s, bb, s.bigBlind);
  s.currentBet = Math.max(...s.seats.map((seat) => seat.bet));

  const first = headsUp ? sb : nextIndex(s, bb, (seat) => !seat.folded);
  s.turn = s.seats[first]?.allIn ? nextActor(s, first) : first;
  if (s.turn < 0) s.turn = first;
  s.log = { key: 'poker.log.newHand', vars: { n: s.handNo } };
  return s;
}

export function create(seeds: SeatSeed[], rawSettings?: Partial<PokerSettings>): PkState {
  const settings = sanitizeSettings('poker', rawSettings) as PokerSettings;
  const bigBlind = Math.max(settings.smallBlind, settings.bigBlind);
  const state: PkState = {
    phase: 'preflop',
    deck: [],
    board: [],
    seats: seeds.map((seed) => ({
      name: seed.name,
      chips: Math.max(0, Math.floor(seed.chips)),
      cards: [],
      bet: 0,
      totalBet: 0,
      folded: !!seed.gone,
      allIn: false,
      acted: false,
      bot: !!seed.bot,
      gone: !!seed.gone,
      sittingOut: false,
      addOn: 0,
    })),
    currentBet: 0,
    minRaise: bigBlind,
    turn: 0,
    dealer: -1,
    smallBlind: settings.smallBlind,
    bigBlind,
    log: null,
    winners: [],
    showdown: null,
    handNo: 0,
    potWon: 0,
    history: [],
    emote: null,
    initialChips: seeds.find((seed) => !seed.gone && seed.chips > 0)?.chips ?? 0,
    settings: {
      blindIncreaseEvery: settings.blindIncreaseEvery,
      actionTimer: settings.actionTimer,
      rebuy: settings.rebuy,
      deckStyle: settings.deckStyle ?? 'standard',
    },
  };
  return startHand(state);
}

function awardUncontested(s: PkState): PkState {
  const winner = s.seats.findIndex((seat) => !seat.folded && !seat.gone);
  const total = potTotal(s);
  if (winner >= 0) s.seats[winner].chips += total;
  s.seats.forEach((seat) => {
    seat.totalBet = 0;
    seat.bet = 0;
  });
  s.winners = winner >= 0 ? [winner] : [];
  s.potWon = total;
  s.phase = 'handOver';
  s.log = {
    key: 'poker.log.win',
    vars: { name: winner >= 0 ? s.seats[winner].name : '', n: total },
  };
  return s;
}

function showdownHand(s: PkState): PkState {
  const scored = s.seats
    .map((seat, index) => ({ seat, index }))
    .filter((entry) => !entry.seat.folded && !entry.seat.gone)
    .map((entry) => ({
      seat: entry.index,
      score: bestScore([...entry.seat.cards, ...s.board]),
    }));

  s.showdown = scored.map((entry) => ({
    seat: entry.seat,
    score: entry.score,
    key: categoryKey(entry.score),
  }));

  const total = potTotal(s);
  const levels = [...new Set(s.seats.filter((seat) => seat.totalBet > 0).map((seat) => seat.totalBet))].sort(
    (a, b) => a - b,
  );

  let previous = 0;
  const winners: number[] = [];
  for (const level of levels) {
    const contributors = s.seats.filter((seat) => seat.totalBet >= level);
    const amount = (level - previous) * contributors.length;
    previous = level;
    if (amount <= 0) continue;

    const eligible = scored.filter(
      (entry) => s.seats[entry.seat].totalBet >= level && !s.seats[entry.seat].folded,
    );
    if (!eligible.length) continue;

    let best = eligible[0];
    for (const entry of eligible) {
      if (compareScores(entry.score, best.score) > 0) best = entry;
    }
    const potWinners = eligible.filter((entry) => compareScores(entry.score, best.score) === 0);
    const share = Math.floor(amount / potWinners.length);
    const remainder = amount % potWinners.length;
    potWinners.forEach((entry, index) => {
      s.seats[entry.seat].chips += share + (index < remainder ? 1 : 0);
      if (!winners.includes(entry.seat)) winners.push(entry.seat);
    });
  }

  s.seats.forEach((seat) => {
    seat.totalBet = 0;
    seat.bet = 0;
  });
  s.winners = winners;
  s.potWon = total;
  s.phase = 'handOver';
  const names = winners.map((index) => s.seats[index].name).join(', ');
  s.log = { key: 'poker.log.showdown', vars: { name: names, n: total } };
  return s;
}

function nextStreet(s: PkState): PkState {
  if (s.phase === 'river') return showdownHand(s);

  s.phase = s.phase === 'preflop' ? 'flop' : s.phase === 'flop' ? 'turn' : 'river';
  for (const seat of s.seats) {
    seat.bet = 0;
    seat.acted = false;
    seat.lastAction = undefined;
  }
  s.currentBet = 0;
  s.minRaise = s.bigBlind;

  if (s.phase === 'flop') s.board.push(...drawN(s, 3));
  else s.board.push(...drawN(s, 1));

  const canAct = s.seats.some((seat) => !seat.folded && !seat.gone && !seat.allIn);
  if (!canAct) return nextStreet(s);

  s.turn = nextActor(s, s.dealer);
  if (s.turn < 0) return nextStreet(s);
  return s;
}

function advance(s: PkState): PkState {
  if (liveSeats(s).length <= 1) return awardUncontested(s);
  if (streetComplete(s)) return nextStreet(s);
  const next = nextActor(s, s.turn);
  if (next < 0) return nextStreet(s);
  s.turn = next;
  return s;
}

export function apply(state: PkState, seatIndex: number, action: PkAction): PkState {
  if (action.t === 'emote') {
    const seat = state.seats[seatIndex];
    if (!seat || !(POKER_EMOTES as readonly string[]).includes(action.emoji)) return state;
    const s = clone(state);
    s.emote = { seat: seatIndex, emoji: action.emoji, seq: (state.emote?.seq ?? 0) + 1 };
    return s;
  }

  if (action.t === 'sitOut') {
    const seat = state.seats[seatIndex];
    if (!seat || seat.gone || seat.bot) return state;
    const value = action.value === true;
    if (seat.sittingOut === value) return state;
    const s = clone(state);
    const target = s.seats[seatIndex];
    target.sittingOut = value;
    s.log = { key: value ? 'poker.log.sitOut' : 'poker.log.sitBack', vars: { name: target.name } };
    // Sitting out mid-hand folds the hand in progress; the seat keeps its chips.
    if (value && !target.folded && s.phase !== 'handOver') {
      target.folded = true;
      target.acted = true;
      target.lastAction = 'fold';
      if (s.turn === seatIndex) {
        const next = advance(s);
        if (next.log) next.history = [...next.history, next.log];
        return next;
      }
    }
    return s;
  }

  if (action.t === 'next') {
    if (state.phase !== 'handOver' || seatIndex !== 0) return state;
    // Do not deal a hand with fewer than two players in it.
    const eligible = state.seats.filter((seat) => !seat.gone && !seat.sittingOut && seat.chips > 0).length;
    if (eligible < 2) return state;
    const next = startHand(state);
    if (next.log) next.history = [...next.history, next.log];
    return next;
  }

  if (action.t === 'rebuy') {
    const seat = state.seats[seatIndex];
    if (!seat || seat.gone || !state.settings.rebuy) return state;
    if (state.phase !== 'handOver' || seat.chips !== 0 || state.initialChips <= 0) return state;
    const s = clone(state);
    const target = s.seats[seatIndex];
    target.chips += s.initialChips;
    target.addOn += s.initialChips;
    s.log = { key: 'poker.log.rebuy', vars: { name: target.name, n: s.initialChips } };
    return s;
  }

  if (state.phase === 'handOver') return state;
  const current = state.seats[seatIndex];
  if (!current || current.folded || current.gone || current.allIn) return state;
  if (state.turn !== seatIndex) return state;

  const s = clone(state);
  const me = s.seats[seatIndex];
  const toCall = s.currentBet - me.bet;

  switch (action.t) {
    case 'fold': {
      me.folded = true;
      me.acted = true;
      me.lastAction = 'fold';
      s.log = { key: 'poker.log.fold', vars: { name: me.name } };
      break;
    }
    case 'check': {
      if (toCall > 0) return state;
      me.acted = true;
      me.lastAction = 'check';
      break;
    }
    case 'call': {
      const pay = Math.min(toCall, me.chips);
      me.chips -= pay;
      me.bet += pay;
      me.totalBet += pay;
      if (me.chips === 0) me.allIn = true;
      me.acted = true;
      me.lastAction = 'call';
      s.log = { key: 'poker.log.call', vars: { name: me.name, n: pay } };
      break;
    }
    case 'raise': {
      const target = Math.floor(action.to);
      const maxTarget = me.bet + me.chips;
      if (!Number.isFinite(target) || target <= s.currentBet) return state;
      const finalTarget = Math.min(target, maxTarget);
      if (finalTarget < s.currentBet + s.minRaise && finalTarget < maxTarget) return state;

      const pay = finalTarget - me.bet;
      me.chips -= pay;
      me.bet = finalTarget;
      me.totalBet += pay;
      const raiseSize = finalTarget - s.currentBet;
      s.currentBet = finalTarget;
      if (raiseSize >= s.minRaise) s.minRaise = raiseSize;
      if (me.chips === 0) me.allIn = true;
      me.acted = true;
      me.lastAction = 'raise';
      s.seats.forEach((other) => {
        if (other !== me && !other.folded && !other.allIn && !other.gone) other.acted = false;
      });
      s.log = { key: 'poker.log.raise', vars: { name: me.name, n: finalTarget } };
      break;
    }
    case 'allin': {
      const pay = me.chips;
      if (pay <= 0) return state;
      me.chips = 0;
      me.bet += pay;
      me.totalBet += pay;
      me.allIn = true;
      me.acted = true;
      me.lastAction = 'allin';
      if (me.bet > s.currentBet) {
        const raiseSize = me.bet - s.currentBet;
        s.currentBet = me.bet;
        if (raiseSize >= s.minRaise) s.minRaise = raiseSize;
        s.seats.forEach((other) => {
          if (other !== me && !other.folded && !other.allIn && !other.gone) other.acted = false;
        });
      }
      s.log = { key: 'poker.log.allin', vars: { name: me.name, n: pay } };
      break;
    }
  }

  const next = advance(s);
  if (next.log && next.log !== state.log) {
    next.history = [...next.history, next.log];
  }
  return next;
}

/** Bot decision: strength + pot odds with a little randomness. */
function botAction(state: PkState): PkAction {
  const seat = state.seats[state.turn];
  const toCall = state.currentBet - seat.bet;
  const pot = potTotal(state);
  const strength = strengthOf(seat.cards, state.board);
  const maxTarget = seat.bet + seat.chips;
  const minTarget = state.currentBet + state.minRaise;
  const roll = pokerRng();

  const tryRaise = (): PkAction => {
    if (maxTarget <= state.currentBet) return { t: 'call' };
    const target = Math.min(maxTarget, Math.max(minTarget, Math.round(state.currentBet + pot * 0.6)));
    return { t: 'raise', to: target };
  };

  if (toCall <= 0) {
    if (strength > 0.74 && roll < 0.55) return tryRaise();
    return { t: 'check' };
  }

  const potOdds = toCall / Math.max(1, pot + toCall);

  if (strength > 0.9 && roll < 0.55) return tryRaise();
  if (strength < 0.34 && toCall > state.bigBlind && strength < potOdds) return { t: 'fold' };
  if (strength < 0.28 && toCall > state.bigBlind * 2) return { t: 'fold' };
  if (toCall >= seat.chips) return strength > 0.5 ? { t: 'allin' } : { t: 'fold' };
  return { t: 'call' };
}

export const module: GameModule<PkState, PkAction> = {
  id: 'poker',
  canCashOut: true,
  create(seeds, opts) {
    return create(seeds, opts.settings as Partial<PokerSettings> | undefined);
  },
  apply,
  isOver(state) {
    if (state.phase !== 'handOver') return false;
    const solvent = state.seats.filter((seat) => !seat.gone && seat.chips > 0);
    if (solvent.length <= 1) return true;
    // A player sitting out keeps their chips: the table stays open for them.
    if (state.seats.some((seat) => seat.sittingOut && seat.chips > 0)) return false;
    // Without rebuys the human busting out ends the solo session; with rebuys
    // the player is a spectator until they rebuy at the end of the hand.
    if (!state.settings.rebuy && state.seats[0] && state.seats[0].chips <= 0) return true;
    return false;
  },
  cash(state, seat) {
    return state.seats[seat]?.chips ?? 0;
  },
  addOn(state, seat) {
    return state.seats[seat]?.addOn ?? 0;
  },
  actor(state) {
    if (state.phase === 'handOver') return 0;
    return state.turn;
  },
  timeoutAction(state) {
    if (state.phase === 'handOver') return null;
    const seat = state.seats[state.turn];
    if (!seat) return null;
    const toCall = state.currentBet - seat.bet;
    return { seat: state.turn, action: toCall > 0 ? { t: 'fold' } : { t: 'check' } };
  },
  next(state) {
    if (state.phase === 'handOver') return null;
    const seat = state.seats[state.turn];
    if (!seat?.bot) return null;
    return { seat: state.turn, action: botAction(state) };
  },
  summary(state) {
    if (!state.winners.length) return null;
    const names = state.winners.map((index) => state.seats[index]?.name ?? '').join(', ');
    return { key: 'poker.log.showdown', vars: { name: names, n: state.potWon } };
  },
  removeSeat(state, seatIndex) {
    if (!state.seats[seatIndex]) return state;
    const s = clone(state);
    s.seats[seatIndex].folded = true;
    s.seats[seatIndex].gone = true;
    s.seats[seatIndex].acted = true;
    if (s.turn === seatIndex) return advance(s);
    return s;
  },
};
