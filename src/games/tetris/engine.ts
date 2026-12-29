import type { Board, Piece } from './logic';
import {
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
  rotate,
  scoreFor,
  spawn,
} from './logic';

/** Fixed simulation step (120 Hz). */
export const STEP_MS = 1000 / 120;
export const LOCK_DELAY = 500;
export const MAX_LOCK_RESETS = 15;
export const SOFT_DROP_MS = 34;
export const CLEAR_MS = 180;
export const BUFFER_MS = 220;

export interface TetrisState {
  board: Board;
  active: Piece | null;
  queue: number[];
  hold: number | null;
  holdUsed: boolean;
  score: number;
  lines: number;
  level: number;
  status: 'playing' | 'clearing' | 'paused' | 'over';
  /** Gravity accumulator (ms). */
  dropAcc: number;
  /** Soft-drop accumulator (ms) — separate so banked gravity time can never burst-drop. */
  softAcc: number;
  /** Time spent resting on the floor (ms). */
  lockTimer: number;
  lockResets: number;
  /** Line-clear animation. */
  clearingRows: number[];
  clearTimer: number;
  /** Short flash on the cells a piece just locked into. */
  flashCells: Array<[number, number]>;
  flashMs: number;
  /** Level-up pulse timer. */
  levelPulse: number;
  /** Horizontal auto-shift state. */
  moveDir: number;
  dasTimer: number;
  arrTimer: number;
  /** One-shot inputs pressed while a line clear was animating. */
  buffered: Array<{ type: 'cw' | 'ccw' | 'hold' | 'drop'; at: number }>;
}

export interface StepInput {
  left: boolean;
  right: boolean;
  down: boolean;
  das: number;
  arr: number;
}

export const NO_INPUT: StepInput = { left: false, right: false, down: false, das: 133, arr: 28 };

function refill(state: TetrisState) {
  while (state.queue.length < 7) state.queue.push(...newBag());
}

function buffer(state: TetrisState, type: 'cw' | 'ccw' | 'hold' | 'drop') {
  state.buffered = [{ type, at: performance.now() }];
}

function grounded(state: TetrisState): boolean {
  return !!state.active && collides(state.board, { ...state.active, y: state.active.y + 1 });
}

function bumpLock(state: TetrisState) {
  if (state.lockResets < MAX_LOCK_RESETS && grounded(state)) {
    state.lockTimer = 0;
    state.lockResets += 1;
  }
}

function tryMove(state: TetrisState, dx: number, dy: number): boolean {
  if (!state.active) return false;
  const moved = move(state.board, state.active, dx, dy);
  if (!moved) return false;
  state.active = moved;
  if (dx !== 0) bumpLock(state);
  return true;
}

function flushBuffer(state: TetrisState) {
  const pending = state.buffered;
  state.buffered = [];
  const now = performance.now();
  for (const entry of pending) {
    if (now - entry.at > BUFFER_MS) continue;
    if (state.status !== 'playing') break;
    if (entry.type === 'cw') rotateActive(state, 1);
    else if (entry.type === 'ccw') rotateActive(state, -1);
    else if (entry.type === 'hold') holdPiece(state);
    else hardDrop(state);
  }
}

function spawnNext(state: TetrisState) {
  refill(state);
  const type = state.queue.shift() as number;
  const piece = spawn(type);
  state.active = piece;
  state.dropAcc = 0;
  state.lockTimer = 0;
  state.lockResets = 0;
  state.moveDir = 0;
  state.dasTimer = 0;
  state.arrTimer = 0;
  if (collides(state.board, piece)) {
    state.active = null;
    state.status = 'over';
    return;
  }
  // Only meaningful right after a line clear finished.
  if (state.buffered.length) flushBuffer(state);
}

function lockActive(state: TetrisState) {
  if (!state.active) return;
  state.flashCells = pieceCells(state.active);
  state.flashMs = 150;
  state.board = lock(state.board, state.active);
  state.active = null;
  state.holdUsed = false;
  state.lockTimer = 0;
  state.lockResets = 0;
  state.dropAcc = 0;

  const rows = fullRows(state.board);
  if (rows.length) {
    state.clearingRows = rows;
    state.clearTimer = CLEAR_MS;
    state.status = 'clearing';
  } else {
    spawnNext(state);
  }
}

function finishClear(state: TetrisState) {
  const rows = state.clearingRows;
  const cleared = rows.length;
  state.board = collapseRows(state.board, rows);
  state.clearingRows = [];
  state.clearTimer = 0;

  const previousLevel = state.level;
  state.score += scoreFor(cleared, state.level);
  state.lines += cleared;
  state.level = 1 + Math.floor(state.lines / 10);
  if (state.level > previousLevel) state.levelPulse = 420;

  state.status = 'playing';
  spawnNext(state);
}

export function createGame(): TetrisState {
  const state: TetrisState = {
    board: emptyBoard(),
    active: null,
    queue: [],
    hold: null,
    holdUsed: false,
    score: 0,
    lines: 0,
    level: 1,
    status: 'playing',
    dropAcc: 0,
    softAcc: 0,
    lockTimer: 0,
    lockResets: 0,
    clearingRows: [],
    clearTimer: 0,
    flashCells: [],
    flashMs: 0,
    levelPulse: 0,
    moveDir: 0,
    dasTimer: 0,
    arrTimer: 0,
    buffered: [],
  };
  spawnNext(state);
  return state;
}

/**
 * Advances the simulation by `dt` ms (fixed step). Handles DAS/ARR, soft drop,
 * gravity, lock delay and the line-clear timer. Returns true when the picture changed.
 */
export function step(state: TetrisState, dt: number, input: StepInput): boolean {
  let changed = false;

  if (state.flashMs > 0) state.flashMs = Math.max(0, state.flashMs - dt);
  if (state.levelPulse > 0) state.levelPulse = Math.max(0, state.levelPulse - dt);

  if (state.status === 'clearing') {
    state.clearTimer -= dt;
    if (state.clearTimer <= 0) {
      finishClear(state);
      return true;
    }
    return true;
  }

  if (state.status !== 'playing' || !state.active) return false;

  /* ---- horizontal movement: DAS + ARR ---- */
  const dir = input.right && !input.left ? 1 : input.left && !input.right ? -1 : 0;
  if (dir !== state.moveDir) {
    state.moveDir = dir;
    state.dasTimer = 0;
    state.arrTimer = 0;
    if (dir !== 0 && tryMove(state, dir, 0)) {
      changed = true;
      bumpLock(state);
    }
  } else if (dir !== 0) {
    state.dasTimer += dt;
    if (state.dasTimer >= input.das) {
      state.arrTimer += dt;
      if (input.arr <= 0) {
        let guard = 0;
        while (guard++ < COLS && tryMove(state, dir, 0)) changed = true;
        state.arrTimer = 0;
      } else {
        while (state.arrTimer >= input.arr) {
          state.arrTimer -= input.arr;
          if (!tryMove(state, dir, 0)) break;
          changed = true;
        }
      }
    }
  }

  /* ---- gravity / soft drop ---- */
  // Soft drop has its OWN accumulator and rate: time banked at the slow gravity
  // rate is discarded while down is held, so pressing S/↓ always falls at the
  // same steady speed instead of occasionally spending old gravity time in a burst.
  if (input.down) {
    state.dropAcc = 0;
    const softRate = Math.min(gravityMs(state.level), SOFT_DROP_MS);
    state.softAcc += dt;
    let softGuard = 0;
    while (state.softAcc >= softRate && state.active && softGuard++ < 8) {
      state.softAcc -= softRate;
      if (!tryMove(state, 0, 1)) {
        state.softAcc = 0;
        break;
      }
      changed = true;
      state.score += 1;
    }
  } else {
    state.softAcc = 0;
    const gravity = gravityMs(state.level);
    state.dropAcc += dt;
    let guard = 0;
    while (state.dropAcc >= gravity && state.active && guard++ < 40) {
      state.dropAcc -= gravity;
      if (!tryMove(state, 0, 1)) {
        state.dropAcc = 0;
        break;
      }
      changed = true;
    }
  }

  /* ---- lock delay ---- */
  if (state.active) {
    if (grounded(state)) {
      state.lockTimer += dt;
      if (state.lockTimer >= LOCK_DELAY) {
        lockActive(state);
        changed = true;
      }
    } else {
      state.lockTimer = 0;
    }
  }

  return changed;
}

/* ============================ actions ============================ */

export function moveHorizontal(state: TetrisState, dx: number): boolean {
  if (state.status !== 'playing' || !state.active) return false;
  return tryMove(state, dx, 0);
}

export function rotateActive(state: TetrisState, dir: 1 | -1): boolean {
  if (state.status === 'clearing') {
    buffer(state, dir === 1 ? 'cw' : 'ccw');
    return false;
  }
  if (state.status !== 'playing' || !state.active) return false;
  const next = rotate(state.board, state.active, dir);
  if (next === state.active) return false;
  state.active = next;
  bumpLock(state);
  return true;
}

export function softDrop(state: TetrisState): boolean {
  if (state.status !== 'playing' || !state.active) return false;
  if (tryMove(state, 0, 1)) {
    state.score += 1;
    state.dropAcc = 0;
    return true;
  }
  return false;
}

export function hardDrop(state: TetrisState): boolean {
  if (state.status === 'clearing') {
    buffer(state, 'drop');
    return false;
  }
  if (state.status !== 'playing' || !state.active) return false;
  const targetY = ghostY(state.board, state.active);
  state.score += Math.max(0, targetY - state.active.y) * 2;
  state.active = { ...state.active, y: targetY };
  lockActive(state);
  return true;
}

export function holdPiece(state: TetrisState): boolean {
  if (state.status === 'clearing') {
    buffer(state, 'hold');
    return false;
  }
  if (state.status !== 'playing' || !state.active || state.holdUsed) return false;
  const current = state.active.type;
  if (state.hold === null) {
    state.hold = current;
    state.holdUsed = true;
    spawnNext(state);
    return true;
  }
  const incoming = state.hold;
  state.hold = current;
  const piece = spawn(incoming);
  state.holdUsed = true;
  state.dropAcc = 0;
  state.lockTimer = 0;
  state.lockResets = 0;
  state.moveDir = 0;
  state.dasTimer = 0;
  if (collides(state.board, piece)) {
    state.active = null;
    state.status = 'over';
  } else {
    state.active = piece;
  }
  return true;
}

export function togglePause(state: TetrisState): boolean {
  if (state.status === 'playing' || state.status === 'clearing') {
    state.status = 'paused';
    state.buffered = [];
    return true;
  }
  if (state.status === 'paused') {
    state.status = 'playing';
    return true;
  }
  return false;
}

export function canHold(state: TetrisState): boolean {
  return state.status === 'playing' && !!state.active && !state.holdUsed;
}
