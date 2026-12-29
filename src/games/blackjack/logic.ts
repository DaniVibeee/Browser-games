import type { Card } from '../core/cards';
import { makeDeck, shuffle } from '../core/cards';
import type { GameModule, SeatSeed } from '../core/types';
import type { BlackjackSettings } from '../../types';
import { BLACKJACK_DEFAULTS, sanitizeSettings } from '../settings';

export const MIN_BET = BLACKJACK_DEFAULTS.minBet;

export type BjStatus = 'idle' | 'playing' | 'stood' | 'bust' | 'blackjack' | 'surrendered' | 'gone';
export type BjResult = 'win' | 'lose' | 'push' | 'surrender';

/** One hand at the table. A seat has several only after splitting a pair. */
export interface BjHand {
  cards: Card[];
  bet: number;
  doubled: boolean;
  status: BjStatus;
  result?: BjResult;
  /** True for hands created by a split (a 21 here pays even money, not blackjack). */
  split?: boolean;
}

export interface BjSeat {
  name: string;
  chips: number;
  bet: number;
  cards: Card[];
  status: BjStatus;
  doubled: boolean;
  bot: boolean;
  result?: BjResult;
  /** Chips staked on insurance this round. */
  insurance: number;
  insuranceDecided: boolean;
  /**
   * Present only after a split (2–4 hands). The seat's cards/bet/doubled/status/
   * result fields then mirror the hand at `handIndex`.
   */
  hands?: BjHand[];
  handIndex?: number;
}

export interface BjRules {
  decks: number;
  dealerSoft17: 'stand' | 'hit';
  blackjackPayout: '3:2' | '6:5';
  insurance: boolean;
  surrender: boolean;
}

export interface BjState {
  phase: 'betting' | 'insurance' | 'playing' | 'dealer' | 'roundEnd' | 'over';
  deck: Card[];
  dealer: Card[];
  seats: BjSeat[];
  turn: number;
  round: number;
  minBet: number;
  maxBet: number;
  rules: BjRules;
}

export type BjAction =
  | { t: 'bet'; amount: number }
  | { t: 'insurance'; take: boolean }
  | { t: 'hit' }
  | { t: 'stand' }
  | { t: 'double' }
  | { t: 'split' }
  | { t: 'surrender' }
  | { t: 'next' }
  | { t: 'end' };

/** Total of a hand; soft means an ace is still counted as 11. */
export function handValue(cards: Card[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    if (card.r === 14) {
      aces++;
      total += 11;
    } else if (card.r >= 11) {
      total += 10;
    } else {
      total += card.r;
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

export const isBlackjack = (cards: Card[]) => cards.length === 2 && handValue(cards).total === 21;

const clone = (s: BjState): BjState => structuredClone(s);
const draw = (s: BjState): Card => s.deck.shift() as Card;

/** All hands of a seat for display (a single pseudo-hand when never split). */
export function seatHands(seat: BjSeat): BjHand[] {
  if (seat.hands && seat.hands.length) return seat.hands;
  return [
    {
      cards: seat.cards,
      bet: seat.bet,
      doubled: seat.doubled,
      status: seat.status,
      result: seat.result,
    },
  ];
}

/** Makes sure `seat.hands` exists and returns it (mutates the cloned state only). */
function ensureHands(seat: BjSeat): BjHand[] {
  if (!seat.hands || !seat.hands.length) {
    seat.hands = seatHands(seat);
    seat.handIndex = 0;
  }
  return seat.hands;
}

/** The hand the seat is currently playing. Requires a cloned (mutable) seat. */
function activeHand(seat: BjSeat): BjHand {
  const hands = ensureHands(seat);
  seat.handIndex = Math.min(Math.max(seat.handIndex ?? 0, 0), hands.length - 1);
  return hands[seat.handIndex];
}

/** Mirrors the active split hand onto the seat's legacy top-level fields. */
function syncSeat(seat: BjSeat) {
  if (!seat.hands || !seat.hands.length) return;
  const index = Math.min(Math.max(seat.handIndex ?? 0, 0), seat.hands.length - 1);
  seat.handIndex = index;
  const hand = seat.hands[index];
  seat.cards = hand.cards;
  seat.bet = hand.bet;
  seat.doubled = hand.doubled;
  seat.status = hand.status;
  seat.result = hand.result;
}

const isTenValue = (card: Card) => card.r >= 10 && card.r <= 13;

/** True when a pair (same value: 10/J/Q/K all count as ten, or two aces) can be split. */
function splittable(cards: Card[]): boolean {
  if (cards.length !== 2) return false;
  const [a, b] = cards;
  return a.r === b.r || (isTenValue(a) && isTenValue(b));
}

/** May the seat split its active hand right now? (Used by the view to show the button.) */
export function canSplit(state: BjState, seatIndex: number): boolean {
  if (state.phase !== 'playing' || state.turn !== seatIndex) return false;
  const seat = state.seats[seatIndex];
  if (!seat) return false;
  const hand = seat.hands ? seat.hands[seat.handIndex ?? 0] : seat;
  if (!hand || hand.status !== 'playing') return false;
  if (!splittable(hand.cards)) return false;
  if (seat.chips < hand.bet) return false;
  if (seat.hands && seat.hands.length >= 4) return false;
  return true;
}

/** After a hand finishes: play the next split hand of this seat, or pass the turn. */
function finishHand(s: BjState, seatIndex: number): BjState {
  const seat = s.seats[seatIndex];
  if (seat.hands && seat.hands.length > 1) {
    syncSeat(seat);
    const current = seat.handIndex ?? 0;
    const next = seat.hands.findIndex((hand, index) => index > current && hand.status === 'playing');
    if (next >= 0) {
      seat.handIndex = next;
      syncSeat(seat);
      return s;
    }
  }
  return nextPlayer(s);
}

function makeShoe(decks: number): Card[] {
  const cards: Card[] = [];
  for (let i = 0; i < decks; i++) cards.push(...makeDeck());
  return shuffle(cards);
}

function freshDeck(s: BjState): Card[] {
  // Reshuffle when the shoe drops below a quarter of its size.
  return s.deck.length < 13 * s.rules.decks ? makeShoe(s.rules.decks) : s.deck.slice();
}

function normallyPlayable(seat: BjSeat, minBet: number) {
  return seat.status !== 'gone' && seat.chips >= minBet;
}

export function create(seeds: SeatSeed[], settings?: Partial<BlackjackSettings>): BjState {
  const cfg = sanitizeSettings('blackjack', settings) as BlackjackSettings;
  return {
    phase: 'betting',
    deck: makeShoe(cfg.decks),
    dealer: [],
    seats: seeds.map((seed) => ({
      name: seed.name,
      chips: Math.max(0, Math.floor(seed.chips)),
      bet: 0,
      cards: [],
      status: seed.gone ? 'gone' : 'idle',
      doubled: false,
      bot: !!seed.bot,
      insurance: 0,
      insuranceDecided: false,
    })),
    turn: 0,
    round: 1,
    minBet: cfg.minBet,
    maxBet: cfg.maxBet,
    rules: {
      decks: cfg.decks,
      dealerSoft17: cfg.dealerSoft17,
      blackjackPayout: cfg.blackjackPayout,
      insurance: cfg.insurance,
      surrender: cfg.surrender,
    },
  };
}

/** True once every seat that can afford it has placed a bet. */
function allBetsIn(s: BjState): boolean {
  const contenders = s.seats.filter((seat) => seat.status !== 'gone' && seat.chips + seat.bet >= s.minBet);
  if (!contenders.length) return false;
  return contenders.every((seat) => seat.bet > 0);
}

/** Seats that still have to answer the insurance offer. */
export function insurancePending(state: BjState): number[] {
  if (state.phase !== 'insurance') return [];
  const out: number[] = [];
  state.seats.forEach((seat, index) => {
    if (seat.bet > 0 && seat.status !== 'blackjack' && seat.status !== 'gone' && !seat.insuranceDecided) {
      out.push(index);
    }
  });
  return out;
}

function beginPlay(s: BjState): BjState {
  const first = s.seats.findIndex((seat) => seat.status === 'playing');
  if (first === -1) return playDealer(s);
  s.phase = 'playing';
  s.turn = first;
  return s;
}

function resolveInsurance(s: BjState): BjState {
  const dealerBJ = isBlackjack(s.dealer);
  if (!dealerBJ) return beginPlay(s);
  // Dealer has blackjack: insurance pays 2:1, everything else settles right away.
  for (const seat of s.seats) {
    if (seat.status === 'gone') continue;
    if (seat.insurance > 0) seat.chips += seat.insurance * 3;
    if (seat.bet <= 0) continue;
    if (seat.status === 'blackjack') {
      seat.chips += seat.bet;
      seat.result = 'push';
    } else {
      seat.result = 'lose';
    }
  }
  s.phase = 'roundEnd';
  return s;
}

function dealRound(state: BjState): BjState {
  const s = clone(state);
  s.deck = freshDeck(s);
  s.dealer = [];
  for (const seat of s.seats) {
    seat.cards = [];
    seat.doubled = false;
    seat.result = undefined;
    seat.insurance = 0;
    seat.insuranceDecided = false;
    delete seat.hands;
    delete seat.handIndex;
    if (seat.bet <= 0) seat.status = seat.status === 'gone' ? 'gone' : 'idle';
    else seat.status = 'playing';
  }

  for (let pass = 0; pass < 2; pass++) {
    for (const seat of s.seats) {
      if (seat.bet > 0) seat.cards.push(draw(s));
    }
    s.dealer.push(draw(s));
  }

  for (const seat of s.seats) {
    if (seat.bet > 0 && isBlackjack(seat.cards)) seat.status = 'blackjack';
  }

  // Insurance is offered when the up card (dealer[0]) is an Ace.
  const upCard = s.dealer[0];
  if (s.rules.insurance && upCard && upCard.r === 14 && s.seats.some((seat) => seat.bet > 0 && seat.status === 'playing')) {
    s.phase = 'insurance';
    s.turn = 0;
    return s;
  }
  return beginPlay(s);
}

function nextPlayer(s: BjState): BjState {
  const next = s.seats.findIndex((seat, i) => i > s.turn && seat.status === 'playing');
  if (next >= 0) {
    s.turn = next;
    return s;
  }
  return playDealer(s);
}

/** Dealer reveals the hole card, draws per the soft-17 rule, then every bet settles. */
function playDealer(state: BjState): BjState {
  const s = clone(state);
  s.phase = 'dealer';
  s.deck = freshDeck(s);
  const hitSoft17 = s.rules.dealerSoft17 === 'hit';
  for (let guard = 0; guard < 20; guard++) {
    const { total, soft } = handValue(s.dealer);
    if (total < 17 || (total === 17 && soft && hitSoft17)) {
      s.dealer.push(draw(s));
    } else {
      break;
    }
  }

  const dealerTotal = handValue(s.dealer).total;
  const dealerBJ = isBlackjack(s.dealer);
  const bjBonus = (bet: number) =>
    s.rules.blackjackPayout === '3:2' ? Math.floor((bet * 3) / 2) : Math.floor((bet * 6) / 5);

  /** Settles one hand against the dealer and returns the chips won from the house. */
  const settleHand = (hand: BjHand): number => {
    if (hand.bet <= 0) return 0;
    const total = handValue(hand.cards).total;
    if (hand.status === 'surrendered') {
      hand.result = 'surrender';
      return Math.floor(hand.bet / 2);
    }
    if (hand.status === 'bust') {
      hand.result = 'lose';
      return 0;
    }
    if (hand.status === 'blackjack') {
      if (dealerBJ) {
        hand.result = 'push';
        return hand.bet;
      }
      hand.result = 'win';
      return hand.bet + bjBonus(hand.bet);
    }
    if (dealerBJ) {
      hand.result = 'lose';
      return 0;
    }
    if (dealerTotal > 21 || total > dealerTotal) {
      hand.result = 'win';
      return hand.bet * 2;
    }
    if (total === dealerTotal) {
      hand.result = 'push';
      return hand.bet;
    }
    hand.result = 'lose';
    return 0;
  };

  for (const seat of s.seats) {
    if (seat.status === 'gone') continue;
    if (seat.hands && seat.hands.length) {
      let won = 0;
      for (const hand of seat.hands) won += settleHand(hand);
      seat.chips += won;
      seat.handIndex = 0;
      syncSeat(seat);
      continue;
    }
    if (seat.bet <= 0) continue;
    // Single (never split) hand: settle a wrapper and copy the result back.
    const hand: BjHand = {
      cards: seat.cards,
      bet: seat.bet,
      doubled: seat.doubled,
      status: seat.status,
      result: seat.result,
    };
    seat.chips += settleHand(hand);
    seat.result = hand.result;
  }

  s.phase = 'roundEnd';
  return s;
}

function beginNextRound(state: BjState): BjState {
  const s = clone(state);
  for (const seat of s.seats) {
    seat.bet = 0;
    seat.cards = [];
    seat.result = undefined;
    seat.doubled = false;
    seat.insurance = 0;
    seat.insuranceDecided = false;
    delete seat.hands;
    delete seat.handIndex;
    if (seat.status === 'gone') continue;
    seat.status = 'idle';
  }
  s.dealer = [];
  s.round += 1;
  s.phase = 'betting';
  if (!s.seats.some((seat) => normallyPlayable(seat, s.minBet))) s.phase = 'over';
  return s;
}

export function apply(state: BjState, seatIndex: number, action: BjAction): BjState {
  const seat = state.seats[seatIndex];
  if (!seat) return state;

  switch (action.t) {
    case 'bet': {
      if (state.phase !== 'betting' || seat.status === 'gone') return state;
      if (seat.bet > 0) return state;
      const amount = Math.floor(action.amount);
      if (!Number.isFinite(amount) || amount < state.minBet || amount > state.maxBet || amount > seat.chips) {
        return state;
      }
      const s = clone(state);
      const target = s.seats[seatIndex];
      target.bet = amount;
      target.chips -= amount;
      target.status = 'playing';
      return allBetsIn(s) ? dealRound(s) : s;
    }
    case 'insurance': {
      if (state.phase !== 'insurance') return state;
      if (seat.bet <= 0 || seat.status === 'blackjack' || seat.status === 'gone' || seat.insuranceDecided) {
        return state;
      }
      const s = clone(state);
      const target = s.seats[seatIndex];
      const stake = Math.min(Math.floor(target.bet / 2), target.chips);
      target.insuranceDecided = true;
      target.insurance = action.take && stake > 0 ? stake : 0;
      if (target.insurance > 0) target.chips -= target.insurance;
      if (!s.seats.some((other) => other.bet > 0 && other.status !== 'blackjack' && other.status !== 'gone' && !other.insuranceDecided)) {
        return resolveInsurance(s);
      }
      return s;
    }
    case 'hit': {
      if (state.phase !== 'playing' || state.turn !== seatIndex) return state;
      const s = clone(state);
      const target = s.seats[seatIndex];
      const hand = activeHand(target);
      hand.cards.push(draw(s));
      const { total } = handValue(hand.cards);
      if (total > 21) {
        hand.status = 'bust';
        syncSeat(target);
        return finishHand(s, seatIndex);
      }
      if (total === 21) {
        hand.status = 'stood';
        syncSeat(target);
        return finishHand(s, seatIndex);
      }
      syncSeat(target);
      return s;
    }
    case 'stand': {
      if (state.phase !== 'playing' || state.turn !== seatIndex) return state;
      const s = clone(state);
      const target = s.seats[seatIndex];
      const hand = activeHand(target);
      hand.status = 'stood';
      syncSeat(target);
      return finishHand(s, seatIndex);
    }
    case 'double': {
      if (state.phase !== 'playing' || state.turn !== seatIndex) return state;
      if (seat.cards.length !== 2 || seat.chips < seat.bet) return state;
      const s = clone(state);
      const target = s.seats[seatIndex];
      const hand = activeHand(target);
      if (hand.cards.length !== 2 || target.chips < hand.bet) return state;
      target.chips -= hand.bet;
      hand.bet *= 2;
      hand.doubled = true;
      hand.cards.push(draw(s));
      const { total } = handValue(hand.cards);
      hand.status = total > 21 ? 'bust' : 'stood';
      syncSeat(target);
      return finishHand(s, seatIndex);
    }
    case 'split': {
      if (state.phase !== 'playing' || state.turn !== seatIndex) return state;
      if (!canSplit(state, seatIndex)) return state;
      const s = clone(state);
      const target = s.seats[seatIndex];
      const hands = ensureHands(target);
      const index = Math.min(Math.max(target.handIndex ?? 0, 0), hands.length - 1);
      const hand = hands[index];
      const splitAces = hand.cards[0].r === 14;
      target.chips -= hand.bet;
      const makeHand = (card: Card): BjHand => {
        const created: BjHand = {
          cards: [card, draw(s)],
          bet: hand.bet,
          doubled: false,
          status: 'playing',
          split: true,
        };
        if (splitAces) created.status = 'stood';
        else if (handValue(created.cards).total === 21) created.status = 'stood';
        return created;
      };
      const first = makeHand(hand.cards[0]);
      const second = makeHand(hand.cards[1]);
      hands.splice(index, 1, first, second);
      target.handIndex = index;
      syncSeat(target);
      // Aces (or a 21) finish immediately: move to the next hand or player.
      if (first.status !== 'playing') return finishHand(s, seatIndex);
      return s;
    }
    case 'surrender': {
      if (!state.rules.surrender) return state;
      if (state.phase !== 'playing' || state.turn !== seatIndex) return state;
      if (seat.cards.length !== 2 || seat.doubled || (seat.hands && seat.hands.length > 1)) return state;
      const s = clone(state);
      const target = s.seats[seatIndex];
      const hand = activeHand(target);
      hand.status = 'surrendered';
      syncSeat(target);
      return finishHand(s, seatIndex);
    }
    case 'next': {
      if (state.phase !== 'roundEnd') return state;
      return beginNextRound(state);
    }
    case 'end': {
      // Only the table host (seat 0) may close the table, and only between rounds.
      if (seatIndex !== 0) return state;
      if (state.phase !== 'betting' && state.phase !== 'roundEnd') return state;
      const s = clone(state);
      const refundBets = s.phase === 'betting'; // in roundEnd bets are already settled
      for (const target of s.seats) {
        if (refundBets) target.chips += target.bet;
        target.bet = 0;
      }
      s.phase = 'over';
      return s;
    }
  }
  return state;
}

function botBet(seat: BjSeat, state: BjState): number {
  const cap = Math.min(seat.chips, state.maxBet);
  const base = Math.min(cap, state.minBet * (cap >= state.minBet * 4 && Math.random() < 0.3 ? 2 : 1));
  return Math.max(state.minBet, base);
}

export const module: GameModule<BjState, BjAction> = {
  id: 'blackjack',
  canCashOut: true,
  create(seeds, opts) {
    return create(seeds, opts.settings as Partial<BlackjackSettings> | undefined);
  },
  apply,
  isOver(state) {
    if (state.phase === 'over') return true;
    if (state.phase !== 'betting') return false;
    return !state.seats.some(
      (seat) => seat.status !== 'gone' && seat.chips + seat.bet >= state.minBet,
    );
  },
  cash(state, seat) {
    return state.seats[seat]?.chips ?? 0;
  },
  actor(state) {
    if (state.phase === 'insurance') return insurancePending(state)[0] ?? null;
    if (state.phase === 'playing') return state.turn;
    if (state.phase === 'roundEnd') return 0;
    return null;
  },
  next(state) {
    if (state.phase === 'insurance') {
      const pending = insurancePending(state);
      const index = pending.find((i) => state.seats[i].bot);
      if (index !== undefined) return { seat: index, action: { t: 'insurance', take: false } };
      return null;
    }
    if (state.phase === 'betting') {
      const index = state.seats.findIndex(
        (seat) => seat.bot && seat.status !== 'gone' && seat.bet === 0 && seat.chips >= state.minBet,
      );
      if (index >= 0) {
        return { seat: index, action: { t: 'bet', amount: botBet(state.seats[index], state) } };
      }
      return null;
    }
    if (state.phase === 'playing') {
      const seat = state.seats[state.turn];
      if (!seat?.bot) return null;
      const hand = seat.hands ? seat.hands[seat.handIndex ?? 0] : seat;
      const { total, soft } = handValue(hand.cards);
      const hit = total < 17 || (total === 17 && soft);
      return { seat: state.turn, action: hit ? { t: 'hit' } : { t: 'stand' } };
    }
    return null;
  },
  timeoutAction(state) {
    if (state.phase === 'insurance') {
      const seat = insurancePending(state)[0];
      return seat === undefined ? null : { seat, action: { t: 'insurance', take: false } };
    }
    if (state.phase === 'playing') return { seat: state.turn, action: { t: 'stand' } };
    return null;
  },
  removeSeat(state, seatIndex) {
    if (!state.seats[seatIndex]) return state;
    const s = clone(state);
    const seat = s.seats[seatIndex];
    const staked = seat.hands && seat.hands.length ? seat.hands.reduce((sum, h) => sum + h.bet, 0) : seat.bet;
    seat.chips += staked;
    seat.bet = 0;
    seat.status = 'gone';
    seat.cards = [];
    delete seat.hands;
    delete seat.handIndex;
    seat.insuranceDecided = true;
    if (s.phase === 'playing' && s.turn === seatIndex) return nextPlayer(s);
    if (s.phase === 'insurance' && !insurancePending(s).length) return resolveInsurance(s);
    // Between rounds, a departure may be the last thing the deal was waiting for.
    if (s.phase === 'betting' && allBetsIn(s)) return dealRound(s);
    return s;
  },
};
