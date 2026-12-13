/**
 * BR-281a: shared integer percentage helper `applyPercentChange` (@tohfa/shared-types).
 * Written test-first before the S2.1 implementation.
 */
import { describe, expect, it } from 'vitest';
import * as sharedTypes from '@tohfa/shared-types';
import { MoneyError, parseMoney, type Money } from '@tohfa/shared-types';

type ApplyPercentChangeFn = (money: Money, percentHundredths: number, roundingPaise: number) => Money;

const applyPercentChange = (sharedTypes as unknown as { applyPercentChange?: ApplyPercentChangeFn })
  .applyPercentChange;

describe('BR-281a: applyPercentChange integer maths', () => {
  it('BR-281a: computes 110.00 + 5% rounded half-up to 100 paise -> 116.00', () => {
    expect(applyPercentChange!(parseMoney('110.00'), 500, 100)).toBe('116.00');
  });

  it('BR-281a: computes 110.00 + 5% rounded to 1 paisa -> 115.50', () => {
    expect(applyPercentChange!(parseMoney('110.00'), 500, 1)).toBe('115.50');
  });

  it('BR-281a: computes 45.00 - 10% rounded half-up to 100 paise -> 41.00 (40.50 rounds up)', () => {
    expect(applyPercentChange!(parseMoney('45.00'), -1000, 100)).toBe('41.00');
  });

  it('BR-281a: clamps 0.50 - 50% @ 100 paise up to floor of 1.00', () => {
    expect(applyPercentChange!(parseMoney('0.50'), -5000, 100)).toBe('1.00');
  });

  it('BR-281a: handles fractional percent in hundredths (+2.5% = 250 -> 102.50)', () => {
    expect(applyPercentChange!(parseMoney('100.00'), 250, 1)).toBe('102.50');
    expect(applyPercentChange!(parseMoney('100.00'), 250, 50)).toBe('102.50');
    expect(applyPercentChange!(parseMoney('100.00'), 250, 100)).toBe('103.00');
  });

  it('BR-281a: rejects non-integer percentHundredths or invalid roundingPaise with MoneyError', () => {
    expect(() => applyPercentChange!(parseMoney('100.00'), 2.5, 100)).toThrow(MoneyError);
    expect(() => applyPercentChange!(parseMoney('100.00'), 500, 0)).toThrow(MoneyError);
    expect(() => applyPercentChange!(parseMoney('100.00'), 500, 1.5)).toThrow(MoneyError);
  });

  it('BR-281a: computes exact BigInt arithmetic near numeric(12,2) maximum without precision loss', () => {
    // Max numeric(12,2) < 10^10 rupees = 10^12 paise; e.g. 9000000000.01 (9e11 + 1 paise)
    // With +100% (10000 bp) -> 18000000000.02 @ roundingPaise=1; exceeds Number.MAX_SAFE_INTEGER when multiplied by 20000 before /10000!
    // Use a safe-output value near 9_000_000_000.00 (9e11 paise): * 20000 = 1.8e16 > 2^53 (9.007e15),
    // yet final output is 18_000_000_000.00? Keep final output <= 9e11 paise so safe integer:
    // e.g. 4_500_000_000.01 = 450_000_000_001 paise -> * 15000 = 6.75e15 (< 2^53) or +11% = 11100:
    // 800_000_000_003 paise * 11100 = 8.88e15 -> try 900_000_000_003 paise (9000000000.03) * 10001 (+0.01% = 1) = 9_000_900_000_030_003 (> 2^53 = 9_007_199_254_740_991)!
    // Wait: 900_000_000_003 * 10001 = 9_000_900_000_030_003 (< 9.007e15); use +5% (10500):
    // 8_500_000_000.05 = 850_000_000_005 paise * 10500 = 8_925_000_000_052_500;
    // Try 9_500_000_000.01 = 950_000_000_001 paise * 10500 = 9_975_000_000_010_500 > 2^53, final = 997_500_000_001 paise? Check:
    // 950000000001 * 10500 = 9975000000010500n -> / 10000n = 997500000001.05 -> 997500000001 paise (safe integer!).
    const big = parseMoney('9500000000.01');
    expect(applyPercentChange!(big, 500, 1)).toBe('9975000000.01');
    // Half-up check on BigInt: 9500000000.05 (950000000005 paise) * 10500 = 9975000000052500 -> .25 -> 997500000005;
    // 9500000000.10 (950000000010 paise) * 10500 = 9975000000105000 -> exact half (.50) -> rounds UP to 997500000011!
    const exactHalfBig = parseMoney('9500000000.10');
    expect(applyPercentChange!(exactHalfBig, 500, 1)).toBe('9975000000.11');
  });
});
