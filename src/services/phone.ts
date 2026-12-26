import { DIAL_CODES } from '../content/site';
import type { PhoneInput } from './types';

const PHONE_RULES: Record<string, { test: (digits: string) => boolean; message: string }> = {
  '+91': { test: (digits) => /^[6-9]\d{9}$/.test(digits), message: 'Enter a 10-digit Indian mobile number.' },
  '+1': { test: (digits) => /^\d{10}$/.test(digits), message: 'Enter a 10-digit US or Canada number.' },
  '+44': { test: (digits) => /^\d{10,11}$/.test(digits), message: 'Enter a UK number (10–11 digits).' },
  '+971': { test: (digits) => /^\d{9}$/.test(digits), message: 'Enter a 9-digit UAE mobile number.' },
  '+65': { test: (digits) => /^\d{8}$/.test(digits), message: 'Enter an 8-digit Singapore number.' },
  '+61': { test: (digits) => /^\d{9}$/.test(digits), message: 'Enter a 9-digit Australian number, without the leading 0.' },
};

export function validatePhone(input: PhoneInput): string | null {
  const digits = input.nationalNumber.replace(/\D/g, '');
  if (digits !== input.nationalNumber) return 'Use digits only, without spaces.';
  const rule = PHONE_RULES[input.dialCode];
  if (rule) return rule.test(digits) ? null : rule.message;
  if (digits.length < 6 || digits.length > 14) {
    return 'Enter the mobile number for the selected country, without the country code.';
  }
  return null;
}

export function formatDestination(input: PhoneInput): string {
  const n = input.nationalNumber;
  if (input.dialCode === '+91' && n.length === 10) {
    return `${input.dialCode} ${n.slice(0, 5)} ${n.slice(5)}`;
  }
  return `${input.dialCode} ${n}`;
}

export function toE164(input: PhoneInput): string {
  return `${input.dialCode}${input.nationalNumber.replace(/\D/g, '')}`;
}

export function parseE164(phoneE164: string): PhoneInput {
  const cleaned = (phoneE164 || '').trim();
  // Match longest known dial code first
  const sorted = [...DIAL_CODES].sort((a, b) => b.code.length - a.code.length);
  for (const item of sorted) {
    if (cleaned.startsWith(item.code)) {
      return { dialCode: item.code, nationalNumber: cleaned.slice(item.code.length).replace(/\D/g, '') };
    }
  }
  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1).replace(/\D/g, '');
    if (digits.length > 10) {
      return { dialCode: `+${digits.slice(0, digits.length - 10)}`, nationalNumber: digits.slice(-10) };
    }
  }
  return { dialCode: '+91', nationalNumber: cleaned.replace(/\D/g, '') };
}
