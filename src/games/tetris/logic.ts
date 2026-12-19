/** Tetris rules as pure functions: no React, no timers, no mutation. */

export const COLS = 10;
export const ROWS = 20;

export type Board = number[][];

export interface Piece {
  type: number;
  rot: number;
  x: number;
  y: number;
}

export const COLORS = [
  'transparent',
  '#4fd6e0', // I
  '#6c96ff', // J
  '#ffa24d', // L
  '#ffd24d', // O
  '#4ade80', // S
  '#c084fc', // T
  '#ff6b81', // Z
];

type Matrix = number[][];

/** 7 pieces, each with 4 rotation states (SRS orientations). */
const SHAPES: Matrix[][] = [
  // I
  [
    [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
    [
      [0, 0, 1, 0],
      [0, 0, 1, 0],
      [0, 0, 1, 0],
      [0, 0, 1, 0],
    ],
    [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
    ],
    [
      [0, 1, 0, 0],
      [0, 1, 0, 0],
      [0, 1, 0, 0],
      [0, 1, 0, 0],
    ],
  ],
  // J
  [
    [
      [1, 0, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
    [
      [0, 1, 1],
      [0, 1, 0],
      [0, 1, 0],
    ],
    [
      [0, 0, 0],
      [1, 1, 1],
      [0, 0, 1],
    ],
    [
      [0, 1, 0],
      [0, 1, 0],
      [1, 1, 0],
    ],
  ],
  // L
  [
    [
      [0, 0, 1],
      [1, 1, 1],
      [0, 0, 0],
    ],
    [
      [0, 1, 0],
      [0, 1, 0],
      [0, 1, 1],
    ],
    [
      [0, 0, 0],
      [1, 1, 1],
      [1, 0, 0],
    ],
    [
      [1, 1, 0],
      [0, 1, 0],
      [0, 1, 0],
    ],
  ],
  // O
  [
    [
      [1, 1],
      [1, 1],
    ],
    [
      [1, 1],
      [1, 1],
    ],
    [
      [1, 1],
      [1, 1],
    ],
    [
      [1, 1],
      [1, 1],
    ],
  ],
  // S
  [
    [
      [0, 1, 1],
      [1, 1, 0],
      [0, 0, 0],
    ],
    [
      [0, 1, 0],
      [0, 1, 1],
      [0, 0, 1],
    ],
    [
      [0, 0, 0],
      [0, 1, 1],
      [1, 1, 0],
    ],
    [
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
  ],
  // T
  [
    [
      [0, 1, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
    [
      [0, 1, 0],
      [0, 1, 1],
      [0, 1, 0],
    ],
    [
      [0, 0, 0],
      [1, 1, 1],
      [0, 1, 0],
    ],
    [
      [0, 1, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
  ],
  // Z
  [
    [
      [1, 1, 0],
      [0, 1, 1],
      [0, 0, 0],
    ],
    [
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
    [
      [0, 0, 0],
      [1, 1, 0],
      [0, 1, 1],
    ],
    [
      [0, 1, 0],
      [1, 1, 0],
      [1, 0, 0],
    ],
  ],
];

export function matrix(type: number, rot: number): Matrix {
  return SHAPES[type][((rot % 4) + 4) % 4];
}

export function emptyBoard(): Board {
  return Array.from({ length: ROWS }, () => Array<number>(COLS).fill(0));
}

export function spawn(type: number): Piece {
  const m = matrix(type, 0);
  return { type, rot: 0, x: Math.floor((COLS - m[0].length) / 2), y: 0 };
}

/** True when the piece overlaps a wall, the floor or a locked cell. */
export function collides(board: Board, piece: Piece): boolean {
  const m = matrix(piece.type, piece.rot);
  for (let y = 0; y < m.length; y++) {
    for (let x = 0; x < m[y].length; x++) {
      if (!m[y][x]) continue;
      const bx = piece.x + x;
      const by = piece.y + y;
      if (bx < 0 || bx >= COLS || by >= ROWS) return true;
      if (by >= 0 && board[by][bx]) return true;
    }
  }
  return false;
}

export function move(board: Board, piece: Piece, dx: number, dy: number): Piece | null {
  const next = { ...piece, x: piece.x + dx, y: piece.y + dy };
  return collides(board, next) ? null : next;
}

/* ------------------------- SRS wall kicks ------------------------- */

/** Kick tables in SRS coordinates (+y is up). */
type KickTable = Record<string, Array<[number, number]>>;

const JLSTZ_KICKS: KickTable = {
  '0>1': [
    [0, 0],
    [-1, 0],
    [-1, 1],
    [0, -2],
    [-1, -2],
  ],
  '1>2': [
    [0, 0],
    [1, 0],
    [1, -1],
    [0, 2],
    [1, 2],
  ],
  '2>3': [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, -2],
    [1, -2],
  ],
  '3>0': [
    [0, 0],
    [-1, 0],
    [-1, -1],
    [0, 2],
    [-1, 2],
  ],
  '0>3': [
    [0, 0],
    [1, 0],
    [1, -1],
    [0, 2],
    [1, 2],
  ],
  '3>2': [
    [0, 0],
    [-1, 0],
    [-1, 1],
    [0, -2],
    [-1, -2],
  ],
  '2>1': [
    [0, 0],
    [-1, 0],
    [-1, -1],
    [0, 2],
    [-1, 2],
  ],
  '1>0': [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, -2],
    [1, -2],
  ],
};

const I_KICKS: KickTable = {
  '0>1': [
    [0, 0],
    [-2, 0],
    [1, 0],
    [-2, -1],
    [1, 2],
  ],
  '1>2': [
    [0, 0],
    [-1, 0],
    [2, 0],
    [-1, 2],
    [2, -1],
  ],
  '2>3': [
    [0, 0],
    [2, 0],
    [-1, 0],
    [2, 1],
    [-1, -2],
  ],
  '3>0': [
    [0, 0],
    [1, 0],
    [-2, 0],
    [1, -2],
    [-2, 1],
  ],
  '0>3': [
    [0, 0],
    [1, 0],
    [-2, 0],
    [1, -2],
    [-2, 1],
  ],
  '3>2': [
    [0, 0],
    [-2, 0],
    [1, 0],
    [-2, -1],
    [1, 2],
  ],
  '2>1': [
    [0, 0],
    [-1, 0],
    [2, 0],
    [-1, 2],
    [2, -1],
  ],
  '1>0': [
    [0, 0],
    [2, 0],
    [-1, 0],
    [2, 1],
    [-1, -2],
  ],
};

/** Rotates clockwise (dir=1) or counter-clockwise (dir=-1) with SRS wall kicks. */
export function rotate(board: Board, piece: Piece, dir: 1 | -1 = 1): Piece {
  if (piece.type === 3) return piece; // O never needs to rotate
  const from = piece.rot;
  const to = (((from + dir) % 4) + 4) % 4;
  const table = piece.type === 0 ? I_KICKS : JLSTZ_KICKS;
  const kicks = table[`${from}>${to}`] ?? [[0, 0]];

  for (const [kx, ky] of kicks) {
    // SRS counts +y upward; the board's y grows downward.
    const next: Piece = { ...piece, rot: to, x: piece.x + kx, y: piece.y - ky };
    if (!collides(board, next)) return next;
  }
  return piece;
}

export function lock(board: Board, piece: Piece): Board {
  const next = board.map((row) => row.slice());
  const m = matrix(piece.type, piece.rot);
  for (let y = 0; y < m.length; y++) {
    for (let x = 0; x < m[y].length; x++) {
      if (!m[y][x]) continue;
      const bx = piece.x + x;
      const by = piece.y + y;
      if (by >= 0 && by < ROWS && bx >= 0 && bx < COLS) next[by][bx] = piece.type + 1;
    }
  }
  return next;
}

/** Removes full rows, returning the new board and how many were cleared. */
export function clearLines(board: Board): { board: Board; cleared: number } {
  const kept = board.filter((row) => row.some((cell) => !cell));
  const cleared = ROWS - kept.length;
  if (!cleared) return { board, cleared: 0 };
  const fresh = Array.from({ length: cleared }, () => Array<number>(COLS).fill(0));
  return { board: [...fresh, ...kept], cleared };
}

/** Rows that are currently full. */
export function fullRows(board: Board): number[] {
  const rows: number[] = [];
  for (let y = 0; y < board.length; y++) {
    if (board[y].every((cell) => cell !== 0)) rows.push(y);
  }
  return rows;
}

/** Collapses the board after `rows` were cleared (used after the flash). */
export function collapseRows(board: Board, rows: number[]): Board {
  if (!rows.length) return board;
  const drop = new Set(rows);
  const kept = board.filter((_, y) => !drop.has(y));
  const fresh = Array.from({ length: ROWS - kept.length }, () => Array<number>(COLS).fill(0));
  return [...fresh, ...kept];
}

export function scoreFor(cleared: number, level: number): number {
  const base = [0, 100, 300, 500, 800][cleared] ?? 800;
  return base * level;
}

export function gravityMs(level: number): number {
  return Math.max(70, 800 - (level - 1) * 70);
}

export function ghostY(board: Board, piece: Piece): number {
  let y = piece.y;
  while (!collides(board, { ...piece, y: y + 1 })) y++;
  return y;
}

/** Standard 7-bag randomizer. */
export function newBag(): number[] {
  const bag = [0, 1, 2, 3, 4, 5, 6];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

/** Absolute cells of a piece (for renderers and effects). */
export function pieceCells(piece: Piece): Array<[number, number]> {
  const cells: Array<[number, number]> = [];
  const m = matrix(piece.type, piece.rot);
  for (let y = 0; y < m.length; y++) {
    for (let x = 0; x < m[y].length; x++) {
      if (m[y][x]) cells.push([piece.x + x, piece.y + y]);
    }
  }
  return cells;
}
