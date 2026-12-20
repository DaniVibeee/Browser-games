import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useI18n } from '../../i18n';
import { formatCoins } from '../../chips/stats';
import type { GameViewProps } from '../core/types';
import { FlippableCard, PlayingCard } from '../../ui/PlayingCard';
import { GameBar } from '../../ui/GameBar';
import { sfx } from '../../sound/sound';
import type { BjAction, BjSeat, BjState } from './logic';
import { handValue } from './logic';

const BET_STEPS = [10, 25, 50, 100, 250, 500];

function seatTotal(seat: BjSeat) {
  return handValue(seat.cards).total;
}

export function BlackjackView({ state, me, act, cashOut, solo }: GameViewProps<BjState, BjAction>) {
  const { t } = useI18n();
  const [amount, setAmount] = useState(10);
  const [showStrategy, setShowStrategy] = useState(true);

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

  // Keyboard shortcuts: H = hit, S = stand, D = double (only on your turn).
  const myTurnNow = state.phase === 'playing' && state.turn === me;
  useEffect(() => {
    if (!myTurnNow) return;
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (key === 'h') act({ t: 'hit' });
      else if (key === 's') act({ t: 'stand' });
      else if (key === 'd') act({ t: 'double' });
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
  const bet = Math.min(Math.max(amount, state.minBet), Math.max(maxBet, state.minBet));
  const activeName = state.seats[state.turn]?.name ?? '';
  const insuranceOpen = insurancePhase && mySeat.bet > 0 && mySeat.status !== 'blackjack' && !mySeat.insuranceDecided;
  const surrenderAllowed = state.rules.surrender && mySeat.cards.length === 2 && !mySeat.doubled;

  const strategyHint = () => {
    if (mySeat.cards.length === 0) return '';
    const { total } = handValue(mySeat.cards);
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

        <div className="bj-seats">
          {state.seats.map((seat, i) => {
            const hv = handValue(seat.cards);
            const total = hv.total;
            const bust = total > 21 && seat.cards.length > 0;
            const isMe = i === me;
            return (
              <div
                key={i}
                className={[
                  'bj-seat',
                  state.turn === i && state.phase === 'playing' ? 'active' : '',
                  seat.status === 'gone' ? 'gone' : '',
                  isMe ? 'me' : '',
                  seat.result === 'win' ? 'win' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <div className="bj-seat-head">
                  <span className="who">{isMe ? t('common.you') : seat.name}</span>
                  <span className="chips">{formatCoins(seat.chips)}</span>
                </div>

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
                        <PlayingCard card={card} size="sm" />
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
                  <span className={`bj-total ${bust ? 'bad' : total === 21 && seat.cards.length === 2 ? 'hot' : ''} ${hv.soft ? 'soft' : 'hard'}`}>
                    {seat.cards.length ? total : ''}
                  </span>
                  {seat.status === 'blackjack' ? <span className="bj-flag hot">21</span> : null}
                  {bust ? <span className="bj-flag bad">✕</span> : null}
                  {seat.result ? (
                    <span className={`bj-result ${seat.result}`}>
                      {t(`bj.${seat.result}`)}
                      {seat.result === 'win' && seat.bet > 0 ? ` +${formatCoins(seat.bet)}` : ''}
                    </span>
                  ) : null}
                  {seat.status === 'gone' ? <span className="muted tiny">{t('common.gone')}</span> : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="panel controls">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <span className="muted small">{t('bj.strategyHint')}</span>
          <button className="btn sm" onClick={() => setShowStrategy((v) => !v)}>
            {showStrategy ? t('bj.strategyOn') : t('bj.strategyOff')}
          </button>
        </div>
        {showStrategy && mySeat ? (
          <p className="hint">{strategyHint()}</p>
        ) : null}
        {betting && mySeat.bet === 0 && chips >= state.minBet ? (
          <>
            <div className="field-label">{t('bj.bet')}</div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {BET_STEPS.filter((step) => step <= maxBet).map((step) => (
                <button
                  key={step}
                  className={`bj-chip ${step % 2 ? 'red' : 'black'}`}
                  onClick={() => setAmount(step)}
                >
                  {step}
                </button>
              ))}
              <button
                className={`bj-chip ${maxBet > 0 ? 'zero' : ''}`}
                onClick={() => setAmount(maxBet)}
              >
                {t('common.allIn')}
              </button>
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button
                className="btn primary"
                disabled={bet < state.minBet || bet > chips || bet > state.maxBet}
                onClick={() => {
                  sfx('chip');
                  act({ t: 'bet', amount: bet });
                }}
              >
                {t('bj.deal')} · {formatCoins(bet)}
              </button>
              <span className="muted small">
                {t('bj.betLimits', { min: state.minBet, max: formatCoins(state.maxBet) })}
              </span>
            </div>
          </>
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
            <div className="btn-row">
              <button className="btn primary" onClick={() => act({ t: 'hit' })}>
                {t('bj.hit')}
              </button>
              <button className="btn" onClick={() => act({ t: 'stand' })}>
                {t('bj.stand')}
              </button>
              <button
                className="btn gold"
                disabled={mySeat.cards.length !== 2 || mySeat.chips < mySeat.bet}
                onClick={() => act({ t: 'double' })}
              >
                {t('bj.double')}
              </button>
              {surrenderAllowed ? (
                <button className="btn ghost" onClick={() => act({ t: 'surrender' })}>
                  {t('bj.surrender')}
                </button>
              ) : null}
            </div>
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
