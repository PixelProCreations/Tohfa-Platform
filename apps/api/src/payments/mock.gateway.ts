import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type {
  CreateOrderParams,
  GatewayOrderResult,
  PaymentCapturedPayload,
  PaymentGateway,
  RefundPaymentParams,
  RefundResult,
  WebhookEvent,
} from './gateway.js';

/**
 * Placeholder credentials used ONLY when PAYMENT_PROVIDER=mock and no RAZORPAY_* value is set
 * (config.ts refuses the mock provider in production). Deliberately not shaped like a real key.
 * The key id is the same literal the top-up intent has always returned under the mock provider.
 */
export const MOCK_RAZORPAY_KEY_ID = 'rzp_test_mock_publishable_key';
export const MOCK_RAZORPAY_KEY_SECRET = 'mock_key_secret';
/**
 * Dev-only stand-in for the Razorpay sheet's signature. Under PAYMENT_PROVIDER=mock (refused in
 * production by config.ts) the verify endpoint accepts it for the mock gateway order, so the whole
 * order-payment flow can be exercised on a device without a Razorpay account (BR-305).
 */
export const MOCK_CHECKOUT_SIGNATURE = 'MOCK_PAYMENT_SIGNATURE';

export class MockPaymentGateway implements PaymentGateway {
  readonly provider = 'mock' as const;

  async createOrder(params: CreateOrderParams): Promise<GatewayOrderResult> {
    const syntheticId = `order_mock_${randomUUID().replace(/-/g, '').slice(0, 14)}`;
    return {
      gatewayOrderId: syntheticId,
      amountPaise: Number(params.amountPaise),
      currency: params.currency ?? 'INR',
      status: 'created',
    };
  }

  verifyWebhookSignature(rawBody: Buffer | string, signature: string, secret: string): boolean {
    if (!signature || !secret) return false;
    const bodyBuffer = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf-8') : rawBody;
    const expected = createHmac('sha256', secret).update(bodyBuffer).digest('hex');

    const sigBuf = Buffer.from(signature, 'utf-8');
    const expBuf = Buffer.from(expected, 'utf-8');

    if (sigBuf.length !== expBuf.length) {
      return false;
    }
    return timingSafeEqual(sigBuf, expBuf);
  }

  parseEvent(rawBody: Buffer | string): WebhookEvent {
    const text = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf-8');
    const parsed = JSON.parse(text) as {
      event: string;
      created_at?: number;
      payload?: {
        payment?: {
          entity?: {
            id: string;
            order_id?: string | null;
            amount: number;
            currency: string;
            method?: string | null;
            status: string;
            email?: string | null;
            contact?: string | null;
          };
        };
      };
    };

    const paymentEntity = parsed.payload?.payment?.entity;
    const payment: PaymentCapturedPayload | undefined = paymentEntity
      ? {
          paymentId: paymentEntity.id,
          orderId: paymentEntity.order_id ?? null,
          amountPaise: Number(paymentEntity.amount),
          currency: paymentEntity.currency,
          method: paymentEntity.method ?? null,
          status: paymentEntity.status,
          email: paymentEntity.email ?? null,
          contact: paymentEntity.contact ?? null,
        }
      : undefined;

    return {
      event: parsed.event,
      createdAt: parsed.created_at ?? Math.floor(Date.now() / 1000),
      payment,
      rawPayload: parsed as Record<string, unknown>,
    };
  }

  async fetchPayment(gatewayPaymentId: string): Promise<PaymentCapturedPayload | null> {
    return {
      paymentId: gatewayPaymentId,
      orderId: `order_mock_${gatewayPaymentId}`,
      amountPaise: 100000,
      currency: 'INR',
      status: 'captured',
    };
  }

  async refundPayment(params: RefundPaymentParams): Promise<RefundResult> {
    return { refundId: `rfnd_mock_${params.gatewayPaymentId}`.slice(0, 120), status: 'processed' };
  }
}

export const mockPaymentGateway = new MockPaymentGateway();
