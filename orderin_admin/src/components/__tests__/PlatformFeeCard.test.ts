import { describe, it, expect } from 'vitest';
import { validatePlatformFee, DEFAULT_PLATFORM_FEE } from '../PlatformFeeCard';

describe('validatePlatformFee', () => {
  it('accepts the default fee', () => {
    expect(validatePlatformFee(DEFAULT_PLATFORM_FEE)).toBeNull();
  });
  it('rejects a blank name, negative or huge percentages, and no payment methods', () => {
    expect(validatePlatformFee({ ...DEFAULT_PLATFORM_FEE, label: ' ' })).toMatch(/name/);
    expect(validatePlatformFee({ ...DEFAULT_PLATFORM_FEE, value: -1 })).toMatch(/0 or more/);
    expect(validatePlatformFee({ ...DEFAULT_PLATFORM_FEE, value: 60 })).toMatch(/50%/);
    expect(validatePlatformFee({ ...DEFAULT_PLATFORM_FEE, appliesTo: [] })).toMatch(/payment method/);
  });
  it('allows a large flat fee and no methods when switched off', () => {
    expect(validatePlatformFee({ ...DEFAULT_PLATFORM_FEE, mode: 'flat', value: 75 })).toBeNull();
    expect(validatePlatformFee({ ...DEFAULT_PLATFORM_FEE, enabled: false, appliesTo: [] })).toBeNull();
  });
});
