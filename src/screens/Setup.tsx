import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import type {
  BlackjackSettings,
  GameSettings,
  Mode,
  OneSettings,
  PokerSettings,
  RouletteSettings,
  SessionConfig,
  SixtysixSettings,
} from '../types';
import type { GameEntry } from '../games/registry';
import { readName, saveName } from '../identity';
import { normalizeCode } from '../net/codes';
import {
  defaultSettings,
  MIN_STARTING_CHIPS,
  sanitizeSettings,
  STAKE_PRESETS,
  STARTING_CHIP_PRESETS,
} from '../games/settings';
import { formatCoins, formatSigned, getGameStat } from '../chips/stats';

const BLACKJACK_MIN_PRESETS = [10, 25, 50, 100];
const BLACKJACK_MAX_PRESETS = [100, 250, 500, 1000];
const BLACKJACK_DECKS = [1, 2, 4, 6, 8];
const POKER_BLINDS: [number, number][] = [
  [5, 10],
  [10, 20],
  [25, 50],
  [50, 100],
];
const INCREASE_PRESETS = [0, 5, 10, 20];
const TIMER_PRESETS = [0, 15, 30, 60];
const ROULETTE_MIN_PRESETS = [1, 5, 10, 25];
const ROULETTE_STRAIGHT_PRESETS = [100, 250, 500, 1000];
const ROULETTE_OUTSIDE_PRESETS = [250, 500, 1000, 2500];
const SPIN_TIMER_PRESETS = [0, 10, 20, 30];

function NumField({
  value,
  min,
  max,
  onChange,
  label,
  placeholder,
}: {
  value: number | '';
  min: number;
  max: number;
  onChange: (value: number) => void;
  label: string;
  placeholder?: string;
}) {
  const [text, setText] = useState(value === '' ? '' : String(value));
  useEffect(() => {
    setText(value === '' ? '' : String(value));
  }, [value]);
  return (
    <input
      className="input"
      style={{ width: 110 }}
      type="number"
      inputMode="numeric"
      aria-label={label}
      placeholder={placeholder}
      min={min}
      max={max}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        const n = Math.floor(Number(event.target.value));
        if (event.target.value.trim() !== '' && Number.isFinite(n) && n >= min) onChange(Math.min(max, n));
      }}
      onBlur={() => {
        const n = Math.floor(Number(text));
        if (text.trim() === '' || !Number.isFinite(n) || n < min) setText(value === '' ? '' : String(value));
        else onChange(Math.min(max, n));
      }}
    />
  );
}

interface Props {
  entry: GameEntry;
  onStart: (config: SessionConfig) => void;
  onBack: () => void;
}

export function Setup({ entry, onStart, onBack }: Props) {
  const { t } = useI18n();
  const { meta } = entry;
  const money = meta.money !== 'none';

  const [mode, setMode] = useState<Mode>('solo');
  const [seats, setSeats] = useState(entry.defaultSeats);
  const [startingChips, setStartingChips] = useState(1000);
  const [stake, setStake] = useState(100);
  const [settings, setSettings] = useState<GameSettings>(() => defaultSettings(meta.id));
  const [name, setName] = useState(readName());
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  const stat = getGameStat(meta.id);
  const maxBots = Math.max(0, meta.maxPlayers - 1);
  const hostConfig = mode !== 'join';
  const effectiveStake = Math.max(1, Math.min(startingChips, Math.floor(stake)));
  const showSettings = hostConfig && (meta.id === 'blackjack' || meta.id === 'poker' || meta.id === 'roulette');
  const showOneSettings = hostConfig && meta.id === 'one';
  const show66Settings = hostConfig && meta.id === 'sixtysix';

  const chooseMode = (next: Mode) => {
    setMode(next);
    setError('');
    // A room always needs at least one free seat for a guest.
    if (next === 'host') setSeats((current) => Math.max(2, Math.min(meta.maxPlayers, current)));
    else if (next === 'solo') setSeats((current) => (meta.bots ? Math.min(meta.maxPlayers, Math.max(1, current)) : 1));
  };

  const patch = (
    partial: Partial<BlackjackSettings & PokerSettings & RouletteSettings & OneSettings & SixtysixSettings>,
  ) => {
    setSettings((current) => sanitizeSettings(meta.id, { ...current, ...partial }));
  };

  const chooseChips = (value: number) => {
    const next = Math.max(MIN_STARTING_CHIPS, Math.floor(value));
    setStartingChips(next);
    setStake((current) => Math.min(Math.max(1, current), next));
  };

  const start = () => {
    setError('');
    const displayName = name.trim().slice(0, 16) || t('common.player');

    if (mode === 'join' && normalizeCode(code).length !== 5) {
      setError(t('common.enterCode'));
      return;
    }

    saveName(displayName);
    const chips = Math.max(MIN_STARTING_CHIPS, Math.floor(startingChips));

    onStart({
      gameId: meta.id,
      mode,
      startingChips: mode === 'join' || !money ? 0 : chips,
      stake: mode === 'join' || meta.money !== 'pot' ? 0 : effectiveStake,
      settings: mode === 'join' || !money ? undefined : sanitizeSettings(meta.id, settings),
      seats: mode === 'join' ? 0 : mode === 'solo' && !meta.bots ? 1 : seats,
      code: mode === 'join' ? normalizeCode(code) : undefined,
      name: displayName,
    });
  };

  const bj = settings as BlackjackSettings;
  const pk = settings as PokerSettings;
  const rt = settings as RouletteSettings;
  const one = settings as OneSettings;
  const s66 = settings as SixtysixSettings;

  return (
    <main className="main narrow">
      <button className="btn ghost sm" onClick={onBack}>
        ← {t('common.back')}
      </button>

      <div className="home-head" style={{ marginTop: 10 }}>
        <h1>{t(meta.titleKey)}</h1>
        <p>{t(meta.descKey)}</p>
      </div>

      <div className="panel">
        {meta.multiplayer ? (
          <div className="field">
            <span className="field-label">{t('setup.mode')}</span>
            <div className="seg">
              <button
                className={`seg-btn ${mode === 'solo' ? 'active' : ''}`}
                onClick={() => chooseMode('solo')}
              >
                {t('setup.modeSolo')}
              </button>
              <button
                className={`seg-btn ${mode === 'host' ? 'active' : ''}`}
                onClick={() => chooseMode('host')}
              >
                {t('setup.modeHost')}
              </button>
              <button
                className={`seg-btn ${mode === 'join' ? 'active' : ''}`}
                onClick={() => chooseMode('join')}
              >
                {t('setup.modeJoin')}
              </button>
            </div>
          </div>
        ) : null}

        {mode === 'join' ? (
          <div className="field">
            <label className="field-label" htmlFor="room-code">
              {t('common.roomCode')}
            </label>
            <input
              id="room-code"
              className="input code"
              value={code}
              onChange={(event) => setCode(normalizeCode(event.target.value))}
              placeholder={t('setup.codePlaceholder')}
              autoCapitalize="characters"
              autoComplete="off"
              inputMode="text"
              maxLength={5}
            />
            <p className="hint">{t('setup.codeHint')}</p>
          </div>
        ) : null}

        {money && hostConfig ? (
          <div className="field">
            <span className="field-label">
              {mode === 'host' ? t('setup.startingChipsHost') : t('setup.startingChips')}
            </span>
            <div className="pills">
              {STARTING_CHIP_PRESETS.map((preset) => (
                <button
                  key={preset}
                  className={`pill ${startingChips === preset ? 'active' : ''}`}
                  onClick={() => chooseChips(preset)}
                >
                  {formatCoins(preset)}
                </button>
              ))}
              <NumField
                value={STARTING_CHIP_PRESETS.includes(startingChips) ? '' : startingChips}
                min={MIN_STARTING_CHIPS}
                max={10000000}
                onChange={chooseChips}
                label={t('common.custom')}
                placeholder={t('common.custom')}
              />
            </div>
            <p className="hint">
              {meta.money === 'pot' ? t('setup.startingChipsHintPot') : t('setup.startingChipsHint')}
            </p>

            {meta.money === 'pot' ? (
              <>
                <span className="field-label" style={{ marginTop: 12 }}>
                  {t('setup.stake')}
                </span>
                <div className="pills">
                  {STAKE_PRESETS.filter((preset) => preset <= startingChips).map((preset) => (
                    <button
                      key={preset}
                      className={`pill ${effectiveStake === preset ? 'active' : ''}`}
                      onClick={() => setStake(preset)}
                    >
                      {formatCoins(preset)}
                    </button>
                  ))}
                  <NumField
                    value={STAKE_PRESETS.includes(effectiveStake) ? '' : effectiveStake}
                    min={1}
                    max={startingChips}
                    onChange={(value) => setStake(Math.min(startingChips, value))}
                    label={t('common.custom')}
                    placeholder={t('common.custom')}
                  />
                </div>
                <p className="hint">{t('setup.stakeHint', { n: formatCoins(effectiveStake) })}</p>
                <p className="hint">
                  {t('setup.potNote', {
                    pot: formatCoins(effectiveStake * 2),
                    stack: formatCoins(Math.max(0, startingChips - effectiveStake)),
                  })}
                </p>
              </>
            ) : null}
          </div>
        ) : null}

        {money && mode === 'join' ? (
          <p className="hint" style={{ marginBottom: 10 }}>
            {t('setup.joinHint')}
          </p>
        ) : null}

        {!money ? (
          <p className="hint" style={{ marginBottom: 10 }}>
            {t('setup.budgetHintNone')}
          </p>
        ) : null}

        {showSettings && meta.id === 'blackjack' ? (
          <div className="field setup-group">
            <span className="field-label">{t('setup.tableRules')}</span>

            <span className="field-sub">{t('setup.bjMinBet')}</span>
            <div className="pills">
              {BLACKJACK_MIN_PRESETS.map((preset) => (
                <button
                  key={preset}
                  className={`pill ${bj.minBet === preset ? 'active' : ''}`}
                  onClick={() => patch({ minBet: preset, maxBet: Math.max(bj.maxBet, preset) })}
                >
                  {preset}
                </button>
              ))}
              <NumField
                value={bj.minBet}
                min={1}
                max={bj.maxBet}
                onChange={(value) => patch({ minBet: value, maxBet: Math.max(bj.maxBet, value) })}
                label={t('setup.bjMinBet')}
              />
            </div>

            <span className="field-sub">{t('setup.bjMaxBet')}</span>
            <div className="pills">
              {BLACKJACK_MAX_PRESETS.filter((preset) => preset >= bj.minBet).map((preset) => (
                <button
                  key={preset}
                  className={`pill ${bj.maxBet === preset ? 'active' : ''}`}
                  onClick={() => patch({ maxBet: preset })}
                >
                  {formatCoins(preset)}
                </button>
              ))}
              <NumField
                value={bj.maxBet}
                min={bj.minBet}
                max={1000000}
                onChange={(value) => patch({ maxBet: value })}
                label={t('setup.bjMaxBet')}
              />
            </div>

            <span className="field-sub">{t('setup.bjDecks')}</span>
            <div className="pills">
              {BLACKJACK_DECKS.map((count) => (
                <button
                  key={count}
                  className={`pill ${bj.decks === count ? 'active' : ''}`}
                  onClick={() => patch({ decks: count })}
                >
                  {count}
                </button>
              ))}
            </div>

            <span className="field-sub">{t('setup.bjSoft17')}</span>
            <div className="seg" role="group" aria-label={t('setup.bjSoft17')}>
              <button
                className={`seg-btn ${bj.dealerSoft17 === 'stand' ? 'active' : ''}`}
                onClick={() => patch({ dealerSoft17: 'stand' })}
              >
                {t('setup.bjSoft17Stand')}
              </button>
              <button
                className={`seg-btn ${bj.dealerSoft17 === 'hit' ? 'active' : ''}`}
                onClick={() => patch({ dealerSoft17: 'hit' })}
              >
                {t('setup.bjSoft17Hit')}
              </button>
            </div>

            <span className="field-sub">{t('setup.bjPayout')}</span>
            <div className="seg" role="group" aria-label={t('setup.bjPayout')}>
              <button
                className={`seg-btn ${bj.blackjackPayout === '3:2' ? 'active' : ''}`}
                onClick={() => patch({ blackjackPayout: '3:2' })}
              >
                3:2
              </button>
              <button
                className={`seg-btn ${bj.blackjackPayout === '6:5' ? 'active' : ''}`}
                onClick={() => patch({ blackjackPayout: '6:5' })}
              >
                6:5
              </button>
            </div>

            <div className="pills" style={{ marginTop: 12 }}>
              <button
                className={`pill ${bj.insurance ? 'active' : ''}`}
                aria-pressed={bj.insurance}
                onClick={() => patch({ insurance: !bj.insurance })}
              >
                {t('setup.bjInsurance')}: {bj.insurance ? t('sol.on') : t('sol.off')}
              </button>
              <button
                className={`pill ${bj.surrender ? 'active' : ''}`}
                aria-pressed={bj.surrender}
                onClick={() => patch({ surrender: !bj.surrender })}
              >
                {t('setup.bjSurrender')}: {bj.surrender ? t('sol.on') : t('sol.off')}
              </button>
            </div>
          </div>
        ) : null}

        {showSettings && meta.id === 'poker' ? (
          <div className="field setup-group">
            <span className="field-label">{t('setup.tableRules')}</span>

            <span className="field-sub">{t('setup.pkBlinds')}</span>
            <div className="pills">
              {POKER_BLINDS.map(([sb, bb]) => (
                <button
                  key={`${sb}-${bb}`}
                  className={`pill ${pk.smallBlind === sb && pk.bigBlind === bb ? 'active' : ''}`}
                  onClick={() => patch({ smallBlind: sb, bigBlind: bb })}
                >
                  {sb}/{bb}
                </button>
              ))}
            </div>

            <span className="field-sub">{t('setup.pkBlindIncrease')}</span>
            <div className="pills">
              {INCREASE_PRESETS.map((every) => (
                <button
                  key={every}
                  className={`pill ${pk.blindIncreaseEvery === every ? 'active' : ''}`}
                  onClick={() => patch({ blindIncreaseEvery: every })}
                >
                  {every === 0 ? t('sol.off') : t('setup.pkHands', { n: every })}
                </button>
              ))}
            </div>

            <span className="field-sub">{t('setup.pkActionTimer')}</span>
            <div className="pills">
              {TIMER_PRESETS.map((seconds) => (
                <button
                  key={seconds}
                  className={`pill ${pk.actionTimer === seconds ? 'active' : ''}`}
                  onClick={() => patch({ actionTimer: seconds })}
                >
                  {seconds === 0 ? t('sol.off') : `${seconds} ${t('setup.seconds')}`}
                </button>
              ))}
            </div>

            <div className="pills" style={{ marginTop: 12 }}>
              <button
                className={`pill ${pk.rebuy ? 'active' : ''}`}
                aria-pressed={pk.rebuy}
                onClick={() => patch({ rebuy: !pk.rebuy })}
              >
                {t('setup.pkRebuy')}: {pk.rebuy ? t('sol.on') : t('sol.off')}
              </button>
            </div>
            <p className="hint">{t('setup.pkRebuyHint')}</p>

            <span className="field-sub">{t('setup.pkDeck')}</span>
            <div className="seg" role="group" aria-label={t('setup.pkDeck')}>
              <button
                className={`seg-btn ${pk.deckStyle === 'standard' ? 'active' : ''}`}
                aria-pressed={pk.deckStyle === 'standard'}
                onClick={() => patch({ deckStyle: 'standard' })}
              >
                {t('setup.pkDeckStandard')}
              </button>
              <button
                className={`seg-btn ${pk.deckStyle === 'four' ? 'active' : ''}`}
                aria-pressed={pk.deckStyle === 'four'}
                onClick={() => patch({ deckStyle: 'four' })}
              >
                {t('setup.pkDeckFour')}
              </button>
            </div>
          </div>
        ) : null}

        {showOneSettings ? (
          <div className="field setup-group">
            <span className="field-label">{t('setup.oneRules')}</span>
            <p className="hint" style={{ marginTop: 0 }}>{t('setup.oneRulesHint')}</p>
            {(
              [
                ['stacking', 'setup.oneStacking', 'setup.oneStackingDesc'],
                ['jumpIn', 'setup.oneJumpIn', 'setup.oneJumpInDesc'],
                ['sevenZero', 'setup.oneSevenZero', 'setup.oneSevenZeroDesc'],
                ['wildChallenge', 'setup.oneWildChallenge', 'setup.oneWildChallengeDesc'],
              ] as const
            ).map(([key, label, desc]) => (
              <button
                key={key}
                type="button"
                className={`rule-toggle ${one[key] ? 'active' : ''}`}
                aria-pressed={one[key]}
                onClick={() => patch({ [key]: !one[key] } as Partial<OneSettings>)}
              >
                <span className="rule-toggle-switch" aria-hidden />
                <span className="rule-toggle-text">
                  <strong>{t(label)}</strong>
                  <span>{t(desc)}</span>
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {show66Settings ? (
          <div className="field setup-group">
            <span className="field-label">{t('setup.tableRules')}</span>
            <span className="field-sub">{t('setup.s66Match')}</span>
            <div className="seg" role="group" aria-label={t('setup.s66Match')}>
              <button
                className={`seg-btn ${s66.matchTo11 ? 'active' : ''}`}
                aria-pressed={s66.matchTo11}
                onClick={() => patch({ matchTo11: true })}
              >
                {t('s66.match11')}
              </button>
              <button
                className={`seg-btn ${!s66.matchTo11 ? 'active' : ''}`}
                aria-pressed={!s66.matchTo11}
                onClick={() => patch({ matchTo11: false })}
              >
                {t('s66.singleHand')}
              </button>
            </div>
            <p className="hint">{s66.matchTo11 ? t('s66.firstToEleven') : t('s66.hint')}</p>

            <span className="field-sub">{t('setup.s66QueenOnly')}</span>
            <div className="pills">
              <button
                className={`pill ${!s66.declareQueenOnly ? 'active' : ''}`}
                aria-pressed={!s66.declareQueenOnly}
                onClick={() => patch({ declareQueenOnly: false })}
              >
                {t('s66.allowKing')}
              </button>
              <button
                className={`pill ${s66.declareQueenOnly ? 'active' : ''}`}
                aria-pressed={s66.declareQueenOnly}
                onClick={() => patch({ declareQueenOnly: true })}
              >
                {t('s66.queenOnly')}
              </button>
            </div>
          </div>
        ) : null}

        {showSettings && meta.id === 'roulette' ? (
          <div className="field setup-group">
            <span className="field-label">{t('setup.tableRules')}</span>

            <span className="field-sub">{t('setup.rtMinBet')}</span>
            <div className="pills">
              {ROULETTE_MIN_PRESETS.map((preset) => (
                <button
                  key={preset}
                  className={`pill ${rt.minBet === preset ? 'active' : ''}`}
                  onClick={() =>
                    patch({
                      minBet: preset,
                      maxStraight: Math.max(rt.maxStraight, preset),
                      maxOutside: Math.max(rt.maxOutside, preset),
                    })
                  }
                >
                  {preset}
                </button>
              ))}
            </div>

            <span className="field-sub">{t('setup.rtMaxStraight')}</span>
            <div className="pills">
              {ROULETTE_STRAIGHT_PRESETS.filter((preset) => preset >= rt.minBet).map((preset) => (
                <button
                  key={preset}
                  className={`pill ${rt.maxStraight === preset ? 'active' : ''}`}
                  onClick={() => patch({ maxStraight: preset })}
                >
                  {formatCoins(preset)}
                </button>
              ))}
              <NumField
                value={rt.maxStraight}
                min={rt.minBet}
                max={1000000}
                onChange={(value) => patch({ maxStraight: value })}
                label={t('setup.rtMaxStraight')}
              />
            </div>

            <span className="field-sub">{t('setup.rtMaxOutside')}</span>
            <div className="pills">
              {ROULETTE_OUTSIDE_PRESETS.filter((preset) => preset >= rt.minBet).map((preset) => (
                <button
                  key={preset}
                  className={`pill ${rt.maxOutside === preset ? 'active' : ''}`}
                  onClick={() => patch({ maxOutside: preset })}
                >
                  {formatCoins(preset)}
                </button>
              ))}
              <NumField
                value={rt.maxOutside}
                min={rt.minBet}
                max={1000000}
                onChange={(value) => patch({ maxOutside: value })}
                label={t('setup.rtMaxOutside')}
              />
            </div>

            <span className="field-sub">{t('setup.rtSpinTimer')}</span>
            <div className="pills">
              {SPIN_TIMER_PRESETS.map((seconds) => (
                <button
                  key={seconds}
                  className={`pill ${rt.spinTimer === seconds ? 'active' : ''}`}
                  onClick={() => patch({ spinTimer: seconds })}
                >
                  {seconds === 0 ? t('sol.off') : `${seconds} ${t('setup.seconds')}`}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {mode === 'solo' && meta.bots && maxBots > 0 ? (
          <div className="field">
            <span className="field-label">{t('setup.botCount')}</span>
            <div className="pills">
              {Array.from({ length: maxBots + 1 }, (_, i) => i).map((count) => (
                <button
                  key={count}
                  className={`pill ${seats - 1 === count ? 'active' : ''}`}
                  onClick={() => setSeats(count + 1)}
                >
                  {count}
                </button>
              ))}
            </div>
            <p className="hint">
              {t('common.players')}: {seats}
            </p>
          </div>
        ) : null}

        {mode === 'host' ? (
          <div className="field">
            <span className="field-label">{t('setup.seats')}</span>
            <div className="pills">
              {Array.from({ length: meta.maxPlayers - 1 }, (_, i) => i + 2).map((count) => (
                <button
                  key={count}
                  className={`pill ${seats === count ? 'active' : ''}`}
                  onClick={() => setSeats(count)}
                >
                  {count}
                </button>
              ))}
            </div>
            <p className="hint">
              {t('common.players')}: {seats}
            </p>
          </div>
        ) : null}

        {mode !== 'solo' ? (
          <div className="field">
            <label className="field-label" htmlFor="player-name">
              {t('common.yourName')}
            </label>
            <input
              id="player-name"
              className="input"
              value={name}
              maxLength={16}
              placeholder={t('setup.namePlaceholder')}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
        ) : null}
      </div>

      {money && stat.sessions > 0 ? (
        <p className="hint" style={{ marginTop: 10 }}>
          {t('setup.lifetime', {
            profit: formatSigned(stat.profit),
            n: stat.sessions,
            best: stat.best > 0 ? formatSigned(stat.best) : '—',
          })}
        </p>
      ) : null}

      {error ? (
        <div className="alert" style={{ marginTop: 12 }}>
          {error}
        </div>
      ) : null}

      <button className="btn primary lg block" style={{ marginTop: 14 }} onClick={start}>
        {mode === 'join' ? t('common.joinRoom') : mode === 'host' ? t('common.createRoom') : t('common.play')}
      </button>
    </main>
  );
}
