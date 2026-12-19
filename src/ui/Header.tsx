import { useState } from 'react';
import { Coins, Settings, Volume2, VolumeX } from 'lucide-react';
import { useI18n } from '../i18n';
import { usePrefs } from '../settings/prefs';
import { sfx } from '../sound/sound';
import { Tooltip } from './Tooltip';
import { SettingsModal } from './SettingsModal';

export function Header({ onHome }: { onHome: () => void }) {
  const { t, toggle } = useI18n();
  const { prefs, update } = usePrefs();
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <header className="header">
      <button className="brand" onClick={onHome} title={t('common.menu')} aria-label={t('app.name')}>
        <span className="brand-mark" aria-hidden>
          <Coins />
        </span>
        <span className="brand-text" aria-hidden>
          {t('app.name')}
        </span>
      </button>

      <div className="header-right">
        <Tooltip label={prefs.sound ? t('header.soundOn') : t('header.soundOff')}>
          <button
            className={`icon-btn ${prefs.sound ? '' : 'off'}`}
            aria-label={prefs.sound ? t('header.soundOn') : t('header.soundOff')}
            aria-pressed={prefs.sound}
            onClick={() => {
              update('sound', !prefs.sound);
              sfx('click');
            }}
          >
            {prefs.sound ? <Volume2 size={17} /> : <VolumeX size={17} />}
          </button>
        </Tooltip>

        <Tooltip label={t('header.settings')}>
          <button
            className="icon-btn"
            aria-label={t('header.settings')}
            onClick={() => {
              sfx('click');
              setSettingsOpen(true);
            }}
          >
            <Settings size={17} />
          </button>
        </Tooltip>

        <button className="lang-btn" onClick={toggle} title={t('settings.language')}>
          {t('lang.switch')}
        </button>
      </div>

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </header>
  );
}
