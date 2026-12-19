import type { CSSProperties } from 'react';
import { useI18n } from '../i18n';
import type { GameId } from '../types';
import { GAMES, isReady } from '../games/registry';
import { GameIcon } from '../ui/GameIcon';
import { sfx } from '../sound/sound';

export function Home({ onPick }: { onPick: (id: GameId) => void }) {
  const { t } = useI18n();

  return (
    <main className="main">
      <div className="home-head">
        <div className="home-eyebrow">{t('app.tagline')}</div>
        <h1>{t('home.title')}</h1>
        <p>{t('home.subtitle')}</p>
      </div>

      <div className="game-grid">
        {GAMES.map((entry, index) => {
          const ready = isReady(entry);
          const { meta } = entry;
          const moneyKey =
            meta.money === 'bet'
              ? 'home.money.bet'
              : meta.money === 'pot'
                ? 'home.money.pot'
                : meta.money === 'earn'
                  ? 'home.money.earn'
                  : 'home.money.none';

          const players =
            meta.maxPlayers === 1
              ? t('home.playersOne')
              : meta.minPlayers === meta.maxPlayers
                ? t('home.players2')
                : t('home.playersRange', { n: meta.maxPlayers });

          return (
            <button
              key={meta.id}
              className="game-card"
              onClick={() => {
                if (!ready) return;
                sfx('click');
                onPick(meta.id);
              }}
              disabled={!ready}
              style={{ '--card-accent': meta.accent, '--i': index, opacity: ready ? 1 : 0.45 } as CSSProperties}
            >
              <span className={`badge ${meta.money}`}>{t(moneyKey)}</span>
              <span className="icon">
                <GameIcon id={meta.id} size={22} />
              </span>
              <h2>{t(meta.titleKey)}</h2>
              <span className="tag">{players}</span>
            </button>
          );
        })}
      </div>

      <p className="foot-note">{t('home.footer')}</p>
    </main>
  );
}
