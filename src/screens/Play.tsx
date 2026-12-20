import { lazy, Suspense, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Home as HomeIcon, RotateCcw, TrendingDown, TrendingUp, Trophy } from 'lucide-react';
import { useI18n } from '../i18n';
import type { GameOutcome, SessionConfig } from '../types';
import type { GameEntry } from '../games/registry';
import { LocalGame } from '../games/core/LocalGame';
import type { SeatSeed } from '../games/core/types';
import { defaultSettings, sanitizeSettings, timerSecondsFor } from '../games/settings';
import { formatCoins, formatSigned, recordSession, type GameStat } from '../chips/stats';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { CountUp } from '../ui/CountUp';
import { GameErrorBoundary } from '../ui/GameErrorBoundary';
import { sfx } from '../sound/sound';

// PeerJS + room logic is only loaded when someone opens or joins a room.
const RoomPlay = lazy(() => import('./RoomPlay').then((module) => ({ default: module.RoomPlay })));

interface PlayProps {
  entry: GameEntry;
  config: SessionConfig;
  onExit: () => void;
  onAgain: () => void;
}

/**
 * Owns one play session: resolves the host settings and starting chips, mounts
 * the right game transport (solo vs bots, standalone solo game or network room)
 * and shows the per-player results screen with start / end / profit.
 */
export function Play({ entry, config, onExit, onAgain }: PlayProps) {
  const { t } = useI18n();
  const { meta } = entry;
  const money = meta.money !== 'none';

  const doneRef = useRef(false);
  const [outcome, setOutcome] = useState<GameOutcome | null>(null);
  const [lifetime, setLifetime] = useState<GameStat | null>(null);

  const startingChips = Math.max(0, Math.floor(Number(config.startingChips) || 0));
  const stake =
    meta.money === 'pot' ? Math.max(0, Math.min(startingChips, Math.floor(Number(config.stake) || 0))) : 0;

  const settings = useMemo(
    () => (money ? sanitizeSettings(meta.id, config.settings ?? defaultSettings(meta.id)) : {}),
    [meta.id, money, config.settings],
  );
  const timerSeconds = timerSecondsFor(meta.id, settings);

  /** Records the outcome: adds the local profit to the game's lifetime stats. */
  const finish = (result: GameOutcome) => {
    if (doneRef.current) return;
    doneRef.current = true;

    let results = result.results;
    if (!results && meta.money === 'earn') {
      const earned = Math.max(0, Math.floor(result.earned ?? 0));
      results = [
        {
          seat: 0,
          name: config.name?.trim() || t('common.you'),
          start: 0,
          end: earned,
          addOn: 0,
          profit: earned,
        },
      ];
    }
    const localSeat = result.localSeat ?? 0;
    const local = results?.find((row) => row.seat === localSeat) ?? null;
    if (local && money) {
      const stat = recordSession(meta.id, local.profit);
      setLifetime(stat);
      sfx(local.profit > 0 ? 'win' : local.profit < 0 ? 'lose' : 'pop');
    }
    setOutcome({ ...result, results, localSeat });
  };

  const seeds = useMemo<SeatSeed[]>(() => {
    const count = Math.max(1, config.seats);
    const stack = meta.money === 'pot' ? Math.max(0, startingChips - stake) : startingChips;
    return Array.from({ length: count }, (_, i) => ({
      name: i === 0 ? config.name || t('common.you') : `${t('common.bot')} ${i}`,
      chips: money ? stack : 0,
      bot: i > 0,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const Solo = entry.Solo;
  const Mod = entry.module;
  const View = entry.view;

  let body: React.ReactNode = null;
  if (config.mode === 'solo') {
    if (Solo) {
      body = <Solo config={config} onFinish={finish} />;
    } else if (Mod && View) {
      body = (
        <LocalGame
          module={Mod}
          seeds={seeds}
          pot={stake * seeds.length}
          settings={settings}
          startingChips={startingChips}
          timerSeconds={timerSeconds}
          view={View}
          onFinish={finish}
        />
      );
    } else {
      body = <div className="alert">{t('common.error')}</div>;
    }
  } else {
    body = (
      <Suspense
        fallback={
          <main className="main narrow">
            <div className="panel">
              <div className="row" role="status">
                <span className="spinner" aria-hidden />
                <span className="muted">{t('common.connecting')}</span>
              </div>
            </div>
          </main>
        }
      >
        <RoomPlay
          entry={entry}
          config={config}
          startingChips={startingChips}
          stake={stake}
          settings={settings}
          timerSeconds={timerSeconds}
          onFinish={finish}
          onExit={onExit}
        />
      </Suspense>
    );
  }

  const rows = (outcome?.results ?? []).filter((row) => row.name);
  const localSeat = outcome?.localSeat ?? 0;
  const local = outcome?.results?.find((row) => row.seat === localSeat) ?? null;
  const profit = local?.profit ?? 0;
  const tone = profit > 0 ? 'win' : profit < 0 ? 'loss' : 'neutral';
  const showResults = money && !!local && rows.length > 0;
  const sparks = Array.from({ length: 10 }, (_, i) => {
    const angle = (i / 10) * Math.PI * 2;
    const radius = 54 + (i % 3) * 16;
    return {
      '--dx': `${Math.cos(angle) * radius}px`,
      '--dy': `${Math.sin(angle) * radius}px`,
      '--i': i,
    } as CSSProperties;
  });

  return (
    <>
      <GameErrorBoundary
        onExit={onExit}
        title={t('error.title')}
        message={t('error.message')}
        backLabel={t('results.toMenu')}
      >
        {body}
      </GameErrorBoundary>

      <Modal
        open={!!outcome}
        title={t('results.title')}
        className="results"
        dismissible={false}
        closeLabel={t('common.close')}
      >
        {outcome ? (
          <>
            {outcome.summary ? (
              <p className="summary">{t(outcome.summary.key, outcome.summary.vars)}</p>
            ) : null}

            {showResults ? (
              <div className={`results-hero ${tone}`}>
                {tone === 'win' ? (
                  <div className="win-spark" aria-hidden>
                    {sparks.map((style, index) => (
                      <span key={index} style={style} />
                    ))}
                  </div>
                ) : null}
                <span className="hero-icon">
                  {tone === 'win' ? (
                    <Trophy size={22} />
                  ) : tone === 'loss' ? (
                    <TrendingDown size={22} />
                  ) : (
                    <TrendingUp size={22} />
                  )}
                </span>
                <div>
                  <div className="hero-label">
                    {t('results.net')}
                    {local && local.addOn > 0 ? (
                      <span className="hero-sub"> · {t('results.rebuyNote', { n: formatCoins(local.addOn) })}</span>
                    ) : null}
                  </div>
                  <div className="hero-value">
                    {tone === 'neutral' ? (
                      t('results.breakEven')
                    ) : (
                      <CountUp
                        value={Math.abs(profit)}
                        format={(n) =>
                          `${profit > 0 ? '+' : '−'}${formatCoins(Math.round(n))}`
                        }
                      />
                    )}
                  </div>
                </div>
              </div>
            ) : null}

            {showResults ? (
              <div className="results-table" role="table" aria-label={t('results.title')}>
                <div className="results-row results-head" role="row">
                  <span role="columnheader">{t('results.player')}</span>
                  <span role="columnheader">{t('results.start')}</span>
                  <span role="columnheader">{t('results.end')}</span>
                  <span role="columnheader">{t('results.profit')}</span>
                </div>
                {rows.map((row) => (
                  <div
                    key={row.seat}
                    className={`results-row ${row.seat === localSeat ? 'me' : ''}`}
                    role="row"
                  >
                    <span className="name" role="cell">
                      {row.seat === localSeat ? t('common.you') : row.name}
                      {row.bot ? <span className="muted tiny"> · {t('common.bot')}</span> : null}
                    </span>
                    <span className="num" role="cell">
                      {formatCoins(row.start)}
                    </span>
                    <span className="num" role="cell">
                      {formatCoins(row.end)}
                    </span>
                    <span
                      className={`num ${row.profit > 0 ? 'pos' : row.profit < 0 ? 'neg' : ''}`}
                      role="cell"
                    >
                      {formatSigned(row.profit)}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            {lifetime ? (
              <div className="kv results-lifetime">
                <span>{t('results.lifetime')}</span>
                <span className="v">
                  {formatSigned(lifetime.profit)} · {t('results.sessions', { n: lifetime.sessions })}
                </span>
              </div>
            ) : null}

            <div className="modal-actions">
              <Button variant="primary" icon={<RotateCcw size={16} />} onClick={onAgain}>
                {t('results.again')}
              </Button>
              <Button icon={<HomeIcon size={16} />} onClick={onExit}>
                {t('results.toMenu')}
              </Button>
            </div>
          </>
        ) : null}
      </Modal>
    </>
  );
}
