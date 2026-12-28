/**
 * Typed rupees <-> integer paise for Market & Pricing, ported verbatim from the mobile money/paise.ts (origin/Dev).
 * Root CLAUDE.md 2.2 forbids float money: everything that compares or subtracts goes through integer paise.
 */
import { format, fromPaise, parseMoney, toPaise, type Paise } from '@tohfa/shared-types';

// Digits with optional Indian/western grouping commas, then at most 2 decimals.
// No sign, no bare ".5" / "5.": a cashier typing those is more likely mistyping.
const RUPEE_INPUT_RE = /^\d+(\.\d{1,2})?$/;

/**
 * Parse a typed rupee string ("500", "500.5", "₹1,250.25") into integer paise.
 * Returns null for empty, garbage, negative or more than 2 decimals, so callers
 * can tell "nothing valid typed" from a real zero.
 */
export function parseRupeesToPaise(input: string): Paise | null {
  const cleaned = input.replace(/₹/g, '').replace(/,/g, '').trim();
  if (!RUPEE_INPUT_RE.test(cleaned)) return null;
  const paise = toPaise(parseMoney(cleaned));
  return Number.isSafeInteger(paise) ? paise : null;
}

/** "₹21,980.50"; whole-rupee amounts drop the ".00" ("₹300"), matching the old formatRupees look. */
export function formatPaise(paise: Paise): string {
  return format(fromPaise(paise)).replace(/\.00$/, '');
}
