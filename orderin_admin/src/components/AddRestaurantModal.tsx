import { useMemo, useState } from 'react';
import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from '../config/firebase';
import { Modal } from './Modal';
import {
  EMPTY_RESTAURANT,
  nextRestaurantId,
  toRestaurantDoc,
  validateNewRestaurant,
  type FieldErrors,
  type NewRestaurantInput,
} from '../lib/restaurantProfile';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  existingIds: string[];
  onCreated?: (id: string) => void;
}

const FIELDS: { key: keyof NewRestaurantInput; label: string; required: boolean; multiline?: boolean; placeholder?: string }[] = [
  { key: 'id', label: 'Restaurant ID', required: true },
  { key: 'Restaurant_name', label: 'Restaurant name', required: true },
  { key: 'address', label: 'Address', required: true, multiline: true },
  { key: 'city', label: 'City', required: false },
  { key: 'phone', label: 'Phone (shown to customers)', required: true, placeholder: '+91 98765 43210' },
  { key: 'email', label: 'Email', required: false },
  { key: 'about', label: 'About', required: true, multiline: true, placeholder: 'What the restaurant serves and what makes it special.' },
  { key: 'openingHours', label: 'Opening hours', required: true, placeholder: 'Mon–Sun 11:00 AM – 11:00 PM' },
];

export function AddRestaurantModal({ isOpen, onClose, existingIds, onCreated }: Props) {
  const suggestedId = useMemo(() => nextRestaurantId(existingIds), [existingIds]);
  const [form, setForm] = useState<NewRestaurantInput>({ ...EMPTY_RESTAURANT, id: suggestedId });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateNewRestaurant(form, existingIds);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    setServerError('');
    const id = form.id.trim();
    try {
      await runTransaction(db, async (tx) => {
        const ref = doc(db, 'Restaurant', id);
        const snap = await tx.get(ref);
        if (snap.exists()) throw new Error('A restaurant with this ID already exists.');
        tx.set(ref, { ...toRestaurantDoc(form), createdAt: serverTimestamp(), lastUpdated: serverTimestamp() });
      });
      onCreated?.(id);
      setForm({ ...EMPTY_RESTAURANT, id: nextRestaurantId([...existingIds, id]) });
      onClose();
    } catch (err) {
      setServerError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const inputStyle = { width: '100%', padding: '0.6rem', borderRadius: '0.5rem', border: '1px solid rgba(148,163,184,0.4)', background: 'rgba(15,23,42,0.8)', color: '#e2e8f0' };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Add restaurant">
      <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem', padding: '1.25rem' }}>
        <p style={{ color: '#94a3b8', fontSize: '0.875rem' }}>
          Fields marked * are required. Customers see the name, address, phone, about and opening hours.
          The restaurant starts switched off; turn it on from its settings once its apps are ready.
        </p>
        {FIELDS.map((f) => {
          const id = `new-restaurant-${f.key}`;
          const err = errors[f.key];
          const common = {
            id,
            value: form[f.key],
            placeholder: f.placeholder,
            'aria-invalid': Boolean(err),
            'aria-describedby': err ? `${id}-error` : undefined,
            required: f.required,
            style: inputStyle,
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [f.key]: e.target.value }),
          };
          return (
            <div key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
              <label htmlFor={id} style={{ color: '#e2e8f0', fontSize: '0.875rem', fontWeight: 600 }}>
                {f.label}{f.required ? ' *' : ''}
              </label>
              {f.multiline ? <textarea rows={3} {...common} /> : <input {...common} />}
              {err && <span id={`${id}-error`} role="alert" style={{ color: '#f87171', fontSize: '0.8rem' }}>{err}</span>}
            </div>
          );
        })}
        {serverError && <p role="alert" style={{ color: '#f87171' }}>{serverError}</p>}
        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Creating…' : 'Create restaurant'}</button>
        </div>
      </form>
    </Modal>
  );
}
