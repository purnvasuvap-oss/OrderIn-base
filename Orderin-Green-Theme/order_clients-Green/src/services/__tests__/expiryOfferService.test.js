import {
  applyExpiryOffer,
  endExpiryOffer,
  priceString,
} from '../expiryOfferService';

// A small in-memory Firestore. runTransaction buffers writes and applies them
// only if the whole callback succeeds, like the real one.
const fs = vi.hoisted(() => {
  const docs = new Map();
  let seq = 0;
  const DELETE = { __delete: true };
  const ts = (ms) => ({ toMillis: () => ms, toDate: () => new Date(ms) });
  return { docs, DELETE, ts, nextId: () => `auto${++seq}` };
});

vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => {
  const collection = (_db, ...parts) => ({ path: parts.join('/') });
  const doc = (col, id) => {
    const docId = id ?? fs.nextId();
    return { id: docId, path: `${col.path}/${docId}` };
  };
  const snap = (ref) => ({ exists: () => fs.docs.has(ref.path), data: () => fs.docs.get(ref.path), id: ref.id });
  const merge = (current, patch) => {
    const next = { ...current };
    for (const [k, v] of Object.entries(patch)) {
      if (v === fs.DELETE) delete next[k];
      else next[k] = v;
    }
    return next;
  };
  return {
    collection,
    doc,
    deleteField: () => fs.DELETE,
    Timestamp: { now: () => fs.ts(Date.now()), fromMillis: (ms) => fs.ts(ms) },
    getDocs: async (col) => ({
      docs: [...fs.docs.entries()]
        .filter(([p]) => p.startsWith(`${col.path}/`))
        .map(([p, d]) => ({ id: p.split('/').pop(), data: () => d })),
    }),
    runTransaction: async (_db, fn) => {
      const writes = [];
      const tx = {
        get: async (ref) => snap(ref),
        set: (ref, data) => writes.push(() => fs.docs.set(ref.path, { ...data })),
        update: (ref, patch) =>
          writes.push(() => {
            if (!fs.docs.has(ref.path)) throw new Error(`No document to update: ${ref.path}`);
            fs.docs.set(ref.path, merge(fs.docs.get(ref.path), patch));
          }),
      };
      await fn(tx);
      // Apply every write or none of them.
      const snapshot = new Map(fs.docs);
      try {
        writes.forEach((w) => w());
      } catch (e) {
        fs.docs.clear();
        snapshot.forEach((v, k) => fs.docs.set(k, v));
        throw e;
      }
    },
  };
});

const menuPath = (id) => [...fs.docs.keys()].find((p) => p.endsWith(`/menu/${id}`));
const promotions = () =>
  [...fs.docs.entries()].filter(([p]) => p.includes('/promotions/')).map(([p, d]) => ({ id: p.split('/').pop(), ...d }));
const activePromotions = () => promotions().filter((p) => p.isActive);

const seedDish = (id, data) => {
  // Find the collection path the service uses by seeding under any restaurant;
  // the service only addresses docs by its own RESTAURANT_PATH.
  fs.docs.set(`${RESTAURANT}/menu/${id}`, { name: 'Paneer Tikka', price: '149.50', ...data });
  return { id, ...fs.docs.get(`${RESTAURANT}/menu/${id}`) };
};
const dish = (id) => ({ id, ...fs.docs.get(menuPath(id)) });

let RESTAURANT;
beforeAll(async () => {
  ({ RESTAURANT_PATH: RESTAURANT } = await import('../inventoryBatchService'));
});
beforeEach(() => fs.docs.clear());

describe('expiry offers', () => {
  it('keeps paise when storing prices', () => {
    expect(priceString(149.5)).toBe('149.50');
    expect(priceString(150)).toBe('150');
    expect(priceString('99.999')).toBe('100');
  });

  it('applying an offer sets the price and creates exactly one active promotion', async () => {
    const item = seedDish('d1');
    const offer = await applyExpiryOffer({ menuItem: item, percent: 20 });

    expect(dish('d1').price).toBe(String(offer.offerPrice));
    expect(dish('d1').offer.promotionId).toBe(offer.promotionId);
    expect(activePromotions().map((p) => p.id)).toEqual([offer.promotionId]);
  });

  it('re-applying a running offer leaves exactly one active promotion', async () => {
    const first = await applyExpiryOffer({ menuItem: seedDish('d1'), percent: 10 });
    const second = await applyExpiryOffer({ menuItem: dish('d1'), percent: 30 });

    expect(second.promotionId).not.toBe(first.promotionId);
    expect(activePromotions().map((p) => p.id)).toEqual([second.promotionId]);
    expect(promotions()).toHaveLength(2);
    // The normal price is still the original, not the first offer price.
    expect(second.originalPrice).toBe(149.5);
  });

  it('ending an offer restores the exact price and takes its promotion down', async () => {
    await applyExpiryOffer({ menuItem: seedDish('d1'), percent: 20 });
    await endExpiryOffer(dish('d1'));

    expect(dish('d1').price).toBe('149.50');
    expect(dish('d1').offer).toBeUndefined();
    expect(activePromotions()).toHaveLength(0);
  });

  it('ending an offer whose promotion was already deleted still works', async () => {
    const offer = await applyExpiryOffer({ menuItem: seedDish('d1'), percent: 20 });
    fs.docs.delete([...fs.docs.keys()].find((p) => p.endsWith(`/promotions/${offer.promotionId}`)));

    await expect(endExpiryOffer(dish('d1'))).resolves.toBe(true);
    expect(dish('d1').price).toBe('149.50');
  });

  it('writes nothing when the dish no longer exists (no orphan promotion)', async () => {
    const ghost = { id: 'gone', name: 'Ghost dish', price: '200' };
    await expect(applyExpiryOffer({ menuItem: ghost, percent: 20 })).rejects.toThrow();
    expect(promotions()).toHaveLength(0);
  });
});
