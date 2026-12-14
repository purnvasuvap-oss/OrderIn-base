// src/pages/MenuLogin.js
import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { verifySectionPasscode, getAuthInfo } from "../firebase";
import routes from "../routes";
import useRestaurantName from "../hooks/useRestaurantName";
import notify from "../utils/notify";

export default function MenuLogin() {
  const restaurantName = useRestaurantName();
  const [pin, setPin] = useState("");
  const [authInfo, setAuthInfo] = useState({ isAnonymousSignedIn: false, lastAuthError: null });
  const navigate = useNavigate();

  React.useEffect(() => {
    sessionStorage.removeItem("menuAuth");
    localStorage.removeItem("menuAuth");
    // initial check
    setAuthInfo(getAuthInfo());
    // re-check after a short delay to catch async anonymous sign-in result
    const t = setTimeout(() => setAuthInfo(getAuthInfo()), 1200);
    return () => clearTimeout(t);
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const isValid = await verifySectionPasscode("menuAccess", pin);
      if (isValid) {
        sessionStorage.setItem("menuAuth", "true");
        navigate(routes.menu, { replace: true });
      } else {
        notify("Wrong Passcode");
      }
    } catch (error) {
      console.error("Error during menu login:", error);
      notify("Login failed. Please try again.");
    }
  };

  return (
    <div className="sub-login">
      {/* Left branding column */}
      <aside className="sub-login-left" aria-hidden="false">
        <div className="sub-brand-section">
          <img src="/images/OrderIn.png" alt="OrderIn logo" className="sub-orderin-logo" />
          <div className="sub-by-row">
            <span className="sub-by-text">by</span>
            <p className="sub-company-name-text">PurnVasu Tech Solutions Pvt. Ltd.</p>
          </div>
        </div>

        <div className="sub-illustration">
          <div className="sub-circle-outer" aria-hidden="true">
            <div className="sub-circle-inner" aria-hidden="true"></div>
            <div className="sub-food-img" aria-hidden="true">
              <span></span>
              <span></span>
              <span></span>
            </div>
          </div>
          <p className="sub-tagline">Personalized Restaurant<br/>Control Unit</p>
        </div>
      </aside>

      {/* Right content */}
      <main className="sub-login-right">
        <header className="sub-login-header">
          {restaurantName && <h2 className="sub-restaurant-name">{restaurantName}</h2>}
          <p className="sub-welcome-text">{restaurantName ? `Welcome to ${restaurantName}` : "Welcome"}</p>
        </header>

        <section className="sub-login-card" aria-label="login form">
          <h3>Menu Section Login</h3>
          <p className="sub">To your account to continue</p>



          <form onSubmit={handleSubmit} className="sub-login-form">
            <label className="sub-sr-only" htmlFor="pin">PIN</label>
            <input
              id="pin"
              name="pin"
              type="password"
              placeholder="Enter PIN"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              required
            />

            <button type="submit" className="sub-primary-cta">Enter</button>
            <button
              type="button"
              className="sub-dashboard-back"
              onClick={() => navigate(routes.dashboard, { replace: true })}
            >
              Back to Dashboard
            </button>
          </form>
        </section>

        <div className="sub-contact-info">
          <p>
            Contact PurnVasu for queries:<br/>
            Email: <strong><a href="mailto:purnvasu.vap@gmail.com" style={{ color: "inherit" }}>purnvasu.vap@gmail.com</a></strong>
          </p>
        </div>
      </main>

      <div className="sub-red-blob" aria-hidden="true"></div>
    </div>
  );
}
