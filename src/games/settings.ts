import type {
  BlackjackSettings,
  GameId,
  GameSettings,
  OneSettings,
  PokerSettings,
  RouletteSettings,
  SixtysixSettings,
} from '../types';

/** Per-game host settings: defaults, validation and UI presets. */

export const STARTING_CHIP_PRESETS = [500, 1000, 5000, 10000];
export const STAKE_PRESETS = [50, 100, 250, 500, 1000];
export const MIN_STARTING_CHIPS = 10;

export const BLACKJACK_DEFAULTS: BlackjackSettings = {
  minBet: 10,
  maxBet: 500,
  decks: 6,
  dealerSoft17: 'stand',
  blackjackPayout: '3:2',
  insurance: true,
  surrender: true,
};

export const POKER_DEFAULTS: PokerSettings = {
  smallBlind: 10,
  bigBlind: 20,
  blindIncreaseEvery: 0,
  actionTimer: 0,
  rebuy: false,
  deckStyle: 'standard',
};

export const ROULETTE_DEFAULTS: RouletteSettings = {
  minBet: 1,
  maxStraight: 500,
  maxOutside: 1000,
  spinTimer: 0,
};

/** Classic One by default — every house rule is opt-in. */
export const ONE_DEFAULTS: OneSettings = {
  stacking: false,
  jumpIn: false,
  sevenZero: false,
  wildChallenge: false,
};

export const SIXSIX_DEFAULTS: SixtysixSettings = {
  matchTo11: true,
  declareQueenOnly: false,
};

const int = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

export function defaultSettings(gameId: GameId): GameSettings {
  switch (gameId) {
    case 'blackjack':
      return { ...BLACKJACK_DEFAULTS };
    case 'poker':
      return { ...POKER_DEFAULTS };
    case 'roulette':
      return { ...ROULETTE_DEFAULTS };
    case 'one':
      return { ...ONE_DEFAULTS };
    case 'sixtysix':
      return { ...SIXSIX_DEFAULTS };
    default:
      return {};
  }
}

export function sanitizeSettings(gameId: GameId, raw: unknown): GameSettings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  switch (gameId) {
    case 'blackjack': {
      const d = BLACKJACK_DEFAULTS;
      const minBet = int(input.minBet, 1, 100000, d.minBet);
      const maxBet = int(input.maxBet, minBet, 1000000, Math.max(minBet, d.maxBet));
      const decks = [1, 2, 4, 6, 8].includes(Number(input.decks)) ? Number(input.decks) : d.decks;
      return {
        minBet,
        maxBet,
        decks,
        dealerSoft17: input.dealerSoft17 === 'hit' ? 'hit' : 'stand',
        blackjackPayout: input.blackjackPayout === '6:5' ? '6:5' : '3:2',
        insurance: input.insurance !== false,
        surrender: input.surrender !== false,
      } satisfies BlackjackSettings;
    }
    case 'poker': {
      const d = POKER_DEFAULTS;
      const smallBlind = int(input.smallBlind, 1, 100000, d.smallBlind);
      const bigBlind = int(input.bigBlind, smallBlind, 200000, Math.max(smallBlind, d.bigBlind));
      return {
        smallBlind,
        bigBlind,
        blindIncreaseEvery: int(input.blindIncreaseEvery, 0, 100, d.blindIncreaseEvery),
        actionTimer: int(input.actionTimer, 0, 300, d.actionTimer),
        rebuy: input.rebuy === true,
        deckStyle: input.deckStyle === 'four' ? 'four' : 'standard',
      } satisfies PokerSettings;
    }
    case 'roulette': {
      const d = ROULETTE_DEFAULTS;
      const minBet = int(input.minBet, 1, 100000, d.minBet);
      return {
        minBet,
        maxStraight: int(input.maxStraight, minBet, 1000000, Math.max(minBet, d.maxStraight)),
        maxOutside: int(input.maxOutside, minBet, 1000000, Math.max(minBet, d.maxOutside)),
        spinTimer: int(input.spinTimer, 0, 300, d.spinTimer),
      } satisfies RouletteSettings;
    }
    case 'one':
      return {
        stacking: input.stacking === true,
        jumpIn: input.jumpIn === true,
        sevenZero: input.sevenZero === true,
        wildChallenge: input.wildChallenge === true,
      } satisfies OneSettings;
    case 'sixtysix':
      return {
        matchTo11: input.matchTo11 !== false,
        declareQueenOnly: input.declareQueenOnly === true,
      } satisfies SixtysixSettings;
    default:
      return {};
  }
}

/** Seconds before the server/host auto-acts for the local player (0 = off). */
export function timerSecondsFor(gameId: GameId, settings: GameSettings): number {
  if (gameId === 'poker') return (settings as PokerSettings).actionTimer ?? 0;
  if (gameId === 'roulette') return (settings as RouletteSettings).spinTimer ?? 0;
  return 0;
}

/** Short human-readable lines describing the host settings (lobby / summaries). */
export function describeSettings(
  gameId: GameId,
  settings: GameSettings,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string[] {
  const out: string[] = [];
  const onOff = (value: boolean) => (value ? t('sol.on') : t('sol.off'));
  if (gameId === 'blackjack') {
    const s = settings as BlackjackSettings;
    out.push(t('room.sum.bjLimits', { min: s.minBet, max: s.maxBet }));
    out.push(t('room.sum.bjDecks', { n: s.decks }));
    out.push(t(s.dealerSoft17 === 'hit' ? 'room.sum.bjSoftHit' : 'room.sum.bjSoftStand'));
    out.push(t('room.sum.bjPayout', { p: s.blackjackPayout }));
    out.push(`${t('setup.bjInsurance')}: ${onOff(s.insurance)}`);
    out.push(`${t('setup.bjSurrender')}: ${onOff(s.surrender)}`);
  } else if (gameId === 'poker') {
    const s = settings as PokerSettings;
    out.push(t('room.sum.pkBlinds', { sb: s.smallBlind, bb: s.bigBlind }));
    if (s.blindIncreaseEvery > 0) out.push(t('room.sum.pkIncrease', { n: s.blindIncreaseEvery }));
    if (s.actionTimer > 0) out.push(t('room.sum.pkTimer', { n: s.actionTimer }));
    out.push(`${t('setup.pkRebuy')}: ${onOff(s.rebuy)}`);
    if (s.deckStyle === 'four') out.push(t('pk.deckFourColor'));
  } else if (gameId === 'one') {
    const s = settings as OneSettings;
    if (s.stacking) out.push(t('setup.oneStacking'));
    if (s.jumpIn) out.push(t('setup.oneJumpIn'));
    if (s.sevenZero) out.push(t('setup.oneSevenZero'));
    if (s.wildChallenge) out.push(t('setup.oneWildChallenge'));
  } else if (gameId === 'sixtysix') {
    const s = settings as SixtysixSettings;
    out.push(`${t('s66.matchLabel')}: ${s.matchTo11 ? t('s66.match11') : t('s66.singleHand')}`);
    out.push(`${t('s66.declareLabel')}: ${s.declareQueenOnly ? t('s66.queenOnly') : t('s66.allowKing')}`);
  } else if (gameId === 'roulette') {
    const s = settings as RouletteSettings;
    out.push(
      t('room.sum.rtLimits', {
        min: s.minBet,
        straight: s.maxStraight,
        outside: s.maxOutside,
      }),
    );
    if (s.spinTimer > 0) out.push(t('room.sum.rtTimer', { n: s.spinTimer }));
  }
  return out;
}
