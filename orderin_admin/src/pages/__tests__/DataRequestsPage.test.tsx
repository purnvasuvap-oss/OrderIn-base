import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import React from 'react';

const list = vi.fn();
const process = vi.fn();
vi.mock('../../config/firebase', () => ({ app: {} }));
vi.mock('../../layouts/AppLayout', () => ({ AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../../lib/adminAuth', () => ({
  listDeletionRequests: (...a: unknown[]) => list(...a),
  processDeletion: (...a: unknown[]) => process(...a),
}));

import { DataRequestsPage } from '../DataRequestsPage';

const pending = { id: '919800000001', phone: '+919800000001', rid: 'r1', reason: '', status: 'pending', requestedAt: '2026-12-07T10:00:00Z', doneAt: null, result: null };

describe('Data requests page (TODO F3)', () => {
  beforeEach(() => { list.mockReset(); process.mockReset(); });

  it('lists requests and deletes one after confirming', async () => {
    list.mockResolvedValueOnce([pending]).mockResolvedValueOnce([{ ...pending, phone: '••••0001', status: 'done', doneAt: '2026-12-08T10:00:00Z' }]);
    process.mockResolvedValue({ customerRecords: 2, ordersAnonymised: 3, serviceRequests: 0, authAccount: true });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<DataRequestsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete now' }));
    await waitFor(() => expect(process).toHaveBeenCalledWith({}, '919800000001'));
    expect(await screen.findByRole('status')).toHaveTextContent('2 records deleted, 3 bills anonymised, login deleted');
    expect(await screen.findByText('••••0001')).toBeInTheDocument();
  });

  it('does nothing when the admin cancels', async () => {
    list.mockResolvedValue([pending]);
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<DataRequestsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete now' }));
    expect(process).not.toHaveBeenCalled();
  });

  it('after 2 seconds of loading, says the first load can take a few seconds', async () => {
    vi.useFakeTimers();
    try {
      list.mockReturnValue(new Promise(() => {}));
      render(<DataRequestsPage />);
      expect(screen.getByText('Loading…')).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
      expect(screen.getByText('Checking for requests… the first load can take a few seconds.')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
