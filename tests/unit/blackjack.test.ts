import { describe, expect, it } from 'vitest';
import type { Card, Suit } from '../../src/games/core/cards';
import {
  apply,
  canSplit,
  create,
  handValue,
  isBlackjack,
  MIN_BET,
  module,
  seatHands,
  type BjAction,
  type BjState,
} from '../../src/games/blackjack/logic';

const card = (r: number, s: Suit = 's'): Card => ({ r, s });

function seeds(chips: number, count = 1) {
  return Array.from({ length: count }, (_, i) => ({ name: `P${i}`, chips, bot: true }));
}

/**
 * Prepares a playing-phase state for a single seat from a controlled deal.
 * `order` is [seat card 1, dealer up, seat card 2, dealer hole]; `rest` are the
 * cards at the front of the shoe for hits / dealer draws.
 */
function startWithDeck(order: Card[], rest: Card[] = []): BjState {
  const state = apply(create(seeds(100, 1), { decks: 1, insurance: false }), 0, { t: 'bet', amount: 10 });
  const s = structuredClone(state);
  s.phase = 'playing';
  s.round = 1;
  s.turn = 0;
  // The random first deal may have settled already; pin the staked chips.
  s.seats[0].chips = 90;
  s.seats[0].bet = 10;
  s.seats[0].result = undefined;
  s.seats[0].doubled = false;
  s.seats[0].cards = [order[0], order[2]];
  s.dealer = [order[1], order[3]];
  s.seats[0].status = isBlackjack(s.seats[0].cards) ? 'blackjack' : 'playing';
  const filler = Array.from({ length: 30 }, () => card(2, 'c'));
  s.deck = [...rest, ...filler];
  return s;
}

/**
 * Two-seat table with a controlled deal. Seat 0 is the human; seat 1 is a
 * second player that stands. Mirrors the real deal's natural-blackjack check.
 */
function startTwo(hands: [Card, Card][], dealer: [Card, Card], rest: Card[] = []): BjState {
  let state = create(seeds(100, 2), { decks: 1, insurance: false });
  state = apply(state, 0, { t: 'bet', amount: 10 });
  state = apply(state, 1, { t: 'bet', amount: 10 });
  const s = structuredClone(state);
  s.phase = 'playing';
  s.round = 1;
  // The random first deal may have settled already; pin the staked chips.
  for (const seat of s.seats) {
    seat.chips = 90;
    seat.bet = 10;
    seat.result = undefined;
    seat.doubled = false;
    seat.insurance = 0;
  }
  s.seats[0].cards = [...hands[0]];
  s.seats[1].cards = [...hands[1]];
  s.dealer = [...dealer];
  for (const seat of s.seats) seat.status = isBlackjack(seat.cards) ? 'blackjack' : 'playing';
  s.turn = s.seats.findIndex((seat) => seat.status === 'playing');
  s.deck = [...rest, ...Array.from({ length: 30 }, () => card(2, 'c'))];
  return s;
}

describe('blackjack rules', () => {
  it('handValue handles soft aces, hard aces and busts', () => {
    expect(handValue([card(14), card(13)]).total).toBe(21);
    expect(handValue([card(14), card(13)]).soft).toBe(true);
    expect(handValue([card(14), card(9)]).total).toBe(20);
    expect(handValue([card(14), card(9), card(5)]).total).toBe(15);
    expect(handValue([card(14), card(9), card(5)]).soft).toBe(false);
    expect(handValue([card(13), card(12), card(5)]).total).toBe(25);
    expect(handValue([card(14), card(14), card(9)]).total).toBe(21);
    expect(isBlackjack([card(14), card(13)])).toBe(true);
    expect(isBlackjack([card(7), card(7), card(7)])).toBe(false);
  });

  it('rejects invalid bets and deals once every seat has bet', () => {
    let state = create(seeds(100, 2));
    expect(state.phase).toBe('betting');
    expect(apply(state, 0, { t: 'bet', amount: MIN_BET - 1 })).toBe(state);
    expect(apply(state, 0, { t: 'bet', amount: 101 })).toBe(state);

    state = apply(state, 0, { t: 'bet', amount: 10 });
    expect(state.phase).toBe('betting');
    expect(state.seats[0].chips).toBe(90);

    state = apply(state, 1, { t: 'bet', amount: 10 });
    // The deal happens; a natural blackjack settles immediately and an ace up-card
    // opens the insurance offer first (default rules have insurance on).
    expect(['playing', 'roundEnd', 'insurance']).toContain(state.phase);
    expect(state.seats.every((seat) => seat.cards.length === 2)).toBe(true);
    expect(state.dealer.length).toBe(2);
  });

  it('dealer stands on 17 and the player loses a lower hand', () => {
    let s = startWithDeck([card(10), card(9), card(8), card(7)]); // player 18, dealer 16
    s.deck = [card(5), ...Array.from({ length: 30 }, () => card(2, 'c'))]; // dealer draws 5 -> 21
    s = apply(s, 0, { t: 'stand' });
    expect(s.phase).toBe('roundEnd');
    expect(handValue(s.dealer).total).toBe(21);
    expect(s.seats[0].result).toBe('lose');
    expect(s.seats[0].chips).toBe(90);

    // Dealer 10 + 7 = 17 must stand.
    let t = startWithDeck([card(10), card(10), card(8), card(7)]); // player 18, dealer 17
    t.deck = [card(5), ...Array.from({ length: 30 }, () => card(2, 'c'))];
    t = apply(t, 0, { t: 'stand' });
    expect(t.dealer.length).toBe(2);
    expect(t.seats[0].result).toBe('win');
    expect(t.seats[0].chips).toBe(110);
  });

  it('pays a natural blackjack 3:2 and pushes on equal totals', () => {
    // Seat 0 is dealt a natural; seat 1 stands on 17 and the dealer stands on 18.
    let bj = startTwo(
      [
        [card(14, 's'), card(13, 's')],
        [card(9, 'c'), card(8, 'c')],
      ],
      [card(10, 'h'), card(8, 'd')],
    );
    expect(bj.seats[0].status).toBe('blackjack');
    expect(bj.turn).toBe(1); // the natural settles without any action from seat 0
    bj = apply(bj, 1, { t: 'stand' });
    expect(bj.phase).toBe('roundEnd');
    expect(bj.seats[0].result).toBe('win');
    expect(bj.seats[0].chips).toBe(90 + 10 + 15); // 3:2 on a 10 bet
    expect(bj.seats[1].result).toBe('lose');
    expect(bj.seats[1].chips).toBe(90);

    // Dealer natural: the player's natural pushes, seat 1 loses.
    let push = startTwo(
      [
        [card(14, 's'), card(13, 's')],
        [card(9, 'c'), card(8, 'c')],
      ],
      [card(14, 'h'), card(13, 'd')],
    );
    push = apply(push, 1, { t: 'stand' });
    expect(push.seats[0].result).toBe('push');
    expect(push.seats[0].chips).toBe(100);
    expect(push.seats[1].result).toBe('lose');
  });

  it('double doubles the bet, draws one card and settles', () => {
    let s = startWithDeck([card(5), card(10), card(6), card(7)], [card(10, 'h')]); // 11 vs dealer 17
    s = apply(s, 0, { t: 'double' });
    expect(s.seats[0].doubled).toBe(true);
    expect(s.seats[0].bet).toBe(20);
    expect(handValue(s.seats[0].cards).total).toBe(21);
    expect(s.phase).toBe('roundEnd');
    expect(s.seats[0].result).toBe('win');
    expect(s.seats[0].chips).toBe(80 + 40); // 100 - 20 staked + 40 returned
  });

  it('cannot double without enough chips or after hitting', () => {
    let s = startWithDeck([card(5), card(10), card(6), card(7)]);
    s.seats[0].chips = 5; // less than the bet
    expect(apply(s, 0, { t: 'double' })).toBe(s);

    let h = startWithDeck([card(4), card(10), card(6), card(7)]); // 10
    h.deck = [card(2), ...Array.from({ length: 30 }, () => card(3, 'c'))];
    h = apply(h, 0, { t: 'hit' }); // 3 cards now
    expect(h.seats[0].cards.length).toBe(3);
    expect(apply(h, 0, { t: 'double' })).toBe(h);
  });

  it('ignores actions out of turn and busts over 21', () => {
    let s = startWithDeck([card(10), card(10), card(6), card(7)]); // 16
    s = apply(s, 1, { t: 'hit' }); // wrong seat (only 1 seat exists) — must be ignored
    expect(s.seats[0].cards.length).toBe(2);
    s.seats.push({ ...s.seats[0], name: 'P2', bot: true, cards: [card(5), card(5)], status: 'playing', bet: 0, chips: 0 });
    const before = s;
    expect(apply(before, 1, { t: 'hit' })).toBe(before); // not seat 1's turn

    let bust = startWithDeck([card(10), card(10), card(6), card(7)]);
    bust.deck = [card(9), ...Array.from({ length: 30 }, () => card(2, 'c'))]; // 16 + 9 = 25
    bust = apply(bust, 0, { t: 'hit' });
    expect(bust.seats[0].status).toBe('bust');
    expect(bust.phase).toBe('roundEnd');
    expect(bust.seats[0].result).toBe('lose');
  });

  it('end refunds live bets between rounds and never double-pays after settlement', () => {
    // Two seats: seat 1 hasn't bet yet, so the round is still in the betting phase.
    let betting = apply(create(seeds(100, 2)), 0, { t: 'bet', amount: 10 });
    expect(betting.phase).toBe('betting');
    expect(apply(betting, 1, { t: 'end' })).toBe(betting); // only seat 0 may end the table
    betting = apply(betting, 0, { t: 'end' });
    expect(betting.phase).toBe('over');
    expect(betting.seats[0].chips).toBe(100);

    let settled = startWithDeck([card(10), card(9), card(8), card(7)]);
    settled.deck = [card(5), ...Array.from({ length: 30 }, () => card(2, 'c'))];
    settled = apply(settled, 0, { t: 'stand' });
    const chipsAfterRound = settled.seats[0].chips;
    const ended = apply(settled, 0, { t: 'end' });
    expect(ended.phase).toBe('over');
    expect(ended.seats[0].chips).toBe(chipsAfterRound); // no second payout
  });

  it('removeSeat refunds the bet and marks the seat gone', () => {
    const state = apply(create(seeds(100, 2)), 0, { t: 'bet', amount: 10 });
    const next = module.removeSeat!(state, 0);
    expect(next.seats[0].status).toBe('gone');
    expect(next.seats[0].chips).toBe(100);
  });

  it('invariant: chips are integers, never negative, and the table total only changes by house payouts', () => {
    for (let run = 0; run < 12; run++) {
      let state = create(seeds(200, 3));
      let guard = 0;
      while (!module.isOver(state) && guard++ < 400) {
        const heldBefore = state.seats.reduce((sum, s) => sum + s.chips + s.bet, 0);
        const wasRoundEnd = state.phase === 'roundEnd';

        if (state.phase === 'betting') {
          if (state.seats[0].chips < state.minBet) break; // human is out; end this run
          state = apply(state, 0, { t: 'bet', amount: MIN_BET + (run % 3) * 10 });
          if (state.phase === 'betting') {
            // Wait for bots to finish betting via next().
            const next = module.next?.(state);
            if (!next) break;
            state = apply(state, next.seat, next.action as BjAction);
          }
        } else {
          const next = module.next?.(state);
          if (!next) break;
          state = apply(state, next.seat, next.action as BjAction);
        }

        for (const seat of state.seats) {
          expect(Number.isInteger(seat.chips)).toBe(true);
          expect(seat.chips).toBeGreaterThanOrEqual(0);
          expect(Number.isNaN(seat.chips)).toBe(false);
          expect(Number.isInteger(seat.bet)).toBe(true);
        }

        const heldAfter = state.seats.reduce((sum, s) => sum + s.chips + s.bet, 0);
        if (state.phase === 'roundEnd' && !wasRoundEnd) {
          // Settlement: the delta must equal exactly the sum of returns from the house.
          const returns = state.seats.reduce((sum, seat) => {
            if (seat.bet <= 0) return sum;
            if (seat.result === 'win') return sum + (seat.status === 'blackjack' ? seat.bet + Math.floor(seat.bet * 1.5) : seat.bet * 2);
            if (seat.result === 'push') return sum + seat.bet;
            return sum;
          }, 0);
          expect(heldAfter - heldBefore).toBe(returns);
        } else {
          expect(heldAfter).toBe(heldBefore);
        }

        if (state.phase === 'roundEnd') {
          state = apply(state, 0, { t: 'next' });
        }
      }
    }
  });
});

describe('blackjack split', () => {
  it('splits a pair into two hands, deals one card each and charges a second bet', () => {
    const s = startWithDeck([card(8, 'h'), card(10, 'c'), card(8, 's'), card(7, 'd')], [card(10, 's'), card(9, 'h')]);
    expect(canSplit(s, 0)).toBe(true);
    const out = apply(s, 0, { t: 'split' });
    expect(out).not.toBe(s);
    const hands = seatHands(out.seats[0]);
    expect(hands).toHaveLength(2);
    expect(hands[0].cards.map((c) => c.r)).toEqual([8, 10]);
    expect(hands[1].cards.map((c) => c.r)).toEqual([8, 9]);
    expect(hands[0].bet).toBe(10);
    expect(hands[1].bet).toBe(10);
    expect(out.seats[0].chips).toBe(80); // 90 − second stake
    expect(out.turn).toBe(0); // the same player continues with hand 1
    expect(out.seats[0].handIndex).toBe(0);
  });

  it('rejects splitting non-pairs and values (10/J/Q/K all count as ten)', () => {
    const noPair = startWithDeck([card(8, 'h'), card(10, 'c'), card(9, 's'), card(7, 'd')]);
    expect(canSplit(noPair, 0)).toBe(false);
    expect(apply(noPair, 0, { t: 'split' })).toBe(noPair);

    const faces = startWithDeck([card(13, 'h'), card(10, 'c'), card(10, 's'), card(7, 'd')], [card(2, 's'), card(3, 'h')]);
    expect(canSplit(faces, 0)).toBe(true);
    expect(seatHands(apply(faces, 0, { t: 'split' }).seats[0])).toHaveLength(2);
  });

  it('plays both hands one after the other and settles each against the dealer', () => {
    let s = startWithDeck([card(8, 'h'), card(10, 'c'), card(8, 's'), card(7, 'd')], [card(10, 's'), card(9, 'h')]);
    s = apply(s, 0, { t: 'split' }); // hand 0 = 18, hand 1 = 17
    s = apply(s, 0, { t: 'stand' });
    expect(s.phase).toBe('playing');
    expect(s.turn).toBe(0);
    expect(s.seats[0].handIndex).toBe(1);
    s = apply(s, 0, { t: 'stand' });
    expect(s.phase).toBe('roundEnd');
    const hands = seatHands(s.seats[0]);
    expect(hands[0].result).toBe('win'); // 18 vs dealer 17
    expect(hands[1].result).toBe('push'); // 17 vs 17
    // Started at 90 after the first stake; split takes another 10 (80);
    // hand 0 wins 20 back, hand 1 pushes and returns 10 -> 110.
    expect(s.seats[0].chips).toBe(110);
  });

  it('split aces get exactly one card each and stand automatically', () => {
    let s = startWithDeck([card(14, 'h'), card(10, 'c'), card(14, 's'), card(7, 'd')], [card(5, 's'), card(9, 'h')]);
    s = apply(s, 0, { t: 'split' });
    expect(s.phase).toBe('roundEnd'); // both hands stood -> dealer thirds -> settled
    const hands = seatHands(s.seats[0]);
    expect(hands[0].cards).toHaveLength(2);
    expect(hands[1].cards).toHaveLength(2);
    expect(hands[0].status).toBe('stood');
    expect(hands[1].status).toBe('stood');
    expect(hands[0].result).toBe('lose'); // 16 vs 17
    expect(hands[1].result).toBe('win'); // 20 vs 17
    expect(s.seats[0].chips).toBe(100); // 90 − 10 + 20
  });

  it('allows doubling one split hand without touching the other', () => {
    let s = startWithDeck([card(5, 'h'), card(10, 'c'), card(5, 's'), card(7, 'd')], [card(6, 's'), card(2, 'h'), card(10, 'c')]);
    s = apply(s, 0, { t: 'split' }); // hand 0 = 11, hand 1 = 7
    s = apply(s, 0, { t: 'double' }); // hand 0 draws 10 -> 21, bet 20
    expect(s.phase).toBe('playing');
    expect(s.seats[0].handIndex).toBe(1);
    expect(seatHands(s.seats[0])[0].bet).toBe(20);
    expect(seatHands(s.seats[0])[0].doubled).toBe(true);
    expect(seatHands(s.seats[0])[1].bet).toBe(10);
    expect(s.seats[0].chips).toBe(70); // 90 − 10 split − 10 double
    s = apply(s, 0, { t: 'stand' });
    expect(s.phase).toBe('roundEnd');
    expect(seatHands(s.seats[0])[0].result).toBe('win'); // 21 vs 17 pays 40
    expect(seatHands(s.seats[0])[1].result).toBe('lose'); // 7 vs 17
    expect(s.seats[0].chips).toBe(110);
  });

  it('a 21 after a split pays even money, not the blackjack bonus', () => {
    // Split tens: 10+A = 21 on each hand (auto-stands), dealer 10+7=17.
    let s = startWithDeck([card(13, 'h'), card(10, 'c'), card(10, 's'), card(7, 'd')], [card(14, 's'), card(14, 'h')]);
    s = apply(s, 0, { t: 'split' });
    expect(s.phase).toBe('roundEnd');
    const hands = seatHands(s.seats[0]);
    expect(hands[0].status).toBe('stood'); // not 'blackjack'
    expect(hands[0].result).toBe('win');
    expect(hands[1].result).toBe('win');
    // 90 − 10 (split stake) = 80, then both hands return 20 each = 120.
    // A natural 3:2 would have paid 15 per hand (130).
    expect(s.seats[0].chips).toBe(120);
  });

  it('re-splits up to four hands', () => {
    // Seat has 8♥ 8♠; the deck hands out 8♦, 8♣ (re-split), then 2♥, 3♠, 4♥, 5♠.
    let s = startWithDeck(
      [card(8, 'h'), card(10, 'c'), card(8, 's'), card(7, 'd')],
      [card(8, 'd'), card(8, 'c'), card(2, 'h'), card(3, 's'), card(4, 'h'), card(5, 's')],
    );
    s = apply(s, 0, { t: 'split' }); // [8♥8♦] [8♠8♣]
    expect(seatHands(s.seats[0])).toHaveLength(2);
    s = apply(s, 0, { t: 'split' }); // [8♥2♥] [8♦3♠] [8♠8♣]
    expect(seatHands(s.seats[0])).toHaveLength(3);
    s = apply(s, 0, { t: 'stand' }); // hand 1 active
    s = apply(s, 0, { t: 'stand' }); // hand 2 (8♠8♣) active -> re-split
    expect(s.seats[0].handIndex).toBe(2);
    expect(canSplit(s, 0)).toBe(true);
    s = apply(s, 0, { t: 'split' }); // [8♥2♥] [8♦3♠] [8♠4♥] [8♣5♠]
    expect(seatHands(s.seats[0])).toHaveLength(4);
    expect(s.seats[0].chips).toBe(60); // 90 − 10 − 10 − 10
  });

  it('split keeps chips + live bets conserved', () => {
    let s = startWithDeck([card(8, 'h'), card(10, 'c'), card(8, 's'), card(7, 'd')], [card(10, 's'), card(9, 'h')]);
    const before = s.seats[0].chips + s.seats[0].bet;
    s = apply(s, 0, { t: 'split' });
    const live = seatHands(s.seats[0]).reduce((sum, hand) => sum + hand.bet, 0);
    expect(s.seats[0].chips + live).toBe(before);
  });
});
