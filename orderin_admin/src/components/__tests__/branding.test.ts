import { describe, it, expect } from 'vitest';
import { EMPTY_BRANDING, brandingFromDoc, brandingToDoc, validateBranding } from '../BrandingCard';

describe('white-label settings (TODO F9): name, logo, tab title, time zone', () => {
  it('defaults are valid: India time', () => {
    expect(validateBranding(EMPTY_BRANDING)).toBeNull();
    expect(brandingFromDoc(undefined)).toEqual(EMPTY_BRANDING);
  });

  it('refuses bad links, long names and unknown time zones', () => {
    expect(validateBranding({ ...EMPTY_BRANDING, logoUrl: 'javascript:alert(1)' })).toMatch(/Logo/);
    expect(validateBranding({ ...EMPTY_BRANDING, displayName: 'x'.repeat(81) })).toMatch(/Name/);
    expect(validateBranding({ ...EMPTY_BRANDING, timeZone: 'Mars/Base' })).toMatch(/Time zone/);
  });

  it('stores only name, logo and time zone; old theme and colours are dropped', () => {
    const old = { branding: { displayName: ' Café Berlin ', logoUrl: '/logo.png', theme: 'black', colors: { accent: '#C0FFEE' }, timeZone: 'Europe/Berlin' } };
    const b = brandingFromDoc(old);
    expect(b).toEqual({ displayName: ' Café Berlin ', logoUrl: '/logo.png', timeZone: 'Europe/Berlin' });
    expect(validateBranding(b)).toBeNull();
    expect(brandingToDoc(b)).toEqual({ displayName: 'Café Berlin', logoUrl: '/logo.png', timeZone: 'Europe/Berlin' });
  });
});
