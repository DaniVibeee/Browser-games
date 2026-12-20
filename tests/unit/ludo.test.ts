import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  __setDieRngForTest,
  absoluteCell,
  apply,
  colorsForSeats,
  create,
  legalMoves,
  module,
  SAFE_CELLS,
  secureDie,
  START_INDEX,
  HOME_POS,
  type LudoAction,
  type LudoState,
} from '../../src/games/ludo/logic';

const bots = (count: number, chips = 100) =>
  Array.from({ length: count }, (_, i) => ({ name: `Bot${i}`, chips, bot: true }));

const pot = (count: number, chips = 100) => count * chips;

/** Moves a piece directly (test setup helper). */
function place(state: LudoState, seat: number, pieceIndex: number, pos: number) {
  state.seats[seat].pieces[pieceIndex].pos = pos;
}

function movingState(seats = 2, chips = 100): LudoState {
  const s = create(bots(seats, chips), pot(seats, chips));
  s.phase = 'moving';
  s.turn = 0;
  s.dice = null;
  return s;
}

afterEach(() => {
  vi.restoreAllMocks();
  __setDieRngForTest(null);
});

describe('ludo secure dice RNG', () => {
  it('secureDie always returns an integer from 1 to 6', () => {
    for (let i = 0; i < 300; i++) {
      const n = secureDie();
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(6);
    }
  });

  it('the roll action uses the injected die source', () => {
    __setDieRngForTest(() => 6);
    const s = create(bots(2), 200);
    place(s, 0, 0, 10); // a piece on the track so the roll is actionable
    const rolled = apply(s, 0, { t: 'roll' });
    expect(rolled.dice).toBe(6);
    expect(rolled.phase).toBe('moving');
  });
});

describe('ludo setup & dice', () => {
  it('creates four pieces per seat in the yard and assigns colours', () => {
    const four = create(bots(4), 400);
    expect(four.seats.map((s) => s.color)).toEqual([0, 1, 2, 3]);
    expect(four.seats.every((seat) => seat.pieces.length === 4)).toBe(true);
    expect(four.seats.every((seat) => seat.pieces.every((p) => p.pos === -1))).toBe(true);
    expect(colorsForSeats(2)).toEqual([0, 2]);
    expect(colorsForSeats(3)).toEqual([0, 1, 2]);
  });

  it('rolls only on your turn and produces 1..6', () => {
    const s = create(bots(2), 200);
    const notTurn = apply(s, 1, { t: 'roll' });
    expect(notTurn).toBe(s);

    place(s, 0, 0, 5); // a piece on the track so any roll has a legal move
    const rolled = apply(s, 0, { t: 'roll' });
    expect(rolled.dice).not.toBeNull();
    expect(rolled.dice!).toBeGreaterThanOrEqual(1);
    expect(rolled.dice!).toBeLessThanOrEqual(6);
    expect(rolled.phase).toBe('moving');
    expect(rolled.turn).toBe(0);
  });

  it('with no legal move the turn passes automatically', () => {
    __setDieRngForTest(() => 1); // dice = 1, nothing can leave the yard
    const s = create(bots(2), 200);
    const next = apply(s, 0, { t: 'roll' });
    expect(next.turn).toBe(1);
    expect(next.phase).toBe('rolling');
    expect(next.dice).toBeNull();
    expect(next.seats[0].pieces.every((p) => p.pos === -1)).toBe(true);
  });
});

describe('ludo movement rules', () => {
  it('leaves the yard only on a 6', () => {
    const s = movingState(2);
    place(s, 0, 3, 10);
    s.dice = 3;
    expect(legalMoves(s, 0).map((p) => p.id)).toEqual([s.seats[0].pieces[3].id]);
    const rejected = apply(s, 0, { t: 'move', piece: s.seats[0].pieces[0].id });
    expect(rejected).toBe(s);

    s.dice = 6;
    expect(legalMoves(s, 0).length).toBe(4);
    const moved = apply(s, 0, { t: 'move', piece: s.seats[0].pieces[0].id });
    expect(moved.seats[0].pieces[0].pos).toBe(0);
  });

  it('requires the exact roll to enter home', () => {
    const s = movingState(2);
    const id = s.seats[0].pieces[0].id;
    place(s, 0, 0, 54);
    s.dice = 4; // 58 > 57
    expect(legalMoves(s, 0)).toEqual([]);
    expect(apply(s, 0, { t: 'move', piece: id })).toBe(s);

    s.dice = 3; // exactly 57
    expect(legalMoves(s, 0).map((p) => p.id)).toEqual([id]);
    const home = apply(s, 0, { t: 'move', piece: id });
    expect(home.seats[0].pieces[0].pos).toBe(HOME_POS);
  });

  it('captures an opponent on a normal square but not on a safe square', () => {
    const s = movingState(4);
    // Seat 0 starts on cell 0, seat 1 on cell 13 (colour 1).
    place(s, 0, 0, 1);
    place(s, 1, 0, 44); // (13 + 44) % 52 === 5, the square seat 0 lands on
    s.turn = 0;
    s.dice = 4;
    expect(SAFE_CELLS.has(5)).toBe(false);
    const captured = apply(s, 0, { t: 'move', piece: s.seats[0].pieces[0].id });
    expect(captured.seats[0].pieces[0].pos).toBe(5);
    expect(captured.seats[1].pieces[0].pos).toBe(-1);
    expect(captured.log?.key).toBe('ludo.log.capture');

    const safe = movingState(4);
    place(safe, 0, 0, 4);
    place(safe, 1, 0, 47); // (13 + 47) % 52 === 8, a safe star square
    safe.turn = 0;
    safe.dice = 4;
    expect(SAFE_CELLS.has(8)).toBe(true);
    const notCaptured = apply(safe, 0, { t: 'move', piece: safe.seats[0].pieces[0].id });
    expect(notCaptured.seats[0].pieces[0].pos).toBe(8);
    expect(notCaptured.seats[1].pieces[0].pos).toBe(47);

    const piece = safe.seats[0].pieces[0];
    expect(absoluteCell({ ...piece, pos: 5 })).toBe((START_INDEX[piece.color] + 5) % 52);
  });

  it('grants another roll on a 6 and passes the turn otherwise', () => {
    const six = movingState(2);
    place(six, 0, 0, 10);
    six.dice = 6;
    const afterSix = apply(six, 0, { t: 'move', piece: six.seats[0].pieces[0].id });
    expect(afterSix.seats[0].pieces[0].pos).toBe(16);
    expect(afterSix.turn).toBe(0);
    expect(afterSix.phase).toBe('rolling');

    const three = movingState(2);
    place(three, 0, 0, 10);
    three.dice = 3;
    const afterThree = apply(three, 0, { t: 'move', piece: three.seats[0].pieces[0].id });
    expect(afterThree.seats[0].pieces[0].pos).toBe(13);
    expect(afterThree.turn).toBe(1);
    expect(afterThree.phase).toBe('rolling');
  });

  it('three consecutive sixes forfeit the turn', () => {
    __setDieRngForTest(() => 6); // dice = 6
    const s = create(bots(2), 200);
    place(s, 0, 0, 10);

    let cur = apply(s, 0, { t: 'roll' }); // streak 1
    expect(cur.phase).toBe('moving');
    cur = apply(cur, 0, { t: 'move', piece: cur.seats[0].pieces[0].id }); // 10 -> 16, extra roll
    expect(cur.turn).toBe(0);
    expect(cur.phase).toBe('rolling');

    cur = apply(cur, 0, { t: 'roll' }); // streak 2
    cur = apply(cur, 0, { t: 'move', piece: cur.seats[0].pieces[0].id }); // 16 -> 22, extra roll
    expect(cur.phase).toBe('rolling');

    const third = apply(cur, 0, { t: 'roll' }); // streak 3: loses the turn
    expect(third.turn).toBe(1);
    expect(third.phase).toBe('rolling');
    expect(third.dice).toBeNull();
    expect(third.log?.key).toBe('ludo.log.threeSixes');
  });

  it('wins when all four pieces reach home and pays the whole pot', () => {
    const s = movingState(2, 100);
    place(s, 0, 0, HOME_POS);
    place(s, 0, 1, HOME_POS);
    place(s, 0, 2, HOME_POS);
    place(s, 0, 3, 52);
    s.dice = 5;
    const done = apply(s, 0, { t: 'move', piece: s.seats[0].pieces[3].id });
    expect(done.phase).toBe('over');
    expect(done.winner).toBe(0);
    expect(done.seats[0].chips).toBe(300); // 100 stack + 200 pot
    expect(done.seats[1].chips).toBe(100);
    expect(done.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBe(400);
  });

  it('removeSeat ends a two-player game and skips gone seats in bigger games', () => {
    const two = create(bots(2), 200);
    const left = module.removeSeat!(two, 0);
    expect(left.phase).toBe('over');
    expect(left.winner).toBe(1);
    expect(left.seats[1].chips).toBe(300); // 100 stack + 200 pot

    __setDieRngForTest(() => 4); // dice = 4
    const three = create(bots(3), 300);
    place(three, 0, 0, 5);
    const afterLeave = module.removeSeat!(three, 1);
    expect(afterLeave.phase).toBe('rolling'); // still two players in the game
    const rolled = apply(afterLeave, 0, { t: 'roll' });
    expect(rolled.dice).toBe(4);
    expect(rolled.phase).toBe('moving');
    const moved = apply(rolled, 0, { t: 'move', piece: rolled.seats[0].pieces[0].id });
    expect(moved.turn).toBe(2); // seat 1 (gone) is skipped

    // Removing players until one is left ends the game and pays the pot.
    const oneLeft = module.removeSeat!(moved, 2);
    expect(oneLeft.phase).toBe('over');
    expect(oneLeft.winner).toBe(0);
    expect(oneLeft.seats[0].chips).toBe(400); // 100 stack + 300 pot
    expect(oneLeft.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBe(600); // 3 stacks + pot
  });
});

describe('ludo full games', () => {
  it('bots finish a game; positions stay valid and the pot is paid once', () => {
    for (let run = 0; run < 3; run++) {
      let s = create(bots(2, 50), 100);
      const startTotal = 100;
      let guard = 0;
      while (s.phase !== 'over' && guard++ < 8000) {
        const next = module.next!(s);
        if (!next) break;
        s = apply(s, next.seat, next.action as LudoAction);
        for (const seat of s.seats) {
          expect(Number.isInteger(seat.chips)).toBe(true);
          expect(seat.chips).toBeGreaterThanOrEqual(0);
          for (const piece of seat.pieces) {
            expect(piece.pos).toBeGreaterThanOrEqual(-1);
            expect(piece.pos).toBeLessThanOrEqual(57);
            expect(Number.isInteger(piece.pos)).toBe(true);
          }
        }
        const totalChips = s.seats.reduce((sum, seat) => sum + seat.chips, 0);
        expect(totalChips).toBe(s.phase === 'over' ? startTotal + 100 : startTotal);
      }
      expect(s.phase).toBe('over');
      expect(s.winner).not.toBeNull();
      expect(s.seats[s.winner!].chips).toBe(50 + 100); // stack + pot
      expect(s.seats.reduce((sum, seat) => sum + seat.chips, 0)).toBe(startTotal + 100);
    }
  });
});
