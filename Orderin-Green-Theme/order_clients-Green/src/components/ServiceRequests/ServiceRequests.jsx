// GENERATED from shared/staff/ServiceRequests.jsx by scripts/sync-shared.js. Do not edit this copy.

// Live list of open table requests (call waiter, bill, water) for staff.
// Source: shared/staff/ServiceRequests.jsx (synced into each staff app).
import React, { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { APP_RESTAURANT_ID as RESTAURANT_ID } from '../../config/appRestaurant';

const ago = (ts) => {
  const ms = ts?.toMillis ? ts.toMillis() : 0;
  if (!ms) return 'just now';
  const min = Math.floor((Date.now() - ms) / 60000);
  return min < 1 ? 'just now' : `${min} min ago`;
};

export default function ServiceRequests({ restaurantId = RESTAURANT_ID }) {
  const [requests, setRequests] = useState([]);
  const [, tick] = useState(0);

  useEffect(() => {
    let unsub = () => {};
    try {
      unsub = onSnapshot(
        query(collection(db, 'Restaurant', restaurantId, 'serviceRequests'), where('status', '==', 'open')),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          list.sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
          setRequests(list);
        },
        () => setRequests([]),
      );
    } catch {
      setRequests([]);
    }
    const t = setInterval(() => tick((n) => n + 1), 30000);
    return () => {
      unsub();
      clearInterval(t);
    };
  }, [restaurantId]);

  if (requests.length === 0) return null;

  const done = (id) =>
    updateDoc(doc(db, 'Restaurant', restaurantId, 'serviceRequests', id), { status: 'done', doneAt: serverTimestamp() }).catch(() => {});

  return (
    <section
      aria-label="Table requests"
      aria-live="polite"
      style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: '8px 0', margin: '0 0 8px' }}
    >
      {requests.map((r) => (
        <div
          key={r.id}
          role="status"
          style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 10, background: r.type === 'bill' ? '#fef3c7' : '#dbeafe', color: '#111', border: '1px solid rgba(0,0,0,.1)' }}
        >
          <strong>Table {r.table}</strong>
          <span>{r.label || r.type}</span>
          <span style={{ fontSize: 12, opacity: 0.7 }}>{ago(r.createdAt)}</span>
          <button type="button" onClick={() => done(r.id)} style={{ minHeight: 32, padding: '4px 10px', borderRadius: 6, border: '1px solid #111', background: '#fff', cursor: 'pointer' }}>
            Done
          </button>
        </div>
      ))}
    </section>
  );
}
