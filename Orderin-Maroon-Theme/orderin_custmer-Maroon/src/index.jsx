import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import './theme/maroonModern.css';
import App from './App';
import { CartProvider } from './context/CartContext';
import reportWebVitals from './reportWebVitals';
import './mobile-fixes.css';
import { AppErrorBoundary, OfflineBanner } from "./components/AppStatus/AppStatus";

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <CartProvider>
      <AppErrorBoundary>
      <OfflineBanner />
      <App />
    </AppErrorBoundary>
    </CartProvider>
  </React.StrictMode>
);

// If you want to start measuring performance in your app, pass a function
// to log results (for example: reportWebVitals(console.log))
// or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
reportWebVitals();
