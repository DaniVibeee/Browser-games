import type { GameModule, SeatSeed } from '../core/types';

/** The 52-cell ring, clockwise, as [col, row] on a 15×15 board. */
export const TRACK: Array<[number, number]> = [
  [0, 6],
  [1, 6],
  [2, 6],
  [3, 6],
  [4, 6],
  [5, 6],
  [6, 5],
  [6, 4],
  [6, 3],
  [6, 2],
  [6, 1],
  [6, 0],
  [7, 0],
  [8, 0],
  [8, 1],
  [8, 2],
  [8, 3],
  [8, 4],
  [8, 5],
  [9, 6],
  [10, 6],
  [11, 6],
  [12, 6],
  [13, 6],
  [14, 6],
  [14, 7],
  [14, 8],
  [13, 8],
  [12, 8],
  [11, 8],
  [10, 8],
  [9, 8],
  [8, 9],
  [8, 10],
  [8, 11],
  [8, 12],
  [8, 13],
  [8, 14],
  [7, 14],
  [6, 14],
  [6, 13],
  [6, 12],
  [6, 11],
  [6, 10],
  [6, 9],
  [5, 8],
  [4, 8],
  [3, 8],
  [2, 8],
  [1, 8],
  [0, 8],
  [0, 7],
];

export const START_INDEX = [0, 13, 26, 39];

export const HOME_PATH: Array<Array<[number, number]>> = [
  [
    [1, 7],
    [2, 7],
    [3, 7],
    [4, 7],
    [5, 7],
  ],
  [
    [7, 1],
    [7, 2],
    [7, 3],
    [7, 4],
    [7, 5],
  ],
  [
    [13, 7],
    [12, 7],
    [11, 7],
    [10, 7],
    [9, 7],
  ],
  [
    [7, 13],
    [7, 12],
    [7, 11],
    [7, 10],
    [7, 9],
  ],
];

export const YARD_ORIGIN: Array<[number, number]> = [
  [0, 0],
  [9, 0],
  [9, 9],
  [0, 9],
];

export const CENTER_SPOT: Array<[number, number]> = [
  [6.75, 7.5],
  [7.5, 6.75],
  [8.25, 7.5],
  [7.5, 8.25],
];

export const LUDO_COLORS = ['#e05252', '#46b06a', '#e0b13a', '#4d8fe0'];
export const TRACK_LEN = 52;
export const HOME_POS = 57;

/** Start cells and the four "star" cells cannot be captured on. */
export const SAFE_CELLS = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

export interface LudoPiece {
  id: string;
  seat: number;
  color: number;
  /** -1 yard, 0..51 ring steps, 52..56 home column, 57 home. */
  pos: number;
}

export interface LudoSeat {
  name: string;
  chips: number;
  bot: boolean;
  gone: boolean;
  color: number;
  pieces: LudoPiece[];
}

export interface LudoLog {
  key: string;
  vars?: Record<string, string | number>;
}

export interface LudoState {
  seats: LudoSeat[];
  turn: number;
  dice: number | null;
  phase: 'rolling' | 'moving' | 'over';
  winner: number | null;
  sixStreak: number;
  log: LudoLog | null;
  pot: number;
}

export type LudoAction = { t: 'roll' } | { t: 'move'; piece: string };

const clone = (s: LudoState): LudoState => structuredClone(s);

/**
 * Unbiased fair die (1-6) backed by the platform CSPRNG. Rejection sampling
 * drops the top `256 - 252 = 4` byte values so every face is equally likely
 * (no modulo bias).
 */
export function secureDie(): number {
  const bytes = new Uint8Array(1);
  const limit = 252; // largest multiple of 6 that fits in a byte
  let value = 0;
  do {
    globalThis.crypto.getRandomValues(bytes);
    value = bytes[0];
  } while (value >= limit);
  return (value % 6) + 1;
}

// Die source used by the reducer. Defaults to fair crypto; tests override it
// deterministically via __setDieRngForTest.
let dieRng: () => number = secureDie;

/** Test-only seam: override the die source; pass null to restore crypto. */
export function __setDieRngForTest(fn: (() => number) | null): void {
  dieRng = fn ?? secureDie;
}

/** Two players sit opposite each other; three use three corners. */
export function colorsForSeats(count: number): number[] {
  if (count <= 1) return [0];
  if (count === 2) return [0, 2];
  if (count === 3) return [0, 1, 2];
  return [0, 1, 2, 3];
}

export function absoluteCell(piece: LudoPiece): number | null {
  if (piece.pos < 0 || piece.pos > 51) return null;
  return (START_INDEX[piece.color] + piece.pos) % TRACK_LEN;
}

export function coordsFor(seat: LudoSeat, piece: LudoPiece): [number, number] {
  const color = seat.color;
  if (piece.pos < 0) {
    const [ox, oy] = YARD_ORIGIN[color];
    const slot = Number(piece.id.split('-')[1]) % 4;
    const offset: Array<[number, number]> = [
      [1.4, 1.4],
      [3.6, 1.4],
      [1.4, 3.6],
      [3.6, 3.6],
    ];
    return [ox + offset[slot][0], oy + offset[slot][1]];
  }
  if (piece.pos <= 51) {
    return TRACK[(START_INDEX[color] + piece.pos) % TRACK_LEN];
  }
  if (piece.pos >= HOME_POS) {
    return CENTER_SPOT[color];
  }
  return HOME_PATH[color][piece.pos - 52] ?? CENTER_SPOT[color];
}

export function legalMoves(state: LudoState, seatIndex: number): LudoPiece[] {
  const seat = state.seats[seatIndex];
  if (!seat || state.dice === null) return [];
  const dice = state.dice;
  return seat.pieces.filter((piece) => {
    if (piece.pos >= HOME_POS) return false;
    if (piece.pos === -1) return dice === 6;
    return piece.pos + dice <= HOME_POS;
  });
}

export function create(seeds: SeatSeed[], pot: number): LudoState {
  const colors = colorsForSeats(seeds.length);
  const seats: LudoSeat[] = seeds.map((seed, index) => ({
    name: seed.name,
    chips: seed.chips,
    bot: !!seed.bot,
    gone: !!seed.gone,
    color: colors[index] ?? 0,
    pieces: Array.from({ length: 4 }, (_, pieceIndex) => ({
      id: `p${index}-${pieceIndex}`,
      seat: index,
      color: colors[index] ?? 0,
      pos: -1,
    })),
  }));

  return {
    seats,
    turn: 0,
    dice: null,
    phase: 'rolling',
    winner: null,
    sixStreak: 0,
    log: null,
    pot: Math.max(0, Math.floor(pot) || 0),
  };
}

function nextActiveSeat(s: LudoState, from: number): number {
  for (let step = 1; step <= s.seats.length; step++) {
    const index = (from + step) % s.seats.length;
    if (!s.seats[index].gone) return index;
  }
  return from;
}

function advanceTurn(s: LudoState) {
  s.turn = nextActiveSeat(s, s.turn);
  s.dice = null;
  s.sixStreak = 0;
  s.phase = 'rolling';
}

function finish(s: LudoState, winner: number) {
  s.phase = 'over';
  s.winner = winner;
  // Seats keep their stacks (starting chips − stake); the winner takes the pot.
  s.seats[winner].chips += s.pot;
  s.log = { key: 'ludo.log.win', vars: { name: s.seats[winner].name } };
}

/** Sends every opponent standing on the same ring cell back to their yard. */
function capture(s: LudoState, mover: LudoPiece) {
  const cell = absoluteCell(mover);
  if (cell === null || SAFE_CELLS.has(cell)) return;
  for (const seat of s.seats) {
    if (seat === s.seats[mover.seat]) continue;
    for (const piece of seat.pieces) {
      if (absoluteCell(piece) === cell) {
        piece.pos = -1;
        s.log = { key: 'ludo.log.capture', vars: { name: s.seats[mover.seat].name } };
      }
    }
  }
}

export function apply(state: LudoState, seatIndex: number, action: LudoAction): LudoState {
  if (state.phase === 'over' || state.turn !== seatIndex) return state;
  const seat = state.seats[seatIndex];
  if (!seat || seat.gone) return state;

  if (action.t === 'roll') {
    if (state.phase !== 'rolling') return state;
    const s = clone(state);
    const dice = dieRng();
    s.dice = dice;
    s.sixStreak = dice === 6 ? s.sixStreak + 1 : 0;

    if (s.sixStreak >= 3) {
      s.log = { key: 'ludo.log.threeSixes', vars: { name: s.seats[seatIndex].name } };
      advanceTurn(s);
      return s;
    }

    s.phase = 'moving';
    s.log = { key: 'ludo.log.roll', vars: { name: s.seats[seatIndex].name, n: dice } };

    if (!legalMoves(s, seatIndex).length) {
      s.log = { key: 'ludo.log.noMoves', vars: { name: s.seats[seatIndex].name, n: dice } };
      advanceTurn(s);
    }
    return s;
  }

  // move
  if (state.phase !== 'moving') return state;
  const legal = legalMoves(state, seatIndex);
  if (!legal.some((piece) => piece.id === action.piece)) return state;

  const s = clone(state);
  const piece = s.seats[seatIndex].pieces.find((candidate) => candidate.id === action.piece);
  if (!piece) return state;
  const dice = s.dice as number;

  piece.pos = piece.pos === -1 ? 0 : piece.pos + dice;
  s.log = { key: 'ludo.log.move', vars: { name: s.seats[seatIndex].name } };

  if (piece.pos <= 51) capture(s, piece);

  if (piece.pos >= HOME_POS) {
    s.log = { key: 'ludo.log.home', vars: { name: s.seats[seatIndex].name } };
  }

  const allHome = s.seats[seatIndex].pieces.every((candidate) => candidate.pos >= HOME_POS);
  if (allHome) {
    finish(s, seatIndex);
    return s;
  }

  if (dice === 6) {
    s.dice = null;
    s.phase = 'rolling';
    s.log = { key: 'ludo.log.extra', vars: { name: s.seats[seatIndex].name } };
    return s;
  }

  advanceTurn(s);
  return s;
}

/** Bot: capture, then finish, then leave the yard, then the furthest piece. */
function botMove(state: LudoState): string | null {
  const seat = state.seats[state.turn];
  const legal = legalMoves(state, state.turn);
  if (!legal.length) return null;

  let best = legal[0];
  let bestScore = -Infinity;
  for (const piece of legal) {
    let score = piece.pos;
    const target = piece.pos === -1 ? 0 : piece.pos + (state.dice ?? 0);
    if (target >= HOME_POS) score += 200;
    else if (target >= 52) score += 80;
    if (piece.pos === -1) score += 50;
    if (target <= 51) {
      const cellIndex = (START_INDEX[seat.color] + target) % TRACK_LEN;
      if (!SAFE_CELLS.has(cellIndex)) {
        for (const other of state.seats) {
          if (other === seat || other.gone) continue;
          for (const opponent of other.pieces) {
            if (absoluteCell(opponent) === cellIndex) score += 150;
          }
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = piece;
    }
  }
  return best.id;
}

export const module: GameModule<LudoState, LudoAction> = {
  id: 'ludo',
  optimistic: true,
  create(seeds, opts) {
    return create(seeds, opts.pot);
  },
  apply,
  isOver(state) {
    return state.phase === 'over';
  },
  cash(state, seat) {
    if (state.phase !== 'over') return 0;
    return state.seats[seat]?.chips ?? 0;
  },
  actor(state) {
    return state.phase === 'over' ? null : state.turn;
  },
  summary(state) {
    if (state.winner === null) return null;
    return { key: 'results.winner', vars: { name: state.seats[state.winner]?.name ?? '' } };
  },
  next(state) {
    if (state.phase === 'over') return null;
    const seat = state.seats[state.turn];
    if (!seat?.bot) return null;
    if (state.phase === 'rolling') return { seat: state.turn, action: { t: 'roll' } };
    const piece = botMove(state);
    return piece ? { seat: state.turn, action: { t: 'move', piece } } : null;
  },
  removeSeat(state, seatIndex) {
    if (!state.seats[seatIndex] || state.phase === 'over') return state;
    const s = clone(state);
    s.seats[seatIndex].gone = true;
    const remaining = s.seats.filter((seat) => !seat.gone);
    if (remaining.length <= 1) {
      const winner = s.seats.findIndex((seat) => !seat.gone);
      if (winner >= 0) finish(s, winner);
      return s;
    }
    if (s.turn === seatIndex) advanceTurn(s);
    return s;
  },
};
