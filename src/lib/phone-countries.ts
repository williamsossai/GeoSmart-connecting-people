// Lightweight international calling-code catalog & E.164 phone helper
// Designed for low-end mobile devices with zero heavy third-party bundles.

export interface PhoneCountryOption {
  iso: string;
  name: string;
  dialCode: string; // digits only, without leading '+'
  example: string;
}

export const PHONE_COUNTRIES: PhoneCountryOption[] = [
  { iso: 'NG', name: 'Nigeria', dialCode: '234', example: '801 234 5678' },
  { iso: 'GB', name: 'United Kingdom', dialCode: '44', example: '7700 900123' },
  { iso: 'US', name: 'United States', dialCode: '1', example: '650 555 0100' },
  { iso: 'CA', name: 'Canada', dialCode: '1', example: '416 555 0199' },
  { iso: 'GH', name: 'Ghana', dialCode: '233', example: '24 123 4567' },
  { iso: 'KE', name: 'Kenya', dialCode: '254', example: '712 345678' },
  { iso: 'ZA', name: 'South Africa', dialCode: '27', example: '82 123 4567' },
  { iso: 'IE', name: 'Ireland', dialCode: '353', example: '85 123 4567' },
  { iso: 'DE', name: 'Germany', dialCode: '49', example: '151 23456789' },
  { iso: 'FR', name: 'France', dialCode: '33', example: '6 12 34 56 78' },
  { iso: 'NL', name: 'Netherlands', dialCode: '31', example: '6 12345678' },
  { iso: 'ES', name: 'Spain', dialCode: '34', example: '612 34 56 78' },
  { iso: 'IT', name: 'Italy', dialCode: '39', example: '312 345 6789' },
  { iso: 'PT', name: 'Portugal', dialCode: '351', example: '912 345 678' },
  { iso: 'BE', name: 'Belgium', dialCode: '32', example: '470 12 34 56' },
  { iso: 'SE', name: 'Sweden', dialCode: '46', example: '70 123 45 67' },
  { iso: 'NO', name: 'Norway', dialCode: '47', example: '412 34 567' },
  { iso: 'CH', name: 'Switzerland', dialCode: '41', example: '78 123 45 67' },
  { iso: 'AU', name: 'Australia', dialCode: '61', example: '412 345 678' },
  { iso: 'NZ', name: 'New Zealand', dialCode: '64', example: '21 123 4567' },
  { iso: 'IN', name: 'India', dialCode: '91', example: '98765 43210' },
  { iso: 'PK', name: 'Pakistan', dialCode: '92', example: '301 2345678' },
  { iso: 'BD', name: 'Bangladesh', dialCode: '880', example: '1712 345678' },
  { iso: 'AE', name: 'United Arab Emirates', dialCode: '971', example: '50 123 4567' },
  { iso: 'SA', name: 'Saudi Arabia', dialCode: '966', example: '50 123 4567' },
  { iso: 'QA', name: 'Qatar', dialCode: '974', example: '5012 3456' },
  { iso: 'EG', name: 'Egypt', dialCode: '20', example: '100 123 4567' },
  { iso: 'CM', name: 'Cameroon', dialCode: '237', example: '6 71 23 45 67' },
  { iso: 'CI', name: "Côte d'Ivoire", dialCode: '225', example: '07 12 34 56 78' },
  { iso: 'SN', name: 'Senegal', dialCode: '221', example: '77 123 45 67' },
  { iso: 'TZ', name: 'Tanzania', dialCode: '255', example: '712 345 678' },
  { iso: 'UG', name: 'Uganda', dialCode: '256', example: '712 345678' },
  { iso: 'ET', name: 'Ethiopia', dialCode: '251', example: '91 123 4567' },
  { iso: 'RW', name: 'Rwanda', dialCode: '250', example: '788 123 456' },
  { iso: 'ZW', name: 'Zimbabwe', dialCode: '263', example: '71 234 5678' },
  { iso: 'ZM', name: 'Zambia', dialCode: '260', example: '97 1234567' },
  { iso: 'SL', name: 'Sierra Leone', dialCode: '232', example: '76 123456' },
  { iso: 'LR', name: 'Liberia', dialCode: '231', example: '77 012 3456' },
  { iso: 'GM', name: 'Gambia', dialCode: '220', example: '301 2345' },
  { iso: 'BJ', name: 'Benin', dialCode: '229', example: '97 12 34 56' },
  { iso: 'TG', name: 'Togo', dialCode: '228', example: '90 12 34 56' },
  { iso: 'JM', name: 'Jamaica', dialCode: '1876', example: '555 0199' },
  { iso: 'TT', name: 'Trinidad & Tobago', dialCode: '1868', example: '555 0199' },
  { iso: 'BB', name: 'Barbados', dialCode: '1246', example: '555 0199' },
  { iso: 'BR', name: 'Brazil', dialCode: '55', example: '11 91234 5678' },
  { iso: 'MX', name: 'Mexico', dialCode: '52', example: '55 1234 5678' },
  { iso: 'PH', name: 'Philippines', dialCode: '63', example: '917 123 4567' },
  { iso: 'SG', name: 'Singapore', dialCode: '65', example: '8123 4567' },
  { iso: 'MY', name: 'Malaysia', dialCode: '60', example: '12 345 6789' },
  { iso: 'JP', name: 'Japan', dialCode: '81', example: '90 1234 5678' },
];

export const PHONE_COUNTRIES_BY_ISO: Record<string, PhoneCountryOption> = Object.fromEntries(
  PHONE_COUNTRIES.map((c) => [c.iso, c]),
);

const E164_RE = /^\+[1-9]\d{6,14}$/;

/**
 * Combines a selected country dial code and user-entered national/international number
 * into a strict E.164 string (e.g. "+447700900123"), or returns an error string.
 */
export function buildE164PhoneNumber(
  countryIso: string,
  rawInput: string,
): { e164: string; countryIso: string } | { error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { error: 'Enter a mobile phone number.' };
  }

  const normalizedIso = countryIso.trim().toUpperCase();
  const country = PHONE_COUNTRIES_BY_ISO[normalizedIso];
  if (!country) {
    return { error: 'Choose a valid country code.' };
  }

  // If user pasted a full E.164 number starting with '+'
  if (trimmed.startsWith('+')) {
    const cleaned = `+${trimmed.slice(1).replace(/\D/g, '')}`;
    if (!E164_RE.test(cleaned)) {
      return { error: 'Enter a valid international mobile number (7 to 15 digits).' };
    }
    const inferredIso = inferCountryIsoFromE164(cleaned) || normalizedIso;
    return { e164: cleaned, countryIso: inferredIso };
  }

  // Strip spaces, dashes, parentheses, dots
  let digits = trimmed.replace(/\D/g, '');
  if (!digits) {
    return { error: 'Enter a valid mobile phone number.' };
  }

  // Handle "00..." international prefix
  if (digits.startsWith('00') && digits.length > 8) {
    const cleaned = `+${digits.slice(2)}`;
    if (!E164_RE.test(cleaned)) {
      return { error: 'Enter a valid international mobile number.' };
    }
    return { e164: cleaned, countryIso: inferCountryIsoFromE164(cleaned) || normalizedIso };
  }

  // Strip single leading trunk zero (e.g., 07700... in UK, 0801... in Nigeria)
  if (digits.startsWith('0') && country.dialCode !== '39') {
    digits = digits.replace(/^0+/, '');
  }

  // Avoid doubling dial code if user included it without '+'
  if (digits.startsWith(country.dialCode) && digits.length >= country.dialCode.length + 7) {
    const candidate = `+${digits}`;
    if (E164_RE.test(candidate)) {
      return { e164: candidate, countryIso: normalizedIso };
    }
  }

  const e164 = `+${country.dialCode}${digits}`;
  if (!E164_RE.test(e164)) {
    return { error: 'Enter a valid mobile number for the selected country.' };
  }
  return { e164, countryIso: normalizedIso };
}

export function isValidE164(value: string): boolean {
  return E164_RE.test(value.trim());
}

/**
 * Matches longest dial code first to infer country ISO from an E.164 phone number.
 */
export function inferCountryIsoFromE164(e164: string): string | null {
  if (!e164.startsWith('+')) return null;
  const digits = e164.slice(1);
  const sorted = [...PHONE_COUNTRIES].sort((a, b) => b.dialCode.length - a.dialCode.length);
  for (const c of sorted) {
    if (digits.startsWith(c.dialCode)) {
      return c.iso;
    }
  }
  return null;
}

/**
 * Masks a phone number for private account display if needed (e.g. "+44 •••••• 0123").
 */
export function formatPrivatePhoneMask(e164: string | null | undefined): string {
  if (!e164) return '';
  const clean = e164.trim();
  if (clean.length <= 6) return clean;
  const prefix = clean.slice(0, Math.min(4, clean.length - 4));
  const suffix = clean.slice(-4);
  return `${prefix} ••••• ${suffix}`;
}
