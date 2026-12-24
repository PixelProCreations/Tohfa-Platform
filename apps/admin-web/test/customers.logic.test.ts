/**
 * Customers Management logic (hub, Customer Directory, Add Customer). Run with `npm run test:unit`.
 *
 * Pins the web module to the Super Admin mobile screens (Dev: screens/customers-management/*,
 * screens/dashboard/AddCustomerScreen.tsx, api/customers.ts): the same labels, badge rule, masked
 * mobile, metric dashes, client-side directory filters, validation messages and create body.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CUSTOMER_CREATE_PERMISSION,
  CUSTOMER_LIST_PERMISSION,
  DEFAULT_PERIOD,
  METRIC_KEYS,
  PERIOD_KEYS,
  appendPage,
  customerDetailBack,
  parseCustomerListPage,
  parseOrigin,
  badgeTone,
  buildCreateCustomerBody,
  emptyAddCustomerDraft,
  errorMessage,
  filterDirectory,
  metricValue,
  searchParam,
  toDirectoryRowView,
  toE164Mobile,
  toRecentCustomerView,
  validateAddCustomer,
  type AddCustomerDraft,
  type AdminCustomerListItemDto,
  type CustomerListPage,
} from '../src/app/features/customers/customers.logic';
import { ADD_CONFLICT_BY_DETAIL, ADD_CUSTOMER_STRINGS } from '../src/app/features/customers/customers.strings';

function row(overrides: Partial<AdminCustomerListItemDto> = {}): AdminCustomerListItemDto {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    customerCode: 'CUS-1011',
    name: 'Lakshmi Narayan',
    mobileMasked: '******0164',
    customerType: 'RETAIL',
    businessName: null,
    status: 'INACTIVE',
    isNew: false,
    preferredWarehouseId: null,
    totalOrders: 0,
    lastActivityAt: null,
    piiMasked: false,
    createdAt: '2026-10-13T06:00:00Z',
    issueCount: 0,
    ticketCount: 0,
    ...overrides,
  };
}

function draft(overrides: Partial<AddCustomerDraft> = {}): AddCustomerDraft {
  return { ...emptyAddCustomerDraft(), name: 'Asha', mobile: '9876543210', ...overrides };
}

describe('permissions', () => {
  it('uses the rbac.json codes mobile uses', () => {
    assert.equal(CUSTOMER_LIST_PERMISSION, 'customer.list.view');
    assert.equal(CUSTOMER_CREATE_PERMISSION, 'customer.record.create');
  });
});

describe('searchParam', () => {
  it('trims, drops empty and caps at 100 characters', () => {
    assert.equal(searchParam('   '), undefined);
    assert.equal(searchParam('  Lakshmi '), 'Lakshmi');
    assert.equal(searchParam('x'.repeat(150))?.length, 100);
  });
});

describe('hub metrics', () => {
  it('keeps the six cards in mobile order', () => {
    assert.deepEqual([...METRIC_KEYS], ['total', 'newRegistrations', 'individual', 'business', 'recentOrders', 'detailsPending']);
  });
  it('reads total and new from the summary and dashes the four with no API field', () => {
    const s = { total: 42, active: 30, new: 7 };
    assert.equal(metricValue('total', s), '42');
    assert.equal(metricValue('newRegistrations', s), '7');
    for (const k of ['individual', 'business', 'recentOrders', 'detailsPending'] as const) assert.equal(metricValue(k, s), '—');
  });
  it('BR-91j: Individual and Business read summary.byType (Business = B2B + HORECA); Recent Orders and Details Pending stay the dash', () => {
    const s = { total: 14, active: 3, new: 6, byType: { retail: 13, b2b: 1, horeca: 0, individual: 13, business: 1 } };
    assert.equal(metricValue('individual', s), '13');
    assert.equal(metricValue('business', s), '1');
    assert.equal(metricValue('total', s), '14');
    assert.equal(metricValue('recentOrders', s), '—');
    assert.equal(metricValue('detailsPending', s), '—');
  });
  it('BR-91j: a zero per-type count is shown as 0, not the dash', () => {
    const s = { total: 2, active: 0, new: 0, byType: { retail: 2, b2b: 0, horeca: 0, individual: 2, business: 0 } };
    assert.equal(metricValue('business', s), '0');
  });
  it('dashes every card before the summary loads', () => {
    for (const k of METRIC_KEYS) assert.equal(metricValue(k, undefined), '—');
  });
  it('period chips default to This week', () => {
    assert.deepEqual([...PERIOD_KEYS], ['thisWeek', 'lastWeek', 'thisMonth', 'last30Days', 'allTime']);
    assert.equal(DEFAULT_PERIOD, 'thisWeek');
  });
});

describe('badgeTone', () => {
  it('Active wins, then New, else Inactive', () => {
    assert.equal(badgeTone(row({ status: 'ACTIVE', isNew: true })), 'active');
    assert.equal(badgeTone(row({ status: 'INACTIVE', isNew: true })), 'new');
    assert.equal(badgeTone(row({ status: 'INACTIVE', isNew: false })), 'inactive');
  });
});

describe('toRecentCustomerView', () => {
  it('builds the mobile title and subtext with the masked mobile as sent', () => {
    const v = toRecentCustomerView(row());
    assert.equal(v.title, 'CUS-1011 · Lakshmi Narayan');
    assert.equal(v.subtext, 'Individual · ******0164 · Reg. 13 Oct 2026 · No preferred warehouse · No orders yet');
    assert.equal(v.badgeLabel, 'Inactive');
  });
  it('never shows the full mobile even when the row carries it (BR-92)', () => {
    const v = toRecentCustomerView(row({ mobile: '+919876500164' }));
    assert.ok(!v.subtext.includes('9876500164'));
    assert.ok(v.subtext.includes('******0164'));
  });
  it('labels warehouse set, one order and many orders, and business types', () => {
    assert.match(toRecentCustomerView(row({ preferredWarehouseId: 'w', totalOrders: 1 })).subtext, /Preferred warehouse set · 1 order$/);
    assert.match(toRecentCustomerView(row({ totalOrders: 4 })).subtext, /4 orders$/);
    assert.match(toRecentCustomerView(row({ customerType: 'B2B' })).subtext, /^Business · /);
    assert.match(toRecentCustomerView(row({ customerType: 'HORECA' })).subtext, /^HORECA · /);
  });
  it('omits the registration part for an unreadable date', () => {
    assert.equal(toRecentCustomerView(row({ createdAt: 'nope' })).subtext, 'Individual · ******0164 · No preferred warehouse · No orders yet');
  });
});

describe('toDirectoryRowView', () => {
  it('uses B2B in the compact line and No orders when none', () => {
    const v = toDirectoryRowView(row({ customerType: 'B2B', mobileMasked: '******1234' }));
    assert.equal(v.title, 'CUS-1011 · Lakshmi Narayan');
    assert.equal(v.line1, 'B2B · ******1234');
    assert.equal(v.line2, 'No orders');
  });
  it('adds the last activity when present', () => {
    const v = toDirectoryRowView(row({ totalOrders: 3, lastActivityAt: '2026-12-01T10:00:00Z' }));
    assert.equal(v.line2, '3 orders · Last activity 1 Dec 2026');
  });
});

describe('filterDirectory', () => {
  const rows = [
    row({ id: 'a', customerType: 'RETAIL', status: 'ACTIVE' }),
    row({ id: 'b', customerType: 'B2B', status: 'INACTIVE', isNew: true }),
    row({ id: 'c', customerType: 'HORECA', status: 'INACTIVE', isNew: false }),
  ];
  const ids = (r: AdminCustomerListItemDto[]): string[] => r.map((x) => x.id);
  it('B2B covers B2B and HORECA', () => {
    assert.deepEqual(ids(filterDirectory(rows, 'B2B', 'All')), ['b', 'c']);
    assert.deepEqual(ids(filterDirectory(rows, 'Individual', 'All')), ['a']);
  });
  it('status follows the badge rule', () => {
    assert.deepEqual(ids(filterDirectory(rows, 'All', 'Active')), ['a']);
    assert.deepEqual(ids(filterDirectory(rows, 'All', 'New')), ['b']);
    assert.deepEqual(ids(filterDirectory(rows, 'All', 'Inactive')), ['c']);
    assert.deepEqual(ids(filterDirectory(rows, 'All', 'All')), ['a', 'b', 'c']);
  });
});

describe('appendPage', () => {
  it('appends the next cursor page without duplicating ids', () => {
    const page = (items: AdminCustomerListItemDto[], next: string | null): CustomerListPage => ({
      items,
      page: { nextCursor: next, hasMore: next !== null },
      summary: { total: 3, active: 1, new: 0 },
    });
    const merged = appendPage([row({ id: 'a' }), row({ id: 'b' })], page([row({ id: 'b' }), row({ id: 'c' })], null));
    assert.deepEqual(merged.map((r) => r.id), ['a', 'b', 'c']);
  });
});

describe('toE164Mobile', () => {
  it('prefixes +91 the way mobile does', () => {
    assert.equal(toE164Mobile('98765 43210'), '+919876543210');
    assert.equal(toE164Mobile('+91 98765 43210'), '+919876543210');
    assert.equal(toE164Mobile('919876543210'), '+919876543210');
  });
  it('rejects fewer than 10 digits', () => {
    assert.equal(toE164Mobile('98765'), null);
    assert.equal(toE164Mobile(''), null);
  });
});

describe('validateAddCustomer', () => {
  it('requires a name first', () => {
    assert.equal(validateAddCustomer(draft({ name: '  ', mobile: '' })), 'Please enter customer name.');
  });
  it('requires a valid mobile', () => {
    assert.equal(validateAddCustomer(draft({ mobile: '123' })), 'Please enter a valid mobile number (+91...).');
  });
  it('requires a business name for B2B and HORECA only', () => {
    const msg = 'Business name is required for B2B and HORECA customers.';
    assert.equal(validateAddCustomer(draft({ customerType: 'B2B' })), msg);
    assert.equal(validateAddCustomer(draft({ customerType: 'HORECA' })), msg);
    assert.equal(validateAddCustomer(draft({ customerType: 'HORECA', businessName: 'Hotel' })), null);
    assert.equal(validateAddCustomer(draft()), null);
  });
});

describe('buildCreateCustomerBody', () => {
  it('builds the minimal body exactly like mobile createCustomer', () => {
    assert.deepEqual(buildCreateCustomerBody(draft()), {
      name: 'Asha',
      mobile: '+919876543210',
      email: null,
      customerType: 'RETAIL',
      businessName: null,
      businessType: null,
      gstin: null,
      preferredWarehouseId: null,
      address: null,
      businessAddress: null,
    });
  });
  it('sends an address only when line 1 is filled, defaulting city and state', () => {
    const body = buildCreateCustomerBody(
      draft({ addressLine1: ' 1 Lake Rd ', pinCode: '643001', bizAddressLine1: 'Market St', bizCity: 'Coonoor', bizPinCode: '643101' }),
    );
    assert.deepEqual(body.address, { line1: '1 Lake Rd', line2: null, city: 'Ooty', state: 'Tamil Nadu', pincode: '643001' });
    assert.deepEqual(body.businessAddress, { line1: 'Market St', city: 'Coonoor', state: 'Tamil Nadu', pincode: '643101' });
    assert.equal(buildCreateCustomerBody(draft({ city: 'Ooty', pinCode: '643001' })).address, null);
  });
  it('trims optional fields and carries the chosen warehouse', () => {
    const body = buildCreateCustomerBody(
      draft({ email: ' a@b.in ', customerType: 'B2B', businessName: ' Co ', businessType: ' Hotel ', gstin: ' 33AABCN1234F1Z5 ', preferredWarehouseId: 'wh-1' }),
    );
    assert.equal(body.email, 'a@b.in');
    assert.equal(body.customerType, 'B2B');
    assert.equal(body.businessName, 'Co');
    assert.equal(body.businessType, 'Hotel');
    assert.equal(body.gstin, '33AABCN1234F1Z5');
    assert.equal(body.preferredWarehouseId, 'wh-1');
  });
});

describe('errorMessage', () => {
  it('maps a 409 on create to the duplicate-mobile message', () => {
    assert.equal(errorMessage({ problem: { code: 'CONFLICT' } }, { conflict: 'dup' }), 'dup');
  });
  it('BR-160g: a 409 whose detail names the email or GSTIN shows that, not the mobile message', () => {
    const conflict = { conflict: ADD_CUSTOMER_STRINGS.ERROR_CONFLICT, conflictByDetail: ADD_CONFLICT_BY_DETAIL };
    const p = (detail?: string) => ({ problem: { code: 'CONFLICT', ...(detail === undefined ? {} : { detail }) } });
    assert.equal(errorMessage(p('A customer with this email already exists'), conflict), 'A customer with this email already exists.');
    assert.equal(errorMessage(p('A customer with this GSTIN already exists'), conflict), 'A customer with this GSTIN already exists.');
    assert.equal(errorMessage(p('A customer with this mobile number already exists'), conflict), 'A customer with this mobile number already exists.');
    // An unrecognised 409 shows the server's own detail; with no detail at all, the mobile text.
    assert.equal(errorMessage(p('This mobile belongs to an admin account'), conflict), 'This mobile belongs to an admin account');
    assert.equal(errorMessage(p(), conflict), 'A customer with this mobile number already exists.');
  });
  it('a 500 carries the trace id for support when the problem has one', () => {
    assert.equal(
      errorMessage({ problem: { code: 'INTERNAL', traceId: 'e1f57da1-6f8d' } }),
      'Something went wrong on our side. Please try again. Reference: e1f57da1-6f8d',
    );
    assert.equal(errorMessage({ problem: { code: 'INTERNAL' } }), 'Something went wrong on our side. Please try again.');
  });
  it('maps known codes, network and anything else', () => {
    assert.equal(errorMessage({ problem: { code: 'VALIDATION_FAILED' } }), 'Some details are missing or not valid. Check them and try again.');
    assert.equal(errorMessage({ status: 0 }), 'No connection. Check your internet and try again.');
    assert.equal(errorMessage(new Error('x')), 'Something went wrong. Please try again.');
  });
});

describe('parseCustomerListPage (hub/directory never render a broken 200 as "0 customers")', () => {
  const ok: CustomerListPage = { items: [row()], page: { nextCursor: null, hasMore: false }, summary: { total: 8, active: 0, new: 0 } };
  it('accepts a well-formed page unchanged', () => {
    assert.equal(parseCustomerListPage(ok), ok);
  });
  it('BR-91j: accepts a page with summary.byType unchanged', () => {
    const withTypes: CustomerListPage = { ...ok, summary: { ...ok.summary, byType: { retail: 6, b2b: 1, horeca: 1, individual: 6, business: 2 } } };
    assert.equal(parseCustomerListPage(withTypes), withTypes);
  });
  it('BR-91j: an older API without byType still parses, and the type cards are the dash', () => {
    const page = parseCustomerListPage(ok);
    assert.ok(page);
    assert.equal(metricValue('individual', page.summary), '—');
    assert.equal(metricValue('business', page.summary), '—');
  });
  it('BR-91j: a malformed byType is dropped (cards dash) without failing the page', () => {
    for (const byType of [null, 'x', {}, { individual: '6', business: 2 }, { individual: 6 }]) {
      const page = parseCustomerListPage({ ...ok, summary: { ...ok.summary, byType } });
      assert.ok(page, JSON.stringify(byType));
      assert.equal(page.summary.total, 8);
      assert.equal(page.summary.byType, undefined, JSON.stringify(byType));
      assert.equal(metricValue('business', page.summary), '—');
    }
  });
  it('rejects a body without items or without numeric summary counts', () => {
    for (const bad of [null, undefined, {}, 'x', { items: [], page: ok.page }, { items: [], page: ok.page, summary: {} }, { items: null, page: ok.page, summary: ok.summary }, { items: [], page: ok.page, summary: { total: '8', active: 0, new: 0 } }]) {
      assert.equal(parseCustomerListPage(bad), undefined, JSON.stringify(bad));
    }
  });
});

describe('customer navigation (mobile back stack, reload-safe query params)', () => {
  // Changed deliberately (phase B): the web-only support-mode directory (origin `support`) and the
  // old GST screen's customer link (origin `gst`) were replaced by mobile's central support inbox
  // (origin `inbox`) and mobile's GST & Business Details screen, so those origins are gone.
  it('parses only the three known origins', () => {
    assert.equal(parseOrigin('hub'), 'hub');
    assert.equal(parseOrigin('directory'), 'directory');
    assert.equal(parseOrigin('inbox'), 'inbox');
    assert.equal(parseOrigin('support'), undefined);
    assert.equal(parseOrigin('elsewhere'), undefined);
    assert.equal(parseOrigin(undefined), undefined);
  });
  it('the detail goes back to where it was opened from', () => {
    assert.deepEqual(customerDetailBack('hub'), { view: 'dashboard' });
    assert.deepEqual(customerDetailBack('directory'), { view: 'customer_list' });
    assert.deepEqual(customerDetailBack(undefined), { view: 'customer_list' });
  });
});
