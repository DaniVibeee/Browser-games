import type { GameId, GameSettings } from '../../types';

/**
 * A seat at a table. `bot` seats are driven by the module's `next()` function
 * in solo play; `gone` seats disconnected/left and must be skipped.
 */
export interface SeatSeed {
  name: string;
  chips: number;
  bot?: boolean;
  gone?: boolean;
}

export interface CreateOptions {
  /** Pot games: the total stakes of all players (already deducted from chips). */
  pot: number;
  /** Per-game host settings, validated by src/games/settings.ts. */
  settings?: GameSettings;
}

export interface GameModule<S, A> {
  id: GameId;
  /** Builds the initial state. */
  create(seeds: SeatSeed[], opts: CreateOptions): S;
  /** Pure transition: never mutate `state`. Invalid actions must return `state`. */
  apply(state: S, seat: number, action: A): S;
  /** Automated action (bot move, forced action) or null when a human must act. */
  next?(state: S): { seat: number; action: A } | null;
  /** Optional per-action delay override (ms) for a bot move returned by `next()`. */
  nextDelay?(state: S, pending: { seat: number; action: A }): number | undefined;
  /** Seat that is expected to act, used to drive the UI. */
  actor?(state: S): number | null;
  isOver(state: S): boolean;
  /** Chips this seat ends the session with. */
  cash(state: S, seat: number): number;
  /** Extra chips this seat added mid-session (rebuys) — subtracted from profit. */
  addOn?(state: S, seat: number): number;
  /** Action to take when the acting player's timer runs out (null = no timer). */
  timeoutAction?(state: S): { seat: number; action: A } | null;
  /** Optional i18n description of the final result. */
  summary?(state: S, seat: number): { key: string; vars?: Record<string, string | number> } | null;
  /** A seat left mid-game. Must keep the game playable. */
  removeSeat?(state: S, seat: number): S;
  /** Whether a player may end the session early and take their chips. */
  canCashOut?: boolean;
  /**
   * Deterministic for a given state (no hidden randomness). When true, room
   * clients render their own action immediately and let the host's state confirm it.
   */
  optimistic?: boolean;
}

export interface GameViewProps<S, A> {
  state: S;
  /** Local player's seat index. */
  me: number;
  act: (action: A) => void;
  names: string[];
  /** True when the local seat may act right now. */
  myTurn: boolean;
  /** End the session early, returning the current chips. Betting games only. */
  cashOut?: () => void;
  /** Extra label for the cash-out button. */
  cashOutLabel?: string;
  /** True in solo play (seat 0 is the only human at the table). */
  solo?: boolean;
}
