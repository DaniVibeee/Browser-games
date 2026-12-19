import { createRoot } from 'react-dom/client';
import { I18nProvider } from './i18n';
import { PrefsProvider } from './settings/prefs';
import { ToastProvider } from './ui/Toast';
import { App } from './App';
import './fonts.css';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('Root element missing');

// No StrictMode on purpose: game sessions own real side effects
// (peer connections, timers) and must mount exactly once.
createRoot(container).render(
  <PrefsProvider>
    <I18nProvider>
      <ToastProvider>
        <App />
      </ToastProvider>
    </I18nProvider>
  </PrefsProvider>,
);
