// GENERATED from shared/staff/DiscountSettings.test.jsx by scripts/sync-shared.js. Do not edit this copy.

// Source: shared/staff/DiscountSettings.test.jsx (synced into each staff app).
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const state = { data: null };
const setDoc = vi.fn(() => Promise.resolve());
vi.mock('firebase/firestore', () => ({
  doc: (...parts) => ({ path: parts.slice(1).join('/') }),
  onSnapshot: (_ref, next) => { next({ exists: () => !!state.data, data: () => state.data }); return () => {}; },
  setDoc: (...a) => setDoc(...a),
  serverTimestamp: () => 'now',
}));
vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('../../config/appRestaurant', () => ({ APP_RESTAURANT_ID: 'r1' }));

import DiscountSettings, { readDiscountSettings, percentProblem, SHOWN_DISCOUNT_NOTE } from './DiscountSettings';

beforeEach(() => { state.data = null; setDoc.mockClear(); });

describe('discount settings', () => {
  it('defaults: real offers on, shown discount off, 20%', () => {
    expect(readDiscountSettings({})).toEqual({ realOffersEnabled: true, shownDiscountEnabled: false, shownDiscountDefaultPercent: 20, combosEnabled: false });
    expect(readDiscountSettings({ realOffersEnabled: false, shownDiscountEnabled: true, shownDiscountDefaultPercent: 35, combosEnabled: true }))
      .toEqual({ realOffersEnabled: false, shownDiscountEnabled: true, shownDiscountDefaultPercent: 35, combosEnabled: true });
    expect(readDiscountSettings({ shownDiscountDefaultPercent: 500 }).shownDiscountDefaultPercent).toBe(20);
  });

  it('checks the percentage', () => {
    expect(percentProblem('')).not.toBe('');
    expect(percentProblem('0')).not.toBe('');
    expect(percentProblem('95')).not.toBe('');
    expect(percentProblem('25')).toBe('');
  });

  it('shows the legal note and saves both switches with the edited %', async () => {
    render(<DiscountSettings />);
    expect(screen.getByText(SHOWN_DISCOUNT_NOTE)).toBeTruthy();
    const shown = screen.getByLabelText(/Shown discount on promoted dishes/);
    const percent = screen.getByLabelText(/Default % shown/);
    expect(shown.checked).toBe(false);
    expect(percent.disabled).toBe(true);
    fireEvent.click(shown);
    fireEvent.change(screen.getByLabelText(/Default % shown/), { target: { value: '30' } });
    fireEvent.click(screen.getByLabelText(/Real offers/));
    fireEvent.click(screen.getByText('Save discounts'));
    await waitFor(() => expect(setDoc).toHaveBeenCalled());
    const [ref, data, opts] = setDoc.mock.calls[0];
    expect(ref.path).toBe('Restaurant/r1/settings/discounts');
    expect(data).toMatchObject({ realOffersEnabled: false, shownDiscountEnabled: true, shownDiscountDefaultPercent: 30 });
    expect(opts).toEqual({ merge: true });
  });

  it('refuses to save a bad percentage', () => {
    state.data = { shownDiscountEnabled: true };
    render(<DiscountSettings />);
    fireEvent.change(screen.getByLabelText(/Default % shown/), { target: { value: '99' } });
    expect(screen.getByRole('alert').textContent).toMatch(/1 to 90/);
    expect(screen.getByText('Save discounts').disabled).toBe(true);
  });

  it('without showCombos there is no combo switch and the save leaves combosEnabled alone', async () => {
    render(<DiscountSettings />);
    expect(screen.queryByLabelText(/Combos on the menu/)).toBeNull();
    fireEvent.click(screen.getByText('Save discounts'));
    await waitFor(() => expect(setDoc).toHaveBeenCalled());
    expect('combosEnabled' in setDoc.mock.calls[0][1]).toBe(false);
  });

  it('with showCombos (Maroon) the switch saves combosEnabled', async () => {
    render(<DiscountSettings showCombos />);
    const combos = screen.getByLabelText(/Combos on the menu/);
    expect(combos.checked).toBe(false);
    fireEvent.click(combos);
    fireEvent.click(screen.getByText('Save discounts'));
    await waitFor(() => expect(setDoc).toHaveBeenCalled());
    expect(setDoc.mock.calls[0][1]).toMatchObject({ combosEnabled: true });
  });
});
