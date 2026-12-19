import { RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { useI18n, type Lang } from '../i18n';
import { usePrefs, type MotionPref } from '../settings/prefs';
import { Button } from './Button';
import { Modal } from './Modal';

const MOTIONS: MotionPref[] = ['full', 'fast', 'off'];

interface Props {
  open: boolean;
  onClose: () => void;
}

/** Global preferences: language, animation speed, sound, and Tetris input timing. */
export function SettingsModal({ open, onClose }: Props) {
  const { t, lang, setLang } = useI18n();
  const { prefs, update, reset } = usePrefs();

  const setLanguage = (next: Lang) => setLang(next);

  return (
    <Modal open={open} onClose={onClose} title={t('settings.title')} className="settings" closeLabel={t('common.close')}>
      <div className="settings-section">
        <div className="settings-row">
          <span className="label">{t('settings.language')}</span>
          <div className="seg" role="group" aria-label={t('settings.language')}>
            <button className={`seg-btn ${lang === 'bg' ? 'active' : ''}`} onClick={() => setLanguage('bg')}>
              Български
            </button>
            <button className={`seg-btn ${lang === 'en' ? 'active' : ''}`} onClick={() => setLanguage('en')}>
              English
            </button>
          </div>
        </div>

        <div className="settings-row">
          <span>
            <span className="label">{t('settings.motion')}</span>
            <div className="desc">{t('settings.motionDesc')}</div>
          </span>
          <div className="seg" role="group" aria-label={t('settings.motion')}>
            {MOTIONS.map((mode) => (
              <button
                key={mode}
                className={`seg-btn ${prefs.motion === mode ? 'active' : ''}`}
                onClick={() => update('motion', mode)}
              >
                {t(`settings.motion.${mode}`)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-row">
          <span>
            <span className="label">{t('settings.sound')}</span>
            <div className="desc">{t('settings.soundDesc')}</div>
          </span>
          <Button
            size="sm"
            variant={prefs.sound ? 'primary' : 'default'}
            icon={prefs.sound ? <Volume2 size={16} /> : <VolumeX size={16} />}
            aria-pressed={prefs.sound}
            onClick={() => update('sound', !prefs.sound)}
          >
            {prefs.sound ? t('settings.soundOn') : t('settings.soundOff')}
          </Button>
        </div>

        <div className="settings-row">
          <label htmlFor="pref-volume">{t('settings.volume')}</label>
          <div className="settings-range">
            <input
              id="pref-volume"
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(prefs.volume * 100)}
              disabled={!prefs.sound}
              onChange={(event) => update('volume', Number(event.target.value) / 100)}
            />
            <output>{Math.round(prefs.volume * 100)}%</output>
          </div>
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-row">
          <span>
            <span className="label">{t('settings.das')}</span>
            <div className="desc">{t('settings.dasDesc')}</div>
          </span>
          <div className="settings-range">
            <input
              id="pref-das"
              type="range"
              min={40}
              max={300}
              step={5}
              value={prefs.das}
              onChange={(event) => update('das', Number(event.target.value))}
            />
            <output>{prefs.das} ms</output>
          </div>
        </div>

        <div className="settings-row">
          <span>
            <span className="label">{t('settings.arr')}</span>
            <div className="desc">{t('settings.arrDesc')}</div>
          </span>
          <div className="settings-range">
            <input
              id="pref-arr"
              type="range"
              min={0}
              max={120}
              step={4}
              value={prefs.arr}
              onChange={(event) => update('arr', Number(event.target.value))}
            />
            <output>{prefs.arr === 0 ? t('tet.instant') : `${prefs.arr} ms`}</output>
          </div>
        </div>
      </div>

      <div className="modal-actions">
        <Button variant="ghost" icon={<RotateCcw size={16} />} onClick={reset}>
          {t('settings.reset')}
        </Button>
        <Button variant="primary" onClick={onClose}>
          {t('common.ok')}
        </Button>
      </div>
      <p className="hint">{t('settings.footer')}</p>
    </Modal>
  );
}
