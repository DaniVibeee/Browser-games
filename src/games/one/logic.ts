import { shuffle } from '../core/cards';
import type { GameModule, SeatSeed } from '../core/types';

export type OneColor = 'red' | 'yellow' | 'green' | 'blue';
export type OneKind = 'num' | 'skip' | 'reverse' | 'draw2' | 'wild' | 'wild4';

export interface OneCard {
  id: string;
  color: OneColor | 'wild';
  kind: OneKind;
  n?: number;
}

export interface OneSeat {
  name: string;
  hand: OneCard[];
  bot: boolean;
  gone: boolean;
  saidOne: boolean;
  chips: number;
}

export interface OneLog {
  key: string;
  vars?: Record<string, string | number>;
}

export interface OneState {
  deck: OneCard[];
  discard: OneCard[];
  seats: OneSeat[];
  turn: number;
  dir: 1 | -1;
  color: OneColor;
  phase: 'playing' | 'over';
  winner: number | null;
  pendingOne: number | null;
  log: OneLog | null;
  pot: number;
}

export type OneAction =
  | { t: 'play'; cardId: string; color?: OneColor }
  | { t: 'draw' }
  | { t: 'one' }
  | { t: 'catch' }
  | { t: 'end' };

export const ONE_COLORS: OneColor[] = ['red', 'yellow', 'green', 'blue'];

const clone = (s: OneState): OneState => structuredClone(s);
export const topDiscard = (s: OneState): OneCard => s.discard[s.discard.length - 1];

function buildDeck(): OneCard[] {
  const cards: OneCard[] = [];
  let id = 0;
  for (const color of ONE_COLORS) {
    for (let n = 0; n <= 9; n++) {
      const copies = n === 0 ? 1 : 2;
      for (let c = 0; c < copies; c++) cards.push({ id: `c${id++}`, color, kind: 'num', n });
    }
    for (const kind of ['skip', 'reverse', 'draw2'] as const) {
      for (let c = 0; c < 2; c++) cards.push({ id: `c${id++}`, color, kind });
    }
  }
  for (let c = 0; c < 4; c++) cards.push({ id: `c${id++}`, color: 'wild', kind: 'wild' });
  for (let c = 0; c < 4; c++) cards.push({ id: `c${id++}`, color: 'wild', kind: 'wild4' });
  return cards;
}

/** A card may be played on the pile given the active colour. */
export function canPlay(card: OneCard, top: OneCard, color: OneColor): boolean {
  if (card.color === 'wild') return true;
  if (card.color === color) return true;
  if (card.kind === 'num' && top.kind === 'num') return card.n === top.n;
  return card.kind !== 'num' && card.kind === top.kind;
}

const activeSeats = (s: OneState) => s.seats.filter((seat) => !seat.gone).length;

/** Moves `steps` active seats away from `start`, honouring direction. */
function advance(s: OneState, start: number, steps: number): number {
  let index = start;
  let remaining = steps;
  let guard = 0;
  while (remaining > 0 && guard++ < 200) {
    index = (index + s.dir + s.seats.length) % s.seats.length;
    if (!s.seats[index].gone) remaining--;
  }
  return index;
}

function reshuffle(s: OneState) {
  if (s.deck.length > 0) return;
  const top = s.discard.pop();
  s.deck = shuffle(s.discard);
  s.discard = top ? [top] : [];
}

function drawTo(s: OneState, seat: number, count: number) {
  for (let i = 0; i < count; i++) {
    reshuffle(s);
    const card = s.deck.pop();
    if (!card) return;
    s.seats[seat].hand.push(card);
    if (s.seats[seat].hand.length !== 1) s.seats[seat].saidOne = false;
  }
}

export function create(seeds: SeatSeed[], pot: number): OneState {
  const deck = shuffle(buildDeck());
  const seats: OneSeat[] = seeds.map((seed) => ({
    name: seed.name,
    hand: [],
    bot: !!seed.bot,
    gone: !!seed.gone,
    saidOne: false,
    chips: seed.chips,
  }));

  for (let round = 0; round < 7; round++) {
    for (const seat of seats) {
      const card = deck.pop();
      if (card) seat.hand.push(card);
    }
  }

  let first = deck.pop() as OneCard;
  while (first.color === 'wild') {
    deck.unshift(first);
    first = deck.pop() as OneCard;
  }

  return {
    deck,
    discard: [first],
    seats,
    turn: 0,
    dir: 1,
    color: first.color as OneColor,
    phase: 'playing',
    winner: null,
    pendingOne: null,
    log: null,
    pot: Math.max(0, Math.floor(pot) || 0),
  };
}

function finishGame(s: OneState, winner: number) {
  s.phase = 'over';
  s.winner = winner;
  s.pendingOne = null;
  // Seats keep their stacks (starting chips − stake); the winner takes the pot.
  s.seats[winner].chips += s.pot;
  s.log = { key: 'one.log.win', vars: { name: s.seats[winner].name } };
}

function bestColor(hand: OneCard[]): OneColor {
  const counts: Record<OneColor, number> = { red: 0, yellow: 0, green: 0, blue: 0 };
  for (const card of hand) {
    if (card.color !== 'wild') counts[card.color]++;
  }
  return (Object.keys(counts) as OneColor[]).sort((a, b) => counts[b] - counts[a])[0];
}

function chooseCard(s: OneState, seat: number, playable: OneCard[]): OneCard {
  const opponentLow = s.seats.some(
    (other, index) => index !== seat && !other.gone && other.hand.length <= 2,
  );
  const score = (card: OneCard) => {
    if (card.kind === 'wild4') return opponentLow ? 100 : 10;
    if (card.kind === 'wild') return opponentLow ? 80 : 20;
    if (card.kind === 'draw2') return opponentLow ? 95 : 60;
    if (card.kind === 'skip' || card.kind === 'reverse') return opponentLow ? 90 : 55;
    return 40 + (card.n ?? 0);
  };
  return playable.slice().sort((a, b) => score(b) - score(a))[0];
}

export function apply(state: OneState, seatIndex: number, action: OneAction): OneState {
  const seat = state.seats[seatIndex];
  if (!seat || state.phase !== 'playing') return state;

  /** Forgetting "One" costs two cards when your next turn starts. */
  const applyForgottenPenalty = (s: OneState) => {
    if (s.pendingOne === seatIndex && !s.seats[seatIndex].saidOne) {
      drawTo(s, seatIndex, 2);
      s.pendingOne = null;
      s.log = { key: 'one.log.forgot', vars: { name: s.seats[seatIndex].name } };
    }
  };

  switch (action.t) {
    case 'play': {
      if (state.turn !== seatIndex) return state;
      const card = seat.hand.find((c) => c.id === action.cardId);
      if (!card) return state;
      if (!canPlay(card, topDiscard(state), state.color)) return state;

      const s = clone(state);
      applyForgottenPenalty(s);
      const player = s.seats[seatIndex];
      player.hand = player.hand.filter((c) => c.id !== card.id);
      s.discard.push(card);
      s.color = card.color === 'wild' ? action.color ?? bestColor(player.hand) : card.color;
      s.log = { key: 'one.log.play', vars: { name: player.name, card: cardLabel(card) } };

      let steps = 1;
      if (card.kind === 'skip') {
        steps = 2;
        s.log = { key: 'one.log.skip', vars: { name: player.name } };
      } else if (card.kind === 'reverse') {
        if (activeSeats(s) > 2) {
          s.dir = s.dir === 1 ? -1 : 1;
          steps = 1;
        } else {
          steps = 2;
        }
        s.log = { key: 'one.log.reverse', vars: { name: player.name } };
      } else if (card.kind === 'draw2' || card.kind === 'wild4') {
        const count = card.kind === 'draw2' ? 2 : 4;
        const victim = advance(s, seatIndex, 1);
        if (!s.seats[victim].gone) {
          drawTo(s, victim, count);
          s.log = {
            key: 'one.log.penalty',
            vars: { name: s.seats[victim].name, n: count },
          };
        }
        steps = 2;
      } else if (card.kind === 'wild') {
        s.log = { key: 'one.log.wild', vars: { name: player.name } };
      }

      if (player.hand.length === 0) {
        finishGame(s, seatIndex);
        return s;
      }

      if (player.hand.length === 1) {
        player.saidOne = false;
        s.pendingOne = seatIndex;
      }

      s.turn = advance(s, seatIndex, steps);
      return s;
    }

    case 'draw': {
      if (state.turn !== seatIndex) return state;
      const s = clone(state);
      applyForgottenPenalty(s);
      drawTo(s, seatIndex, 1);
      s.log = { key: 'one.log.draw', vars: { name: s.seats[seatIndex].name } };
      s.turn = advance(s, seatIndex, 1);
      return s;
    }

    case 'one': {
      if (state.pendingOne !== seatIndex) return state;
      const s = clone(state);
      s.seats[seatIndex].saidOne = true;
      s.pendingOne = null;
      s.log = { key: 'one.log.one', vars: { name: s.seats[seatIndex].name } };
      return s;
    }

    case 'catch': {
      const target = state.pendingOne;
      if (target === null || target === seatIndex) return state;
      const s = clone(state);
      if (!s.seats[target].saidOne) drawTo(s, target, 2);
      s.log = { key: 'one.log.catch', vars: { name: s.seats[target].name } };
      s.pendingOne = null;
      return s;
    }

    case 'end': {
      if (seatIndex !== 0) return state;
      const s = clone(state);
      s.phase = 'over';
      s.pendingOne = null;
      const ranked = s.seats
        .map((player, index) => ({ index, count: player.hand.length, gone: player.gone }))
        .sort((a, b) => a.count - b.count);
      const best = ranked.find((entry) => !entry.gone) ?? ranked[0];
      s.winner = best.index;
      s.seats[best.index].chips += s.pot;
      return s;
    }
  }
  return state;
}

export function cardLabel(card: OneCard): string {
  if (card.kind === 'num') return String(card.n);
  if (card.kind === 'skip') return '⊘';
  if (card.kind === 'reverse') return '⇄';
  if (card.kind === 'draw2') return '+2';
  if (card.kind === 'wild4') return '+4';
  return '★';
}

export const module: GameModule<OneState, OneAction> = {
  id: 'one',
  optimistic: true,
  create(seeds, opts) {
    return create(seeds, opts.pot);
  },
  apply,
  isOver(state) {
    return state.phase === 'over' || activeSeats(state) <= 1;
  },
  cash(state, seat) {
    if (state.phase !== 'over' && !state.winner) return 0;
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

    if (state.pendingOne === state.turn) {
      return { seat: state.turn, action: { t: 'one' } };
    }

    const top = topDiscard(state);
    const playable = seat.hand.filter((card) => canPlay(card, top, state.color));
    if (!playable.length) return { seat: state.turn, action: { t: 'draw' } };

    const choice = chooseCard(state, state.turn, playable);
    return {
      seat: state.turn,
      action: {
        t: 'play',
        cardId: choice.id,
        color: choice.color === 'wild' ? bestColor(seat.hand) : undefined,
      },
    };
  },
  removeSeat(state, seatIndex) {
    if (!state.seats[seatIndex]) return state;
    const s = clone(state);
    s.seats[seatIndex].gone = true;
    const remaining = s.seats.filter((seat) => !seat.gone);
    if (remaining.length <= 1) {
      const winner = s.seats.findIndex((seat) => !seat.gone);
      if (winner >= 0) finishGame(s, winner);
      return s;
    }
    if (s.turn === seatIndex) s.turn = advance(s, seatIndex, 1);
    return s;
  },
};
