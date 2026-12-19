/**
 * Per-game chips & lifetime stats (Phase 2).
 * There is no shared wallet anymore: every game keeps its own session chips and
 * its own lifetime profit record in localStorage.
 */

export interface GameStat {
  sessions: number;
  /** Net profit across all sessions of this game. */
  profit: number;
  /** Best single-session profit. */
  best: number;
  /** Sessions that ended in profit. */
  wins: number;
}

const KEY = 'cointable.gamestats.v1';

export const EMPTY_STAT: GameStat = { sessions: 0, profit: 0, best: 0, wins: 0 };

function sanitize(value: unknown): GameStat {
  const v = value as Partial<GameStat> | null;
  return {
    sessions: Number.isFinite(v?.sessions) ? Math.max(0, Math.floor(v!.sessions!)) : 0,
    profit: Number.isFinite(v?.profit) ? Math.round(v!.profit!) : 0,
    best: Number.isFinite(v?.best) ? Math.round(v!.best!) : 0,
    wins: Number.isFinite(v?.wins) ? Math.max(0, Math.floor(v!.wins!)) : 0,
  };
}

export function loadGameStats(): Record<string, GameStat> {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, GameStat> = {};
    for (const [gameId, stat] of Object.entries(parsed)) out[gameId] = sanitize(stat);
    return out;
  } catch {
    return {};
  }
}

function saveAll(stats: Record<string, GameStat>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(stats));
  } catch {
    /* storage unavailable: stats are best-effort */
  }
}

export function getGameStat(gameId: string): GameStat {
  return loadGameStats()[gameId] ?? { ...EMPTY_STAT };
}

/** Adds one finished session's profit to the game's lifetime totals. */
export function recordSession(gameId: string, profit: number): GameStat {
  const delta = Math.round(Number.isFinite(profit) ? profit : 0);
  const all = loadGameStats();
  const prev = all[gameId] ?? { ...EMPTY_STAT };
  const next: GameStat = {
    sessions: prev.sessions + 1,
    profit: prev.profit + delta,
    best: Math.max(prev.best, delta),
    wins: prev.wins + (delta > 0 ? 1 : 0),
  };
  all[gameId] = next;
  saveAll(all);
  return next;
}

export function formatCoins(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/** Signed chip formatting with a true minus sign ("+1,250", "−300", "0"). */
export function formatSigned(n: number): string {
  const value = Math.round(n);
  if (value > 0) return `+${formatCoins(value)}`;
  if (value < 0) return `−${formatCoins(Math.abs(value))}`;
  return '0';
}
