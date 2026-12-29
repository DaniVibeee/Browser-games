import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useI18n } from '../../i18n';
import { formatCoins } from '../../chips/stats';
import type { GameViewProps } from '../core/types';
import { GameBar } from '../../ui/GameBar';
import { FlippableCard, HiddenCard, PlayingCard } from '../../ui/PlayingCard';
import { sfx } from '../../sound/sound';
import { motionScale, usePrefs } from '../../settings/prefs';
import type { PkAction, PkSeat, PkState } from './logic';
import { POKER_EMOTES, potTotal } from './logic';
import { bestScore, categoryKey } from './eval';

interface ChipFlight {
  id: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  delay: number;
}

function SeatBadge({ seat, dealer, me, t }: { seat: PkSeat; dealer: boolean; me: boolean; t: (k: string) => string }) {
  return (
    <div className="pk-seat-head">
      <span className="row" style={{ gap: 6, minWidth: 0 }}>
        <span className="avatar">{seat.name.slice(0, 1).toUpperCase() || '?'}</span>
        <span className="who">
          {me ? t('common.you') : seat.name}
          {dealer ? <span className="pk-dealer-btn">D</span> : null}
        </span>
      </span>
      <span className="chips">{formatCoins(seat.chips)}</span>
    </div>
  );
}

export function PokerView({ state, me, act, cashOut }: GameViewProps<PkState, PkAction>) {
  const { t } = useI18n();
  const [raiseTo, setRaiseTo] = useState(0);
  const [typedRaise, setTypedRaise] = useState('');
  const [confirmAllIn, setConfirmAllIn] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showStrength, setShowStrength] = useState(true);
  const { prefs } = usePrefs();
  const motion = motionScale(prefs);

  // Chip flights (bet -> pot, pot -> winner) and the reaction bubble.
  const [flights, setFlights] = useState<ChipFlight[]>([]);
  const flightId = useRef(0);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const potRef = useRef<HTMLDivElement | null>(null);
  const prevBetsRef = useRef<Record<number, number>>({});
  const prevPhaseRef = useRef(state.phase);
  const prevHandRef = useRef(state.handNo);
  const [bubble, setBubble] = useState<{ seat: number; emoji: string } | null>(null);

  const mine = state.seats[me];
  const myTurn = state.turn === me && state.phase !== 'handOver' && !mine?.folded && !mine?.allIn;
  const toCall = state.currentBet - (mine?.bet ?? 0);
  const pot = potTotal(state);
  const maxRaiseTo = (mine?.bet ?? 0) + (mine?.chips ?? 0);
  const minRaiseTo = Math.min(maxRaiseTo, state.currentBet + state.minRaise);
  const raiseValue = Math.min(maxRaiseTo, Math.max(minRaiseTo, raiseTo || minRaiseTo));
  const canRaise = maxRaiseTo > state.currentBet;
  const showdown = state.showdown;
  const handOver = state.phase === 'handOver';
  const fourColor = state.settings.deckStyle === 'four';

  // Deal / flip sounds.
  const holeCount = state.seats.reduce((sum, seat) => sum + seat.cards.length, 0);
  const seenHole = useRef(0);
  const seenBoard = useRef(0);
  useEffect(() => {
    if (holeCount > seenHole.current) sfx('deal');
    seenHole.current = holeCount;
  }, [holeCount]);
  useEffect(() => {
    if (state.board.length > seenBoard.current) sfx('flip');
    seenBoard.current = state.board.length;
  }, [state.board.length]);

  // Detect chips moving to the pot and (at the end of a hand) from the pot to the winners.
  useEffect(() => {
    const shell = shellRef.current;
    const potEl = potRef.current;
    if (!shell || !potEl) return;
    if (prevHandRef.current !== state.handNo) {
      prevHandRef.current = state.handNo;
      prevBetsRef.current = {};
    }
    const wasHandOver = prevPhaseRef.current === 'handOver';
    prevPhaseRef.current = state.phase;
    if (motion <= 0.01) return;
    const shellRect = shell.getBoundingClientRect();
    const potRect = potEl.getBoundingClientRect();
    if (!shellRect.width || !potRect.width) return;
    const potX = potRect.left + potRect.width / 2 - shellRect.left;
    const potY = potRect.top + potRect.height / 2 - shellRect.top;
    const seatPoint = (seatIndex: number): { x: number; y: number } | null => {
      const el = shell.querySelector(`[data-pk-seat="${seatIndex}"]`) as HTMLElement | null;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (!r.width) return null;
      return { x: r.left + r.width / 2 - shellRect.left, y: r.top + r.height / 2 - shellRect.top };
    };
    const spawned: ChipFlight[] = [];
    for (let index = 0; index < state.seats.length; index++) {
      const seat = state.seats[index];
      const before = prevBetsRef.current[index] ?? 0;
      const now = seat.totalBet;
      if (now > before && state.phase !== 'handOver') {
        const from = seatPoint(index);
        if (from) {
          spawned.push({
            id: ++flightId.current,
            x: from.x,
            y: from.y,
            dx: potX - from.x,
            dy: potY - from.y,
            delay: spawned.length * 45,
          });
        }
      }
      prevBetsRef.current[index] = now;
    }
    if (state.phase === 'handOver' && !wasHandOver && state.winners.length) {
      state.winners.forEach((winner, order) => {
        const to = seatPoint(winner);
        if (to) {
          spawned.push({
            id: ++flightId.current,
            x: potX,
            y: potY,
            dx: to.x - potX,
            dy: to.y - potY,
            delay: order * 60,
          });
        }
      });
    }
    if (spawned.length) {
      setFlights((current) => [...current.slice(-16), ...spawned]);
      const ids = new Set(spawned.map((flight) => flight.id));
      window.setTimeout(() => {
        setFlights((current) => current.filter((flight) => !ids.has(flight.id)));
      }, 950);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Reaction bubble (auto-hides).
  const emoteSeq = state.emote?.seq ?? 0;
  useEffect(() => {
    if (!state.emote) return;
    setBubble({ seat: state.emote.seat, emoji: state.emote.emoji });
    const timer = window.setTimeout(() => setBubble(null), 1800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emoteSeq]);

  if (!mine) return null;

  const eligible = state.seats.filter((seat) => !seat.gone && !seat.sittingOut && seat.chips > 0).length;

  // Hand-strength hint (toggleable).
  const strengthLabel = t(categoryKey(bestScore([...mine.cards, ...state.board])));

  // Action timer ring support (only when the host enabled a timer).
  const actionTimerOn = state.settings.actionTimer > 0;
  const timerIndex = state.phase !== 'handOver' ? state.turn : -1;

  const doAllIn = () => {
    if (maxRaiseTo > state.currentBet && !confirmAllIn) {
      setConfirmAllIn(true);
      return;
    }
    setConfirmAllIn(false);
    sfx('chip');
    act({ t: 'allin' });
  };

  const requestRaise = () => {
    if (raiseValue >= maxRaiseTo && maxRaiseTo > state.currentBet && !confirmAllIn) {
      setConfirmAllIn(true);
      return;
    }
    setConfirmAllIn(false);
    sfx('chip');
    act({ t: 'raise', to: raiseValue });
  };

  return (
    <div className="game-shell pk-shell" ref={shellRef}>
      {flights.map((flight) => (
        <span
          key={flight.id}
          className="pk-fly"
          aria-hidden
          style={
            {
              left: flight.x,
              top: flight.y,
              '--fly-x': `${flight.dx}px`,
              '--fly-y': `${flight.dy}px`,
              '--fly-delay': `${flight.delay}ms`,
            } as CSSProperties
          }
        />
      ))}
      <GameBar
        title={t('game.poker.title')}
        status={`${t('poker.handNo', { n: state.handNo })} · ${t('poker.blinds', {
          sb: state.smallBlind,
          bb: state.bigBlind,
        })}`}
        right={
          cashOut && state.phase === 'handOver' && mine.chips > 0 ? (
            <button className="btn sm" onClick={cashOut}>
              {t('common.cashOut')} · {formatCoins(mine.chips)}
            </button>
          ) : null
        }
      />

      <div className="table pk">
        <div className="pk-oval" aria-hidden />
        <div className="pk-opponents">
          {state.seats.map((seat, index) =>
            index === me ? null : (
              <div
                key={index}
                data-pk-seat={index}
                className={[
                  'pk-seat',
                  state.turn === index && !handOver ? 'active' : '',
                  seat.folded ? 'folded' : '',
                  seat.sittingOut ? 'sitting-out' : '',
                  handOver && state.winners.includes(index) ? 'win' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {bubble?.seat === index ? (
                  <span key={`${emoteSeq}-${index}`} className="pk-emote-bubble" aria-live="polite">
                    {bubble.emoji}
                  </span>
                ) : null}
                {timerIndex === index && actionTimerOn && !handOver ? (
                  <span
                    className="pk-timer-ring"
                    style={{ '--pk-timer-dur': `${state.settings.actionTimer * 1000}ms` } as CSSProperties}
                  />
                ) : null}
                <SeatBadge seat={seat} dealer={state.dealer === index} me={false} t={t} />
                <div className="pk-cards">
                  {seat.cards.map((card, cardIndex) => {
                    const revealed = showdown?.some((entry) => entry.seat === index) ?? false;
                    return (
                      <span
                        key={`${state.handNo}-${cardIndex}`}
                        className="card-deal"
                        style={{ '--i': cardIndex * state.seats.length + index, '--deal-dur': '260ms' } as CSSProperties}
                      >
                        {revealed ? (
                          <PlayingCard card={card} size="sm" fourColor={fourColor} />
                        ) : (
                          <HiddenCard size="sm" />
                        )}
                      </span>
                    );
                  })}
                </div>
                <div className="pk-seat-foot">
                  {seat.bet > 0 ? <span className="pk-bet">{formatCoins(seat.bet)}</span> : null}
                  {seat.lastAction ? <span className="pk-action">{t(`poker.act.${seat.lastAction}`)}</span> : null}
                  {seat.allIn ? <span className="badge">{t('poker.allInBadge')}</span> : null}
                  {seat.sittingOut ? <span className="badge">{t('poker.sittingOut')}</span> : null}
                </div>
                {showdown?.some((entry) => entry.seat === index) ? (
                  <span className="pk-hand-name">
                    {t(showdown.find((entry) => entry.seat === index)!.key)}
                  </span>
                ) : null}
              </div>
            ),
          )}
        </div>

        <div className="pk-middle">
          <div className="pk-board">
            {Array.from({ length: 5 }, (_, index) => {
              const card = state.board[index];
              if (!card) return <div key={index} className="card-slot" />;
              return (
                <span
                  key={`${state.handNo}-${index}-${card.r}${card.s}`}
                  className="card-deal"
                  style={{ '--i': index % 3, '--deal-y': '-28px', '--deal-r': '0deg' } as CSSProperties}
                >
                  <FlippableCard card={card} flipIn fourColor={fourColor} />
                </span>
              );
            })}
          </div>
          <div className="pk-pot" ref={potRef}>
            <span className="muted tiny">{t('poker.pot')}</span>
            <strong>{formatCoins(pot || state.potWon)}</strong>
          </div>
          <div className="pk-log">{state.log ? t(state.log.key, state.log.vars) : ''}</div>
        </div>

        {/* Your seat at the bottom-centre of the felt, like a real poker table. */}
        <div className="pk-hero">
          <div className={`pk-mine ${handOver && state.winners.includes(me) ? 'win' : ''}`}>
            <div className="hand">
              {mine.cards.map((card, index) => (
                <span
                  key={`${state.handNo}-${index}`}
                  className="card-deal"
                  style={{ '--i': index * state.seats.length + me, '--deal-dur': '300ms' } as CSSProperties}
                >
                  <PlayingCard card={card} size="xl" fourColor={fourColor} />
                </span>
              ))}
            </div>
            <div className="pk-my-info">
              {mine.bet > 0 ? (
                <span className="pk-bet">
                  {t('poker.myBet')}: {formatCoins(mine.bet)}
                </span>
              ) : null}
              {showdown?.some((entry) => entry.seat === me) ? (
                <span className="pk-hand-name">
                  {t(showdown.find((entry) => entry.seat === me)!.key)}
                </span>
              ) : null}
              {mine.folded ? <span className="badge">{t('poker.act.fold')}</span> : null}
              {mine.allIn ? <span className="badge">{t('poker.allInBadge')}</span> : null}
              {mine.addOn > 0 ? (
                <span className="muted small">
                  {t('poker.rebuy')}: {formatCoins(mine.addOn)}
                </span>
              ) : null}
            </div>
          </div>
          <div data-pk-seat={me} className="pk-my-seat">
            <SeatBadge seat={mine} dealer={state.dealer === me} me t={t} />
            {bubble?.seat === me ? (
              <span key={`${emoteSeq}-me`} className="pk-emote-bubble mine" aria-live="polite">
                {bubble.emoji}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="panel pk-panel">
        <div className="row pk-tools" style={{ flexWrap: 'wrap' }}>
          <button className="btn sm" onClick={() => setShowStrength((v) => !v)} aria-pressed={showStrength}>
            {t('pk.handStrength')}: {showStrength ? strengthLabel : '—'}
          </button>
          <button className="btn sm" onClick={() => setShowHistory((v) => !v)} aria-pressed={showHistory}>
            {t('pk.history')}
          </button>
          <span className="spacer" />
          <button
            className={`btn sm ${mine.sittingOut ? 'gold' : ''}`}
            onClick={() => {
              sfx('click');
              act({ t: 'sitOut', value: !mine.sittingOut });
            }}
          >
            {mine.sittingOut ? t('poker.sitBack') : t('poker.sitOut')}
          </button>
          <span className="pk-emotes" role="group" aria-label={t('poker.emotes')}>
            {POKER_EMOTES.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="pk-emote-btn"
                onClick={() => {
                  sfx('pop');
                  act({ t: 'emote', emoji });
                }}
                aria-label={`${t('poker.emotes')} ${emoji}`}
              >
                {emoji}
              </button>
            ))}
          </span>
        </div>
        {mine.sittingOut ? <p className="hint">{t('poker.sitOutHint')}</p> : null}
        {confirmAllIn ? (
          <p className="hint" style={{ marginTop: 8 }}>
            {t('pk.confirmAllIn')}
          </p>
        ) : null}
        {showHistory ? (
          <div className="pk-history">
            {state.history.length === 0 ? (
              <span className="muted small">{t('common.waiting')}</span>
            ) : (
              state.history.slice(-12).reverse().map((entry, i) => (
                <div key={`${entry.key}-${i}`} className="entry">
                  {t(entry.key, entry.vars)}
                </div>
              ))
            )}
          </div>
        ) : null}

        {handOver ? (
          <div className="row" style={{ marginTop: 12, flexWrap: 'wrap' }}>
            <span className="muted small">
              {state.log ? t(state.log.key, state.log.vars) : t('poker.handOver')}
            </span>
            <span className="spacer" />
            {mine.chips === 0 && state.settings.rebuy && state.initialChips > 0 ? (
              <button
                className="btn gold"
                onClick={() => {
                  sfx('chip');
                  act({ t: 'rebuy' });
                }}
              >
                {t('poker.rebuy')} · {formatCoins(state.initialChips)}
              </button>
            ) : null}
            {me === 0 ? (
              <button
                className="btn primary"
                disabled={eligible < 2}
                onClick={() => act({ t: 'next' })}
              >
                {t('poker.nextHand')}
              </button>
            ) : (
              <span className="muted small">{t('common.waitingForHost')}</span>
            )}
          </div>
        ) : myTurn ? (
          <div className="pk-controls">
            <div className="pk-actionbar">
              <div className="btn-row">
                <button
                  className="btn act-fold"
                  onClick={() => {
                    sfx('swish');
                    act({ t: 'fold' });
                  }}
                >
                  {t('poker.fold')}
                </button>
                {toCall > 0 ? (
                  <button
                    className="btn act-check"
                    onClick={() => {
                      sfx('chip');
                      act({ t: 'call' });
                    }}
                  >
                    {t('poker.call')} {formatCoins(Math.min(toCall, mine.chips))}
                  </button>
                ) : (
                  <button
                    className="btn act-check"
                    onClick={() => {
                      sfx('click');
                      act({ t: 'check' });
                    }}
                  >
                    {t('poker.check')}
                  </button>
                )}
                {canRaise ? (
                  <button className="btn act-raise" onClick={requestRaise}>
                    {t('poker.raise')} {formatCoins(raiseValue)}
                  </button>
                ) : null}
                <button className="btn" onClick={doAllIn}>
                  {t('common.allIn')}
                </button>
              </div>

              {canRaise ? (
                <div className="pk-raise">
                  <input
                    type="range"
                    min={minRaiseTo}
                    max={maxRaiseTo}
                    step={10}
                    value={raiseValue}
                    onChange={(event) => setRaiseTo(Number(event.target.value))}
                  />
                  <div className="pk-raise-presets">
                    <button className="pill" onClick={() => setRaiseTo(minRaiseTo)}>
                      {t('pk.presetMin')}
                    </button>
                    <button
                      className="pill"
                      onClick={() => setRaiseTo(Math.min(maxRaiseTo, state.currentBet + Math.round(pot / 2)))}
                    >
                      {t('pk.presetHalfPot')}
                    </button>
                    <button
                      className="pill"
                      onClick={() => setRaiseTo(Math.min(maxRaiseTo, state.currentBet + Math.round((pot * 2) / 3)))}
                    >
                      {t('pk.presetTwoThirdsPot')}
                    </button>
                    <button
                      className="pill"
                      onClick={() => setRaiseTo(Math.min(maxRaiseTo, state.currentBet + pot))}
                    >
                      {t('pk.presetPot')}
                    </button>
                    <button className="pill" onClick={() => setRaiseTo(maxRaiseTo)}>
                      {t('pk.presetAllIn')}
                    </button>
                  </div>
                  <div className="pk-raise-typed">
                    <input
                      type="number"
                      min={minRaiseTo}
                      max={maxRaiseTo}
                      value={typedRaise}
                      onChange={(event) => {
                        setTypedRaise(event.target.value);
                        const n = Number(event.target.value);
                        if (Number.isFinite(n) && n >= minRaiseTo && n <= maxRaiseTo) {
                          setRaiseTo(Math.floor(n));
                        }
                      }}
                    />
                    <span className="muted small">
                      {t('pk.raiseTo')} {formatCoins(raiseValue)}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="hint" style={{ marginTop: 10 }}>
            {handOver
              ? t('poker.handOver')
              : t('poker.waitingFor', { name: state.seats[state.turn]?.name ?? '' })}
          </p>
        )}
      </div>
    </div>
  );
}
