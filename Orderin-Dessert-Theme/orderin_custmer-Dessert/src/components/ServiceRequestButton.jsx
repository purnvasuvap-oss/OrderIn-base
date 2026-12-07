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
    right: 16,
    bottom: 88,
    zIndex: 1500,
    fontFamily: 'inherit',
  };

  return (
    <div style={base}>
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
        style={{ minHeight: 48, padding: '12px 18px', borderRadius: 999, border: 0, background: '#111827', color: '#fff', fontWeight: 700, boxShadow: '0 6px 20px rgba(0,0,0,.3)', cursor: 'pointer' }}
      >
        {open ? t('help.close') : t('help.open')}
      </button>
    </div>
  );
}
