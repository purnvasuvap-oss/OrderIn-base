// GENERATED from shared/customer/review/ReviewPage.jsx by scripts/sync-shared.js. Do not edit this copy.

import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTableNumber } from "../hooks/useTableNumber";
import { useCart } from "../context/CartContext";
import { googleReviewUrl, loadGooglePlaceId } from "./googleReview";
import { AlreadyReviewedError, hasCustomerReviewed, readLoggedInUser, saveCustomerReview } from "./reviewService";
import "../payments/PaymentSuccess.css";
import "./ReviewPage.css";
import { useT } from "../i18n/i18n";

const LABEL_KEYS = ["", "review.l1", "review.l2", "review.l3", "review.l4", "review.l5"];

/**
 * Shown after the order is complete and before the bill.
 * The diner can leave their one review or skip; either way they go on to the
 * bill. Customers who have already reviewed (or aren't logged in) go straight
 * to the bill.
 *
 * TODO F6: after saving, if the restaurant has a Google place ID, ask
 * "Share on Google?" whatever the rating (never only for good ones).
 * Source: shared/customer/review/ReviewPage.jsx (synced into each app).
 */
function ReviewPage() {
  const { t } = useT();
  const navigate = useNavigate();
  const { getPathWithTable } = useTableNumber();
  const { orderHistory } = useCart();
  const [checking, setChecking] = useState(true);
  const [stars, setStars] = useState(0);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [placeId, setPlaceId] = useState(null);
  const [askGoogle, setAskGoogle] = useState(false);
  const [copied, setCopied] = useState(false);

  const user = readLoggedInUser();
  const phone = user && user.phone;
  const goToBill = () => navigate(getPathWithTable("/bill"), { replace: true });

  useEffect(() => {
    let alive = true;
    if (!phone) {
      goToBill();
      return undefined;
    }
    loadGooglePlaceId().then((id) => alive && setPlaceId(id));
    hasCustomerReviewed(phone)
      .then((done) => {
        if (!alive) return;
        if (done) goToBill();
        else setChecking(false);
      })
      .catch(() => {
        // Can't check right now: still offer the review; saving re-checks.
        if (alive) setChecking(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone]);

  const latestOrderId = () => {
    try {
      const fromStorage = localStorage.getItem("orderin_countercode_orderId") || localStorage.getItem("orderin_orderId");
      return fromStorage || (Array.isArray(orderHistory) && orderHistory.length ? orderHistory[orderHistory.length - 1].id : null);
    } catch (e) {
      return null;
    }
  };

  const submit = async () => {
    setError("");
    setSaving(true);
    try {
      await saveCustomerReview(phone, { stars, text, orderId: latestOrderId() });
      if (placeId) {
        // Same question for 1 star and for 5 stars.
        setAskGoogle(true);
        setSaving(false);
        return;
      }
      goToBill();
    } catch (e) {
      if (e instanceof AlreadyReviewedError) {
        goToBill();
        return;
      }
      setError(e.message || t("review.saveFailed"));
      setSaving(false);
    }
  };

  const shareOnGoogle = async () => {
    if (text.trim()) {
      try {
        await navigator.clipboard.writeText(text.trim());
        setCopied(true);
      } catch {
        /* no clipboard: the diner types it */
      }
    }
    window.open(googleReviewUrl(placeId), "_blank", "noopener,noreferrer");
  };

  if (askGoogle) {
    return (
      <div className="payment-success-container">
        <div className="success-card review-card">
          <h2>{t("review.thanks")}</h2>
          <p className="review-sub">{t("review.askGoogle")}</p>
          {copied && <p className="review-label" role="status">{t("review.copied")}</p>}
          <button type="button" className="view-bill-btn" onClick={shareOnGoogle}>
            {t("review.shareGoogle")}
          </button>
          <button type="button" className="back-home-btn" onClick={goToBill}>
            {copied ? t("review.done") : t("review.noThanks")}
          </button>
        </div>
      </div>
    );
  }

  if (checking) {
    return (
      <div className="payment-success-container">
        <div className="success-card review-card">
          <p className="order-id">{t("review.loading")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="payment-success-container">
      <div className="success-card review-card">
        <h2>{t("review.title")}</h2>
        <p className="review-sub">{t("review.sub")}</p>

        <div className="review-stars" role="radiogroup" aria-label={t("review.rating")}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={stars === n}
              aria-label={n > 1 ? t("review.stars", { n }) : t("review.star")}
              className={`review-star ${stars >= n ? "on" : ""}`}
              onClick={() => setStars(n)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 .587l3.668 7.431 8.2 1.192-5.934 5.787 1.4 8.168L12 18.896l-7.334 3.87 1.4-8.168L.132 9.21l8.2-1.192z" />
              </svg>
            </button>
          ))}
        </div>
        <p className="review-label" aria-live="polite">{LABEL_KEYS[stars] ? t(LABEL_KEYS[stars]) : " "}</p>

        <label className="review-text">
          <span>{t("review.add")}</span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1000} placeholder={t("review.placeholder")} />
        </label>

        {error && (
          <p className="review-error" role="alert">
            {error}
          </p>
        )}

        <button type="button" className="view-bill-btn" disabled={!stars || saving} onClick={submit}>
          {saving ? t("review.saving") : t("review.submit")}
        </button>
        <button type="button" className="back-home-btn" disabled={saving} onClick={goToBill}>
          {t("review.skip")}
        </button>
      </div>
    </div>
  );
}

export default ReviewPage;
