import { describe, expect, it } from 'vitest';
import {
  apply,
  canJumpIn,
  canPlay,
  cardLabel,
  create,
  isPlayable,
  module,
  ONE_COLORS,
  topDiscard,
  type OneAction,
  type OneCard,
  type OneColor,
  type OneKind,
  type OneState,
} from '../../src/games/one/logic';

let idCounter = 0;
const card = (color: OneColor | 'wild', kind: OneKind, n?: number): OneCard => ({
  id: `t${idCounter++}`,
  color,
  kind,
  n,
});

function scene(opts: {
  hands: OneCard[][];
  top?: OneCard;
  color?: OneColor;
  turn?: number;
  deck?: OneCard[];
}): OneState {
  const s = create(
    opts.hands.map((_, i) => ({ name: `P${i}`, chips: 100, bot: false })),
    100 * opts.hands.length,
  );
  s.seats.forEach((seat, i) => {
    seat.hand = opts.hands[i];
  });
  s.discard = [opts.top ?? card('red', 'num', 5)];
  s.color = opts.color ?? 'red';
  s.turn = opts.turn ?? 0;
  s.deck = opts.deck ?? [card('blue', 'num', 1), card('blue', 'num', 2), card('blue', 'num', 3), card('blue', 'num', 4)];
  s.pendingOne = null;
  return s;
}

describe('One deck & matching', () => {
  it('creates a 108-card deck and deals 7 cards to each seat', () => {
    const s = create(
      [
        { name: 'A', chips: 100 },
        { name: 'B', chips: 100 },
      ],
      200,
    );
    expect(s.seats[0].hand.length).toBe(7);
    expect(s.seats[1].hand.length).toBe(7);
    expect(s.discard.length).toBe(1);
    expect(s.deck.length).toBe(108 - 14 - 1);
    const ids = new Set([
      ...s.seats[0].hand,
      ...s.seats[1].hand,
      ...s.deck,
      ...s.discard,
    ].map((c) => c.id));
    expect(ids.size).toBe(108);
    expect(s.discard[0].color).not.toBe('wild');
    expect(s.color).toBe(s.discard[0].color);
  });

  it('matches by colour, number, symbol or wild', () => {
    const top = card('red', 'num', 5);
    expect(canPlay(card('red', 'num', 2), top, 'red')).toBe(true);
    expect(canPlay(card('blue', 'num', 5), top, 'red')).toBe(true);
    expect(canPlay(card('blue', 'num', 2), top, 'red')).toBe(false);
    expect(canPlay(card('wild', 'wild'), top, 'red')).toBe(true);
    expect(canPlay(card('wild', 'wild4'), top, 'red')).toBe(true);

    const skipTop = card('blue', 'skip');
    expect(canPlay(card('green', 'skip'), skipTop, 'blue')).toBe(true); // same symbol, different colour
    expect(canPlay(card('green', 'num', 3), skipTop, 'blue')).toBe(false);
    expect(canPlay(card('red', 'num', 3), skipTop, 'red')).toBe(true); // colour match after colour change
  });

  it('labels cards for the log', () => {
    expect(cardLabel(card('red', 'num', 7))).toBe('7');
    expect(cardLabel(card('red', 'skip'))).toBe('⊘');
    expect(cardLabel(card('blue', 'draw2'))).toBe('+2');
    expect(cardLabel(card('wild', 'wild4'))).toBe('+4');
  });
});

describe('One turn flow and effects', () => {
  it('plays a matching card and passes the turn', () => {
    const playable = card('red', 'num', 9);
    let s = scene({ hands: [[playable, card('blue', 'num', 2)], [card('green', 'num', 3)]], turn: 0 });
    s = apply(s, 0, { t: 'play', cardId: playable.id });
    expect(s.turn).toBe(1);
    expect(topDiscard(s).id).toBe(playable.id);
    expect(s.seats[0].hand.length).toBe(1);

    // Playing out of turn or without a match is rejected.
    const wrongTurn = apply(s, 0, { t: 'play', cardId: s.seats[0].hand[0].id });
    expect(wrongTurn).toBe(s);
  });

  it('skip skips the next player', () => {
    const skip = card('red', 'skip');
    let s = scene({
      hands: [[skip, card('blue', 'num', 1)], [card('green', 'num', 3)], [card('blue', 'num', 4)]],
      turn: 0,
    });
    s = apply(s, 0, { t: 'play', cardId: skip.id });
    expect(s.turn).toBe(2);
  });

  it('reverse acts like skip with two players and flips direction with three', () => {
    const reverse = card('red', 'reverse');
    let two = scene({ hands: [[reverse, card('blue', 'num', 1)], [card('green', 'num', 3)]], turn: 0 });
    two = apply(two, 0, { t: 'play', cardId: reverse.id });
    expect(two.turn).toBe(0); // same player goes again

    let three = scene({
      hands: [[reverse, card('blue', 'num', 1)], [card('green', 'num', 3)], [card('green', 'num', 4)]],
      turn: 0,
    });
    three = apply(three, 0, { t: 'play', cardId: reverse.id });
    expect(three.dir).toBe(-1);
    expect(three.turn).toBe(2);
  });

  it('draw 2 makes the next player draw two and loses their turn', () => {
    const draw2 = card('red', 'draw2');
    let s = scene({
      hands: [[draw2, card('blue', 'num', 1)], [card('green', 'num', 3)], [card('green', 'num', 4)]],
      turn: 0,
      deck: [card('blue', 'num', 1), card('blue', 'num', 2)],
    });
    s = apply(s, 0, { t: 'play', cardId: draw2.id });
    expect(s.seats[1].hand.length).toBe(3);
    expect(s.turn).toBe(2);
  });

  it('wild sets the colour and wild4 also draws four', () => {
    const wild = card('wild', 'wild');
    let s = scene({ hands: [[wild, card('blue', 'num', 2)], [card('green', 'num', 3)]], turn: 0 });
    s = apply(s, 0, { t: 'play', cardId: wild.id, color: 'green' });
    expect(s.color).toBe('green');
    expect(s.turn).toBe(1);

    const wild4 = card('wild', 'wild4');
    let w = scene({ hands: [[wild4, card('blue', 'num', 2)], [card('green', 'num', 3)]], turn: 0 });
    w = apply(w, 0, { t: 'play', cardId: wild4.id, color: 'blue' });
    expect(w.color).toBe('blue');
    expect(w.seats[1].hand.length).toBe(5);
    expect(w.turn).toBe(0); // skipped back to the player
  });

  it('draw takes one card and reshuffles the discard when the deck is empty', () => {
    let s = scene({
      hands: [[card('blue', 'num', 9)], [card('green', 'num', 3)]],
      top: card('red', 'num', 5),
      deck: [card('blue', 'num', 7)],
    });
    s = apply(s, 0, { t: 'draw' });
    expect(s.seats[0].hand.length).toBe(2);
    expect(s.turn).toBe(1);

    let empty = scene({
      hands: [[card('blue', 'num', 9)], [card('green', 'num', 3)]],
      top: card('red', 'num', 5),
      deck: [],
    });
    empty.discard = [card('green', 'num', 8), card('yellow', 'num', 2), card('red', 'num', 5)];
    empty = apply(empty, 0, { t: 'draw' });
    expect(empty.seats[0].hand.length).toBe(2);
    expect(empty.deck.length).toBe(1);
    expect(empty.discard.length).toBe(1);
  });
});

describe('One call, catch and win', () => {
  it('sets pendingOne when playing down to one card; saying One clears it', () => {
    const last = card('red', 'num', 9);
    let s = scene({ hands: [[last], [card('green', 'num', 3)]], turn: 0 });
    s = apply(s, 0, { t: 'play', cardId: last.id });
    // Hand is now empty, so that's a win; start from two cards instead.
    let two = scene({
      hands: [[card('red', 'num', 8), card('red', 'num', 9)], [card('green', 'num', 3)]],
      turn: 0,
    });
    const second = two.seats[0].hand[1];
    two = apply(two, 0, { t: 'play', cardId: second.id });
    expect(two.seats[0].hand.length).toBe(1);
    expect(two.pendingOne).toBe(0);
    two = apply(two, 0, { t: 'one' });
    expect(two.pendingOne).toBeNull();
    expect(two.seats[0].saidOne).toBe(true);
  });

  it('a catch (or forgetting) makes the player draw two', () => {
    const bigDeck = () => Array.from({ length: 20 }, (_, i) => card('blue', 'num', (i % 9) + 1));
    let two = scene({
      hands: [[card('red', 'num', 8), card('red', 'num', 9)], [card('green', 'num', 3)], [card('green', 'num', 4)]],
      turn: 0,
      deck: bigDeck(),
    });
    const second = two.seats[0].hand[1];
    two = apply(two, 0, { t: 'play', cardId: second.id }); // seat 0 now has one card
    expect(two.pendingOne).toBe(0);
    expect(two.turn).toBe(1);

    const caught = apply(two, 1, { t: 'catch' });
    expect(caught.seats[0].hand.length).toBe(3);
    expect(caught.pendingOne).toBeNull();

    // Forgetting: when the pending player's next turn starts they draw 2, then act.
    const pending = structuredClone(caught);
    pending.pendingOne = 2;
    pending.turn = 2;
    pending.seats[2].hand = [card('green', 'num', 4)];
    const before = pending.seats[2].hand.length;
    const penalised = apply(pending, 2, { t: 'draw' });
    expect(penalised.seats[2].hand.length).toBe(before + 2 + 1);
    expect(penalised.seats[2].hand.length).toBe(4);
  });

  it('winning empties the hand, ends the game and moves the whole pot to the winner', () => {
    const winner = card('red', 'num', 9);
    let s = scene({ hands: [[winner], [card('green', 'num', 3)]], turn: 0 });
    s = apply(s, 0, { t: 'play', cardId: winner.id });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(0);
    expect(s.seats[0].chips).toBe(300); // 100 stack + 200 pot
    expect(s.seats[1].chips).toBe(100);
    expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBe(400);
  });

  it('end picks the player with the fewest cards; removeSeat awards the pot to the survivor', () => {
    const s = scene({
      hands: [[card('blue', 'num', 1), card('blue', 'num', 2)], [card('blue', 'num', 3)], [card('blue', 'num', 4), card('blue', 'num', 5)]],
    });
    const ended = apply(s, 0, { t: 'end' });
    expect(ended.phase).toBe('over');
    expect(ended.winner).toBe(1);
    expect(ended.seats[1].chips).toBe(400); // 100 stack + 300 pot

    const removed = module.removeSeat!(s, 1);
    expect(removed.phase).toBe('playing'); // two seats are still active
    const last = module.removeSeat!(removed, 2);
    expect(last.phase).toBe('over');
    expect(last.seats[0].chips).toBe(400); // 100 stack + 300 pot
    expect(last.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBe(600); // 3 stacks + pot
  });
});

describe('One bot game invariants', () => {
  it('plays full bot games: total chips are conserved and the pot is paid exactly once', () => {
    for (let run = 0; run < 6; run++) {
      const count = 2 + (run % 3);
      let s = create(
        Array.from({ length: count }, (_, i) => ({ name: `Bot${i}`, chips: 100, bot: true })),
        100 * count,
      );
      const pot = 100 * count;
      let guard = 0;
      while (s.phase === 'playing' && guard++ < 6000) {
        expect(s.seats.every((seat) => Number.isInteger(seat.chips) && seat.chips >= 0)).toBe(true);
        const total = s.seats.reduce((sum, seat) => sum + seat.chips, 0);
        expect(total).toBe(100 * count); // stacks stay intact while the pot is separate
        const next = module.next!(s);
        if (!next) break;
        s = apply(s, next.seat, next.action as OneAction);
      }
      expect(s.phase).toBe('over');
      expect(s.winner).not.toBeNull();
      expect(s.seats[s.winner!].chips).toBe(100 + pot); // stack + pot
      expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBe(100 * count + pot);
    }
  });

  it('never loses or duplicates cards across a bot game', () => {
    let s = create(
      [
        { name: 'A', chips: 100, bot: true },
        { name: 'B', chips: 100, bot: true },
        { name: 'C', chips: 100, bot: true },
      ],
      300,
    );
    let guard = 0;
    while (s.phase === 'playing' && guard++ < 6000) {
      const next = module.next!(s);
      if (!next) break;
      s = apply(s, next.seat, next.action as OneAction);
      const ids = [...s.seats.flatMap((seat) => seat.hand), ...s.deck, ...s.discard].map((c) => c.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.length).toBe(108);
    }
    expect(s.phase).toBe('over');
  });

  it('ONE_COLORS covers the four suits', () => {
    expect(ONE_COLORS.sort()).toEqual(['blue', 'green', 'red', 'yellow']);
  });
});

describe('One house rules', () => {
  const bigDeck = () => Array.from({ length: 30 }, (_, i) => card('blue', 'num', (i % 9) + 1));

  it('stacking: draw cards travel with the turn until someone takes them', () => {
    const d2a = card('red', 'draw2');
    const d2b = card('green', 'draw2');
    let s = scene({
      hands: [[d2a, card('blue', 'num', 1)], [d2b, card('yellow', 'num', 3)], [card('green', 'num', 4)]],
      turn: 0,
      deck: bigDeck(),
    });
    s.rules.stacking = true;
    s = apply(s, 0, { t: 'play', cardId: d2a.id });
    expect(s.pendingDraw).toBe(2);
    expect(s.pendingDrawKind).toBe('draw2');
    expect(s.turn).toBe(1);
    expect(s.seats[1].hand.length).toBe(2); // nobody drew yet

    // The victim may only play a stacking draw card.
    expect(isPlayable(s, 1, s.seats[1].hand[1])).toBe(false); // yellow 3 is not playable
    expect(isPlayable(s, 1, d2b)).toBe(true); // green +2 stacks even though the pile is red
    s = apply(s, 1, { t: 'play', cardId: d2b.id });
    expect(s.pendingDraw).toBe(4);
    expect(s.turn).toBe(2);
    expect(s.seats[2].hand.length).toBe(1);

    // Seat 2 cannot stack: drawing takes all four cards and loses the turn.
    expect(isPlayable(s, 2, s.seats[2].hand[0])).toBe(false);
    s = apply(s, 2, { t: 'draw' });
    expect(s.seats[2].hand.length).toBe(5);
    expect(s.pendingDraw).toBe(0);
    expect(s.pendingDrawKind).toBeNull();
    expect(s.turn).toBe(0); // seat 2 was skipped
  });

  it('stacking: two-player +2 is taken by the victim, who then loses the turn', () => {
    const d2 = card('red', 'draw2');
    let s = scene({
      hands: [[d2, card('blue', 'num', 1)], [card('green', 'num', 3)]],
      turn: 0,
      deck: bigDeck(),
    });
    s.rules.stacking = true;
    s = apply(s, 0, { t: 'play', cardId: d2.id });
    expect(s.turn).toBe(1);
    expect(s.seats[1].hand.length).toBe(1);
    s = apply(s, 1, { t: 'draw' });
    expect(s.seats[1].hand.length).toBe(3);
    expect(s.turn).toBe(0);
  });

  it('wild +4 challenge: guilty offender draws 4, honest offender makes the doubter draw 6', () => {
    const w4 = card('wild', 'wild4');
    // Guilty: seat 0 keeps a red card after playing the +4 as red.
    let s = scene({
      hands: [[w4, card('red', 'num', 7)], [card('green', 'num', 3), card('blue', 'num', 4)]],
      turn: 0,
      deck: bigDeck(),
    });
    s.rules.wildChallenge = true;
    s = apply(s, 0, { t: 'play', cardId: w4.id, color: 'red' });
    expect(s.pendingChallenge).toEqual({ by: 0, color: 'red' });
    expect(s.turn).toBe(1);
    expect(s.seats[1].hand.length).toBe(2); // no draw yet
    s = apply(s, 1, { t: 'challenge' });
    expect(s.pendingChallenge).toBeNull();
    expect(s.seats[0].hand.length).toBe(1 + 4); // red 7 + 4 drawn
    expect(s.seats[1].hand.length).toBe(2);
    expect(s.turn).toBe(1); // the challenger keeps their turn

    // Honest: seat 0 has no red card left after the +4.
    let t = scene({
      hands: [[w4, card('blue', 'num', 7)], [card('green', 'num', 3)]],
      turn: 0,
      deck: bigDeck(),
    });
    t.rules.wildChallenge = true;
    t = apply(t, 0, { t: 'play', cardId: w4.id, color: 'red' });
    t = apply(t, 1, { t: 'challenge' });
    expect(t.seats[0].hand.length).toBe(1);
    expect(t.seats[1].hand.length).toBe(1 + 6);
    expect(t.turn).toBe(0); // doubter skipped

    // Accepting draws 4 and gives the turn away.
    let a = scene({
      hands: [[w4, card('blue', 'num', 7)], [card('green', 'num', 3)]],
      turn: 0,
      deck: bigDeck(),
    });
    a.rules.wildChallenge = true;
    a = apply(a, 0, { t: 'play', cardId: w4.id, color: 'red' });
    a = apply(a, 1, { t: 'accept' });
    expect(a.pendingChallenge).toBeNull();
    expect(a.seats[1].hand.length).toBe(5);
    expect(a.turn).toBe(0);
  });

  it('7-0: a 7 lets the player swap hands, a 0 rotates every hand in play order', () => {
    const seven = card('red', 'num', 7);
    let s = scene({
      hands: [[seven, card('blue', 'num', 1)], [card('green', 'num', 3), card('green', 'num', 4)], [card('yellow', 'num', 9)]],
      turn: 0,
      deck: bigDeck(),
    });
    s.rules.sevenZero = true;
    s = apply(s, 0, { t: 'play', cardId: seven.id });
    expect(s.pendingSwap).toBe(0);
    expect(s.turn).toBe(0); // waiting for the choice
    // Only the swap action is accepted while the choice is pending.
    expect(apply(s, 1, { t: 'draw' })).toBe(s);
    const swapped = apply(s, 0, { t: 'swap', target: 2 });
    expect(swapped.pendingSwap).toBeNull();
    expect(swapped.seats[0].hand.map((c) => c.n)).toEqual([9]);
    expect(swapped.seats[2].hand.map((c) => c.n)).toEqual([1]);
    expect(swapped.turn).toBe(1);

    const zero = card('red', 'num', 0);
    let z = scene({
      hands: [[zero, card('blue', 'num', 1)], [card('green', 'num', 3)], [card('yellow', 'num', 9), card('yellow', 'num', 8)]],
      turn: 0,
      deck: bigDeck(),
    });
    z.rules.sevenZero = true;
    z = apply(z, 0, { t: 'play', cardId: zero.id });
    expect(z.seats[0].hand.map((c) => c.n)).toEqual([9, 8]); // received from seat 2
    expect(z.seats[1].hand.map((c) => c.n)).toEqual([1]); // received from seat 0
    expect(z.seats[2].hand.map((c) => c.n)).toEqual([3]); // received from seat 1
    expect(z.turn).toBe(1);
  });

  it('jump-in: an identical card may be played out of turn, anything else is rejected', () => {
    const top = card('red', 'num', 5);
    const same = card('red', 'num', 5);
    const other = card('red', 'num', 6);
    let s = scene({
      hands: [[same, other], [card('green', 'num', 3)], [card('blue', 'num', 4)]],
      top,
      color: 'red',
      turn: 1,
      deck: bigDeck(),
    });
    expect(canJumpIn(s, 0, same)).toBe(false); // rule off
    s.rules.jumpIn = true;
    expect(canJumpIn(s, 0, same)).toBe(true);
    expect(canJumpIn(s, 0, other)).toBe(false);
    // A wild never jumps.
    expect(canJumpIn(s, 0, card('wild', 'wild'))).toBe(false);
    // Only the identical card is accepted out of turn.
    expect(apply(s, 0, { t: 'play', cardId: other.id })).toBe(s);
    const jumped = apply(s, 0, { t: 'play', cardId: same.id });
    expect(jumped).not.toBe(s);
    expect(topDiscard(jumped).id).toBe(same.id);
    expect(jumped.turn).toBe(1); // play continues after the jumper
  });

  it('the One! window can expire (oneTimeout) and only penalises the pending player', () => {
    const two = scene({
      hands: [[card('red', 'num', 8), card('red', 'num', 9)], [card('green', 'num', 3)]],
      turn: 0,
      deck: bigDeck(),
    });
    const second = two.seats[0].hand[1];
    let s = apply(two, 0, { t: 'play', cardId: second.id });
    expect(s.pendingOne).toBe(0);
    expect(apply(s, 1, { t: 'oneTimeout' })).toBe(s); // not the pending seat
    s = apply(s, 0, { t: 'oneTimeout' });
    expect(s.pendingOne).toBeNull();
    expect(s.seats[0].hand.length).toBe(1 + 2);
    expect(s.log?.key).toBe('one.log.forgot');
  });

  it('bots leave a 5 second window before calling One', () => {
    const s = scene({ hands: [[card('blue', 'num', 1)], [card('green', 'num', 3)]], turn: 1, deck: bigDeck() });
    s.seats[1].bot = true;
    s.pendingOne = 1;
    const next = module.next!(s);
    expect(next).toEqual({ seat: 1, action: { t: 'one' } });
    expect(module.nextDelay!(s, next!)).toBe(5000);
    expect(module.nextDelay!(s, { seat: 1, action: { t: 'draw' } })).toBeUndefined();
  });

  it('bot games with every house rule on still terminate and never lose or duplicate cards', () => {
    for (let run = 0; run < 4; run++) {
      const count = 2 + (run % 2);
      let s = create(
        Array.from({ length: count }, (_, i) => ({ name: `Bot${i}`, chips: 100, bot: true })),
        100 * count,
        { stacking: true, jumpIn: true, sevenZero: true, wildChallenge: true },
      );
      let guard = 0;
      while (s.phase === 'playing' && guard++ < 8000) {
        const next = module.next!(s);
        if (!next) break;
        s = apply(s, next.seat, next.action as OneAction);
        const ids = [...s.seats.flatMap((seat) => seat.hand), ...s.deck, ...s.discard].map((c) => c.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids.length).toBe(108);
      }
      expect(s.phase).toBe('over');
      expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBe(100 * count + 100 * count);
    }
  });
});
