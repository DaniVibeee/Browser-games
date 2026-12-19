import type { PlayerResult } from '../../types';
import type { GameModule } from './types';

interface SeatLike {
  name?: string;
  chips?: number;
  addOn?: number;
  bot?: boolean;
  gone?: boolean;
}

/**
 * Builds the per-player results table for a finished (or cashed-out) session.
 * Every module keeps its seats in `state.seats` with at least `{ name, chips }`.
 * Profit = end − start − extra chips added mid-session (rebuys).
 */
export function computeResults<S>(
  module: Pick<GameModule<S, unknown>, 'cash' | 'addOn'>,
  state: S,
  startingChips: number,
): PlayerResult[] {
  const seats = (state as { seats?: SeatLike[] } | null)?.seats;
  if (!Array.isArray(seats)) return [];
  const start = Math.max(0, Math.floor(startingChips));
  return seats.map((seat, index) => {
    const end = Math.max(0, Math.floor(Number(module.cash(state, index)) || 0));
    const addOn = Math.max(0, Math.floor(Number(module.addOn?.(state, index) ?? seat.addOn ?? 0) || 0));
    return {
      seat: index,
      name: String(seat.name ?? ''),
      start,
      end,
      addOn,
      profit: end - start - addOn,
      bot: !!seat.bot,
      gone: !!seat.gone,
    };
  });
}
