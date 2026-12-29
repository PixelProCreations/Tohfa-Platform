import { parseMoney, toPaise } from '@tohfa/shared-types';

/** Digits with at most two decimals, after the grouping commas, spaces and ₹ are removed. */
const RUPEES_RE = /^\d+(\.\d{1,2})?$/;

/**
 * Rupee text typed by the farmer ("1,250.50", "₹ 500") -> integer paise, or
 * null when it is not a positive amount with at most two decimals.
 *
 * Goes through the shared `parseMoney` / `toPaise` string arithmetic (the same
 * path SaleTransferCullScreen uses for a sale price), so no float multiply is
 * ever involved: "0.29" is 29 paise, not 28.999…. Unlike the wage helper in
 * addWorker/money.ts there is no rounding fallback: "12.345" is refused rather
 * than silently rounded. Upper limits are the server's to enforce.
 */
export function rupeesTextToPaise(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, '');
  if (!RUPEES_RE.test(cleaned)) return null;
  const paise = toPaise(parseMoney(cleaned));
  return Number.isSafeInteger(paise) && paise > 0 ? paise : null;
}
