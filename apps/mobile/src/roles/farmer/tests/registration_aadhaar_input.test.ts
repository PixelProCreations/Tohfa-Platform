/**
 * BUG-09: an Aadhaar typed or pasted the way it is printed on the card ("1234 5678 9012", which is
 * also what the placeholder shows) was cut to "1234567890": the TextInput's maxLength (12) applied
 * to the raw text, spaces included, before the digits were extracted.
 *
 * Now the digits are extracted first and only then limited to 12; the field shows them grouped
 * 4-4-4. BR-69: only `aadhaarLast4` (exactly 4 digits) ever leaves the screen.
 */
import { describe, it, expect, vi } from 'vitest';
import { createAsyncStorageMock } from '../../../tests/mocks/asyncStorageMock';

vi.mock('@react-native-async-storage/async-storage', () => createAsyncStorageMock());

import {
  AADHAAR_DIGITS,
  formatAadhaarForDisplay,
  normalizeAadhaarInput,
} from '../screens/registration/step1Personal/aadhaar';
import { collectStep1Errors } from '../screens/registration/step1Personal/validate';
import { initStep1State } from '../screens/registration/step1Personal/formState';

describe('BUG-09 / BR-69: Aadhaar entry accepts spaced and pasted input', () => {
  it('keeps all 12 digits of a spaced number, typed or pasted', () => {
    expect(normalizeAadhaarInput('1234 5678 9012')).toBe('123456789012');
    expect(normalizeAadhaarInput('1234-5678-9012')).toBe('123456789012');
    expect(normalizeAadhaarInput('  1234  5678  9012 ')).toBe('123456789012');
    expect(normalizeAadhaarInput('123456789012')).toBe('123456789012');
  });

  it('limits to 12 digits only after the separators are gone', () => {
    expect(normalizeAadhaarInput('1234 5678 9012 345')).toBe('123456789012');
    expect(normalizeAadhaarInput('1234567890123')).toBe('123456789012');
    expect(normalizeAadhaarInput('12ab34')).toBe('1234');
    expect(AADHAAR_DIGITS).toBe(12);
  });

  it('shows the digits grouped 4-4-4, and the grouped text normalizes back to the same digits', () => {
    expect(formatAadhaarForDisplay('123456789012')).toBe('1234 5678 9012');
    expect(formatAadhaarForDisplay('12345')).toBe('1234 5');
    expect(formatAadhaarForDisplay('1234')).toBe('1234');
    expect(formatAadhaarForDisplay('')).toBe('');
    // Typing one more digit after the displayed text round-trips.
    expect(normalizeAadhaarInput(`${formatAadhaarForDisplay('12345678')}9`)).toBe('123456789');
  });

  it('a pasted spaced number passes step-1 validation and only the last 4 digits are produced', () => {
    const state = {
      ...initStep1State(undefined),
      fullName: 'Spaced Aadhaar',
      dob: '01 / 01 / 1985',
      gender: 'Male',
      mobileNumber: '9777000301',
      aadhaarNumber: normalizeAadhaarInput('1234 5678 9012'),
      addressLine1: '1 Main Road',
      village: 'Kotagiri',
      taluk: 'Kotagiri',
      district: 'The Nilgiris',
      pincode: '643217',
    };
    const { errors, cleanAadhaar } = collectStep1Errors(state, true);
    expect(errors['aadhaarNumber']).toBeUndefined();
    expect(cleanAadhaar.slice(-4)).toBe('9012');
  });

  it('11 digits is still invalid', () => {
    const state = { ...initStep1State(undefined), aadhaarNumber: normalizeAadhaarInput('1234 5678 901') };
    expect(collectStep1Errors(state, true).errors['aadhaarNumber']).toBeDefined();
  });
});
