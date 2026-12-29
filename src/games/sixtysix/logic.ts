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
  /** handOver = the hand is scored and the host deals the next one (match play). */
  phase: 'playing' | 'handOver' | 'over';
  winner: number | null;
  log: S66Log | null;
  pot: number;
  lastTrickWinner: number | null;
  /** The stock was closed early by a player (no more draws, strict play). */
  closed: boolean;
  closer: number | null;
  /** Santase match score (game points) accumulated across hands, first to 11. */
  matchScore: [number, number];
  /** Game points the winner earned on the most recent finished hand. */
  lastGamePoints: number | null;
  /** Variant: marriages may only be declared when leading the Queen (not King). */
  declareQueenOnly: boolean;
  /** Match play: keep dealing hands until someone reaches 11 game points. */
  matchTo11: boolean;
  /** 1-based number of the current hand. */
  handNo: number;
  /** Seat that won the most recent hand (set when phase === 'handOver' or 'over'). */
  handWinner: number | null;
}

export type S66Action =
  | { t: 'play'; cardId: string }
  | { t: 'declare' }
  | { t: 'swap9' }
  | { t: 'close' }
  | { t: 'nextHand' }
  | { t: 'setDeclareQueenOnly'; value: boolean };

/** First to this many Santase game points wins the match. */
export const MATCH_TARGET = 11;

/**
 * Santase game points awarded to the winner of a hand, based on the loser:
 *  - loser took no tricks at all (a "march"): 3
 *  - loser won at least one trick but scored under 33 card points: 2
 *  - loser reached 33+ card points: 1
 */
export function gamePointsFor(loserPoints: number, loserTricks: number): 1 | 2 | 3 {
  if (loserTricks <= 0) return 3;
  if (loserPoints < 33) return 2;
  return 1;
}

/** Returns a new match-score tuple with `winner` awarded `points`. */
export function addGamePoints(
  score: [number, number],
  winner: number,
  points: number,
): [number, number] {
  const next: [number, number] = [score[0], score[1]];
  if (winner === 0 || winner === 1) next[winner] += points;
  return next;
}

/** Seat that has reached the match target, or null while the match continues. */
export function matchWinner(score: [number, number], target = MATCH_TARGET): number | null {
  if (score[0] >= target) return 0;
  if (score[1] >= target) return 1;
  return null;
}

const clone = (s: S66State): S66State => structuredClone(s);

export function create(seeds: SeatSeed[], pot: number, rawSettings?: unknown): S66State {
  const deck = shuffle(makeDeck(S66_RANKS));
  const opts = (rawSettings && typeof rawSettings === 'object' ? rawSettings : {}) as {
    declareQueenOnly?: boolean;
    matchTo11?: boolean;
  };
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
    closed: false,
    closer: null,
    matchScore: [0, 0],
    lastGamePoints: null,
    declareQueenOnly: opts.declareQueenOnly === true,
    // Legacy direct calls (no settings object) keep the one-hand session used
    // by older tests; the app always passes sanitized settings (matchTo11: true).
    matchTo11: opts.matchTo11 === true,
    handNo: 1,
    handWinner: null,
  };
}

/** Deals a fresh hand for the next game of a match, keeping chips and match score. */
function startNextHand(state: S66State): S66State {
  const s = clone(state);
  const deck = shuffle(makeDeck(S66_RANKS));
  s.handNo += 1;
  for (const seat of s.seats) {
    seat.hand = [];
    seat.points = 0;
    seat.tricks = 0;
  }
  for (let i = 0; i < 6; i++) {
    for (const seat of s.seats) {
      const card = deck.pop();
      if (card) seat.hand.push(card);
    }
  }
  const trumpCard = deck.pop() as Card;
  s.stock = deck;
  s.trumpCard = trumpCard;
  s.trumpSuit = trumpCard.s;
  s.trick = [];
  s.lastTrickWinner = null;
  s.closed = false;
  s.closer = null;
  s.handWinner = null;
  s.lastGamePoints = null;
  s.phase = 'playing';
  s.turn = (s.handNo - 1) % 2; // the lead alternates between hands
  s.log = { key: 's66.log.newHand', vars: { n: s.handNo } };
  return s;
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

/** Ends the whole session: the champion takes the pot exactly once. */
function finishMatch(s: S66State, champion: number, key = 's66.log.win') {
  s.phase = 'over';
  s.winner = champion;
  // Each seat keeps the stack it started with (starting chips − stake); the
  // winner takes the whole pot once. Total chips stay conserved.
  s.seats[champion].chips += s.pot;
  if (key === 's66.log.match') {
    s.log = {
      key,
      vars: { name: s.seats[champion].name, a: s.matchScore[0], b: s.matchScore[1] },
    };
  } else {
    s.log = { key, vars: { name: s.seats[champion].name } };
  }
}

/**
 * A hand finished. In match play the game points go to the match score: the
 * pot is awarded once someone reaches 11, otherwise the host deals the next hand.
 */
function finish(s: S66State, winner: number, key = 's66.log.win') {
  // Santase match (game) points: score the hand winner against the loser.
  const loser = winner === 0 ? 1 : 0;
  const loserSeat = s.seats[loser];
  const gp = loserSeat ? gamePointsFor(loserSeat.points, loserSeat.tricks) : 1;
  s.lastGamePoints = gp;
  s.matchScore = addGamePoints(s.matchScore, winner, gp);
  s.handWinner = winner;

  if (s.matchTo11) {
    const champion = matchWinner(s.matchScore);
    if (champion !== null) {
      finishMatch(s, champion, 's66.log.match');
      return;
    }
    s.phase = 'handOver';
    s.turn = 0; // seat 0 (host / solo player) deals the next hand
    s.log = {
      key: key === 's66.log.declare' ? 's66.log.declareHand' : 's66.log.hand',
      vars: { name: s.seats[winner].name, n: gp },
    };
    return;
  }

  // Single-hand session: the hand winner takes the pot straight away.
  finishMatch(s, winner, key);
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
    // The final trick of the hand (stock and hands exhausted): its winner
    // receives the +10 last-trick bonus before the deal is scored.
    const lastWinner = s.lastTrickWinner ?? winIndex.seat;
    s.seats[lastWinner].points += 10;

    const [a, b] = s.seats;
    let winner = lastWinner;
    if (a.points !== b.points) winner = a.points > b.points ? 0 : 1;
    finish(s, winner, 's66.log.end');
  }
  return s;
}

export function apply(state: S66State, seatIndex: number, action: S66Action): S66State {
  // Between hands of a match, the host (seat 0) deals the next hand.
  if (action.t === 'nextHand') {
    if (state.phase !== 'handOver' || seatIndex !== 0) return state;
    return startNextHand(state);
  }
  if (state.phase !== 'playing') return state;
  const seat = state.seats[seatIndex];
  if (!seat || seat.gone) return state;

  // Variant toggle: the host / solo player (seat 0) may flip this regardless of turn.
  if (action.t === 'setDeclareQueenOnly') {
    if (seatIndex !== 0) return state;
    const s = clone(state);
    s.declareQueenOnly = action.value === true;
    return s;
  }

  if (state.turn !== seatIndex) return state;

  if (action.t === 'declare') {
    if (seat.points < 66) return state;
    const s = clone(state);
    finish(s, seatIndex, 's66.log.declare');
    return s;
  }

  // Swap the 9 of trumps for the face-up trump card. Allowed only when leading
  // (empty trick), while the stock is open, and holding the trump 9. Does not
  // consume the lead.
  if (action.t === 'swap9') {
    if (state.trick.length !== 0 || state.closed) return state;
    if (!(state.stock.length > 0 || state.trumpCard !== null)) return state;
    const nineId = `9${state.trumpSuit}`;
    if (!state.trumpCard || !state.seats[seatIndex].hand.some((c) => cardId(c) === nineId)) {
      return state;
    }
    const s = clone(state);
    const p = s.seats[seatIndex];
    const idx = p.hand.findIndex((c) => cardId(c) === nineId);
    if (idx < 0 || !s.trumpCard) return state;
    const [nineCard] = p.hand.splice(idx, 1);
    const trump = s.trumpCard;
    p.hand.push(trump);
    s.trumpCard = nineCard; // the 9 becomes the face-up card drawn last
    s.log = { key: 's66.log.swap9', vars: { name: p.name } };
    return s;
  }

  // Close the stock: no more draws; the remaining stock/trump are set aside and
  // strict follow-suit (must follow, trump or beat) applies to the endgame.
  if (action.t === 'close') {
    if (state.trick.length !== 0 || state.closed) return state;
    if (!(state.stock.length > 0 || state.trumpCard !== null)) return state;
    const s = clone(state);
    s.closed = true;
    s.closer = seatIndex;
    s.stock = [];
    s.trumpCard = null;
    s.log = { key: 's66.log.close', vars: { name: s.seats[seatIndex].name } };
    return s;
  }

  const legal = legalCards(state, seatIndex);
  const card = legal.find((candidate) => cardId(candidate) === action.cardId);
  if (!card) return state;

  const s = clone(state);
  const player = s.seats[seatIndex];

  // Marriage: K+Q in hand pays 20, or 40 in trumps. In "Queen only" mode a
  // King lead does not declare; the player must lead the Queen holding the King.
  const isKing = card.r === 13;
  const isQueen = card.r === 12;
  if (isKing || isQueen) {
    const kingLeadBlocked = s.declareQueenOnly && isKing;
    if (!kingLeadBlocked) {
      const partnerRank = isKing ? 12 : 13;
      if (player.hand.some((other) => other.s === card.s && other.r === partnerRank)) {
        const bonus = card.s === s.trumpSuit ? 40 : 20;
        player.points += bonus;
        s.log = { key: 's66.log.marriage', vars: { name: player.name, n: bonus } };
      }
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
    return create(seeds, opts.pot, opts.settings);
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
    if (state.phase === 'playing') return state.turn;
    if (state.phase === 'handOver') return 0; // host deals the next hand
    return null;
  },
  summary(state) {
    if (state.winner === null) return null;
    return { key: 'results.winner', vars: { name: state.seats[state.winner]?.name ?? '' } };
  },
  next(state) {
    if (state.phase === 'handOver') {
      // Bot-vs-bot tables deal themselves; a human host presses the button.
      return state.seats[0]?.bot ? { seat: 0, action: { t: 'nextHand' } } : null;
    }
    if (state.phase !== 'playing') return null;
    const seat = state.seats[state.turn];
    if (!seat?.bot) return null;
    if (seat.points >= 66) return { seat: state.turn, action: { t: 'declare' } };
    const card = botCard(state, state.turn);
    if (!card) return null;
    return { seat: state.turn, action: { t: 'play', cardId: cardId(card) } };
  },
  removeSeat(state, seatIndex) {
    if (!state.seats[seatIndex] || (state.phase !== 'playing' && state.phase !== 'handOver')) return state;
    const s = clone(state);
    s.seats[seatIndex].gone = true;
    const other = s.seats.findIndex((seat) => !seat.gone);
    if (other >= 0) finishMatch(s, other, 's66.log.win');
    return s;
  },
};
