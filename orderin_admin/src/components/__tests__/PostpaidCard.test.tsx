import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const setDoc = vi.fn(() => Promise.resolve());
let stored: Record<string, unknown> = {};
vi.mock('../../config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...parts: string[]) => ({ path: parts.join('/') }),
  onSnapshot: (_ref: unknown, next: (s: unknown) => void) => { next({ exists: () => true, data: () => stored }); return () => {}; },
  setDoc: (...a: unknown[]) => setDoc(...(a as [])),
  serverTimestamp: () => 'now',
}));

import { PostpaidCard } from '../PostpaidCard';

describe('PostpaidCard', () => {
  beforeEach(() => { setDoc.mockClear(); stored = {}; });

  it('is off by default and turning it on saves only postpaidAllowed', async () => {
    stored = { mode: 'postpaid' };
    render(<PostpaidCard restaurantId="r1" />);
    const box = screen.getByRole('checkbox', { name: 'Allow pay-later tables' }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.getByText(/not active until allowed here/)).toBeInTheDocument();
    fireEvent.click(box);
    await waitFor(() => expect(setDoc).toHaveBeenCalledTimes(1));
    const [ref, data, opts] = setDoc.mock.calls[0] as unknown as [{ path: string }, Record<string, unknown>, unknown];
    expect(ref.path).toBe('Restaurant/r1/settings/dining');
    expect(data).toEqual({ postpaidAllowed: true, postpaidAllowedUpdatedAt: 'now' });
    expect(opts).toEqual({ merge: true });
  });
});
