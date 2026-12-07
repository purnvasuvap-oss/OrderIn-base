import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const ledger = vi.fn();
const settle = vi.fn();
const statement = vi.fn();
const download = vi.fn();
vi.mock('../../config/firebase', () => ({ app: {} }));
vi.mock('../../layouts/AppLayout', () => ({ AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../../lib/platformDues', () => ({
  currentMonth: () => '2026-12',
  getPlatformLedger: (...a: unknown[]) => ledger(...a),
  settleDues: (...a: unknown[]) => settle(...a),
  getDuesStatement: (...a: unknown[]) => statement(...a),
  downloadText: (...a: unknown[]) => download(...a),
}));

import { PlatformChargesPage } from '../PlatformChargesPage';

const row = { rid: 'r1', name: 'Green', collected: 5.9, collectedOrders: 1, owed: 11.8, owedOrders: 2, settled: 0, beingDeducted: 0, balance: 11.8 };

beforeEach(() => {
  ledger.mockReset().mockResolvedValue({ month: '2026-12', rows: [row], settlements: [] });
  settle.mockReset().mockResolvedValue({ settlementId: 's1', amount: 11.8, count: 2 });
  statement.mockReset().mockResolvedValue({ csv: 'a,b\n' });
  download.mockReset();
});

describe('Platform charges page', () => {
  it('splits collected online from owed at the counter', async () => {
    render(<MemoryRouter><PlatformChargesPage /></MemoryRouter>);
    expect(await screen.findByText('Green')).toBeInTheDocument();
    expect(screen.getByText('Collected online')).toBeInTheDocument();
    expect(screen.getByText('Owed (counter)')).toBeInTheDocument();
    expect(ledger).toHaveBeenCalledWith({}, '2026-12');
  });

  it('Mark settled records the payment and reloads', async () => {
    vi.spyOn(window, 'prompt').mockReturnValue('UPI 123');
    render(<MemoryRouter><PlatformChargesPage /></MemoryRouter>);
    fireEvent.click(await screen.findByText('Mark settled'));
    await waitFor(() => expect(settle).toHaveBeenCalledWith({}, 'r1', '2026-12', 'UPI 123'));
    expect(await screen.findByRole('status')).toHaveTextContent('Settled ₹11.80');
    expect(ledger).toHaveBeenCalledTimes(2);
  });

  it('Statement downloads the month as CSV', async () => {
    render(<MemoryRouter><PlatformChargesPage /></MemoryRouter>);
    fireEvent.click(await screen.findByText('Statement (CSV)'));
    await waitFor(() => expect(download).toHaveBeenCalledWith('platform-charges-r1-2026-12.csv', 'a,b\n'));
  });
});
