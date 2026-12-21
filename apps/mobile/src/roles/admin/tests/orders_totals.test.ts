import { describe, expect, it } from 'vitest';
import { openIssueTotal } from '../screens/warehouse/orders/mappers';

describe('orders dashboard: total orders and issues', () => {
  it('sums the open issue counts over the warehouses, and is undefined (never 0) until they load', () => {
    expect(openIssueTotal(undefined)).toBeUndefined();
    expect(openIssueTotal({ a: 2, b: 0, c: 3 })).toBe(5);
    expect(openIssueTotal({})).toBe(0);
  });
});
