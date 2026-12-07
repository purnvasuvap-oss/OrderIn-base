// GENERATED from shared/ui/InvoiceHeader.jsx by scripts/sync-shared.js. Do not edit this copy.

// Top of a printed bill: the business name and, once the order is paid and
// the restaurant has turned tax invoices on, the invoice details the server
// saved on the order (TODO F1). Source: shared/ui/InvoiceHeader.jsx.
import React from 'react';

const line = { fontSize: 11, textAlign: 'center', margin: '2px 0' };

export default function InvoiceHeader({ invoice = null, name = '', address = '' }) {
  const inv = invoice && invoice.no ? invoice : null;
  const business = (inv && inv.legalName) || name;
  const where = (inv && inv.address) || address;
  const ids = inv
    ? [[inv.taxIdLabel, inv.taxId], [inv.licenceLabel, inv.licence], [inv.codeLabel, inv.code]].filter(([, v]) => v)
    : [];
  return (
    <div className="invoice-header" data-testid="invoice-header">
      {business && <div className="business">{business}</div>}
      {where && <div className="address small">{where}</div>}
      {inv && (
        <>
          <div style={{ ...line, fontWeight: 700, marginTop: 6, letterSpacing: 1 }}>TAX INVOICE</div>
          <div style={line}>Invoice no: {inv.no}</div>
          {ids.map(([label, value]) => (
            <div key={label} style={line}>{label}: {value}</div>
          ))}
        </>
      )}
    </div>
  );
}
