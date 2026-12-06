import { generateDisplayOrderId, getAndIncrementDailyCounter } from '../displayOrderIdGenerator';

// In-memory Firestore with optimistic transactions: a transaction whose read
// changed before it commits is retried, as the real SDK does.
const fs = vi.hoisted(() => ({ docs: new Map(), versions: new Map() }));

vi.mock('../../firebaseConfig', () => ({ db: {} }));
vi.mock('firebase/firestore', () => {
  const tick = () => new Promise((r) => setTimeout(r, Math.random() * 3));
  const snap = (path) => ({ exists: () => fs.docs.has(path), data: () => fs.docs.get(path) });
  const write = (path, data, merge) => {
    fs.docs.set(path, merge ? { ...(fs.docs.get(path) || {}), ...data } : { ...data });
    fs.versions.set(path, (fs.versions.get(path) || 0) + 1);
  };
  return {
    doc: (_db, ...parts) => ({ path: parts.join('/') }),
    getDoc: async (ref) => { await tick(); return snap(ref.path); },
    setDoc: async (ref, data, opts) => { await tick(); write(ref.path, data, opts?.merge); },
    runTransaction: async (_db, fn) => {
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const reads = new Map();
        const writes = [];
        const tx = {
          get: async (ref) => { await tick(); reads.set(ref.path, fs.versions.get(ref.path) || 0); return snap(ref.path); },
          set: (ref, data, opts) => writes.push([ref.path, data, opts?.merge]),
        };
        const result = await fn(tx);
        await tick();
        const stale = [...reads].some(([p, v]) => (fs.versions.get(p) || 0) !== v);
        if (stale) continue;
        writes.forEach(([p, d, m]) => write(p, d, m));
        return result;
      }
      throw new Error('transaction kept conflicting');
    },
  };
});

beforeEach(() => {
  fs.docs.clear();
  fs.versions.clear();
});

describe('daily order counter', () => {
  it('gives 20 orders placed at the same moment 20 different numbers', async () => {
    const day = new Date(2026, 11, 6, 13);
    const seqs = await Promise.all(Array.from({ length: 20 }, () => getAndIncrementDailyCounter(day)));
    expect([...seqs].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('pads day and month so 1 Dec and 11 Feb no longer share a number', async () => {
    expect(await generateDisplayOrderId(new Date(2026, 11, 1))).toBe('ORD-0112261');
    expect(await generateDisplayOrderId(new Date(2026, 1, 11))).toBe('ORD-1102261');
  });

  it('builds ORD-<DD><MM><YY><sequence>', async () => {
    const day = new Date(2026, 11, 6, 13);
    expect(await generateDisplayOrderId(day)).toBe('ORD-061226' + '1');
    expect(await generateDisplayOrderId(day)).toBe('ORD-061226' + '2');
  });
});
