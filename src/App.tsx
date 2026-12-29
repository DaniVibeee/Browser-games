import { useEffect, useState } from 'react';
import type { GameId, SessionConfig } from './types';
import { getGame } from './games/registry';
import { Header } from './ui/Header';
import { Home } from './screens/Home';
import { Setup } from './screens/Setup';
import { Play } from './screens/Play';
import { usePrefs } from './settings/prefs';
import { configureSound, unlockAudio } from './sound/sound';

type Route =
  | { name: 'home' }
  | { name: 'setup'; id: GameId }
  | { name: 'play'; config: SessionConfig; runId: number };

export function App() {
  const [route, setRoute] = useState<Route>({ name: 'home' });
  const { prefs } = usePrefs();

  // Every screen change starts at the top (Setup screens are long; pressing
  // Play at the bottom must not leave the game scrolled halfway down).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);

  // Keep the synth in sync with the stored sound preferences.
  useEffect(() => {
    configureSound({ enabled: prefs.sound, volume: prefs.volume });
  }, [prefs.sound, prefs.volume]);

  // Audio is only allowed to start after the first real user gesture.
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const goHome = () => setRoute({ name: 'home' });
  const goSetup = (id: GameId) => setRoute({ name: 'setup', id });

  const playAgain = () => {
    if (route.name !== 'play') return;
    const config = route.config;
    if (config.mode !== 'solo') {
      goSetup(config.gameId);
      return;
    }
    setRoute({ name: 'play', config, runId: Date.now() });
  };

  return (
    <div className="app">
      <Header onHome={goHome} />

      {route.name === 'home' ? <Home onPick={goSetup} /> : null}

      {route.name === 'setup' ? (
        <Setup
          key={route.id}
          entry={getGame(route.id)}
          onStart={(config) => setRoute({ name: 'play', config, runId: Date.now() })}
          onBack={goHome}
        />
      ) : null}

      {route.name === 'play' ? (
        <Play
          key={route.runId}
          entry={getGame(route.config.gameId)}
          config={route.config}
          onExit={goHome}
          onAgain={playAgain}
        />
      ) : null}
    </div>
  );
}
