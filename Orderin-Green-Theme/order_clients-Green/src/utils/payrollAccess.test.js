// GENERATED from shared/staff/features/utils/payrollAccess.test.js by scripts/sync-shared.js. Do not edit this copy.

import { payrollClaimsAllow } from './payrollAccess';

const NOW = 1_800_000_000;

describe('payrollClaimsAllow', () => {
  it('allows an admin', () => {
    expect(payrollClaimsAllow({ admin: true }, 'r1', NOW)).toBe(true);
  });

  it('allows the payroll sign-in token only for its own restaurant', () => {
    expect(payrollClaimsAllow({ payrollAccess: true, restaurantId: 'r1' }, 'r1', NOW)).toBe(true);
    expect(payrollClaimsAllow({ payrollAccess: true, restaurantId: 'r2' }, 'r1', NOW)).toBe(false);
  });

  it('allows staff of this restaurant while the payroll unlock is still open', () => {
    expect(payrollClaimsAllow({ staff: true, rid: 'r1', sections: { PayrollAccess: NOW + 60 } }, 'r1', NOW)).toBe(true);
  });

  it('refuses an expired unlock, another section, another restaurant, or no claims', () => {
    expect(payrollClaimsAllow({ staff: true, rid: 'r1', sections: { PayrollAccess: NOW - 1 } }, 'r1', NOW)).toBe(false);
    expect(payrollClaimsAllow({ staff: true, rid: 'r1', sections: { FinanceAccess: NOW + 60 } }, 'r1', NOW)).toBe(false);
    expect(payrollClaimsAllow({ staff: true, rid: 'r2', sections: { PayrollAccess: NOW + 60 } }, 'r1', NOW)).toBe(false);
    expect(payrollClaimsAllow({ staff: true, rid: 'r1' }, 'r1', NOW)).toBe(false);
    expect(payrollClaimsAllow(null, 'r1', NOW)).toBe(false);
  });
});
