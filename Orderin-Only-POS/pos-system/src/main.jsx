import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./theme.css";
import App from "./App.jsx";
import './mobile-fixes.css';
import { AppErrorBoundary, OfflineBanner } from "./components/AppStatus/AppStatus";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <AppErrorBoundary>
      <OfflineBanner />
      <App />
    </AppErrorBoundary>
    </BrowserRouter>
  </StrictMode>
);
