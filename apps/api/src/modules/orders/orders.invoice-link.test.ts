import { describe, expect, it } from 'vitest';
import { orderResponseSchema } from './orders.schema.js';

describe('BR-251: the customer order carries the id of its invoice', () => {
  it('BR-251: invoiceId is part of the Order response (uuid or null), so the app can offer "Download invoice"', () => {
    const shape = orderResponseSchema.shape;
    expect(shape.invoiceId.safeParse('7f3c2a10-1b2d-4c3e-8f4a-5b6c7d8e9f01').success).toBe(true);
    expect(shape.invoiceId.safeParse(null).success).toBe(true);
    expect(shape.invoiceId.safeParse('not-a-uuid').success).toBe(false);
  });
});
