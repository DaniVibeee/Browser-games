import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useI18n } from '../../i18n';
import { formatCoins } from '../../chips/stats';
import type { GameViewProps } from '../core/types';
import { FlippableCard, PlayingCard } from '../../ui/PlayingCard';
import { GameBar } from '../../ui/GameBar';
import { sfx } from '../../sound/sound';
import type { BjAction, BjHand, BjSeat, BjState } from './logic';
import { canSplit, handValue, seatHands } from './logic';

const BET_STEPS = [10, 25, 50, 100, 250, 500];

interface BjStats {
  rounds: number;
  wins: number;
  losses: number;
  pushes: number;
  blackjacks: number;
}

const EMPTY_STATS: BjStats = { rounds: 0, wins: 0, losses: 0, pushes: 0, blackjacks: 0 };

/** Net chips a settled hand won (push/surrender => 0). */
function netWin(hand: BjHand, payout: '3:2' | '6:5'): number {
  if (hand.result !== 'win') return 0;
  if (hand.status === 'blackjack') {
    return hand.bet + Math.floor(hand.bet * (payout === '3:2' ? 1.5 : 1.2)) - hand.bet;
  }
  return hand.bet;
}

function HandCards({ hand, dealOrder, seatIndex }: { hand: BjHand; dealOrder: number; seatIndex: number }) {
  return (
    <div className="hand">
      {hand.cards.map((card, ci) => (
        <span
          key={`${seatIndex}-${ci}-${card.r}${card.s}`}
          className="card-deal"
          style={{ '--i': dealOrder + ci, '--deal-dur': '260ms' } as CSSProperties}
        >
          <PlayingCard card={card} size="md" />
        </span>
      ))}
    </div>
  );
}

export function BlackjackView({ state, me, act, cashOut, solo }: GameViewProps<BjState, BjAction>) {
  const { t } = useI18n();
  const [staged, setStaged] = useState<number[]>([]);
  const [showStrategy, setShowStrategy] = useState(true);
  const [stats, setStats] = useState<BjStats>(EMPTY_STATS);
  const lastBetRef = useRef(0);

  const mySeat = state.seats[me];
  const hideHole = state.phase === 'playing' || state.phase === 'dealer' || state.phase === 'insurance';
  const dealerTotal = hideHole ? handValue(state.dealer.slice(0, 1)).total : handValue(state.dealer).total;
  const myTurn = state.phase === 'playing' && state.turn === me;
  const betting = state.phase === 'betting';
  const insurancePhase = state.phase === 'insurance';
  const seatCount = state.seats.length;

  // Card deal / reveal feedback.
  const cardCount = state.dealer.length + state.seats.reduce((sum, seat) => sum + seat.cards.length, 0);
  const seenCards = useRef(0);
  useEffect(() => {
    if (cardCount > seenCards.current) sfx('deal');
    seenCards.current = cardCount;
  }, [cardCount]);

  const wasHidden = useRef(hideHole);
  useEffect(() => {
    if (wasHidden.current && !hideHole) sfx('flip');
    wasHidden.current = hideHole;
  }, [hideHole]);

  // Keyboard shortcuts: H = hit, S = stand, D = double, P = split (only on your turn).
  const myTurnNow = state.phase === 'playing' && state.turn === me;
  useEffect(() => {
    if (!myTurnNow) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const key = event.key.toLowerCase();
      if (key === 'h') act({ t: 'hit' });
      else if (key === 's') act({ t: 'stand' });
      else if (key === 'd') act({ t: 'double' });
      else if (key === 'p') act({ t: 'split' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [myTurnNow, act]);

  // Solo: when the human can no longer afford the minimum bet, the session is over
  // even if bot seats still have chips.
  useEffect(() => {
    if (!solo || !cashOut || !mySeat) return;
    if (state.phase === 'betting' && mySeat.bet === 0 && mySeat.chips < state.minBet) cashOut();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solo, state.phase, mySeat?.bet, mySeat?.chips, state.minBet]);

  // Remember the last bet placed (for Rebet) and tally session stats per settled round.
  const prevPhase = useRef(state.phase);
  useEffect(() => {
    const was = prevPhase.current;
    prevPhase.current = state.phase;
    if (was === state.phase) return;
    if (was === 'betting' && state.phase !== 'betting') {
      const seat = state.seats[me];
      if (seat && seat.bet > 0 && !seat.doubled) lastBetRef.current = seat.bet;
    }
    if (state.phase === 'roundEnd' && was !== 'roundEnd') {
      const seat = state.seats[me];
      if (!seat) return;
      const hands = seatHands(seat);
      setStats((current) => {
        const next = { ...current, rounds: current.rounds + 1 };
        for (const hand of hands) {
          if (hand.result === 'win') next.wins += 1;
          else if (hand.result === 'push') next.pushes += 1;
          else if (hand.result === 'lose' || hand.result === 'surrender') next.losses += 1;
          if (hand.status === 'blackjack' && hand.result === 'win') next.blackjacks += 1;
        }
        return next;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase]);

  // Clear the staged chips once the deal is gone.
  useEffect(() => {
    if (state.phase !== 'betting' && staged.length) setStaged([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase]);

  // Shoe reshuffle animation: flash when the deck shrinks mid-shoe.
  const [shuffling, setShuffling] = useState(false);
  const prevDeckLen = useRef(state.deck.length);
  useEffect(() => {
    if (state.deck.length < prevDeckLen.current) {
      setShuffling(true);
      prevDeckLen.current = state.deck.length;
      const id = window.setTimeout(() => setShuffling(false), 450);
      return () => window.clearTimeout(id);
    }
    prevDeckLen.current = state.deck.length;
  }, [state.deck.length]);

  if (!mySeat) return null;

  const chips = mySeat.chips;
  const maxBet = Math.min(chips, state.maxBet);
  const stagedTotal = staged.reduce((sum, chip) => sum + chip, 0);
  const defaultBet = Math.min(chips, state.maxBet, state.minBet);
  const betValue = stagedTotal > 0 ? stagedTotal : defaultBet;
  const canDeal = betValue >= state.minBet && betValue <= chips && betValue <= state.maxBet;
  const chipSteps = BET_STEPS.filter((step) => step >= state.minBet && step <= maxBet);
  const steps = chipSteps.length ? chipSteps : maxBet >= state.minBet ? [state.minBet] : [];
  const lastBet = lastBetRef.current;
  const canRebet = lastBet >= state.minBet && lastBet <= maxBet && lastBet > 0;
  const canDoubleBet = (stagedTotal > 0 ? stagedTotal : defaultBet) * 2 <= maxBet;
  const canClear = stagedTotal > 0;

  const activeName = state.seats[state.turn]?.name ?? '';
  const insuranceOpen = insurancePhase && mySeat.bet > 0 && mySeat.status !== 'blackjack' && !mySeat.insuranceDecided;
  const surrenderAllowed = state.rules.surrender && mySeat.cards.length === 2 && !mySeat.doubled;
  const splitAvailable = canSplit(state, me);

  const addChip = (step: number) => {
    if (stagedTotal + step > maxBet) return;
    sfx('chip');
    setStaged((current) => [...current, step]);
  };
  const doubleBet = () => {
    const target = (stagedTotal > 0 ? stagedTotal : defaultBet) * 2;
    if (target > maxBet) return;
    sfx('chip');
    setStaged([target]);
  };
  const rebet = () => {
    if (!canRebet) return;
    sfx('chip');
    setStaged([lastBet]);
  };

  const strategyHint = () => {
    if (mySeat.cards.length === 0) return '';
    const hand: BjHand = mySeat.hands ? mySeat.hands[mySeat.handIndex ?? 0] : mySeat;
    if (!hand || hand.status !== 'playing') return t('bj.strategyDone');
    if (splitAvailable) {
      const rank = hand.cards[0].r;
      const ten = rank >= 10 && rank <= 13;
      if (ten) return t('bj.strategyStand');
      return t('bj.strategySplit');
    }
    const { total } = handValue(hand.cards);
    if (total < 17) return t('bj.strategyHit');
    if (total < 21) return t('bj.strategyStand');
    return t('bj.strategyDone');
  };

  return (
    <div className="game-shell">
      <GameBar
        title={t('game.blackjack.title')}
        status={t('bj.round', { n: state.round })}
        right={
          cashOut && chips > 0 && (state.phase === 'betting' || state.phase === 'roundEnd') ? (
            <button className="btn sm" onClick={cashOut}>
              {t('common.cashOut')} · {formatCoins(chips)}
            </button>
          ) : null
        }
      />

      <div className="table bj">
        <div className="bj-table-notes">
          <span className="badge">
            {t('bj.rulePayout', { p: state.rules.blackjackPayout })}
          </span>
          <span className="badge">
            {t('bj.ruleSoft17', {
              mode: state.rules.dealerSoft17 === 'hit' ? t('bj.soft17Hit') : t('bj.soft17Stand'),
            })}
          </span>
          <span className="badge">{t('bj.ruleInsurance')}</span>
        </div>
        <div className={`shoe-indicator${shuffling ? ' shuffling' : ''}`}>
          <span className="pulse" />
          {t('bj.shoe')}: {state.deck.length}
        </div>
        <div className="bj-dealer">
          <div className="bj-label">
            <span>{t('bj.dealer')}</span>
            <span className={`bj-total ${dealerTotal > 21 ? 'bad' : ''}`}>
              {state.dealer.length ? dealerTotal : '—'}
            </span>
          </div>
          <div className="hand">
            {state.dealer.length === 0 ? <div className="card-slot" /> : null}
            {state.dealer.map((card, i) => {
              const order = i * seatCount + seatCount;
              const isHole = i === 1;
              return (
                <span
                  key={`${state.round}-dealer-${i}`}
                  className="card-deal"
                  style={{ '--i': order } as CSSProperties}
                >
                  {isHole ? (
                    <FlippableCard card={card} revealed={!hideHole} />
                  ) : (
                    <PlayingCard card={card} />
                  )}
                </span>
              );
            })}
          </div>
        </div>

        <div className={`bj-seats ${seatCount === 1 ? 'solo' : ''}`}>
          {state.seats.map((seat, i) => {
            const hands = seatHands(seat);
            const multi = hands.length > 1;
            const isMe = i === me;
            const seatActive = state.turn === i && state.phase === 'playing';
            return (
              <div
                key={i}
                className={[
                  'bj-seat',
                  seatActive ? 'active' : '',
                  seat.status === 'gone' ? 'gone' : '',
                  isMe ? 'me' : '',
                  hands.some((hand) => hand.result === 'win') ? 'win' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <div className="bj-seat-head">
                  <span className="who">{isMe ? t('common.you') : seat.name}</span>
                  <span className="chips">{formatCoins(seat.chips)}</span>
                </div>

                {multi ? (
                  <div className={`bj-split-hands ${hands.length >= 4 ? 'many' : ''}`}>
                    {hands.map((hand, hi) => {
                      const hv = handValue(hand.cards);
                      const total = hv.total;
                      const bust = total > 21 && hand.cards.length > 0;
                      const handActive = seatActive && hi === (seat.handIndex ?? 0);
                      const profit = netWin(hand, state.rules.blackjackPayout);
                      return (
                        <div
                          key={hi}
                          className={`bj-split-hand ${handActive ? 'active' : ''} ${hand.result ? `settled ${hand.result}` : ''}`}
                        >
                          <span className="bj-split-label">{t('bj.handN', { n: hi + 1 })}</span>
                          <HandCards hand={hand} dealOrder={hi * 2} seatIndex={i} />
                          <div className="bj-seat-foot">
                            <span className="tag">{formatCoins(hand.bet)}{hand.doubled ? ' ×2' : ''}</span>
                            <span
                              className={`bj-total ${bust ? 'bad' : total === 21 ? 'hot' : ''} ${hv.soft ? 'soft' : 'hard'}`}
                            >
                              {hand.cards.length ? total : ''}
                            </span>
                            {hand.result ? (
                              <span className={`bj-result ${hand.result}`}>
                                {t(`bj.${hand.result}`)}
                                {profit > 0 ? ` +${formatCoins(profit)}` : ''}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <>
                    <div className="hand">
                      {seat.cards.length === 0 ? (
                        <>
                          <div className="card-slot" />
                          <div className="card-slot" />
                        </>
                      ) : (
                        seat.cards.map((card, ci) => (
                          <span
                            key={`${state.round}-${i}-${ci}`}
                            className="card-deal"
                            style={{ '--i': ci * seatCount + i, '--deal-dur': '260ms' } as CSSProperties}
                          >
                            <PlayingCard card={card} size={seatCount === 1 ? 'lg' : 'md'} />
                          </span>
                        ))
                      )}
                    </div>

                    <div className="bj-seat-foot">
                      {seat.bet > 0 ? (
                        <span className="tag">
                          {t('bj.bet')} {formatCoins(seat.bet)}
                          {seat.doubled ? ' ×2' : ''}
                        </span>
                      ) : null}
                      {seat.insurance > 0 ? (
                        <span className="tag">
                          {t('bj.insuranceTag')} {formatCoins(seat.insurance)}
                        </span>
                      ) : null}
                      <span
                        className={`bj-total ${
                          handValue(seat.cards).total > 21 && seat.cards.length > 0
                            ? 'bad'
                            : handValue(seat.cards).total === 21 && seat.cards.length === 2
                              ? 'hot'
                              : ''
                        } ${handValue(seat.cards).soft ? 'soft' : 'hard'}`}
                      >
                        {seat.cards.length ? handValue(seat.cards).total : ''}
                      </span>
                      {seat.status === 'blackjack' ? <span className="bj-flag hot">21</span> : null}
                      {handValue(seat.cards).total > 21 && seat.cards.length > 0 ? (
                        <span className="bj-flag bad">✕</span>
                      ) : null}
                      {seat.result ? (
                        <span className={`bj-result ${seat.result}`}>
                          {t(`bj.${seat.result}`)}
                          {seat.result === 'win' && seat.bet > 0
                            ? ` +${formatCoins(netWin({ ...seat, status: seat.status, result: seat.result }, state.rules.blackjackPayout))}`
                            : ''}
                        </span>
                      ) : null}
                      {seat.status === 'gone' ? <span className="muted tiny">{t('common.gone')}</span> : null}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="panel controls bj-controls">
        <div className="bj-toolbar">
          <button className="btn sm" onClick={() => setShowStrategy((v) => !v)} aria-pressed={showStrategy}>
            {showStrategy ? t('bj.strategyOn') : t('bj.strategyOff')}
          </button>
          <div className="bj-stats" aria-label={t('bj.stats')}>
            <span className="bj-stat">
              <span>{t('bj.statsRounds')}</span>
              <strong>{stats.rounds}</strong>
            </span>
            <span className="bj-stat good">
              <span>{t('bj.statsWins')}</span>
              <strong>{stats.wins}</strong>
            </span>
            <span className="bj-stat bad">
              <span>{t('bj.statsLosses')}</span>
              <strong>{stats.losses}</strong>
            </span>
            <span className="bj-stat">
              <span>{t('bj.statsPushes')}</span>
              <strong>{stats.pushes}</strong>
            </span>
            <span className="bj-stat gold">
              <span>{t('bj.statsBlackjacks')}</span>
              <strong>{stats.blackjacks}</strong>
            </span>
          </div>
        </div>
        {showStrategy && mySeat.cards.length > 0 ? <p className="hint bj-strategy">{strategyHint()}</p> : null}

        {betting && mySeat.bet === 0 && chips >= state.minBet ? (
          <div className="bj-betting">
            <div className="bj-chip-row">
              {steps.map((step, index) => (
                <button
                  key={step}
                  type="button"
                  className={`bj-chip ${index % 2 ? 'red' : 'black'}`}
                  disabled={stagedTotal + step > maxBet}
                  onClick={() => addChip(step)}
                  aria-label={`${t('bj.moreBet')} ${step}`}
                >
                  <span className="bj-chip-ring" aria-hidden />
                  {step}
                </button>
              ))}
            </div>

            <div className="bj-bet-bar">
              <div className={`bj-bet-spot ${stagedTotal > 0 ? 'has-chips' : ''}`}>
                <span className="muted small">{t('bj.betStaged')}</span>
                <strong>{formatCoins(betValue)}</strong>
                <span className="bj-bet-stack" aria-hidden>
                  {staged.slice(-8).map((chip, index) => (
                    <span
                      key={`${index}-${chip}`}
                      className={`bj-stack-chip ${chip % 2 ? 'red' : 'black'}`}
                      style={{ '--stack-i': index } as CSSProperties}
                    />
                  ))}
                </span>
              </div>

              <div className="bj-bet-tools">
                <button
                  type="button"
                  className="btn sm"
                  disabled={!canClear}
                  onClick={() => {
                    sfx('click');
                    setStaged([]);
                  }}
                >
                  {t('bj.clear')}
                </button>
                <button
                  type="button"
                  className="btn sm"
                  disabled={!canClear}
                  onClick={() => {
                    sfx('click');
                    setStaged((current) => current.slice(0, -1));
                  }}
                >
                  {t('bj.undoBet')}
                </button>
                <button
                  type="button"
                  className="btn sm"
                  disabled={!canDoubleBet}
                  onClick={doubleBet}
                >
                  {t('bj.doubleBet')}
                </button>
                <button type="button" className="btn sm" disabled={!canRebet} onClick={rebet}>
                  {t('bj.rebet')}
                  {canRebet ? ` · ${formatCoins(lastBet)}` : ''}
                </button>
              </div>

              <button
                type="button"
                className="btn primary bj-deal"
                disabled={!canDeal}
                onClick={() => {
                  sfx('chip');
                  act({ t: 'bet', amount: betValue });
                  setStaged([]);
                }}
              >
                {t('bj.deal')} · {formatCoins(betValue)}
              </button>
            </div>
            <p className="hint">
              {t('bj.placeBet')} · {t('bj.betLimits', { min: state.minBet, max: formatCoins(state.maxBet) })}
            </p>
          </div>
        ) : null}

        {betting && mySeat.bet > 0 ? (
          <div className="row">
            <span className="dot" />
            <span className="muted">{t('common.waiting')}</span>
          </div>
        ) : null}

        {betting && chips < state.minBet && mySeat.bet === 0 ? (
          <span className="muted">{t('bj.sitOut')}</span>
        ) : null}

        {insurancePhase ? (
          insuranceOpen ? (
            <div className="btn-row">
              <button
                className="btn gold"
                disabled={chips < Math.floor(mySeat.bet / 2)}
                onClick={() => {
                  sfx('chip');
                  act({ t: 'insurance', take: true });
                }}
              >
                {t('bj.insurance')} · {formatCoins(Math.min(Math.floor(mySeat.bet / 2), chips))}
              </button>
              <button className="btn" onClick={() => act({ t: 'insurance', take: false })}>
                {t('bj.noInsurance')}
              </button>
            </div>
          ) : (
            <div className="row">
              <span className="dot" />
              <span className="muted">{t('bj.insuranceWaiting')}</span>
            </div>
          )
        ) : null}

        {state.phase === 'playing' ? (
          myTurn ? (
            <>
              <div className="btn-row bj-actions">
                <button className="btn primary bj-act-hit" onClick={() => act({ t: 'hit' })}>
                  {t('bj.hit')}
                  <kbd>H</kbd>
                </button>
                <button className="btn bj-act-stand" onClick={() => act({ t: 'stand' })}>
                  {t('bj.stand')}
                  <kbd>S</kbd>
                </button>
                <button
                  className="btn gold"
                  disabled={mySeat.cards.length !== 2 || mySeat.chips < mySeat.bet}
                  onClick={() => act({ t: 'double' })}
                >
                  {t('bj.double')}
                  <kbd>D</kbd>
                </button>
                <button
                  className="btn gold"
                  disabled={!splitAvailable}
                  onClick={() => {
                    sfx('chip');
                    act({ t: 'split' });
                  }}
                >
                  {t('bj.split')}
                  <kbd>P</kbd>
                </button>
                {surrenderAllowed ? (
                  <button className="btn ghost" onClick={() => act({ t: 'surrender' })}>
                    {t('bj.surrender')}
                  </button>
                ) : null}
              </div>
              <p className="hint bj-keys">{t('bj.keys')}</p>
            </>
          ) : (
            <div className="row">
              <span className="dot" />
              <span className="muted">{t('bj.waitingFor', { name: activeName })}</span>
            </div>
          )
        ) : null}

        {state.phase === 'roundEnd' ? (
          <div className="row">
            <span className="muted">
              {t('bj.dealer')} {dealerTotal}
              {dealerTotal > 21 ? ` — ${t('bj.dealerBust')}` : ''}
            </span>
            <span className="spacer" />
            {me === 0 ? (
              <button className="btn primary" onClick={() => act({ t: 'next' })}>
                {t('bj.nextRound')}
              </button>
            ) : (
              <span className="muted small">{t('common.waitingForHost')}</span>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
