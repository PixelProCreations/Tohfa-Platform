/**
 * API money (a decimal string) <-> integer paise <-> display text. Root CLAUDE.md 2.2 forbids float money, so every
 * sum and comparison of this module goes through these integers. A value the API did not send, or sent malformed, is
 * null here and a dash on screen: never a made-up zero.
 */
import { fromPaise, isMoney, parseMoney, toPaise, type Paise } from '@tohfa/shared-types';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { formatPaise } from '../pricing/pricing-money.logic';

export { parseRupeesToPaise } from '../pricing/pricing-money.logic';

export function paiseOf(value: string | null | undefined): Paise | null {
  if (!isMoney(value)) return null;
  const paise = toPaise(parseMoney(value));
  return Number.isSafeInteger(paise) ? paise : null;
}

export function paiseText(paise: Paise | null): string {
  return paise === null ? NO_VALUE : formatPaise(paise);
}

export function moneyText(value: string | null | undefined): string {
  return paiseText(paiseOf(value));
}

/** "-₹1.50" for a shortfall, "₹1.50" for an excess, as the mobile cash close writes it. */
export function signedPaiseText(paise: Paise): string {
  return paise < 0 ? `-${formatPaise(-paise)}` : formatPaise(paise);
}

/** The exact sum, or null when one amount is malformed: a partial total would read as the real one. */
export function sumMoney(values: readonly string[]): Paise | null {
  let total: Paise = 0;
  for (const value of values) {
    const paise = paiseOf(value);
    if (paise === null) return null;
    total += paise;
  }
  return total;
}

/** The openapi Money string of an exact paise amount. */
export function moneyString(paise: Paise): string {
  return fromPaise(paise);
}
