import { describe, it, expect } from 'vitest';
import { EMPTY_BRANDING, brandingFromDoc, brandingToDoc, validateBranding } from '../BrandingCard';

describe('white-label settings (TODO F9)', () => {
  it('defaults are valid: INR, en-IN, India time, app theme', () => {
    expect(validateBranding(EMPTY_BRANDING)).toBeNull();
    expect(brandingFromDoc(undefined)).toEqual(EMPTY_BRANDING);
  });

  it('refuses bad links, colours, currencies and time zones', () => {
    expect(validateBranding({ ...EMPTY_BRANDING, logoUrl: 'javascript:alert(1)' })).toMatch(/Logo/);
    expect(validateBranding({ ...EMPTY_BRANDING, colors: { ...EMPTY_BRANDING.colors, accent: 'gold' } })).toMatch(/hex/);
    expect(validateBranding({ ...EMPTY_BRANDING, currency: 'RUPEE' })).toMatch(/Currency/);
    expect(validateBranding({ ...EMPTY_BRANDING, currency: 'XYZ' })).toMatch(/Currency/);
    expect(validateBranding({ ...EMPTY_BRANDING, timeZone: 'Mars/Base' })).toMatch(/Time zone/);
    expect(validateBranding({ ...EMPTY_BRANDING, theme: 'neon' })).toMatch(/theme/);
  });

  it('a German restaurant: EUR, de-DE, Berlin time', () => {
    const b = { ...EMPTY_BRANDING, displayName: ' Café Berlin ', theme: 'black', currency: 'eur', locale: 'de-DE', timeZone: 'Europe/Berlin',
      colors: { ...EMPTY_BRANDING.colors, accent: '#C0FFEE' } };
    expect(validateBranding(b)).toBeNull();
    expect(brandingToDoc(b)).toEqual({
      displayName: 'Café Berlin', logoUrl: '', theme: 'black', colors: { accent: '#C0FFEE' }, currency: 'EUR', locale: 'de-DE', timeZone: 'Europe/Berlin',
    });
    expect(brandingFromDoc({ branding: brandingToDoc(b) }).colors.accent).toBe('#C0FFEE');
  });
});
