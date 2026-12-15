import { beforeEach, describe, expect, it, vi } from 'vitest';

const updateDoc = vi.fn();
vi.mock('firebase/firestore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/firestore')>();
  return {
    ...actual,
    doc: vi.fn(() => ({ path: 'Restaurant/r1/Settlement/settlement' })),
    updateDoc: (...a: unknown[]) => updateDoc(...a),
    getDoc: vi.fn(async () => ({ exists: () => false })),
  };
});
vi.mock('../../config/firebase', () => ({ db: {}, app: {} }));

import { buildSettlementPayment, settlementMonthKey, useAppStore } from '../index';
import type { Settlement } from '../../types';

const settlementWith = (month: Record<string, unknown>): Settlement => ({
  restaurantId: 'r1',
  settlementId: 's1',
  currentOverpayment: 0,
  settlements: { 'Oct 2026': { period: 'Oct 2026', totalAmountDue: 8000, totalPaid: 0, paymentHistory: [], status: 'Pending', installments: 0, ...month } },
} as unknown as Settlement);

const hasUndefined = (o: Record<string, unknown>) => Object.values(o).some((v) => v === undefined);

describe('settlement payments', () => {
  beforeEach(() => updateDoc.mockReset());

  it('a part payment writes no undefined (no settledDate until paid in full)', () => {
    const r = buildSettlementPayment(settlementWith({}), 'Oct 2026', 3000, 1000);
    if ('error' in r) throw new Error(r.error);
    expect(hasUndefined(r.update)).toBe(false);
    expect('settlements.Oct 2026.settledDate' in r.update).toBe(false);
    expect(r.period.status).toBe('Processing');
    const full = buildSettlementPayment(settlementWith({ totalPaid: 3000 }), 'Oct 2026', 5000, 2000);
    if ('error' in full) throw new Error(full.error);
    expect(full.update['settlements.Oct 2026.settledDate']).toBe(2000);
    expect(full.paidInFull).toBe(true);
  });

  it('a month with no amount set (due ₹0) is not "Paid in full"', () => {
    const r = buildSettlementPayment(settlementWith({ totalAmountDue: 0 }), 'Oct 2026', 500, 1000);
    if ('error' in r) throw new Error(r.error);
    expect(r.period.status).toBe('Processing');
    expect(r.paidInFull).toBe(false);
  });

  it('saves to Firestore first; a failed write shows an error and changes nothing on screen', async () => {
    useAppStore.setState({ settlements: [settlementWith({})] });
    updateDoc.mockRejectedValueOnce(new Error('Unsupported field value: undefined'));
    const failed = await useAppStore.getState().addPaymentToSettlementById('r1', 3000, 'Oct 2026');
    expect(failed.ok).toBe(false);
    expect(useAppStore.getState().settlements[0].settlements['Oct 2026'].totalPaid).toBe(0);

    updateDoc.mockResolvedValueOnce(undefined);
    const saved = await useAppStore.getState().addPaymentToSettlementById('r1', 3000, 'Oct 2026');
    expect(saved.ok).toBe(true);
    expect(useAppStore.getState().settlements[0].settlements['Oct 2026'].totalPaid).toBe(3000);
    expect(hasUndefined(updateDoc.mock.calls.at(-1)![1] as Record<string, unknown>)).toBe(false);
  });

  it('month keys are always English ("Dec 2026"), whatever the browser language', () => {
    expect(settlementMonthKey(new Date(2026, 11, 10))).toBe('Dec 2026');
  });
});
