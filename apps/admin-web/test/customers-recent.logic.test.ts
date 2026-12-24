/**
 * Hub "Recent customers" (customers-hub.component.ts). Run with `npm run test:unit`.
 *
 * Regression: the hub asked GET /admin/customers for the first 5 rows in the server's default
 * `name` order, so a customer just created through Add Customer fell off the "Recent" list whenever
 * five names sorted before it (CUST-0002 "Nandhini Srinivasan" was row 6 of 10). "Recent" must be
 * newest first, which the contract offers as `sort=-createdAt` (docs/openapi.yaml listAdminCustomers,
 * BR-115).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RECENT_CUSTOMERS_LIMIT, recentCustomersParams } from '../src/app/features/customers/customers.logic';

describe('hub Recent customers request', () => {
  it('BR-115: asks for the newest registrations first, capped at the recent limit', () => {
    assert.deepEqual(recentCustomersParams(undefined), { q: undefined, limit: RECENT_CUSTOMERS_LIMIT, sort: '-createdAt' });
  });

  it('BR-115: keeps the search term and the newest-first order together', () => {
    assert.deepEqual(recentCustomersParams('Nandhini'), { q: 'Nandhini', limit: RECENT_CUSTOMERS_LIMIT, sort: '-createdAt' });
  });
});
