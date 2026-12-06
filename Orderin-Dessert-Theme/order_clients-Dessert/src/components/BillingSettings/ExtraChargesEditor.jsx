// GENERATED from shared/staff/ExtraChargesEditor.jsx by scripts/sync-shared.js. Do not edit this copy.

// Per-dish extra charges on a menu item (e.g. "Large container ₹15").
// Source: shared/staff/ExtraChargesEditor.jsx (synced into each staff app).
// Stored on the menu item as extraCharges: [{ label, amount, taxable }].
import React from 'react';
import './BillingSettings.css';

export default function ExtraChargesEditor({ value, onChange }) {
  const rows = Array.isArray(value) ? value : [];
  const update = (i, patch) => onChange(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  return (
    <div className="menu-editor-field extra-charges-editor">
      <span>Extra charges for this dish</span>
      <small>Added to the bill for each one ordered, e.g. a bigger container or extra sauce.</small>
      {rows.map((r, i) => (
        <div className="extra-charges-editor__row" key={i}>
          <input
            aria-label="Charge name"
            placeholder="Container charge"
            value={r.label || ''}
            onChange={(e) => update(i, { label: e.target.value })}
          />
          <input
            aria-label="Amount"
            inputMode="decimal"
            placeholder="0"
            value={r.amount ?? ''}
            onChange={(e) => update(i, { amount: e.target.value })}
          />
          <label>
            <input type="checkbox" checked={r.taxable === true} onChange={(e) => update(i, { taxable: e.target.checked })} /> Taxed
          </label>
          <button type="button" aria-label={`Remove ${r.label || 'charge'}`} onClick={() => onChange(rows.filter((_, idx) => idx !== i))}>
            Remove
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...rows, { label: '', amount: '', taxable: false }])}>
        + Add extra charge
      </button>
    </div>
  );
}
