// GENERATED from shared/customer/SplitBill.jsx by scripts/sync-shared.js. Do not edit this copy.

// Split-bill calculator shown under the bill. Source: shared/customer/SplitBill.jsx.
// It only works out each person's share; the bill is still paid as one.
import React, { useId, useState } from 'react';
import { useT } from '../i18n/i18n';

/** Splits a total (in rupees) into n shares that add up exactly, paise-accurate. */
export const splitAmounts = (total, people, { wholeRupees = false } = {}) => {
  const n = Math.max(1, Math.min(50, Math.floor(Number(people) || 1)));
  const unit = wholeRupees ? 100 : 1;
  const totalMinor = Math.round((Number(total) || 0) * 100);
  const base = Math.floor(totalMinor / n / unit) * unit;
  const shares = Array.from({ length: n }, () => base);
  let rest = totalMinor - base * n;
  for (let i = 0; rest > 0; i = (i + 1) % n) {
    const add = Math.min(unit, rest);
    shares[i] += add;
    rest -= add;
  }
  return shares.map((m) => m / 100);
};

export default function SplitBill({ total, paymentMethod }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState(2);
  const id = useId();
  const cash = paymentMethod === 'Cash';
  const shares = splitAmounts(total, people, { wholeRupees: cash });
  const same = shares.every((s) => s === shares[0]);
  return (
    <div className="split-bill" style={{ marginTop: 12 }}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => setOpen((v) => !v)}
        style={{ minHeight: 40, padding: '8px 14px', borderRadius: 8, border: '1px solid currentColor', background: 'transparent', color: 'inherit', fontWeight: 600, cursor: 'pointer' }}
      >
        {open ? t('split.hide') : t('split.show')}
      </button>
      {open && (
        <div id={`${id}-panel`} style={{ marginTop: 8 }}>
          <label htmlFor={`${id}-people`} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {t('split.people')}
            <button type="button" aria-label={t('split.fewer')} onClick={() => setPeople((p) => Math.max(2, p - 1))} style={{ minWidth: 36, minHeight: 36 }}>−</button>
            <input
              id={`${id}-people`}
              type="number"
              inputMode="numeric"
              min={2}
              max={50}
              value={people}
              onChange={(e) => setPeople(Math.max(2, Math.min(50, Number(e.target.value) || 2)))}
              style={{ width: 56, textAlign: 'center', minHeight: 36 }}
            />
            <button type="button" aria-label={t('split.more')} onClick={() => setPeople((p) => Math.min(50, p + 1))} style={{ minWidth: 36, minHeight: 36 }}>+</button>
          </label>
          <p aria-live="polite" style={{ margin: '8px 0 0' }}>
            {same
              ? t('split.each', { amount: `₹${shares[0].toFixed(2)}` })
              : t('split.uneven', {
                n1: shares.filter((s) => s === shares[0]).length, a1: `₹${shares[0].toFixed(2)}`,
                n2: shares.filter((s) => s !== shares[0]).length, a2: `₹${shares[shares.length - 1].toFixed(2)}`,
              })}
          </p>
          <p style={{ margin: '4px 0 0', fontSize: 12, opacity: 0.75 }}>
            {cash ? `${t('split.cash')} ` : ''}{t('split.note')}
          </p>
        </div>
      )}
    </div>
  );
}
