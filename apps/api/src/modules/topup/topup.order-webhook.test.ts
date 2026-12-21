/**
 * BR-316: Razorpay has one webhook URL per account. A signed event whose gateway order is not a
 * top-up's is handed to the order payment service (the confirm function verify also uses); a
 * top-up's event never reaches it, and an unsigned event reaches nothing.
 *
 * Pure unit test: fake top-up repo, the real mock gateway (real HMAC), a recording order hook.
 */
import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { config } from '../../config.js';
import type { Executor } from '../../db/pool.js';
import { MockPaymentGateway } from '../../payments/mock.gateway.js';
import type { WebhookEvent } from '../../payments/gateway.js';
import { createTopupService } from './topup.service.js';
import type { TopupRepo } from './topup.repo.js';

const secret = config.RAZORPAY_WEBHOOK_SECRET || 'mock_webhook_secret';

function captured(orderId: string, event = 'payment.captured'): { raw: string; sig: string } {
  const raw = JSON.stringify({
    event,
    created_at: 1_765_000_000,
    payload: { payment: { entity: { id: 'pay_1', order_id: orderId, amount: 18900, currency: 'INR', status: 'captured', method: 'upi' } } },
  });
  return { raw, sig: createHmac('sha256', secret).update(raw).digest('hex') };
}

function harness(topupForOrder: boolean) {
  const seen: WebhookEvent[] = [];
  const repo = {
    async findTopupByGatewayOrderId() {
      return topupForOrder
        ? ({ id: 't1', status: 'SUCCESS', gateway_payment_id: 'pay_1', wallet_id: 'w1', payment_id: 'p1' } as never)
        : null;
    },
  } as unknown as TopupRepo;
  const service = createTopupService({
    repo,
    db: {} as Executor,
    gateway: new MockPaymentGateway(),
    orderPayments: {
      async handleWebhookEvent(event) {
        seen.push(event);
        return { handled: true, duplicate: false };
      },
    },
  });
  return { service, seen };
}

describe('BR-316: the shared Razorpay webhook routes order captures to the order confirm function', () => {
  it('BR-316: a signed capture for a gateway order that is not a top-up is handed to the order payment service', async () => {
    const h = harness(false);
    const { raw, sig } = captured('order_for_an_order');
    expect(await h.service.processRazorpayWebhook(raw, sig, 'evt_1')).toEqual({ received: true, duplicate: false });
    expect(h.seen).toHaveLength(1);
    expect(h.seen[0]!.payment).toMatchObject({ paymentId: 'pay_1', orderId: 'order_for_an_order', amountPaise: 18900 });
  });

  it('BR-316: a payment.failed for an order is handed over too (the order stays PENDING_PAYMENT there)', async () => {
    const h = harness(false);
    const { raw, sig } = captured('order_for_an_order', 'payment.failed');
    await h.service.processRazorpayWebhook(raw, sig, 'evt_2');
    expect(h.seen.map((e) => e.event)).toEqual(['payment.failed']);
  });

  it("BR-316: a top-up's capture never reaches the order payment service", async () => {
    const h = harness(true);
    const { raw, sig } = captured('order_for_a_topup');
    expect(await h.service.processRazorpayWebhook(raw, sig, 'evt_3')).toEqual({ received: true, duplicate: true });
    expect(h.seen).toEqual([]);
  });

  it('BR-316: a forged signature is 401 and reaches nothing', async () => {
    const h = harness(false);
    const { raw } = captured('order_for_an_order');
    await expect(h.service.processRazorpayWebhook(raw, 'f'.repeat(64), 'evt_4')).rejects.toMatchObject({ status: 401 });
    expect(h.seen).toEqual([]);
  });
});
