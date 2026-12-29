/**
 * BR-335: the farmer's 6-digit delivery token. Pure, no I/O.
 *
 * The token is never stored. It is DERIVED from a server key, the listing and a counter (`nonce`),
 * the way the pickup QR is (BR-194, orders.display.ts), so the farmer's own read can show it again.
 * The row keeps only a digest under a second key: six digits hashed without a key could be
 * recovered from a copy of the database by trying all million values.
 */
import { createHmac } from 'node:crypto';

function domainKey(secret: string, domain: string): Buffer {
  return createHmac('sha256', secret).update(domain).digest();
}

/** The token of `listingId` for this nonce: always six digits. */
export function deriveDeliveryToken(secret: string, listingId: string, nonce: number): string {
  const mac = createHmac('sha256', domainKey(secret, 'tohfa.delivery-token.v1')).update(`v1|${listingId}|${nonce}`).digest();
  // 48 bits modulo a million: the bias is below 1 in 10^8.
  return String(mac.readUIntBE(0, 6) % 1_000_000).padStart(6, '0');
}

/** What is stored and searched instead of the token. */
export function digestDeliveryToken(secret: string, token: string): string {
  return createHmac('sha256', domainKey(secret, 'tohfa.delivery-token-digest.v1')).update(`v1|${token}`).digest('hex');
}
