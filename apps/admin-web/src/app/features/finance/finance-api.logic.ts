/** Query strings and the Idempotency-Key rules of the Accounts & Finance requests, kept pure for tests. */
import { bodyFingerprint } from '../pricing/pricing-idempotency.logic';
import { idempotencyHeaders } from '../pricing/pricing-api.logic';

/** The API's page maximum: a request-size limit, not a business threshold. */
export const PAGE_LIMIT = 100;
/** One page of each source of the transaction history, as on mobile. */
export const HISTORY_PAGE = 25;
export const LIST_PAGE = 50;

/** Only the filters that are set, as strings. */
export function financeQuery(params: Readonly<Record<string, string | number | null | undefined>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') out[key] = String(value);
  }
  return out;
}

/** Headers of a money-moving write. It never leaves without a key (root CLAUDE.md 2.4). */
export function moneyHeaders(key: string): Record<string, string> {
  if (key.trim() === '') throw new Error('This request must carry an Idempotency-Key');
  return idempotencyHeaders(key);
}

/** What a key is cached on: the action, its record and the body. A retry is the same action, so it replays the key. */
export function writeFingerprint(action: 'approve' | 'reject' | 'expense' | 'cash-close', id: string, body: unknown): string {
  return bodyFingerprint({ action, id, body });
}
