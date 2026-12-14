// GENERATED from shared/customer/ServiceRequestButton.jsx by scripts/sync-shared.js. Do not edit this copy.

// Floating "Need help?" button: call a waiter, ask for the bill, or water.
// Source: shared/customer/ServiceRequestButton.jsx.
import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTableNumber } from '../hooks/useTableNumber';
import { db } from '../firebaseConfig';
import { DEFAULT_RESTAURANT_ID } from '../config/restaurant';
import { REQUEST_TYPES, sendServiceRequest } from '../utils/serviceRequests';
import notify from '../utils/notify';
import { useT } from '../i18n/i18n';

const COOLDOWN_MS = 60 * 1000;

// The button floats bottom-right. These controls sit in that same spot
// on some pages (menu filter button, Maroon's cart bar, the item page's
// bottom bar, the cart's clear button, and the cart total, checkout button
// and Place Order button as the page scrolls under the bubble), so the button
// moves up above them instead of covering them. While a filter sheet is open
// it hides.
const BASE_BOTTOM = 88;
const GAP = 12;
const SIDE = 16;
export const AVOID_SELECTOR = [
  '.filter-fab', '.mx-cart-bar', '.bottom-bar', '.clear-cart-fab',
  // Cart: every bill line (subtotal, platform charge, GST, grand total; Red:
  // .cart-total-row) and the checkout button. Avoiding only the grand total
  // lifted the bubble straight onto the GST amount (Olive, 390px).
  '.summary-row', '.cart-total-row', '.checkout-btn',
  // Payments: the total and the Place Order button.
  '.billing-total', '.place-order-btn',
].join(', ');
// Never lift the button past the middle of the screen; above that it would
// cover the content people are reading instead.
const MAX_LIFT_SHARE = 0.5;
// Phones get a round 44px icon instead of the wide pill on every page: the
// pill covered a dish's price on the menu (Maroon, Coke, 390px).
export const COMPACT_MAX_WIDTH = 480;

/** Whether the bubble should shrink to a round icon. Pure, for tests. */
export function isCompactHelp(pathname, viewportWidth) {
  return viewportWidth <= COMPACT_MAX_WIDTH;
}

// What the bubble should also keep clear of on any page: prices, dish and
// item names, headings and anything you can tap (add buttons, steppers,
// links). Unlike AVOID_SELECTOR these scroll past all the time, so the bubble
// only moves for them once scrolling stops.
export const CLEAR_SELECTOR = [
  'button', 'a[href]', 'input', 'select', 'textarea', '[role="button"]', 'label',
  'h1', 'h2', 'h3', 'h4',
  '[class*="price"]', '[class*="Price"]', '[class*="title"]', '[class*="name"]', '[class*="total"]',
].join(', ');
// Anything taller than this is a card or a section, not a price or a button.
const CLEAR_MAX_HEIGHT = 120;
const STEP = 8;

const hits = (r, box) => r.width > 0 && r.height > 0
  && r.right > box.left && r.left < box.right && r.top < box.bottom && r.bottom > box.top;

/**
 * Where to put the bubble so it covers none of `softRects` (prices, names,
 * buttons) and none of the bars in `rects`. Starts at helpButtonBottom()'s
 * spot and climbs in small steps, never past the middle of the screen; if
 * nothing up to there is clear, keeps the spot that covers the least. Pure.
 */
export function helpButtonClearBottom(rects, softRects, opts) {
  const { viewportWidth, viewportHeight, buttonWidth = 140, buttonHeight = 48 } = opts;
  const start = helpButtonBottom(rects, opts);
  const soft = softRects.filter((r) => r.height <= CLEAR_MAX_HEIGHT && r.width < viewportWidth * 0.95);
  const left = viewportWidth - SIDE - buttonWidth;
  let best = { bottom: start, cover: Infinity };
  for (let bottom = start; bottom <= viewportHeight * MAX_LIFT_SHARE; bottom += STEP) {
    const box = { left: left - 4, right: viewportWidth - SIDE + 4, top: viewportHeight - bottom - buttonHeight - 4, bottom: viewportHeight - bottom + 4 };
    if (rects.some((r) => hits(r, box))) continue;
    const cover = soft.filter((r) => hits(r, box))
      .reduce((sum, r) => sum + (Math.min(r.right, box.right) - Math.max(r.left, box.left)) * (Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top)), 0);
    if (cover === 0) return bottom;
    if (cover < best.cover) best = { bottom, cover };
  }
  return best.bottom;
}
export const HIDE_SELECTOR = '.filter-sheet';

/**
 * How far from the bottom of the screen the button should sit so it clears
 * every rect in `rects` that would otherwise sit under it. Pure, for tests.
 */
export function helpButtonBottom(rects, { viewportWidth, viewportHeight, buttonWidth = 140, buttonHeight = 48 }) {
  const left = viewportWidth - SIDE - buttonWidth;
  let bottom = BASE_BOTTOM;
  // Lifting above one control can bring the button onto another, so repeat.
  for (let pass = 0; pass < rects.length; pass += 1) {
    const top = viewportHeight - bottom - buttonHeight;
    const lower = viewportHeight - bottom;
    const hit = rects.filter((r) => r.width > 0 && r.height > 0
      && r.right > left && r.left < viewportWidth - SIDE
      && r.top < lower && r.bottom > top);
    if (!hit.length) break;
    const next = Math.max(bottom, ...hit.map((r) => Math.ceil(viewportHeight - r.top + GAP)));
    if (next > viewportHeight * MAX_LIFT_SHARE) break;
    bottom = next;
  }
  return bottom;
}

// Pages where the button would get in the way or makes no sense.
const HIDDEN_ON = [/^\/$/, /^\/login/, /^\/online-payment/, /^\/payment/, /^\/counter-code/, /^\/public/, /^\/review/];

const isSignedIn = () => {
  try {
    return Boolean(JSON.parse(localStorage.getItem('user') || 'null'));
  } catch {
    return false;
  }
};

export default function ServiceRequestButton() {
  const { t } = useT();
  const { pathname } = useLocation();
  const { tableNumber: table } = useTableNumber();
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(null);
  const [sentAt, setSentAt] = useState({});
  const menuRef = useRef(null);
  const buttonRef = useRef(null);
  const [place, setPlace] = useState({ bottom: BASE_BOTTOM, hidden: false, compact: false });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    let frame = 0;
    let idle = 0;
    const measure = () => {
      frame = 0;
      const own = buttonRef.current?.parentElement;
      const btn = buttonRef.current?.getBoundingClientRect();
      const rects = [...document.querySelectorAll(AVOID_SELECTOR)].map((el) => el.getBoundingClientRect());
      const compactNow = isCompactHelp(window.location.pathname, window.innerWidth);
      const size = {
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        // The size it will have, so a pill-to-icon switch does not jump twice.
        buttonWidth: compactNow ? 44 : (btn?.width || 140),
        buttonHeight: compactNow ? 44 : (btn?.height || 48),
      };
      const low = window.innerHeight * (1 - MAX_LIFT_SHARE) - 60;
      const soft = [...document.querySelectorAll(CLEAR_SELECTOR)]
        .filter((el) => !own?.contains(el))
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.bottom > low && r.right > window.innerWidth - SIDE - size.buttonWidth - 8);
      const bottom = helpButtonClearBottom(rects, soft, size);
      const hidden = Boolean(document.querySelector(HIDE_SELECTOR));
      const compact = isCompactHelp(window.location.pathname, window.innerWidth);
      setPlace((p) => (p.bottom === bottom && p.hidden === hidden && p.compact === compact
        ? p : { bottom, hidden, compact }));
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    // While the page scrolls the bubble keeps still (moving with every frame
    // would make it jump around); it settles on a clear spot once it stops.
    const afterScroll = () => { clearTimeout(idle); idle = setTimeout(schedule, 140); };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    window.addEventListener('resize', schedule);
    // Totals and buttons in the page flow move under the bubble on scroll.
    window.addEventListener('scroll', afterScroll, { passive: true, capture: true });
    // Bars that slide in settle only when their animation ends.
    document.addEventListener('animationend', schedule, true);
    document.addEventListener('transitionend', schedule, true);
    schedule();
    const late = setTimeout(schedule, 400);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', afterScroll, { capture: true });
      clearTimeout(idle);
      document.removeEventListener('animationend', schedule, true);
      document.removeEventListener('transitionend', schedule, true);
      clearTimeout(late);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    menuRef.current?.querySelector('button')?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!table || HIDDEN_ON.some((re) => re.test(pathname)) || !isSignedIn()) return null;

  const send = async (type) => {
    if (sentAt[type] && Date.now() - sentAt[type] < COOLDOWN_MS) {
      notify(t('help.already'), 'info');
      return;
    }
    setSending(type);
    try {
      let phone = null;
      try {
        phone = JSON.parse(localStorage.getItem('user') || 'null')?.phoneNumber || null;
      } catch {
        phone = null;
      }
      await sendServiceRequest(db, DEFAULT_RESTAURANT_ID, { table, type, phone });
      setSentAt((s) => ({ ...s, [type]: Date.now() }));
      notify(t('help.sent', { request: t(`help.${type}`), table }), 'success');
      setOpen(false);
    } catch (err) {
      if (err?.code === 'permission-denied') {
        // Someone at this table already asked and staff haven't answered yet.
        notify(t('help.already'), 'info');
        setOpen(false);
        return;
      }
      notify(t('help.failed', { error: err.message }), 'error');
    } finally {
      setSending(null);
    }
  };

  const base = {
    position: 'fixed',
    right: SIDE,
    bottom: place.bottom,
    zIndex: 1500,
    transition: 'bottom 180ms ease-out',
    fontFamily: 'inherit',
  };

  if (place.hidden) return null;

  return (
    <div style={base} data-testid="service-request">
      {open && (
        <div
          ref={menuRef}
          id="service-request-menu"
          role="menu"
          aria-label={t('help.menuLabel', { table })}
          style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 8, alignItems: 'flex-end' }}
        >
          {Object.entries(REQUEST_TYPES).map(([type, label]) => (
            <button
              key={type}
              type="button"
              role="menuitem"
              disabled={sending !== null}
              onClick={() => send(type)}
              style={{ minHeight: 44, padding: '10px 16px', borderRadius: 999, border: '1px solid rgba(0,0,0,.15)', background: '#fff', color: '#111', fontWeight: 600, boxShadow: '0 4px 14px rgba(0,0,0,.18)', cursor: 'pointer' }}
            >
              {sending === type ? t('help.sending') : t(`help.${type}`)}
            </button>
          ))}
        </div>
      )}
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="service-request-menu"
        onClick={() => setOpen((v) => !v)}
        aria-label={place.compact ? (open ? t('help.close') : t('help.open')) : undefined}
        title={place.compact ? t('help.open') : undefined}
        style={place.compact && !open
          ? { width: 44, height: 44, padding: 0, borderRadius: '50%', border: 0, background: '#111827', color: '#fff', fontWeight: 800, fontSize: 20, lineHeight: 1, boxShadow: '0 6px 20px rgba(0,0,0,.3)', cursor: 'pointer' }
          : { minHeight: 48, padding: '12px 18px', borderRadius: 999, border: 0, background: '#111827', color: '#fff', fontWeight: 700, boxShadow: '0 6px 20px rgba(0,0,0,.3)', cursor: 'pointer' }}
      >
        {place.compact && !open ? <span aria-hidden="true">?</span> : (open ? t('help.close') : t('help.open'))}
      </button>
    </div>
  );
}
