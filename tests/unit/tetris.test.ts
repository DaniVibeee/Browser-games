import { describe, expect, it } from 'vitest';
import {
  clearLines,
  collapseRows,
  collides,
  COLS,
  emptyBoard,
  fullRows,
  ghostY,
  gravityMs,
  lock,
  move,
  newBag,
  pieceCells,
  ROWS,
  rotate,
  scoreFor,
  spawn,
  matrix,
  type Board,
} from '../../src/games/tetris/logic';
import {
  CLEAR_MS,
  createGame,
  holdPiece,
  hardDrop,
  LOCK_DELAY,
  moveHorizontal,
  NO_INPUT,
  rotateActive,
  softDrop,
  STEP_MS,
  step,
  togglePause,
} from '../../src/games/tetris/engine';

describe('tetris board rules', () => {
  it('builds an empty 10x20 board and spawns all seven pieces legally', () => {
    const board = emptyBoard();
    expect(board.length).toBe(ROWS);
    expect(board[0].length).toBe(COLS);
    expect(board.flat().every((cell) => cell === 0)).toBe(true);
    for (let type = 0; type < 7; type++) {
      const piece = spawn(type);
      expect(collides(board, piece)).toBe(false);
      expect(pieceCells(piece).length).toBe(4);
    }
    expect(newBag().sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('detects walls, floor and locked cells', () => {
    const board = emptyBoard();
    const t = spawn(5);
    expect(collides(board, { ...t, x: -2 })).toBe(true);
    expect(collides(board, { ...t, x: COLS - 2 })).toBe(true);
    expect(collides(board, { ...t, y: ROWS - 1 })).toBe(true);
    board[5][4] = 3;
    expect(collides(board, { ...t, y: 4 })).toBe(true);
    expect(move(board, t, 0, 0)?.x).toBe(t.x);
    expect(move(board, t, -100, 0)).toBeNull();
  });

  it('rotates with wall kicks (SRS) and never returns an illegal piece', () => {
    const board = emptyBoard();
    const t = spawn(5);
    let p = t;
    for (let i = 0; i < 4; i++) {
      p = rotate(board, p, 1);
      expect(collides(board, p)).toBe(false);
    }
    expect(p.rot).toBe(0);

    const o = spawn(3);
    expect(rotate(board, o, 1)).toBe(o);

    // Vertical I flush against the left wall must kick to the right when rotated flat.
    const verticalI: typeof t = { type: 0, rot: 1, x: -2, y: 0 };
    expect(collides(board, verticalI)).toBe(false);
    const kicked = rotate(board, verticalI, 1);
    expect(kicked.rot).toBe(2);
    expect(collides(board, kicked)).toBe(false);
    expect(kicked.x).toBe(0);

    // A completely blocked piece stays put.
    const boxed = emptyBoard();
    const hole = new Set(['4,4', '3,5', '4,5', '5,5']); // exactly the T footprint
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) if (!hole.has(`${x},${y}`)) boxed[y][x] = 1;
    }
    const inside = { type: 5, rot: 0, x: 3, y: 4 };
    expect(collides(boxed, inside)).toBe(false);
    expect(rotate(boxed, inside, 1)).toBe(inside);
  });

  it('locks pieces and clears / collapses full rows with correct scores', () => {
    const board = emptyBoard();
    board[19] = [0, 1, 1, 1, 1, 1, 1, 1, 1, 1];
    const iPiece = { type: 0, rot: 1, x: -2, y: 16 }; // fills column 0 rows 16..19
    const locked = lock(board, iPiece);
    expect(fullRows(locked)).toEqual([19]);
    expect(board[19][0]).toBe(0); // pure: input untouched

    const collapsed = collapseRows(locked, [19]);
    expect(collapsed[19][0]).toBe(1); // the piece cells above the cleared row fell to the bottom
    expect(collapsed[19].slice(1).every((c) => c === 0)).toBe(true);
    expect(collapsed[16].every((c) => c === 0)).toBe(true); // old row 15 was empty and moved down one
    expect(collapsed[0].every((c) => c === 0)).toBe(true); // a fresh empty row opens at the top

    expect(clearLines(locked)).toMatchObject({ cleared: 1 });
    expect(clearLines(emptyBoard()).cleared).toBe(0);
    expect(scoreFor(1, 1)).toBe(100);
    expect(scoreFor(2, 1)).toBe(300);
    expect(scoreFor(3, 1)).toBe(500);
    expect(scoreFor(4, 1)).toBe(800);
    expect(scoreFor(4, 3)).toBe(2400);
    expect(gravityMs(1)).toBe(800);
    expect(gravityMs(5)).toBeLessThan(gravityMs(1));
    expect(gravityMs(50)).toBe(70);
  });

  it('ghostY finds the landing row', () => {
    const board = emptyBoard();
    const o = spawn(3);
    expect(ghostY(board, o)).toBe(ROWS - 2);
    board[10][o.x] = 1;
    expect(ghostY(board, o)).toBe(8);
  });
});

function placeActive(state: ReturnType<typeof createGame>, patch: Partial<NonNullable<ReturnType<typeof createGame>['active']>>) {
  const base = spawn(patch.type ?? state.active!.type);
  state.board = emptyBoard();
  state.active = { ...base, ...patch };
  state.status = 'playing';
  state.queue = [5, 5, 5, 5, 5, 5, 5];
}

describe('tetris engine feel', () => {
  it('starts a game with a spawned piece', () => {
    const s = createGame();
    expect(s.status).toBe('playing');
    expect(s.active).not.toBeNull();
    expect(s.level).toBe(1);
    expect(s.score).toBe(0);
  });

  it('gravity drops the piece over time', () => {
    const s = createGame();
    const startY = s.active!.y;
    for (let t = 0; t < 900; t += STEP_MS) step(s, STEP_MS, NO_INPUT);
    expect(s.active!.y).toBeGreaterThan(startY);
  });

  it('soft drop moves one row and scores 1; hard drop scores 2 per row and locks', () => {
    const s = createGame();
    placeActive(s, { type: 5, x: 4, y: 2 });
    const before = s.score;
    expect(softDrop(s)).toBe(true);
    expect(s.active!.y).toBe(3);
    expect(s.score).toBe(before + 1);

    const dropFrom = s.active!.y;
    const landing = ghostY(s.board, s.active!);
    const dropped = hardDrop(s);
    expect(dropped).toBe(true);
    expect(s.score).toBe(before + 1 + (landing - dropFrom) * 2);
    expect(s.board[19].some((c) => c !== 0)).toBe(true);
    expect(s.active!.y).toBe(0); // next piece spawned
  });

  it('hold swaps once per piece and resets after locking', () => {
    const s = createGame();
    placeActive(s, { type: 5, x: 4, y: 2 });
    expect(holdPiece(s)).toBe(true);
    expect(s.hold).toBe(5);
    expect(holdPiece(s)).toBe(false);
    hardDrop(s);
    expect(holdPiece(s)).toBe(true); // usable again after the lock
  });

  it('DAS moves once, then repeats at ARR', () => {
    const s = createGame();
    placeActive(s, { type: 5, x: 5, y: 5 });
    const input = { left: true, right: false, down: false, das: 100, arr: 20 };
    step(s, STEP_MS, input); // immediate move
    expect(s.active!.x).toBe(4);
    for (let t = 0; t < 100; t += STEP_MS) step(s, STEP_MS, input);
    const afterDas = s.active!.x;
    expect(afterDas).toBe(4); // still waiting for DAS
    for (let t = 0; t < 100; t += STEP_MS) step(s, STEP_MS, input);
    expect(s.active!.x).toBeLessThan(afterDas);
    // It keeps moving until the wall.
    for (let t = 0; t < 800; t += STEP_MS) step(s, STEP_MS, input);
    expect(s.active!.x).toBe(0);
    expect(moveHorizontal(s, -1)).toBe(false);
  });

  it('locks after the lock delay once resting on the floor', () => {
    const s = createGame();
    placeActive(s, { type: 3, x: 4, y: ROWS - 2 });
    const pieceType = s.active!.type;
    for (let t = 0; t < LOCK_DELAY - 60; t += STEP_MS) step(s, STEP_MS, NO_INPUT);
    expect(s.active!.type).toBe(pieceType);
    expect(s.active!.y).toBe(ROWS - 2);
    for (let t = 0; t < 200; t += STEP_MS) step(s, STEP_MS, NO_INPUT);
    expect(s.active!.y).toBe(0); // locked, new piece spawned
    expect(s.board[19][4]).toBe(pieceType + 1);
  });

  it('line clear animates, then collapses, scores, levels and buffers an input', () => {
    const s = createGame();
    s.board = emptyBoard();
    s.board[19] = [0, 1, 1, 1, 1, 1, 1, 1, 1, 1];
    s.active = { type: 0, rot: 1, x: -2, y: 16 };
    s.queue = [5, 5, 5, 5, 5, 5, 5]; // next piece is a T
    const scoreBefore = s.score;
    hardDrop(s);
    expect(s.status).toBe('clearing');
    expect(s.clearingRows).toEqual([19]);

    // Input during the clear is buffered and applied to the next piece.
    rotateActive(s, 1);

    for (let t = 0; t < CLEAR_MS + 60; t += STEP_MS) step(s, STEP_MS, NO_INPUT);
    expect(s.status).toBe('playing');
    expect(s.lines).toBe(1);
    expect(s.score).toBe(scoreBefore + scoreFor(1, 1));
    expect(s.board[19][0]).toBe(1); // the piece cell above the cleared row collapsed down
    expect(s.board[19].slice(1).every((c) => c === 0)).toBe(true);
    expect(s.active!.type).toBe(5);
    expect(s.active!.rot).toBe(1); // buffered rotation was applied to the new piece
  });

  it('levels up every 10 lines', () => {
    const s = createGame();
    s.board = emptyBoard();
    for (const y of [16, 17, 18]) s.board[y] = [0, 1, 1, 1, 1, 1, 1, 1, 1, 1];
    s.active = { type: 0, rot: 1, x: -2, y: 15 }; // vertical I in column 0, rows 15..18
    s.lines = 9;
    s.level = 1;
    s.score = 0;
    hardDrop(s);
    expect(s.clearingRows).toEqual([16, 17, 18]);
    for (let t = 0; t < CLEAR_MS + 60; t += STEP_MS) step(s, STEP_MS, NO_INPUT);
    expect(s.lines).toBe(12);
    expect(s.level).toBe(2);
    expect(s.score).toBe(2 + scoreFor(3, 1)); // +2 for the one-row hard drop, then the triple
  });

  it('ends the game when a new piece cannot spawn, and pause freezes the step', () => {
    const s = createGame();
    s.board = emptyBoard();
    for (let y = 0; y < 4; y++) {
      s.board[y] = Array(COLS).fill(2);
      s.board[y][9] = 0; // leave a gap so the rows are not cleared
    }
    s.active = { type: 3, rot: 0, x: 4, y: 0 };
    s.queue = [5, 5, 5, 5, 5, 5, 5];
    hardDrop(s);
    expect(s.status).toBe('over');

    const p = createGame();
    expect(togglePause(p)).toBe(true);
    const y = p.active!.y;
    for (let t = 0; t < 2000; t += STEP_MS) step(p, STEP_MS, NO_INPUT);
    expect(p.active!.y).toBe(y);
    expect(togglePause(p)).toBe(true);
    expect(p.status).toBe('playing');
  });

  it('soft drop falls at a steady rate even after gravity time has been banked (no burst)', () => {
    const s = createGame();
    s.board = emptyBoard();
    s.active = { type: 3, rot: 0, x: 4, y: 0 };
    s.queue = [5, 5, 5, 5, 5, 5, 5];
    const base = { ...NO_INPUT };
    // Bank 600 ms of slow gravity (level 1 gravity is well above 600 ms): the piece stays put.
    for (let t = 0; t < 600; t += STEP_MS) step(s, STEP_MS, base);
    expect(s.active!.y).toBe(0);
    expect(s.dropAcc).toBeGreaterThan(500);

    // Hold soft drop for 70 ms: with a 34 ms step that is at most 3 cells — never a burst to the floor.
    const down = { ...NO_INPUT, down: true };
    let moved = 0;
    for (let t = 0; t < 70; t += STEP_MS) {
      const before = s.active!.y;
      step(s, STEP_MS, down);
      moved += s.active!.y - before;
    }
    expect(moved).toBeGreaterThanOrEqual(1);
    expect(moved).toBeLessThanOrEqual(3);

    // Releasing the key clears the soft-drop accumulator; a second identical hold moves the same number of cells.
    const release = { ...NO_INPUT };
    for (let t = 0; t < 20; t += STEP_MS) step(s, STEP_MS, release);
    const y1 = s.active!.y;
    let movedAgain = 0;
    for (let t = 0; t < 70; t += STEP_MS) {
      const before = s.active!.y;
      step(s, STEP_MS, down);
      movedAgain += s.active!.y - before;
    }
    expect(y1).toBeGreaterThan(0);
    expect(Math.abs(movedAgain - moved)).toBeLessThanOrEqual(1);
  });
});
