import { describe, it, expect } from 'vitest';
import { validatePlatformFee, DEFAULT_PLATFORM_FEE } from '../PlatformFeeCard';

describe('tax on the platform fee', () => {
  it('is optional and checked when set', () => {
    expect(validatePlatformFee({ ...DEFAULT_PLATFORM_FEE, tax: null })).toBeNull();
    expect(validatePlatformFee({ ...DEFAULT_PLATFORM_FEE, tax: { label: 'GST', rate: 18, included: true } })).toBeNull();
    expect(validatePlatformFee({ ...DEFAULT_PLATFORM_FEE, tax: { label: 'GST', rate: 80, included: true } })).toMatch(/between 0 and 50/);
    expect(validatePlatformFee({ ...DEFAULT_PLATFORM_FEE, tax: { label: ' ', rate: 20, included: false } })).toMatch(/name/);
  });
});
