import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import './theme/maroonModern.css';
import App from './App';
import { CartProvider } from './context/CartContext';
import reportWebVitals from './reportWebVitals';
import './mobile-fixes.css';
import './responsive-floor.css';
import { AppErrorBoundary, OfflineBanner, ConfigGate } from "./components/AppStatus/AppStatus";
import { APP_ENV } from "./config/appEnv";

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <ConfigGate missing={[...APP_ENV.missingFirebase, ...APP_ENV.missingRestaurant]}>
    <CartProvider>
      <AppErrorBoundary>
      <OfflineBanner />
      <App />
    </AppErrorBoundary>
    </CartProvider>
  </ConfigGate>
  </React.StrictMode>
);

// If you want to start measuring performance in your app, pass a function
// to log results (for example: reportWebVitals(console.log))
// or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
reportWebVitals();
