import type { Card } from '../core/cards';
import { makeDeck, shuffle } from '../core/cards';
import type { GameModule, SeatSeed } from '../core/types';

/** 66 uses a 24-card deck: 9, 10, J, Q, K, A in four suits. */
export const S66_RANKS = [9, 10, 11, 12, 13, 14];

export const cardPoints = (card: Card): number => {
  if (card.r === 14) return 11;
  if (card.r === 10) return 10;
  if (card.r === 13) return 4;
  if (card.r === 12) return 3;
  if (card.r === 11) return 2;
  return 0; // nines
};

export const cardId = (card: Card) => `${card.r}${card.s}`;

export interface S66Seat {
  name: string;
  hand: Card[];
  points: number;
  tricks: number;
  chips: number;
  bot: boolean;
  gone: boolean;
}

export interface S66Log {
  key: string;
  vars?: Record<string, string | number>;
}

export interface S66State {
  stock: Card[];
  trumpCard: Card | null;
  trumpSuit: Card['s'];
  seats: S66Seat[];
  turn: number;
  trick: Array<{ seat: number; card: Card }>;
  phase: 'playing' | 'over';
  winner: number | null;
  log: S66Log | null;
  pot: number;
  lastTrickWinner: number | null;
}

export type S66Action = { t: 'play'; cardId: string } | { t: 'declare' };

const clone = (s: S66State): S66State => structuredClone(s);

export function create(seeds: SeatSeed[], pot: number): S66State {
  const deck = shuffle(makeDeck(S66_RANKS));
  const seats: S66Seat[] = seeds.map((seed) => ({
    name: seed.name,
    hand: [],
    points: 0,
    tricks: 0,
    chips: seed.chips,
    bot: !!seed.bot,
    gone: !!seed.gone,
  }));

  for (let i = 0; i < 6; i++) {
    for (const seat of seats) {
      const card = deck.pop();
      if (card) seat.hand.push(card);
    }
  }

  const trumpCard = deck.pop() as Card;

  return {
    stock: deck,
    trumpCard,
    trumpSuit: trumpCard.s,
    seats,
    turn: 0,
    trick: [],
    phase: 'playing',
    winner: null,
    log: null,
    pot: Math.max(0, Math.floor(pot) || 0),
    lastTrickWinner: null,
  };
}

function drawOne(s: S66State): Card | null {
  if (s.stock.length) return s.stock.pop() as Card;
  if (s.trumpCard) {
    const card = s.trumpCard;
    s.trumpCard = null;
    return card;
  }
  return null;
}

/** Cards that may legally be played right now. */
export function legalCards(state: S66State, seatIndex: number): Card[] {
  const seat = state.seats[seatIndex];
  if (!seat) return [];
  // The leader of a trick may play any card.
  if (!state.trick.length) return seat.hand;

  const ledCard = state.trick[0].card;
  const ledSuit = ledCard.s;
  const trump = state.trumpSuit;

  // While the stock is still open (cards remain to be drawn) there is no
  // follow-suit / trump obligation: any held card is legal.
  const stockOpen = state.stock.length > 0 || state.trumpCard !== null;
  if (stockOpen) return seat.hand;

  // Stock closed / empty: strict trick-taking rules.
  // 1. Follow suit if able; while following, a card that beats the led card
  //    must be played if one exists.
  const sameSuit = seat.hand.filter((card) => card.s === ledSuit);
  if (sameSuit.length) {
    const winners = sameSuit.filter(
      (card) => trickScore(card, ledSuit, trump) > trickScore(ledCard, ledSuit, trump),
    );
    return winners.length ? winners : sameSuit;
  }

  // 2. No card of the led suit: play a trump if able.
  const trumps = seat.hand.filter((card) => card.s === trump);
  if (trumps.length) return trumps;

  // 3. Neither led suit nor trump: any card.
  return seat.hand;
}

/** Higher card wins: trump beats the led suit, off-suit never wins. */
function trickScore(card: Card, led: Card['s'], trump: Card['s']): number {
  if (card.s === trump) return 200 + card.r;
  if (card.s === led) return 100 + card.r;
  return 0;
}

function finish(s: S66State, winner: number, key = 's66.log.win') {
  s.phase = 'over';
  s.winner = winner;
  // Each seat keeps the stack it started with (starting chips − stake); the
  // winner takes the whole pot once. Total chips stay conserved.
  s.seats[winner].chips += s.pot;
  s.log = { key, vars: { name: s.seats[winner].name } };
}

function resolveTrick(s: S66State): S66State {
  const [first, second] = s.trick;
  const led = first.card.s;
  const winIndex =
    trickScore(second.card, led, s.trumpSuit) > trickScore(first.card, led, s.trumpSuit) ? second : first;
  const pts = cardPoints(first.card) + cardPoints(second.card);

  s.seats[winIndex.seat].points += pts;
  s.seats[winIndex.seat].tricks += 1;
  s.lastTrickWinner = winIndex.seat;
  s.trick = [];
  s.log = {
    key: 's66.log.trick',
    vars: { name: s.seats[winIndex.seat].name, n: pts },
  };

  // Winner draws first, then the loser.
  const order = [winIndex.seat, winIndex.seat === 0 ? 1 : 0];
  for (const seatIndex of order) {
    const card = drawOne(s);
    if (card) s.seats[seatIndex].hand.push(card);
  }

  s.turn = winIndex.seat;

  if (s.seats.every((seat) => seat.hand.length === 0)) {
    const [a, b] = s.seats;
    let winner = s.lastTrickWinner ?? 0;
    if (a.points !== b.points) winner = a.points > b.points ? 0 : 1;
    finish(s, winner, 's66.log.end');
  }
  return s;
}

export function apply(state: S66State, seatIndex: number, action: S66Action): S66State {
  if (state.phase !== 'playing') return state;
  const seat = state.seats[seatIndex];
  if (!seat || seat.gone) return state;
  if (state.turn !== seatIndex) return state;

  if (action.t === 'declare') {
    if (seat.points < 66) return state;
    const s = clone(state);
    finish(s, seatIndex, 's66.log.declare');
    return s;
  }

  const legal = legalCards(state, seatIndex);
  const card = legal.find((candidate) => cardId(candidate) === action.cardId);
  if (!card) return state;

  const s = clone(state);
  const player = s.seats[seatIndex];

  // Marriage: K+Q in hand pays 20, or 40 in trumps.
  if (card.r === 13 || card.r === 12) {
    const partnerRank = card.r === 13 ? 12 : 13;
    if (player.hand.some((other) => other.s === card.s && other.r === partnerRank)) {
      const bonus = card.s === s.trumpSuit ? 40 : 20;
      player.points += bonus;
      s.log = { key: 's66.log.marriage', vars: { name: player.name, n: bonus } };
    }
  }

  // A marriage can take the player to 66: declare immediately.
  if (player.points >= 66) {
    finish(s, seatIndex, 's66.log.declare');
    return s;
  }

  player.hand = player.hand.filter((candidate) => cardId(candidate) !== action.cardId);
  s.trick.push({ seat: seatIndex, card });

  if (s.trick.length < 2) {
    s.turn = seatIndex === 0 ? 1 : 0;
    return s;
  }

  return resolveTrick(s);
}

/** Simple bot: lead high cards, follow with the cheapest card that wins. */
function botCard(state: S66State, seatIndex: number): Card {
  const legal = legalCards(state, seatIndex);
  const value = (card: Card) => cardPoints(card) + (card.r === 14 ? 3 : 0);

  if (!state.trick.length) {
    const nonTrump = legal.filter((card) => card.s !== state.trumpSuit);
    const pool = nonTrump.length ? nonTrump : legal;
    return pool.slice().sort((a, b) => value(b) - value(a))[0];
  }

  const led = state.trick[0].card.s;
  const current = state.trick[0].card;
  const winners = legal.filter(
    (card) => trickScore(card, led, state.trumpSuit) > trickScore(current, led, state.trumpSuit),
  );
  if (winners.length) {
    return winners.slice().sort((a, b) => value(a) - value(b))[0];
  }
  return legal.slice().sort((a, b) => value(a) - value(b))[0];
}

export const module: GameModule<S66State, S66Action> = {
  id: 'sixtysix',
  optimistic: true,
  create(seeds, opts) {
    return create(seeds, opts.pot);
  },
  apply,
  isOver(state) {
    return state.phase === 'over';
  },
  cash(state, seat) {
    if (state.phase !== 'over') return 0;
    return state.seats[seat]?.chips ?? 0;
  },
  actor(state) {
    return state.phase === 'playing' ? state.turn : null;
  },
  summary(state) {
    if (state.winner === null) return null;
    return { key: 'results.winner', vars: { name: state.seats[state.winner]?.name ?? '' } };
  },
  next(state) {
    if (state.phase !== 'playing') return null;
    const seat = state.seats[state.turn];
    if (!seat?.bot) return null;
    if (seat.points >= 66) return { seat: state.turn, action: { t: 'declare' } };
    const card = botCard(state, state.turn);
    if (!card) return null;
    return { seat: state.turn, action: { t: 'play', cardId: cardId(card) } };
  },
  removeSeat(state, seatIndex) {
    if (!state.seats[seatIndex] || state.phase !== 'playing') return state;
    const s = clone(state);
    s.seats[seatIndex].gone = true;
    const other = s.seats.findIndex((seat) => !seat.gone);
    if (other >= 0) finish(s, other, 's66.log.win');
    return s;
  },
};
