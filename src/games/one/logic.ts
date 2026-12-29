import { shuffle } from '../core/cards';
import type { GameModule, SeatSeed } from '../core/types';
import type { OneSettings } from '../../types';
import { sanitizeSettings } from '../settings';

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

export interface OneRules {
  stacking: boolean;
  jumpIn: boolean;
  sevenZero: boolean;
  wildChallenge: boolean;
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
  /** Active house rules (all off = the classic game). */
  rules: OneRules;
  /** Stacking rule: draw cards the current seat must take unless they pass them on. */
  pendingDraw: number;
  pendingDrawKind: 'draw2' | 'wild4' | null;
  /** Wild+4 challenge rule: a played +4 the victim may doubt (stacking off only). */
  pendingChallenge: { by: number; color: OneColor } | null;
  /** 7-0 rule: the player who played a 7 must pick a seat to swap hands with. */
  pendingSwap: number | null;
}

export type OneAction =
  | { t: 'play'; cardId: string; color?: OneColor }
  | { t: 'draw' }
  | { t: 'one' }
  | { t: 'catch' }
  | { t: 'oneTimeout' }
  | { t: 'accept' }
  | { t: 'challenge' }
  | { t: 'swap'; target: number }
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

/** May this seat play this card right now (including house-rule stacking)? */
export function isPlayable(state: OneState, seatIndex: number, card: OneCard): boolean {
  if (state.phase !== 'playing') return false;
  if (state.pendingChallenge || state.pendingSwap !== null) return false;
  if (state.pendingDraw > 0) {
    if (!state.rules.stacking) return false;
    if (state.pendingDrawKind === 'draw2') return card.kind === 'draw2';
    if (state.pendingDrawKind === 'wild4') return card.kind === 'wild4';
    return false;
  }
  return canPlay(card, topDiscard(state), state.color);
}

/** Jump-in rule: an identical card may be played out of turn. */
export function canJumpIn(state: OneState, seatIndex: number, card: OneCard): boolean {
  if (state.phase !== 'playing' || !state.rules.jumpIn) return false;
  if (state.turn === seatIndex) return false;
  if (state.pendingDraw > 0 || state.pendingChallenge || state.pendingSwap !== null) return false;
  if (card.color === 'wild') return false;
  const top = topDiscard(state);
  if (top.color === 'wild') return false;
  return card.color === top.color && card.kind === top.kind && card.n === top.n;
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
    if (s.seats[seat].hand.length !== 1) {
      s.seats[seat].saidOne = false;
      // Drawing cards clears a pending "One!" call for that seat.
      if (s.pendingOne === seat) s.pendingOne = null;
    }
  }
}

export function create(seeds: SeatSeed[], pot: number, rawSettings?: unknown): OneState {
  const deck = shuffle(buildDeck());
  const rules = sanitizeSettings('one', rawSettings) as OneSettings;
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
    rules: {
      stacking: rules.stacking === true,
      jumpIn: rules.jumpIn === true,
      sevenZero: rules.sevenZero === true,
      wildChallenge: rules.wildChallenge === true,
    },
    pendingDraw: 0,
    pendingDrawKind: null,
    pendingChallenge: null,
    pendingSwap: null,
  };
}

function finishGame(s: OneState, winner: number) {
  s.phase = 'over';
  s.winner = winner;
  s.pendingOne = null;
  s.pendingDraw = 0;
  s.pendingDrawKind = null;
  s.pendingChallenge = null;
  s.pendingSwap = null;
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

/** 7-0 rule: every active player passes their hand one seat along `dir`. */
function rotateHands(s: OneState) {
  const active = s.seats.map((_, index) => index).filter((index) => !s.seats[index].gone);
  const count = active.length;
  if (count < 2) return;
  const hands = active.map((index) => s.seats[index].hand);
  for (let k = 0; k < count; k++) {
    const dst = active[(((k + s.dir) % count) + count) % count];
    s.seats[dst].hand = hands[k];
  }
  for (const index of active) s.seats[index].saidOne = false;
  s.pendingOne = null;
}

/** Picks a swap target for a bot: the active opponent with the fewest cards. */
function pickSwapTarget(s: OneState, seat: number): number | null {
  let best: number | null = null;
  for (let index = 0; index < s.seats.length; index++) {
    if (index === seat || s.seats[index].gone) continue;
    if (best === null || s.seats[index].hand.length < s.seats[best].hand.length) best = index;
  }
  return best;
}

/** Victim of a Wild +4 gives up: draws 4 and loses their turn. */
function acceptWild4(state: OneState, seatIndex: number): OneState {
  const s = clone(state);
  drawTo(s, seatIndex, 4);
  s.pendingChallenge = null;
  s.log = { key: 'one.log.penalty', vars: { name: s.seats[seatIndex].name, n: 4 } };
  s.turn = advance(s, seatIndex, 1);
  return s;
}

/** Victim doubts a Wild +4. Guilty offender draws 4 and the victim takes their turn;
 *  an honest offender makes the victim draw 6 and lose their turn. */
function resolveChallenge(state: OneState, seatIndex: number): OneState {
  const challenge = state.pendingChallenge;
  if (!challenge) return state;
  const s = clone(state);
  const offender = s.seats[challenge.by];
  const guilty = offender.hand.some((card) => card.color === challenge.color);
  s.pendingChallenge = null;
  if (guilty) {
    drawTo(s, challenge.by, 4);
    s.log = { key: 'one.log.challengeGuilty', vars: { name: offender.name } };
    return s;
  }
  drawTo(s, seatIndex, 6);
  s.log = { key: 'one.log.challengeInnocent', vars: { name: s.seats[seatIndex].name } };
  s.turn = advance(s, seatIndex, 1);
  return s;
}

export function apply(state: OneState, seatIndex: number, action: OneAction): OneState {
  const seat = state.seats[seatIndex];
  if (!seat || state.phase !== 'playing') return state;

  /** Forgetting "One" costs two cards when your next turn starts (fallback if the 5s window lapses). */
  const applyForgottenPenalty = (s: OneState, target: number) => {
    if (s.pendingOne === target && !s.seats[target].saidOne) {
      drawTo(s, target, 2);
      s.pendingOne = null;
      s.log = { key: 'one.log.forgot', vars: { name: s.seats[target].name } };
    }
  };

  // The 5-second "One!" window expired for the pending player.
  if (action.t === 'oneTimeout') {
    if (state.pendingOne !== seatIndex || seat.saidOne) return state;
    const s = clone(state);
    drawTo(s, seatIndex, 2);
    s.pendingOne = null;
    s.log = { key: 'one.log.forgot', vars: { name: s.seats[seatIndex].name } };
    return s;
  }

  // Calling "One!" and catching a forgetful player are always allowed, whatever
  // else is pending (7-0 swap, +4 challenge, stacked draw).
  if (action.t === 'one') {
    if (state.pendingOne !== seatIndex) return state;
    const s = clone(state);
    s.seats[seatIndex].saidOne = true;
    s.pendingOne = null;
    s.log = { key: 'one.log.one', vars: { name: s.seats[seatIndex].name } };
    return s;
  }

  if (action.t === 'catch') {
    const target = state.pendingOne;
    if (target === null || target === seatIndex) return state;
    const s = clone(state);
    if (!s.seats[target].saidOne) drawTo(s, target, 2);
    s.log = { key: 'one.log.catch', vars: { name: s.seats[target].name } };
    s.pendingOne = null;
    return s;
  }

  // Wild +4 challenge pending: only the victim (whose turn it is) may answer.
  if (state.pendingChallenge) {
    if (state.turn !== seatIndex) return state;
    if (action.t === 'accept' || action.t === 'draw') return acceptWild4(state, seatIndex);
    if (action.t === 'challenge') return resolveChallenge(state, seatIndex);
    return state;
  }

  // 7-0 pending: the player who played the 7 picks a seat to swap hands with.
  if (state.pendingSwap !== null) {
    if (seatIndex !== state.pendingSwap || action.t !== 'swap') return state;
    const target = action.target;
    if (target === seatIndex || !state.seats[target] || state.seats[target].gone) return state;
    const s = clone(state);
    const a = s.seats[seatIndex];
    const b = s.seats[target];
    const handA = a.hand;
    a.hand = b.hand;
    b.hand = handA;
    a.saidOne = false;
    b.saidOne = false;
    s.pendingOne = null;
    s.pendingSwap = null;
    s.log = { key: 'one.log.swap', vars: { name: a.name, target: b.name } };
    s.turn = advance(s, seatIndex, 1);
    return s;
  }

  // Stacking rule: the victim of a stacked draw may only pass it on or take it.
  if (state.pendingDraw > 0) {
    if (state.turn !== seatIndex) return state;
    if (action.t === 'draw') {
      const s = clone(state);
      applyForgottenPenalty(s, seatIndex);
      const count = s.pendingDraw;
      const name = s.seats[seatIndex].name;
      drawTo(s, seatIndex, count);
      s.pendingDraw = 0;
      s.pendingDrawKind = null;
      s.log = { key: 'one.log.penalty', vars: { name, n: count } };
      s.turn = advance(s, seatIndex, 1);
      return s;
    }
    if (action.t !== 'play') return state;
  }

  switch (action.t) {
    case 'play': {
      const card = seat.hand.find((c) => c.id === action.cardId);
      if (!card) return state;
      const jumped = state.turn !== seatIndex;
      if (jumped) {
        if (!canJumpIn(state, seatIndex, card)) return state;
      } else if (!isPlayable(state, seatIndex, card)) {
        return state;
      }
      if (state.pendingDraw > 0 && state.rules.stacking) {
        // Only a matching draw card reaches here (isPlayable already checked).
        if (state.pendingDrawKind === 'draw2' && card.kind !== 'draw2') return state;
        if (state.pendingDrawKind === 'wild4' && card.kind !== 'wild4') return state;
      }

      const s = clone(state);
      if (!jumped) applyForgottenPenalty(s, seatIndex);
      const player = s.seats[seatIndex];
      player.hand = player.hand.filter((c) => c.id !== card.id);
      s.discard.push(card);
      s.color = card.color === 'wild' ? action.color ?? bestColor(player.hand) : card.color;
      s.log = { key: 'one.log.play', vars: { name: player.name, card: cardLabel(card) } };
      if (jumped) s.log = { key: 'one.log.jump', vars: { name: player.name, card: cardLabel(card) } };

      let steps = 1;
      let turnOverride: number | null = null;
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
        if (s.rules.stacking) {
          // Stacking: the penalty grows and travels with the turn.
          const total = s.pendingDraw + count;
          s.pendingDraw = total;
          s.pendingDrawKind = card.kind;
          steps = 1;
          s.log = { key: 'one.log.stack', vars: { name: player.name, n: count, total } };
        } else if (card.kind === 'wild4' && s.rules.wildChallenge) {
          const victim = advance(s, seatIndex, 1);
          s.pendingChallenge = { by: seatIndex, color: s.color };
          turnOverride = victim;
          s.log = { key: 'one.log.wild', vars: { name: player.name } };
        } else {
          const victim = advance(s, seatIndex, 1);
          if (!s.seats[victim].gone) {
            drawTo(s, victim, count);
            s.log = {
              key: 'one.log.penalty',
              vars: { name: s.seats[victim].name, n: count },
            };
          }
          steps = 2;
        }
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

      // 7-0 rule: a 7 swaps hands with a chosen opponent; a 0 rotates every hand.
      if (s.rules.sevenZero && card.kind === 'num' && activeSeats(s) > 1) {
        if (card.n === 7) {
          s.pendingSwap = seatIndex;
          s.log = { key: 'one.log.seven', vars: { name: player.name } };
          s.turn = seatIndex; // wait for the swap choice
          return s;
        }
        if (card.n === 0) {
          rotateHands(s);
          s.log = { key: 'one.log.zero', vars: { name: player.name } };
        }
      }

      s.turn = turnOverride !== null ? turnOverride : advance(s, seatIndex, steps);
      return s;
    }

    case 'draw': {
      if (state.turn !== seatIndex) return state;
      const s = clone(state);
      applyForgottenPenalty(s, seatIndex);
      drawTo(s, seatIndex, 1);
      s.log = { key: 'one.log.draw', vars: { name: s.seats[seatIndex].name } };
      s.turn = advance(s, seatIndex, 1);
      return s;
    }

    case 'end': {
      if (seatIndex !== 0) return state;
      const s = clone(state);
      s.phase = 'over';
      s.pendingOne = null;
      s.pendingDraw = 0;
      s.pendingDrawKind = null;
      s.pendingChallenge = null;
      s.pendingSwap = null;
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
    return create(seeds, opts.pot, opts.settings);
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
  nextDelay(_state, pending) {
    // Leave a 5-second window in which opponents can catch a bot that has one card.
    if (pending.action.t === 'one') return 5000;
    return undefined;
  },
  next(state) {
    if (state.phase !== 'playing') return null;
    const seat = state.seats[state.turn];
    if (!seat?.bot) return null;

    // A bot with one card calls "One!" on its next turn (the solo driver
    // delays this by 5s via nextDelay so the human can catch it first).
    if (state.pendingOne === state.turn) {
      return { seat: state.turn, action: { t: 'one' } };
    }

    // 7-0: the bot picks the opponent with the fewest cards.
    if (state.pendingSwap !== null) {
      if (state.pendingSwap !== state.turn) return null;
      const target = pickSwapTarget(state, state.turn);
      return target === null ? null : { seat: state.turn, action: { t: 'swap', target } };
    }

    // Wild +4 challenge answer: suspicious bots with a big hand doubt it.
    if (state.pendingChallenge) {
      const action: OneAction = seat.hand.length >= 5 ? { t: 'challenge' } : { t: 'accept' };
      return { seat: state.turn, action };
    }

    // Stacked draw waiting: pass it on when holding a matching draw card, else take it.
    if (state.pendingDraw > 0) {
      const stackCard = seat.hand.find((card) =>
        state.pendingDrawKind === 'draw2' ? card.kind === 'draw2' : card.kind === 'wild4',
      );
      if (stackCard) {
        return {
          seat: state.turn,
          action: {
            t: 'play',
            cardId: stackCard.id,
            color: stackCard.color === 'wild' ? bestColor(seat.hand) : undefined,
          },
        };
      }
      return { seat: state.turn, action: { t: 'draw' } };
    }

    const top = topDiscard(state);
    const playable = seat.hand.filter((card) => canPlay(card, top, state.color));
    if (!playable.length) return { seat: state.turn, action: { t: 'draw' } };

    // With the +4 challenge on, bots prefer honest plays over a wild +4.
    let pool = playable;
    if (state.rules.wildChallenge && !state.rules.stacking) {
      const honest = playable.filter((card) => card.kind !== 'wild4');
      if (honest.length) pool = honest;
    }
    const choice = chooseCard(state, state.turn, pool);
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
    if (s.pendingSwap === seatIndex) {
      s.pendingSwap = null;
      s.turn = advance(s, seatIndex, 1);
    }
    if (s.pendingChallenge?.by === seatIndex) {
      s.pendingChallenge = null;
      s.turn = advance(s, seatIndex, 1);
    }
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
