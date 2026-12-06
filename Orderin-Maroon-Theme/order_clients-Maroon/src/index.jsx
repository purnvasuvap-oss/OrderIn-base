import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./App.css";
import "./responsive.css";
// Maroon modern UI — loaded last so it can restyle every page.
import "./theme/maroonModern.css";
import './mobile-fixes.css';
import { AppErrorBoundary, OfflineBanner } from "./components/AppStatus/AppStatus";

const rootContainer = document.getElementById("root");

// Only create root if it hasn't been created yet
if (!rootContainer._root) {
  rootContainer._root = ReactDOM.createRoot(rootContainer);
}

// Direct render — no ImgBB startup requirement anymore
rootContainer._root.render(
  <React.StrictMode>
    <AppErrorBoundary>
      <OfflineBanner />
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
