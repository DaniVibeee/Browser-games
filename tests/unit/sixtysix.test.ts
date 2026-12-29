import { describe, expect, it } from 'vitest';
import type { Card, Suit } from '../../src/games/core/cards';
import {
  addGamePoints,
  apply,
  cardId,
  cardPoints,
  create,
  gamePointsFor,
  legalCards,
  matchWinner,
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
    // 40 start + 21 trick points + 10 last-trick bonus.
    expect(s.seats[0].points).toBe(40 + 21 + 10);
    expect(s.seats[0].chips).toBe(300);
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

describe('sixty-six Santase rules: swap9, close, game points, match', () => {
  it('swap9: exchanges the trump 9 for the face-up trump only when leading with stock open', () => {
    // Trump diamonds; seat 0 leads an empty trick and holds 9♦; face-up trump is K♦.
    const s = scene({
      hands: [
        [card(9, 'd'), card(14, 's'), card(10, 'h')],
        [card(9, 'c')],
      ],
      trick: [],
      turn: 0,
      trump: 'd',
    });
    s.trumpCard = card(13, 'd');
    s.stock = [card(11, 's')];

    expect(s.seats[0].hand.map(cardId)).toContain('9d');

    const out = apply(s, 0, { t: 'swap9' });
    expect(out).not.toBe(s); // accepted -> new state

    const hand = out.seats[0].hand.map(cardId);
    expect(hand).toContain('13d'); // received the face-up trump
    expect(hand).not.toContain('9d'); // gave the 9 away
    expect(out.trumpCard).not.toBeNull();
    expect(cardId(out.trumpCard!)).toBe('9d'); // the 9 is now the face-up card
    expect(out.turn).toBe(0); // swapping does not consume the lead
  });

  it('close: ends the stock early, clears draws, and rejects a second close / swap', () => {
    const s = scene({
      hands: [
        [card(14, 's'), card(10, 'h')],
        [card(9, 'c'), card(11, 'd')],
      ],
      trick: [],
      turn: 0,
      trump: 'h',
    });
    s.stock = [card(13, 'c'), card(12, 'd')];
    s.trumpCard = card(11, 'c');

    const out = apply(s, 0, { t: 'close' });
    expect(out).not.toBe(s);
    expect(out.closed).toBe(true);
    expect(out.closer).toBe(0);
    expect(out.stock).toEqual([]);
    expect(out.trumpCard).toBeNull();
    expect(out.turn).toBe(0); // lead retained

    // Already closed: close and swap9 are both no-ops (same state reference).
    expect(apply(out, 0, { t: 'close' })).toBe(out);
    expect(apply(out, 0, { t: 'swap9' })).toBe(out);
  });

  it('gamePointsFor: 1 for 33+, 2 for under 33 with a trick, 3 for no tricks', () => {
    expect(gamePointsFor(40, 2)).toBe(1);
    expect(gamePointsFor(33, 1)).toBe(1);
    expect(gamePointsFor(66, 5)).toBe(1);

    expect(gamePointsFor(32, 1)).toBe(2);
    expect(gamePointsFor(0, 3)).toBe(2); // under 33 and did win tricks
    expect(gamePointsFor(30, 4)).toBe(2);

    expect(gamePointsFor(0, 0)).toBe(3); // no tricks at all -> march
    expect(gamePointsFor(20, 0)).toBe(3);
  });

  it('match: the first seat to reach 11 game points wins', () => {
    let score: [number, number] = [0, 0];
    expect(matchWinner(score)).toBeNull();

    // Seat 0 earns 3 + 3 + 2 + 3 = 11 across hands.
    for (const gp of [3, 3, 2, 3]) score = addGamePoints(score, 0, gp);
    expect(score[0]).toBe(11);
    expect(matchWinner(score)).toBe(0);

    let other: [number, number] = [9, 10];
    expect(matchWinner(other)).toBeNull();
    other = addGamePoints(other, 1, 1); // 10 + 1 = 11
    expect(other[1]).toBe(11);
    expect(matchWinner(other)).toBe(1);
  });

  it('declareQueenOnly: a King lead is blocked, a Queen lead still declares', () => {
    // Queen-only variant, trump spades; K♥+Q♥ is a non-trump (20) marriage.
    const qOnly = scene({
      hands: [
        [card(13, 'h'), card(12, 'h'), card(9, 's')],
        [card(9, 'c')],
      ],
      trick: [],
      turn: 0,
      trump: 's',
    });
    qOnly.declareQueenOnly = true;

    // Leading the King while holding the Queen: blocked -> no marriage points.
    const kingLed = apply(qOnly, 0, { t: 'play', cardId: '13h' });
    expect(kingLed.seats[0].points).toBe(0);

    // Leading the Queen while holding the King: allowed -> 20 marriage.
    const qOnly2 = scene({
      hands: [
        [card(12, 'h'), card(13, 'h'), card(9, 's')],
        [card(9, 'c')],
      ],
      trick: [],
      turn: 0,
      trump: 's',
    });
    qOnly2.declareQueenOnly = true;
    const queenLed = apply(qOnly2, 0, { t: 'play', cardId: '12h' });
    expect(queenLed.seats[0].points).toBe(20);

    // Default (Queen + King both allowed): the King lead declares as before.
    const both = scene({
      hands: [
        [card(13, 'h'), card(12, 'h'), card(9, 's')],
        [card(9, 'c')],
      ],
      trick: [],
      turn: 0,
      trump: 's',
    });
    const kingDefault = apply(both, 0, { t: 'play', cardId: '13h' });
    expect(kingDefault.seats[0].points).toBe(20);
  });
});

describe('sixty-six legal moves (closed vs open stock)', () => {
  it('BUG: empty stock, no led suit but trumps in hand → only trumps are playable', () => {
    // Bot (seat 1) led Q♣; the human (seat 0) has no clubs, trump is diamonds.
    // Hand: A♠ 10♠ A♥ K♥ A♦ J♦. Stock is fully empty (stock 0, no trump card).
    const trick = [{ seat: 1, card: card(12, 'c') }];
    const s = scene({
      hands: [
        [card(14, 's'), card(10, 's'), card(14, 'h'), card(13, 'h'), card(14, 'd'), card(11, 'd')],
        [],
      ],
      trick,
      turn: 0,
      trump: 'd',
    });
    expect(s.stock.length).toBe(0);
    expect(s.trumpCard).toBeNull();

    const legal = legalCards(s, 0).map(cardId).sort();
    expect(legal).toEqual(['11d', '14d']); // J♦ and A♦ only
  });

  it('must follow suit and play a winner when able to beat the led card', () => {
    // Led 10♠; hand holds A♠ (higher) and 9♠ (lower). Only A♠ is legal.
    const trick = [{ seat: 1, card: card(10, 's') }];
    const s = scene({
      hands: [[card(14, 's'), card(9, 's'), card(9, 'h')], [card(10, 's')]],
      trick,
      turn: 0,
      trump: 'h',
    });
    expect(legalCards(s, 0).map(cardId)).toEqual(['14s']);
  });

  it('follow suit with any of that suit when no held card beats the led card', () => {
    // Led A♠; hand has 10♠ and 9♠, both lower. Any spade is legal, not the trump.
    const trick = [{ seat: 1, card: card(14, 's') }];
    const s = scene({
      hands: [[card(10, 's'), card(9, 's'), card(9, 'h')], [card(14, 's')]],
      trick,
      turn: 0,
      trump: 'h',
    });
    expect(legalCards(s, 0).map(cardId).sort()).toEqual(['10s', '9s']);
  });

  it('no led suit and no trump: any card is legal', () => {
    // Led Q♣; hand has no clubs and no diamonds (trump), only spades/hearts.
    const trick = [{ seat: 1, card: card(12, 'c') }];
    const s = scene({
      hands: [[card(14, 's'), card(10, 'h')], [card(12, 'c')]],
      trick,
      turn: 0,
      trump: 'd',
    });
    expect(legalCards(s, 0).map(cardId).sort()).toEqual(['10h', '14s']);
  });

  it('while the stock is open any card is legal, even off-suit / non-trump', () => {
    // Same must-trump spot, but the stock still has cards: no obligation yet.
    const trick = [{ seat: 1, card: card(12, 'c') }];
    const s = scene({
      hands: [[card(14, 's'), card(10, 'h'), card(14, 'd')], [card(12, 'c')]],
      trick,
      turn: 0,
      trump: 'd',
    });
    s.stock = [card(9, 'c'), card(11, 'h')];
    s.trumpCard = card(13, 'd');

    const legal = legalCards(s, 0).map(cardId).sort();
    expect(legal).toEqual(['10h', '14d', '14s']);
  });

  it('the bot chooses from the same legal list and its play is accepted', () => {
    // Human led Q♣; bot (seat 1) has no clubs and must play a diamond trump.
    const trick = [{ seat: 0, card: card(12, 'c') }];
    const s = scene({
      hands: [
        [card(12, 'c')],
        [card(14, 's'), card(10, 's'), card(14, 'h'), card(13, 'h'), card(14, 'd'), card(11, 'd')],
      ],
      trick,
      turn: 1,
      trump: 'd',
    });
    const legalIds = legalCards(s, 1).map(cardId).sort();
    expect(legalIds).toEqual(['11d', '14d']);

    const next = module.next!(s);
    expect(next).not.toBeNull();
    expect(next!.seat).toBe(1);
    const playedId = (next!.action as { t: 'play'; cardId: string }).cardId;
    expect(legalIds).toContain(playedId);

    const after = apply(s, next!.seat, next!.action as S66Action);
    expect(after).not.toBe(s); // accepted: state advanced, not rejected as illegal
  });

  it('match play: a finished hand becomes handOver, keeps the pot, and redeals with points kept', () => {
    // Seat 0 wins the last trick: 40 + 21 + 10 = 71 vs 30 -> loser has 30 (<33) with tricks -> 2 game points.
    let s = scene({
      hands: [[card(14, 's')], []],
      points: [40, 30],
      trick: [{ seat: 1, card: card(10, 's') }],
      turn: 0,
      trump: 'h',
    });
    s.matchTo11 = true;
    s.seats[1].tricks = 1;
    s = apply(s, 0, { t: 'play', cardId: '14s' });
    expect(s.phase).toBe('handOver');
    expect(s.winner).toBeNull(); // nobody has won the match yet
    expect(s.handWinner).toBe(0);
    expect(s.lastGamePoints).toBe(2);
    expect(s.matchScore).toEqual([2, 0]);
    // Pot is not paid per hand; stacks are untouched while the match runs.
    expect(s.seats[0].chips).toBe(100);
    expect(s.seats[1].chips).toBe(100);
    expect(module.actor!(s)).toBe(0);

    // Only the host (seat 0) may deal the next hand.
    expect(apply(s, 1, { t: 'nextHand' })).toBe(s);
    const next = apply(s, 0, { t: 'nextHand' });
    expect(next.phase).toBe('playing');
    expect(next.handNo).toBe(2);
    expect(next.matchScore).toEqual([2, 0]);
    expect(next.seats[0].hand).toHaveLength(6);
    expect(next.seats[1].hand).toHaveLength(6);
    expect(next.seats[0].points).toBe(0);
    expect(next.seats[1].points).toBe(0);
    expect(next.turn).toBe(1); // the lead alternates
    const all = [...next.seats[0].hand, ...next.seats[1].hand, ...next.stock, next.trumpCard!];
    expect(new Set(all.map(cardId)).size).toBe(24);
    expect(next.seats[0].chips).toBe(100);
  });

  it('match play: reaching 11 game points ends the match and awards the pot once', () => {
    let s = scene({
      hands: [[card(14, 's')], []],
      points: [40, 30],
      trick: [{ seat: 1, card: card(10, 's') }],
      turn: 0,
      trump: 'h',
    });
    s.matchTo11 = true;
    s.matchScore = [10, 7];
    s = apply(s, 0, { t: 'play', cardId: '14s' });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(0);
    expect(s.matchScore[0]).toBeGreaterThanOrEqual(11);
    expect(s.seats[0].chips).toBe(100 + 200); // stack + pot, paid once
    expect(s.seats[1].chips).toBe(100);
    expect(s.log?.key).toBe('s66.log.match');
  });

  it('match play: bots play a whole match to 11 and the pot is paid exactly once', () => {
    for (let run = 0; run < 4; run++) {
      const pot = 300;
      let s = create(
        [
          { name: 'A', chips: 150, bot: true },
          { name: 'B', chips: 150, bot: true },
        ],
        pot,
        { matchTo11: true },
      );
      expect(s.matchTo11).toBe(true);
      let guard = 0;
      let hands = 0;
      while (s.phase !== 'over' && guard++ < 20000) {
        if (s.phase !== 'playing') break;
        const next = module.next!(s);
        if (!next) break;
        const beforeHand = s.handNo;
        s = apply(s, next.seat, next.action as S66Action);
        if (s.handNo !== beforeHand) hands += 1;
      }
      // The loop above stops at handOver because seat 0 is a bot and next() returns nextHand.
      while (s.phase !== 'over' && guard++ < 20000) {
        const next = module.next!(s);
        if (!next) break;
        if (next.action.t === 'nextHand') hands += 1;
        s = apply(s, next.seat, next.action as S66Action);
      }
      expect(s.phase).toBe('over');
      expect(s.winner).not.toBeNull();
      expect(Math.max(s.matchScore[0], s.matchScore[1])).toBeGreaterThanOrEqual(11);
      expect(s.seats[s.winner!].chips).toBe(150 + pot);
      expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBe(300 + pot);
      expect(hands).toBeGreaterThanOrEqual(4); // 11 points needs several hands
    }
  });

  it('regression: auto-declare via marriage returns a defined finished state (not undefined)', () => {
    // K♦+Q♦ trump marriage = 40; seat starts at 40 points, so it crosses 66 and
    // the play reducer must finish and RETURN the state (it previously returned
    // the void result of finish(), leaving state undefined and crashing actor()).
    const s = scene({
      hands: [[card(13, 'd'), card(12, 'd'), card(9, 's')], [card(9, 'c')]],
      trump: 'd',
      points: [40, 0],
    });
    const result = apply(s, 0, { t: 'play', cardId: '13d' });
    expect(result).toBeDefined();
    expect(result.phase).toBe('over');
    expect(result.winner).toBe(0);
  });
});
