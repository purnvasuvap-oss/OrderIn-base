import { describe, it, expect } from 'vitest';
import { EMPTY_PUBLIC_DETAILS, fromRestaurantDoc, validatePublicDetails } from '../PublicDetailsCard';

describe('public details (TODO F6, F7)', () => {
  it('accepts a Google place ID and refuses anything else', () => {
    expect(validatePublicDetails({ ...EMPTY_PUBLIC_DETAILS, googlePlaceId: 'ChIJN1t_tDeuEmsRUsoyG83frY4' })).toBeNull();
    expect(validatePublicDetails({ ...EMPTY_PUBLIC_DETAILS, googlePlaceId: 'https://maps.google.com/x' })).toMatch(/place ID/);
    expect(validatePublicDetails(EMPTY_PUBLIC_DETAILS)).toBeNull();
  });
  it('checks the contact email and refund days', () => {
    expect(validatePublicDetails({ ...EMPTY_PUBLIC_DETAILS, legal: { ...EMPTY_PUBLIC_DETAILS.legal, contactEmail: 'nope' } })).toMatch(/email/);
    expect(validatePublicDetails({ ...EMPTY_PUBLIC_DETAILS, legal: { ...EMPTY_PUBLIC_DETAILS.legal, refundDays: 0 } })).toMatch(/Refund days/);
  });
  it('reads stored values with safe defaults', () => {
    expect(fromRestaurantDoc(undefined)).toEqual(EMPTY_PUBLIC_DETAILS);
    expect(fromRestaurantDoc({ googlePlaceId: 'abc', legal: { reviewed: true, refundDays: 5, jurisdiction: 'Kerala' } }).legal)
      .toMatchObject({ reviewed: true, refundDays: 5, jurisdiction: 'Kerala', businessName: '' });
  });
});
