// GENERATED from shared/staff/BillingSettings.jsx by scripts/sync-shared.js. Do not edit this copy.

// "Extra charges & taxes" editor for the staff Finance page.
// Source: shared/staff/BillingSettings.jsx (synced into each staff app).
//
// Writes Restaurant/{id}/settings/billing: `charges`, `taxes` and the
// optional `invoice` details (TODO F1). The platform fee in the same document
// is set by OrderIn from the admin app.
import React, { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../../firebase';
import { APP_RESTAURANT_ID as RESTAURANT_ID } from '../../config/appRestaurant';
import { computeBill, formatMoney, normalizeBillingConfig } from '../../utils/billingEngine';
import {
  PAYMENT_METHOD_OPTIONS,
  PRESETS,
  applyPreset,
  blankCharge,
  blankInvoice,
  blankTax,
  validateBillingSettings,
} from './billingSettingsModel';
import './BillingSettings.css';

const SAMPLE_ORDER = 500;

const INVOICE_FIELDS = [
  ['legalName', 'Business name on the invoice', 'Spice Hut Pvt Ltd'],
  ['address', 'Address', 'Street, city, PIN'],
  ['taxIdLabel', 'Tax ID name', 'GSTIN'],
  ['taxId', 'Tax ID', '36ABCDE1234F1Z5'],
  ['licenceLabel', 'Food licence name', 'FSSAI'],
  ['licence', 'Food licence number', ''],
  ['codeLabel', 'Service code name', 'SAC'],
  ['code', 'Service code', '996331'],
  ['prefix', 'Invoice number prefix (1-4 letters)', 'INV'],
];

export default function BillingSettings({ restaurantId = RESTAURANT_ID }) {
  const ref = useMemo(() => doc(db, 'Restaurant', restaurantId, 'settings', 'billing'), [restaurantId]);
  const [stored, setStored] = useState(null);
  const [draft, setDraft] = useState({ charges: [], taxes: [], invoice: blankInvoice() });
  const [status, setStatus] = useState({ state: 'loading', message: '' });
  const [errors, setErrors] = useState([]);

  useEffect(() => {
    const unsub = onSnapshot(
      ref,
      (snap) => {
        const data = snap.exists() ? snap.data() : {};
        setStored(data);
        setDraft({
          charges: (data.charges || []).map((c) => ({ ...blankCharge(), ...c, value: String(c.value ?? '') })),
          taxes: (data.taxes || []).map((t) => ({ ...blankTax(), ...t, rate: String(t.rate ?? '') })),
          invoice: { ...blankInvoice(), ...(data.invoice || {}) },
        });
        setStatus({ state: 'ready', message: '' });
      },
      (err) => setStatus({ state: 'error', message: `Couldn't load billing settings: ${err.message}` }),
    );
    return unsub;
  }, [ref]);

  const { value: cleaned } = validateBillingSettings(draft);
  const previewConfig = normalizeBillingConfig({ ...(stored || {}), ...cleaned });
  const previews = ['Online', 'Cash'].map((m) => ({ method: m, bill: computeBill(SAMPLE_ORDER, previewConfig, { paymentMethod: m }) }));

  const setCharge = (i, patch) =>
    setDraft((d) => ({ ...d, charges: d.charges.map((c, idx) => (idx === i ? { ...c, ...patch } : c)) }));
  const setInvoice = (patch) => setDraft((d) => ({ ...d, invoice: { ...d.invoice, ...patch } }));
  const setTax = (i, patch) =>
    setDraft((d) => ({ ...d, taxes: d.taxes.map((t, idx) => (idx === i ? { ...t, ...patch } : t)) }));

  const toggleMethod = (i, method) => {
    const c = draft.charges[i];
    const current = Array.isArray(c.appliesTo) ? c.appliesTo : PAYMENT_METHOD_OPTIONS;
    const next = current.includes(method) ? current.filter((m) => m !== method) : [...current, method];
    setCharge(i, { appliesTo: next });
  };

  const save = async () => {
    const { errors: errs, value } = validateBillingSettings(draft);
    setErrors(errs);
    if (errs.length) return;
    setStatus({ state: 'saving', message: '' });
    try {
      await setDoc(ref, { ...value, updatedAt: serverTimestamp(), updatedBy: 'staff' }, { merge: true });
      setStatus({ state: 'ready', message: 'Saved. New orders use these settings.' });
    } catch (err) {
      setStatus({ state: 'error', message: `Couldn't save: ${err.message}` });
    }
  };

  if (status.state === 'loading') {
    return <section className="billing-settings" aria-busy="true"><p>Loading billing settings…</p></section>;
  }

  return (
    <section className="billing-settings" aria-labelledby="billing-settings-title">
      <header className="billing-settings__head">
        <h3 id="billing-settings-title">Extra charges &amp; taxes</h3>
        <p>
          Added to every customer bill. For charges that depend on the dish (a bigger container, extra sauce),
          use “Extra charges” on the item in the Menu page.
        </p>
      </header>

      <div className="billing-settings__presets" role="group" aria-label="Quick add">
        {PRESETS.map((p) => (
          <button key={p.id} type="button" onClick={() => setDraft((d) => applyPreset(d, p.id))}>
            + {p.label}
          </button>
        ))}
      </div>

      <h4>Charges</h4>
      {draft.charges.length === 0 && <p className="billing-settings__empty">No extra charges.</p>}
      {draft.charges.map((c, i) => (
        <div className="billing-settings__row" key={c.id || i}>
          <label>
            <span>Name</span>
            <input value={c.label} placeholder="Packaging charge" onChange={(e) => setCharge(i, { label: e.target.value })} />
          </label>
          <label>
            <span>Type</span>
            <select value={c.type} onChange={(e) => setCharge(i, { type: e.target.value })}>
              <option value="flat">Fixed amount</option>
              <option value="percent">% of items</option>
            </select>
          </label>
          <label>
            <span>{c.type === 'percent' ? 'Percent' : 'Amount'}</span>
            <input inputMode="decimal" value={c.value} onChange={(e) => setCharge(i, { value: e.target.value })} />
          </label>
          <label className="billing-settings__check">
            <input type="checkbox" checked={c.taxable === true} onChange={(e) => setCharge(i, { taxable: e.target.checked })} />
            <span>Taxed</span>
          </label>
          <fieldset className="billing-settings__methods">
            <legend>Applies to</legend>
            {PAYMENT_METHOD_OPTIONS.map((m) => (
              <label key={m} className="billing-settings__check">
                <input
                  type="checkbox"
                  checked={!Array.isArray(c.appliesTo) || c.appliesTo.includes(m)}
                  onChange={() => toggleMethod(i, m)}
                />
                <span>{m}</span>
              </label>
            ))}
          </fieldset>
          <label className="billing-settings__check">
            <input type="checkbox" checked={c.enabled !== false} onChange={(e) => setCharge(i, { enabled: e.target.checked })} />
            <span>On</span>
          </label>
          <button
            type="button"
            className="billing-settings__remove"
            aria-label={`Remove ${c.label || 'charge'}`}
            onClick={() => setDraft((d) => ({ ...d, charges: d.charges.filter((_, idx) => idx !== i) }))}
          >
            Remove
          </button>
        </div>
      ))}
      <button type="button" className="billing-settings__add" onClick={() => setDraft((d) => ({ ...d, charges: [...d.charges, blankCharge()] }))}>
        + Add charge
      </button>

      <h4>Taxes</h4>
      {draft.taxes.length === 0 && <p className="billing-settings__empty">No taxes added.</p>}
      {draft.taxes.map((t, i) => (
        <div className="billing-settings__row" key={`${t.code}-${i}`}>
          <label>
            <span>Name</span>
            <input value={t.label} placeholder="CGST" onChange={(e) => setTax(i, { label: e.target.value, code: '' })} />
          </label>
          <label>
            <span>Rate %</span>
            <input inputMode="decimal" value={t.rate} onChange={(e) => setTax(i, { rate: e.target.value })} />
          </label>
          <label className="billing-settings__check">
            <input type="checkbox" checked={t.enabled !== false} onChange={(e) => setTax(i, { enabled: e.target.checked })} />
            <span>On</span>
          </label>
          <button
            type="button"
            className="billing-settings__remove"
            aria-label={`Remove ${t.label || 'tax'}`}
            onClick={() => setDraft((d) => ({ ...d, taxes: d.taxes.filter((_, idx) => idx !== i) }))}
          >
            Remove
          </button>
        </div>
      ))}
      <button type="button" className="billing-settings__add" onClick={() => setDraft((d) => ({ ...d, taxes: [...d.taxes, blankTax()] }))}>
        + Add tax
      </button>

      <h4>Invoice details</h4>
      <fieldset className="billing-settings__invoice">
        <legend className="billing-settings__visually-hidden">Invoice details</legend>
        <label className="billing-settings__check">
          <input type="checkbox" checked={draft.invoice.enabled === true} onChange={(e) => setInvoice({ enabled: e.target.checked })} />
          <span>Print tax invoices (numbered with no gaps, per financial year)</span>
        </label>
        {draft.invoice.enabled && (
          <>
            {INVOICE_FIELDS.map(([key, label, placeholder]) => (
              <label key={key}>
                <span>{label}</span>
                <input value={draft.invoice[key] ?? ''} placeholder={placeholder} onChange={(e) => setInvoice({ [key]: e.target.value })} />
              </label>
            ))}
            <label>
              <span>Financial year starts in</span>
              <select value={draft.invoice.fyStartMonth} onChange={(e) => setInvoice({ fyStartMonth: Number(e.target.value) })}>
                <option value={4}>April (India)</option>
                <option value={1}>January</option>
                <option value={7}>July</option>
                <option value={10}>October</option>
              </select>
            </label>
            <label className="billing-settings__check">
              <input type="checkbox" checked={draft.invoice.splitTax === true} onChange={(e) => setInvoice({ splitTax: e.target.checked })} />
              <span>Show each tax as two halves (CGST + SGST)</span>
            </label>
            <p className="billing-settings__note">
              Paid orders get the next number, like {(draft.invoice.prefix || 'INV').toUpperCase()}/26-27/00001.
              Bills the POS saves offline are not numbered.
            </p>
          </>
        )}
      </fieldset>

      <div className="billing-settings__preview" aria-live="polite">
        <h4>Example: a {formatMoney(SAMPLE_ORDER, previewConfig)} order</h4>
        <div className="billing-settings__preview-cols">
          {previews.map(({ method, bill }) => (
            <dl key={method}>
              <dt className="billing-settings__preview-title">{method}</dt>
              {bill.lines.map((l) => (
                <div key={l.code} className={l.code === 'total' ? 'is-total' : ''}>
                  <dt>{l.label}</dt>
                  <dd>{formatMoney(l.amount, previewConfig)}</dd>
                </div>
              ))}
            </dl>
          ))}
        </div>
        <p className="billing-settings__note">
          The platform fee is set by OrderIn and isn't added to orders you place from this dashboard.
        </p>
      </div>

      {errors.length > 0 && (
        <ul className="billing-settings__errors" role="alert">
          {errors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}
      {status.message && (
        <p className={`billing-settings__status is-${status.state}`} role="status">{status.message}</p>
      )}
      <button type="button" className="billing-settings__save" onClick={save} disabled={status.state === 'saving'}>
        {status.state === 'saving' ? 'Saving…' : 'Save charges, taxes & invoice'}
      </button>
    </section>
  );
}
