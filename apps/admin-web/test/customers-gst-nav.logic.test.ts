/**
 * Customers history/back-stack helpers and the sidebar section. Run with `npm run test:unit`.
 *
 * Changed deliberately (phase B): this file used to pin the web-only GST & Business screen (per-row
 * GET /admin/customers/{id} lookups, client-side B2B/HORECA filtering, Verified/Pending/No GSTIN
 * chips). That screen was replaced by mobile's GstBusinessScreen / GstBusinessDetailScreen, whose
 * rules are pinned in customers-gst-business.logic.test.ts; the removed helpers' tests went with it.
 * The support-mode directory (`mode=support`) was replaced by the central support inbox, so the
 * history examples below use the inbox instead.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CUSTOMERS_BACK_STATE_KEY,
  customersLocationKey,
  customersNavSection,
  forwardHistoryState,
  isPreviousEntry,
  replaceHistoryState,
} from '../src/app/features/customers/customers.logic';

describe('customers history (in-page back = browser back, no duplicate entries)', () => {
  it('the location key ignores param order, empty values and a missing view (= the hub)', () => {
    assert.equal(customersLocationKey({}), customersLocationKey({ view: 'dashboard' }));
    assert.equal(
      customersLocationKey({ view: 'customer_details', id: 'x', origin: 'hub', tab: 'Support' }),
      customersLocationKey({ tab: 'Support', origin: 'hub', id: 'x', view: 'customer_details' }),
    );
    assert.notEqual(customersLocationKey({ view: 'gst_business' }), customersLocationKey({ view: 'gst_detail', id: 'x' }));
    assert.equal(customersLocationKey({ view: 'customer_list', mode: '' }), customersLocationKey({ view: 'customer_list' }));
  });
  it('a forward navigation records where it came from; a replace keeps the entry it replaces', () => {
    const from = { view: 'support_inbox' };
    assert.deepEqual(forwardHistoryState(from), { [CUSTOMERS_BACK_STATE_KEY]: customersLocationKey(from) });
    assert.deepEqual(replaceHistoryState({ navigationId: 3, [CUSTOMERS_BACK_STATE_KEY]: 'k' }), { [CUSTOMERS_BACK_STATE_KEY]: 'k' });
    assert.deepEqual(replaceHistoryState(null), {});
  });
  it('back pops the browser history only when the previous entry is exactly the target', () => {
    const state = forwardHistoryState({ view: 'gst_detail', id: 'x' });
    assert.equal(isPreviousEntry(state, { id: 'x', view: 'gst_detail' }), true);
    assert.equal(isPreviousEntry(state, { view: 'gst_business' }), false);
    assert.equal(isPreviousEntry(null, { view: 'dashboard' }), false);
    assert.equal(isPreviousEntry({ [CUSTOMERS_BACK_STATE_KEY]: 7 }, { view: 'dashboard' }), false);
  });
});

describe('sidebar section for a customers URL', () => {
  it('hub, directory and add highlight their own item; every other screen only the group', () => {
    assert.equal(customersNavSection({}), 'dashboard');
    assert.equal(customersNavSection({ view: 'dashboard', from: 'dashboard' }), 'dashboard');
    assert.equal(customersNavSection({ view: 'customer_list' }), 'customer_list');
    assert.equal(customersNavSection({ view: 'add_customer' }), 'add_customer');
    assert.equal(customersNavSection({ view: 'support_history', id: 'x' }), null);
    assert.equal(customersNavSection({ view: 'support_inbox' }), null);
    assert.equal(customersNavSection({ view: 'gst_business' }), null);
    assert.equal(customersNavSection({ view: 'gst_detail', id: 'x' }), null);
  });
});
