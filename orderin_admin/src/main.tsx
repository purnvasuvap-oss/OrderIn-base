import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import './mobile-fixes.css';
import { AppErrorBoundary, OfflineBanner, ConfigGate } from './components/AppStatus'
import { APP_ENV } from './config/appEnv';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigGate missing={APP_ENV.missingFirebase}>
    <AppErrorBoundary>
      <OfflineBanner />
      <App />
    </AppErrorBoundary>
  </ConfigGate>
  </StrictMode>,
)
