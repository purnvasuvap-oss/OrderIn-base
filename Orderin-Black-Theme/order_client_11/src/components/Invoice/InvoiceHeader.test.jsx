// GENERATED from shared/ui/InvoiceHeader.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import InvoiceHeader from './InvoiceHeader';

describe('InvoiceHeader (TODO F1)', () => {
  it('shows nothing made up when there is no invoice or name', () => {
    render(<InvoiceHeader />);
    expect(screen.getByTestId('invoice-header').textContent).toBe('');
  });

  it('shows the restaurant name without invoice lines before payment', () => {
    render(<InvoiceHeader name="Spice Hut" invoice={{ legalName: 'X' }} />);
    expect(screen.getByText('Spice Hut')).toBeTruthy();
    expect(screen.queryByText('TAX INVOICE')).toBeNull();
  });

  it('shows the invoice number and the seller IDs saved on the order', () => {
    render(<InvoiceHeader name="Spice Hut" invoice={{
      no: 'SH/26-27/00001', legalName: 'Spice Hut Pvt Ltd', address: 'Hyderabad',
      taxIdLabel: 'GSTIN', taxId: '36ABCDE1234F1Z5', licenceLabel: 'FSSAI', licence: '', codeLabel: 'SAC', code: '996331',
    }} />);
    expect(screen.getByText('Spice Hut Pvt Ltd')).toBeTruthy();
    expect(screen.getByText('TAX INVOICE')).toBeTruthy();
    expect(screen.getByText('Invoice no: SH/26-27/00001')).toBeTruthy();
    expect(screen.getByText('GSTIN: 36ABCDE1234F1Z5')).toBeTruthy();
    expect(screen.getByText('SAC: 996331')).toBeTruthy();
    expect(screen.queryByText(/FSSAI/)).toBeNull(); // empty fields are left out
  });
});
