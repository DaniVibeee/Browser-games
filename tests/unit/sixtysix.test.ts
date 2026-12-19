import { describe, expect, it } from 'vitest';
import type { Card, Suit } from '../../src/games/core/cards';
import {
  apply,
  cardId,
  cardPoints,
  create,
  legalCards,
  module,
  S66_RANKS,
  type S66Action,
  type S66State,
} from '../../src/games/sixtysix/logic';

const card = (r: number, s: Suit = 's'): Card => ({ r, s });

function twoSeats(chips = 100) {
  return [
    { name: 'You', chips, bot: false },
    { name: 'Bot', chips, bot: true },
  ];
}

/** Deterministic two-seat state with given hands, trick and trump. */
function scene(opts: {
  hands?: [Card[], Card[]];
  trick?: Array<{ seat: number; card: Card }>;
  turn?: number;
  trump?: Suit;
  points?: [number, number];
}): S66State {
  const s = create(twoSeats(), 200);
  s.trumpSuit = opts.trump ?? 'h';
  s.trumpCard = null;
  s.stock = [];
  s.trick = opts.trick ?? [];
  s.turn = opts.turn ?? 0;
  s.seats[0].hand = opts.hands?.[0] ?? [];
  s.seats[1].hand = opts.hands?.[1] ?? [];
  s.seats[0].points = opts.points?.[0] ?? 0;
  s.seats[1].points = opts.points?.[1] ?? 0;
  s.phase = 'playing';
  return s;
}

describe('sixty-six rules', () => {
  it('builds a 24-card deck and deals 6 + 6 + trump + 11 stock', () => {
    const s = create(twoSeats(), 200);
    expect(S66_RANKS).toEqual([9, 10, 11, 12, 13, 14]);
    expect(s.seats[0].hand.length).toBe(6);
    expect(s.seats[1].hand.length).toBe(6);
    expect(s.stock.length).toBe(11);
    expect(s.trumpCard).not.toBeNull();
    expect(s.trumpSuit).toBe(s.trumpCard!.s);
    const all = [...s.seats[0].hand, ...s.seats[1].hand, ...s.stock, s.trumpCard!];
    expect(new Set(all.map(cardId)).size).toBe(24);
  });

  it('scores cards correctly', () => {
    expect(cardPoints(card(14))).toBe(11);
    expect(cardPoints(card(10))).toBe(10);
    expect(cardPoints(card(13))).toBe(4);
    expect(cardPoints(card(12))).toBe(3);
    expect(cardPoints(card(11))).toBe(2);
    expect(cardPoints(card(9))).toBe(0);
  });

  it('enforces follow-suit, then trump, then any card', () => {
    const trick = [{ seat: 0, card: card(10, 's') }];
    const follows = scene({ hands: [[card(14, 's'), card(9, 'h')], [card(9, 's'), card(10, 'h'), card(13, 'd')]], trick, turn: 1, trump: 'h' });
    expect(legalCards(follows, 1).map(cardId)).toEqual(['9s']);

    const mustTrump = scene({ hands: [[card(10, 's')], [card(9, 'h'), card(10, 'h'), card(13, 'd')]], trick, turn: 1, trump: 'h' });
    expect(legalCards(mustTrump, 1).map(cardId).sort()).toEqual(['10h', '9h']);

    const free = scene({ hands: [[card(10, 's')], [card(9, 'd'), card(13, 'c')]], trick, turn: 1, trump: 'h' });
    expect(legalCards(free, 1).map(cardId).sort()).toEqual(['13c', '9d']);
  });

  it('awards the trick to the higher card (trump beats led suit) and draws for the winner first', () => {
    // Seat 1 leads the ace of spades (already removed from their hand), seat 0 holds no spades and must trump with the 9♥.
    let s = scene({
      hands: [[card(9, 'h'), card(10, 'h')], []],
      trick: [{ seat: 1, card: card(14, 's') }],
      turn: 0,
      trump: 'h',
    });
    s.stock = [card(13, 'd'), card(12, 'c')];
    s = apply(s, 0, { t: 'play', cardId: '9h' });
    expect(s.seats[0].tricks).toBe(1);
    expect(s.seats[0].points).toBe(11); // the ace was worth 11
    expect(s.turn).toBe(0); // winner leads next
    expect(s.seats[0].hand.map(cardId)).toEqual(['10h', '12c']); // winner drew first
    expect(s.seats[1].hand.map(cardId)).toEqual(['13d']);
  });

  it('declares a marriage automatically (40 in trumps, 20 otherwise) and never twice', () => {
    let trumpMarriage = scene({ hands: [[card(13, 'h'), card(12, 'h'), card(9, 's')], [card(9, 'd')]], trump: 'h' });
    trumpMarriage = apply(trumpMarriage, 0, { t: 'play', cardId: '13h' });
    expect(trumpMarriage.seats[0].points).toBe(40);

    let normal = scene({ hands: [[card(13, 's'), card(12, 's'), card(9, 'd')], [card(9, 'h')]], trump: 'h' });
    normal = apply(normal, 0, { t: 'play', cardId: '13s' });
    expect(normal.seats[0].points).toBe(20);
    // Later playing the partner card must not re-award the marriage.
    normal.turn = 0;
    normal.trick = [];
    normal = apply(normal, 0, { t: 'play', cardId: '12s' });
    expect(normal.seats[0].points).toBe(20);
  });

  it('allows declaring 66 only on your turn with 66+ points', () => {
    const low = scene({ hands: [[card(9, 's')], [card(10, 's')]], points: [65, 0] });
    expect(apply(low, 0, { t: 'declare' }).phase).toBe('playing');

    const notMyTurn = scene({ hands: [[card(9, 's')], [card(10, 's')]], points: [70, 0], turn: 1 });
    expect(apply(notMyTurn, 0, { t: 'declare' }).phase).toBe('playing');

    const ok = scene({ hands: [[card(9, 's')], [card(10, 's')]], points: [66, 0] });
    const done = apply(ok, 0, { t: 'declare' });
    expect(done.phase).toBe('over');
    expect(done.winner).toBe(0);
    expect(done.seats[0].chips).toBe(300); // 100 stack + 200 pot
    expect(done.seats[1].chips).toBe(100);
  });

  it('ends the deal after the last trick and gives the pot to the higher score', () => {
    // Seat 1 leads 10♠ (already played); seat 0 follows with the ace, wins 21 points and empties both hands.
    let s = scene({
      hands: [[card(14, 's')], []],
      points: [40, 30],
      trick: [{ seat: 1, card: card(10, 's') }],
      turn: 0,
      trump: 'h',
    });
    s = apply(s, 0, { t: 'play', cardId: '14s' });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(0);
    expect(s.seats[0].points).toBe(40 + 21);
    expect(s.seats[0].chips).toBe(300); // 100 stack + 200 pot
    expect(s.seats[1].chips).toBe(100);
  });

  it('a finished game always pays the whole pot exactly once', () => {
    const pot = 300;
    for (let run = 0; run < 20; run++) {
      let s = create(
        [
          { name: 'A', chips: 150, bot: true },
          { name: 'B', chips: 150, bot: true },
        ],
        pot,
      );
      let guard = 0;
      while (s.phase === 'playing' && guard++ < 800) {
        const next = module.next!(s);
        if (!next) break;
        s = apply(s, next.seat, next.action as S66Action);
        expect(s.seats.every((seat) => Number.isInteger(seat.chips) && seat.chips >= 0)).toBe(true);
      }
      expect(s.phase).toBe('over');
      expect(s.winner).not.toBeNull();
      expect(s.seats[s.winner!].chips).toBe(150 + pot); // stack + pot
      expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBe(300 + pot);
    }
  });

  it('removeSeat hands the pot to the remaining player', () => {
    const s = create(twoSeats(100), 200);
    const next = module.removeSeat!(s, 1);
    expect(next.phase).toBe('over');
    expect(next.winner).toBe(0);
    expect(next.seats[0].chips).toBe(300); // 100 stack + 200 pot
  });
});
