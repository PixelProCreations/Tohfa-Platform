import { describe, expect, it } from 'vitest';
import { formatKg } from '../utils/money';

describe('invoice line quantity', () => {
  it('formatKg takes the JSON number an invoice line carries as well as a decimal string', () => {
    expect(formatKg(1)).toBe('1 kg');
    expect(formatKg(2.5)).toBe('2.5 kg');
    expect(formatKg('1.500')).toBe('1.5 kg');
    expect(formatKg(undefined)).toBe('');
  });
});
