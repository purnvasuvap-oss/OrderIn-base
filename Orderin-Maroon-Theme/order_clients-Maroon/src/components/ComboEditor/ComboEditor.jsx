// Menu page, "Combos" tab (Maroon): list, add, edit and delete combo deals.
// Combos live in Restaurant/{rid}/combos; writes need the Menu passcode
// (firestore.rules). The price shown here is only a preview: the server
// prices every combo again with the same shared code (utils/combo.js).
import React, { useEffect, useMemo, useState } from "react";
import { collection, doc, onSnapshot, setDoc, deleteDoc, serverTimestamp } from "firebase/firestore";
import { db } from "../../firebase";
import { APP_RESTAURANT_ID } from "../../config/appRestaurant";
import { validateCombo, previewCombo, discountLabel } from "../../utils/combo";
import "./ComboEditor.css";

const rupees = (minor) => `₹${(minor / 100).toFixed(2).replace(/\.00$/, "")}`;
const newId = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const emptyCombo = () => ({
  name: "",
  description: "",
  photoUrl: "",
  sortOrder: 0,
  active: true,
  slots: [{ id: newId("s"), type: "fixed", itemId: "", quantity: 1 }],
  discount: { type: "flat", value: 0 },
});

/** The document saved for a combo: only known fields, numbers as numbers. */
export const comboForSave = (c) => ({
  name: String(c.name || "").trim(),
  description: String(c.description || "").trim(),
  photoUrl: String(c.photoUrl || "").trim(),
  sortOrder: Number(c.sortOrder) || 0,
  active: c.active !== false,
  slots: (c.slots || []).map((s) => (s.type === "fixed"
    ? { id: s.id, type: "fixed", itemId: String(s.itemId || ""), quantity: Number(s.quantity) || 0 }
    : {
      id: s.id,
      type: "choice",
      label: String(s.label || "").trim(),
      pick: Number(s.pick) || 0,
      allowRepeat: s.allowRepeat === true,
      options: (s.options || []).map((o) => ({
        itemId: String(o.itemId),
        upcharge: Number(o.upcharge) || 0,
        ...(o.lockedOptions && o.lockedOptions.length ? { lockedOptions: o.lockedOptions } : {}),
      })),
    })),
  discount: { type: c.discount?.type === "percent" ? "percent" : "flat", value: Number(c.discount?.value) || 0 },
});

const groupsOf = (item) => (Array.isArray(item?.customizations) ? item.customizations : []);
const optionName = (o) => (typeof o === "string" ? o : String(o?.name ?? o?.label ?? ""));

function LockedOptions({ item, value, onChange }) {
  const groups = groupsOf(item);
  if (!groups.length) return null;
  const current = (group) => (value || []).find((o) => o.group === String(group.label ?? group.id))?.label || "";
  const set = (group, label) => {
    const g = String(group.label ?? group.id);
    const rest = (value || []).filter((o) => o.group !== g);
    onChange(label ? [...rest, { group: g, label }] : rest);
  };
  return (
    <span className="combo-editor__locked">
      {groups.map((g) => (
        <label key={String(g.id ?? g.label)}>
          {String(g.label ?? g.id)}
          <select value={current(g)} onChange={(e) => set(g, e.target.value)}>
            <option value="">Not set</option>
            {(g.options || []).map((o) => <option key={optionName(o)} value={optionName(o)}>{optionName(o)}</option>)}
          </select>
        </label>
      ))}
    </span>
  );
}

function SlotEditor({ slot, index, dishes, menuById, onChange, onRemove, canRemove }) {
  const set = (patch) => onChange({ ...slot, ...patch });
  const optionFor = (itemId) => (slot.options || []).find((o) => o.itemId === itemId);
  const toggleOption = (itemId, on) => {
    const list = slot.options || [];
    set({ options: on ? [...list, { itemId, upcharge: 0 }] : list.filter((o) => o.itemId !== itemId) });
  };
  const patchOption = (itemId, patch) => set({ options: (slot.options || []).map((o) => (o.itemId === itemId ? { ...o, ...patch } : o)) });
  return (
    <fieldset className="combo-editor__slot">
      <legend>Part {index + 1}</legend>
      <div className="combo-editor__row">
        <label>
          Kind
          <select
            value={slot.type}
            onChange={(e) => set(e.target.value === "fixed"
              ? { type: "fixed", itemId: "", quantity: 1 }
              : { type: "choice", label: "", pick: 1, allowRepeat: false, options: [] })}
          >
            <option value="fixed">Fixed dish</option>
            <option value="choice">Diner chooses</option>
          </select>
        </label>
        {canRemove && <button type="button" className="combo-editor__link" onClick={onRemove}>Remove part</button>}
      </div>
      {slot.type === "fixed" ? (
        <div className="combo-editor__row">
          <label>
            Dish
            <select value={slot.itemId} onChange={(e) => set({ itemId: e.target.value })}>
              <option value="">Choose a dish</option>
              {dishes.map((d) => <option key={d.id} value={d.id}>{d.name} (₹{d.price})</option>)}
            </select>
          </label>
          <label>
            Quantity
            <input type="number" min="1" max="10" value={slot.quantity} onChange={(e) => set({ quantity: e.target.value })} />
          </label>
        </div>
      ) : (
        <>
          <div className="combo-editor__row">
            <label>
              Label shown to diners
              <input value={slot.label} placeholder="e.g. Pick 2 drinks" onChange={(e) => set({ label: e.target.value })} />
            </label>
            <label>
              Number to pick
              <input type="number" min="1" max="10" value={slot.pick} onChange={(e) => set({ pick: e.target.value })} />
            </label>
            <label className="combo-editor__check">
              <input type="checkbox" checked={slot.allowRepeat === true} onChange={(e) => set({ allowRepeat: e.target.checked })} />
              Same dish more than once
            </label>
          </div>
          <ul className="combo-editor__choices">
            {dishes.map((d) => {
              const opt = optionFor(d.id);
              return (
                <li key={d.id}>
                  <label className="combo-editor__check">
                    <input type="checkbox" checked={!!opt} onChange={(e) => toggleOption(d.id, e.target.checked)} />
                    {d.name} (₹{d.price})
                  </label>
                  {opt && (
                    <>
                      <label>
                        Extra ₹
                        <input type="number" min="0" value={opt.upcharge} onChange={(e) => patchOption(d.id, { upcharge: e.target.value })} />
                      </label>
                      <LockedOptions item={menuById[d.id]} value={opt.lockedOptions} onChange={(lockedOptions) => patchOption(d.id, { lockedOptions })} />
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </fieldset>
  );
}

export function ComboForm({ initial, menuItems, onSave, onCancel }) {
  const [combo, setCombo] = useState(initial);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const dishes = useMemo(() => menuItems.filter((m) => m && m.id).map((m) => ({ id: m.id, name: m.name || m.id, price: m.price })), [menuItems]);
  const menuById = useMemo(() => Object.fromEntries(menuItems.filter((m) => m && m.id).map((m) => [m.id, m])), [menuItems]);
  const preview = useMemo(() => previewCombo(comboForSave(combo), menuById), [combo, menuById]);
  const set = (patch) => { setProblem(""); setCombo((c) => ({ ...c, ...patch })); };
  const setSlot = (i, slot) => set({ slots: combo.slots.map((s, j) => (j === i ? slot : s)) });

  const save = async () => {
    const data = comboForSave(combo);
    const message = validateCombo(data, menuById);
    if (message) { setProblem(message); return; }
    setSaving(true);
    try {
      await onSave(data);
    } catch (err) {
      setProblem(`Couldn't save: ${err.message}. Open the Menu section with its passcode and try again.`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="combo-editor__form" aria-label="Combo details">
      <div className="combo-editor__row">
        <label>Name<input value={combo.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label>Sort order<input type="number" value={combo.sortOrder} onChange={(e) => set({ sortOrder: e.target.value })} /></label>
        <label className="combo-editor__check">
          <input type="checkbox" checked={combo.active !== false} onChange={(e) => set({ active: e.target.checked })} />
          Active
        </label>
      </div>
      <label>Description<textarea value={combo.description} onChange={(e) => set({ description: e.target.value })} /></label>
      <label>Photo URL<input value={combo.photoUrl} onChange={(e) => set({ photoUrl: e.target.value })} /></label>

      {combo.slots.map((slot, i) => (
        <SlotEditor
          key={slot.id}
          slot={slot}
          index={i}
          dishes={dishes}
          menuById={menuById}
          onChange={(s) => setSlot(i, s)}
          onRemove={() => set({ slots: combo.slots.filter((_, j) => j !== i) })}
          canRemove={combo.slots.length > 1}
        />
      ))}
      {combo.slots.length < 10 && (
        <button type="button" className="combo-editor__link" onClick={() => set({ slots: [...combo.slots, { id: newId("s"), type: "fixed", itemId: "", quantity: 1 }] })}>
          + Add a part
        </button>
      )}

      <div className="combo-editor__row">
        <label>
          Discount
          <select value={combo.discount.type} onChange={(e) => set({ discount: { ...combo.discount, type: e.target.value } })}>
            <option value="flat">Flat ₹ off</option>
            <option value="percent">% off</option>
          </select>
        </label>
        <label>
          {combo.discount.type === "percent" ? "Percent (1 to 90)" : "Amount ₹"}
          <input type="number" min="0" value={combo.discount.value} onChange={(e) => set({ discount: { ...combo.discount, value: e.target.value } })} />
        </label>
      </div>

      <div className="combo-editor__preview" role="status" aria-label="Price preview">
        {preview ? (
          <>
            <s>{rupees(preview.originalMinor)}</s> <strong>{rupees(preview.priceMinor)}</strong>
            {preview.discountMinor > 0 && <span className="combo-editor__save"> You save {rupees(preview.discountMinor)}</span>}
            <small> (with the highest-priced choices)</small>
          </>
        ) : (
          <span>Choose the dishes to see the price.</span>
        )}
      </div>

      {problem && <p className="combo-editor__problem" role="alert">{problem}</p>}
      <div className="combo-editor__actions">
        <button type="button" className="btn-primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save combo"}</button>
        <button type="button" className="btn-primary menu-cancel-btn" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </section>
  );
}

export default function ComboEditor({ menuItems = [], restaurantId = APP_RESTAURANT_ID }) {
  const col = useMemo(() => collection(db, "Restaurant", restaurantId, "combos"), [restaurantId]);
  const [combos, setCombos] = useState([]);
  const [editing, setEditing] = useState(null); // { id|null, data }
  const [status, setStatus] = useState("");
  const menuById = useMemo(() => Object.fromEntries(menuItems.filter((m) => m && m.id).map((m) => [m.id, m])), [menuItems]);

  useEffect(() => onSnapshot(
    col,
    (snap) => setCombos(snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0) || String(a.name).localeCompare(String(b.name)))),
    (err) => setStatus(`Couldn't load combos: ${err.message}`),
  ), [col]);

  const save = async (data) => {
    const id = editing.id || newId("combo");
    await setDoc(doc(col, id), { ...data, updatedAt: serverTimestamp() });
    setEditing(null);
    setStatus(`Saved "${data.name}".`);
  };

  const remove = async (combo) => {
    if (!window.confirm(`Delete the combo "${combo.name}"? Diners will no longer see it.`)) return;
    try {
      await deleteDoc(doc(col, combo.id));
      setStatus(`Deleted "${combo.name}".`);
    } catch (err) {
      setStatus(`Couldn't delete: ${err.message}. Open the Menu section with its passcode and try again.`);
    }
  };

  if (editing) {
    return (
      <div className="combo-editor">
        <h2>{editing.id ? "Edit combo" : "New combo"}</h2>
        <ComboForm initial={editing.data} menuItems={menuItems} onSave={save} onCancel={() => setEditing(null)} />
      </div>
    );
  }

  return (
    <div className="combo-editor">
      <div className="combo-editor__row">
        <h2>Combos</h2>
        <button type="button" className="btn-primary" onClick={() => setEditing({ id: null, data: emptyCombo() })}>+ New combo</button>
      </div>
      <p className="combo-editor__note">Turn combos on for diners in Finance → Charges &amp; Taxes → Discounts ("Combos on the menu").</p>
      {status && <p role="status" className="combo-editor__status">{status}</p>}
      {combos.length === 0 ? (
        <p>No combos yet.</p>
      ) : (
        <ul className="combo-editor__list">
          {combos.map((c) => {
            const p = previewCombo(c, menuById);
            return (
              <li key={c.id} className={c.active === false ? "is-off" : ""}>
                <div>
                  <strong>{c.name}</strong> {c.active === false && <em>(off)</em>}
                  <div className="combo-editor__meta">
                    {p ? <><s>{rupees(p.originalMinor)}</s> {rupees(p.priceMinor)} · {discountLabel(c.discount)}</> : "Check the dishes in this combo"}
                  </div>
                </div>
                <div>
                  <button type="button" className="combo-editor__link" onClick={() => setEditing({ id: c.id, data: { ...emptyCombo(), ...c } })}>Edit</button>
                  <button type="button" className="combo-editor__link is-danger" onClick={() => remove(c)}>Delete</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
