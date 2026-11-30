import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { App } from './App';
import { ThemeProvider } from './theme/ThemeProvider';
import { yandexSyncService } from './services/yandexSync';
import { notificationService } from './services/notificationService';
import './index.css';

// Initialize OneSignal Push Notifications
notificationService.init();

// Auto-reload PWA once when a new Service Worker takes control
if ('serviceWorker' in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!refreshing) {
      refreshing = true;
      window.location.reload();
    }
  });
}

// Intercept Yandex OAuth token from hash before React HashRouter attempts to parse it as a route
yandexSyncService.handleAuthCallback();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </HashRouter>
  </React.StrictMode>
);
