import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Razorpay Standard Checkout signature (BR-316): HMAC-SHA256 of `<order_id>|<payment_id>` keyed
 * with the account's KEY SECRET (not the webhook secret), hex encoded. The SDK hands this to the
 * app on success; only the server holds the secret, so a valid signature proves the payment id
 * really belongs to the gateway order the server created.
 *
 * Provider-independent on purpose: under PAYMENT_PROVIDER=mock the same scheme runs with the
 * mock secret, so the verify code path a test exercises is the production one.
 */
export function checkoutSignature(gatewayOrderId: string, gatewayPaymentId: string, keySecret: string): string {
  return createHmac('sha256', keySecret).update(`${gatewayOrderId}|${gatewayPaymentId}`).digest('hex');
}

export function verifyCheckoutSignature(
  gatewayOrderId: string,
  gatewayPaymentId: string,
  signature: string,
  keySecret: string,
): boolean {
  if (!keySecret || !signature || !gatewayOrderId || !gatewayPaymentId) return false;
  const expected = Buffer.from(checkoutSignature(gatewayOrderId, gatewayPaymentId, keySecret), 'utf-8');
  const given = Buffer.from(signature, 'utf-8');
  if (given.length !== expected.length) return false;
  return timingSafeEqual(given, expected);
}
