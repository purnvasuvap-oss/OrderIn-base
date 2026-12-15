import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./App.css";
import "./responsive.css";
// Maroon modern UI — loaded last so it can restyle every page.
import "./theme/maroonModern.css";
import './theme/staffFeatures.css';
import './mobile-fixes.css';
import { startTableLabels } from './utils/tableLabels';
import { AppErrorBoundary, OfflineBanner, ConfigGate } from "./components/AppStatus/AppStatus";
import { APP_ENV } from "./config/appEnv";

// Phone card layout for the menu and inventory tables (see utils/tableLabels.js).
startTableLabels();

const rootContainer = document.getElementById("root");

// Only create root if it hasn't been created yet
if (!rootContainer._root) {
  rootContainer._root = ReactDOM.createRoot(rootContainer);
}

// Direct render — no ImgBB startup requirement anymore
rootContainer._root.render(
  <React.StrictMode>
    <ConfigGate missing={[...APP_ENV.missingFirebase, ...APP_ENV.missingRestaurant]}>
    <AppErrorBoundary>
      <OfflineBanner />
      <App />
    </AppErrorBoundary>
  </ConfigGate>
  </React.StrictMode>
);
