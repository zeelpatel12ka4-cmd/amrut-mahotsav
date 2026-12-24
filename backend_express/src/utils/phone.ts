import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

export interface NormalizedPhone {
  raw: string;
  e164: string | null;
  countryCode: string | null;
  nationalDigits: string;
  isValid: boolean;
}

/**
 * Country-code-aware mobile normalization (PRD §8.1 / TRD §7).
 * Handles Indian (+91) numbers AND international NRI numbers without throwing.
 */
export function normalizePhone(rawInput: string, defaultCountry: CountryCode = 'IN'): NormalizedPhone {
  const raw = String(rawInput ?? '').trim();
  const digits = raw.replace(/\D/g, '');
  if (!raw || digits.length < 6) {
    return { raw, e164: null, countryCode: null, nationalDigits: digits, isValid: false };
  }

  // Handle inputs like "919876543210" without leading "+"
  const candidate = raw.startsWith('+')
    ? raw
    : digits.length > 10 && !digits.startsWith('0')
      ? `+${digits}`
      : raw;

  const parsed = parsePhoneNumberFromString(candidate, defaultCountry);
  if (parsed && parsed.isValid()) {
    return {
      raw,
      e164: parsed.number,
      countryCode: `+${parsed.countryCallingCode}`,
      nationalDigits: parsed.nationalNumber,
      isValid: true,
    };
  }

  // Fallback for legacy/unusual numbers so historical import never drops raw data
  const fallbackE164 =
    digits.length === 10
      ? `+91${digits}`
      : digits.length >= 11 && digits.length <= 15
        ? `+${digits}`
        : null;

  return {
    raw,
    e164: fallbackE164,
    countryCode: fallbackE164?.startsWith('+91') ? '+91' : null,
    nationalDigits: digits,
    isValid: false,
  };
}

export function maskPhone(e164OrRaw: string | null | undefined): string {
  if (!e164OrRaw) return '';
  const clean = e164OrRaw.trim();
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, Math.min(3, clean.length - 4))}${'*'.repeat(Math.max(4, clean.length - 7))}${clean.slice(-4)}`;
}

/**
 * Strict validation for NEW event registrations & phone edits:
 * - Indian numbers (+91 or bare 10-digit) must be valid Indian mobile numbers (starting 6–9, 10 digits).
 * - International/NRI numbers with explicit country code (+1, +44, etc.) must pass libphonenumber-js validation.
 * NOTE: Legacy Excel imports continue using normalizePhone() directly so historical raw values are never dropped.
 */
export function isValidRegistrationPhone(phone: NormalizedPhone): boolean {
  if (!phone.e164 || !phone.isValid) return false;
  if (phone.countryCode === '+91') {
    return /^[6-9]\d{9}$/.test(phone.nationalDigits);
  }
  return true;
}
