/**
 * GST & Business list and GST & Business Details (BR-323), ported from the Super Admin mobile
 * screens (Dev: apps/mobile/src/roles/admin/screens/customers-management/GstBusinessScreen.tsx,
 * GstBusinessDetailScreen.tsx, gstBusinessLogic.ts). Run with `npm run test:unit`.
 *
 * The Recorded / Incomplete decision is the server's (`gstRecordStatus`, `missingRequired`); these
 * helpers only turn its codes into mobile's text, mirror its validation and build the PATCH body.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type {
  AdminCustomerDetailDto,
  AdminCustomerListItemDto,
  CustomerListSummaryDto,
} from '../src/app/features/customers/customers.logic';
import {
  GST_LIST_FILTERS,
  GST_LIST_PAGE_SIZE,
  buildPatchBody,
  canSave,
  cardMetaLine1,
  cardMetaLine2,
  cardTitle,
  fieldErrorsFromServer,
  formFromDetail,
  gstDetailAccess,
  gstDetailBack,
  gstListParams,
  gstRecordParam,
  invoicesText,
  isGstFieldEditable,
  lastUpdatedText,
  missingText,
  recordStatusOf,
  summaryLine,
  toGstCardView,
  validateGstForm,
  type GstFormValues,
} from '../src/app/features/customers/gst-business.logic';

const ADDRESS = {
  id: '00000000-0000-4000-8000-0000000000a1',
  label: null,
  line1: '44 Industrial Estate',
  line2: null,
  city: 'Ooty',
  state: 'Tamil Nadu',
  pincode: '643005',
  isDefault: true,
};

function row(o: Partial<AdminCustomerListItemDto> = {}): AdminCustomerListItemDto {
  return {
    id: '00000000-0000-4000-8000-000000000006',
    customerCode: 'CUST-0006',
    name: 'Srini',
    mobileMasked: '******4321',
    customerType: 'B2B',
    businessName: 'Srini Traders',
    businessType: 'Wholesale trader',
    gstin: null,
    gstVerified: false,
    status: 'ACTIVE',
    isNew: true,
    preferredWarehouseId: null,
    totalOrders: 0,
    lastActivityAt: null,
    piiMasked: false,
    createdAt: '2026-12-20T04:30:00Z',
    issueCount: 0,
    ticketCount: 0,
    contactPerson: 'Mr. Sundar',
    businessPhone: null,
    businessEmail: null,
    registeredBusinessName: null,
    gstRegisteredAddress: null,
    businessAddress: null,
    gstRecordStatus: 'INCOMPLETE',
    missingRequired: ['GSTIN', 'BILLING_ADDRESS'],
    updatedAt: '2026-12-21T04:30:00Z',
    ...o,
  };
}

function detail(o: Partial<AdminCustomerDetailDto> = {}): AdminCustomerDetailDto {
  return {
    ...row(),
    lifetimeValue: '0.00',
    walletBalance: '0.00',
    lastOrderAt: null,
    invoicesIssued: 0,
    ...o,
  } as AdminCustomerDetailDto;
}

describe('BR-323: GST & Business list request', () => {
  it('asks the server for business customers only, 50 a page, with the record filter server-side', () => {
    assert.equal(GST_LIST_PAGE_SIZE, 50);
    assert.deepEqual([...GST_LIST_FILTERS], ['ALL', 'RECORDED', 'INCOMPLETE']);
    assert.deepEqual(gstListParams(undefined, 'ALL', undefined), {
      q: undefined,
      segment: 'BUSINESS',
      gstRecord: undefined,
      cursor: undefined,
      limit: 50,
    });
    assert.deepEqual(gstListParams('srini', 'INCOMPLETE', 'c1'), {
      q: 'srini',
      segment: 'BUSINESS',
      gstRecord: 'INCOMPLETE',
      cursor: 'c1',
      limit: 50,
    });
    assert.equal(gstRecordParam('ALL'), undefined);
    assert.equal(gstRecordParam('RECORDED'), 'RECORDED');
  });
});

describe('BR-323: GST & Business list cards', () => {
  it('the summary line is the server summary over the whole visible set, empty before it loads', () => {
    const s: CustomerListSummaryDto = { total: 14, active: 3, new: 2, business: 1, businessIncomplete: 1 };
    assert.equal(summaryLine(s), '1 business customers · 1 incomplete');
    assert.equal(summaryLine({ total: 0, active: 0, new: 0 }), '0 business customers · 0 incomplete');
    assert.equal(summaryLine(undefined), '');
  });
  it('a business customer without a server status reads Incomplete, never Recorded', () => {
    assert.equal(recordStatusOf({ gstRecordStatus: 'RECORDED' }), 'RECORDED');
    assert.equal(recordStatusOf({ gstRecordStatus: 'INCOMPLETE' }), 'INCOMPLETE');
    assert.equal(recordStatusOf({ gstRecordStatus: null }), 'INCOMPLETE');
    assert.equal(recordStatusOf({}), 'INCOMPLETE');
  });
  it('title is the business name, else the customer name', () => {
    assert.equal(cardTitle(row()), 'Srini Traders');
    assert.equal(cardTitle(row({ businessName: '  ' })), 'Srini');
    assert.equal(cardTitle(row({ businessName: null })), 'Srini');
  });
  it('meta line 1: code · B2B|HORECA · business type · contact person, missing parts left out', () => {
    assert.equal(cardMetaLine1(row()), 'CUST-0006 · B2B · Wholesale trader · Mr. Sundar');
    assert.equal(cardMetaLine1(row({ customerType: 'HORECA', businessType: null, contactPerson: null })), 'CUST-0006 · HORECA');
  });
  it('meta line 2: GSTIN or "GSTIN Missing" · billing or "No billing address recorded" · Updated date', () => {
    assert.equal(cardMetaLine2(row()), 'GSTIN Missing · No billing address recorded · Updated 21 Dec 2026');
    assert.equal(
      cardMetaLine2(row({ gstin: '33AABCT1332L1ZZ', businessAddress: { ...ADDRESS, line2: 'Phase 2' } })),
      'GSTIN 33AABCT1332L1ZZ · 44 Industrial Estate, Phase 2, Ooty, 643005 · Updated 21 Dec 2026',
    );
  });
  it('BR-92: a masked actor gets "Billing address hidden" (key absent), not "none recorded"', () => {
    const masked = row({ piiMasked: true });
    delete masked.businessAddress;
    assert.equal(cardMetaLine2(masked), 'GSTIN Missing · Billing address hidden · Updated 21 Dec 2026');
  });
  it('a card view carries the badge, the incomplete flag and the a11y label', () => {
    const v = toGstCardView(row());
    assert.equal(v.badgeLabel, 'Incomplete');
    assert.equal(v.incomplete, true);
    assert.equal(v.a11yLabel, 'Open GST & business details for Srini Traders');
    const rec = toGstCardView(row({ gstRecordStatus: 'RECORDED', missingRequired: [] }));
    assert.equal(rec.badgeLabel, 'Recorded');
    assert.equal(rec.incomplete, false);
  });
});

describe('BR-323: GST & Business Details summary card', () => {
  it('missing items in mobile wording, joined with ", "; "None" when nothing is missing', () => {
    assert.equal(missingText(['GSTIN', 'BILLING_ADDRESS']), 'GSTIN, Billing address');
    assert.equal(missingText(['BUSINESS_NAME', 'BUSINESS_TYPE']), 'Legal/business name, Business type');
    assert.equal(missingText([]), 'None');
    assert.equal(missingText(undefined), 'None');
  });
  it('invoices issued: "None" for zero, else the count', () => {
    assert.equal(invoicesText(0), 'None');
    assert.equal(invoicesText(undefined), 'None');
    assert.equal(invoicesText(3), '3');
  });
  it('last updated is the IST day and time', () => {
    assert.equal(lastUpdatedText('2026-12-21T04:30:00Z'), '21 Dec 2026, 10:00 AM');
  });
});

describe('BR-323: GST & Business Details access', () => {
  it('view needs customer.detail.view; edit needs customer.profile.edit AND customer.gst_details.manage', () => {
    const can = (codes: string[]) => (c: string) => codes.includes(c);
    assert.deepEqual(gstDetailAccess(can(['customer.detail.view'])), { canView: true, canManageGst: false, editable: false });
    assert.deepEqual(gstDetailAccess(can(['customer.detail.view', 'customer.profile.edit'])), {
      canView: true,
      canManageGst: false,
      editable: false,
    });
    assert.deepEqual(gstDetailAccess(can(['customer.detail.view', 'customer.profile.edit', 'customer.gst_details.manage'])), {
      canView: true,
      canManageGst: true,
      editable: true,
    });
    assert.deepEqual(gstDetailAccess(can([])), { canView: false, canManageGst: false, editable: false });
  });
  it('BR-92: phone, email and billing are read-only for a masked actor even when editable', () => {
    assert.equal(isGstFieldEditable('businessName', true, true), true);
    assert.equal(isGstFieldEditable('businessPhone', true, true), false);
    assert.equal(isGstFieldEditable('billingPincode', true, true), false);
    assert.equal(isGstFieldEditable('businessPhone', true, false), true);
    assert.equal(isGstFieldEditable('businessName', false, false), false);
  });
  it('the detail goes back to the GST & Business list', () => {
    assert.deepEqual(gstDetailBack(), { view: 'gst_business' });
  });
});

describe('BR-323: GST & Business Details form', () => {
  const start = (): GstFormValues => formFromDetail(detail());

  it('starts from the server record, empty strings for nulls', () => {
    assert.deepEqual(start(), {
      businessName: 'Srini Traders',
      businessType: 'Wholesale trader',
      contactPerson: 'Mr. Sundar',
      businessPhone: '',
      businessEmail: '',
      gstin: '',
      registeredBusinessName: '',
      gstRegisteredAddress: '',
      billingLine1: '',
      billingLine2: '',
      billingCity: '',
      billingState: '',
      billingPincode: '',
    });
    assert.equal(formFromDetail(detail({ businessAddress: ADDRESS })).billingPincode, '643005');
  });

  it('validates exactly as mobile, with mobile messages', () => {
    const v = { ...start(), businessType: ' ', gstin: '33aabct1332l1z', businessPhone: '12-34', businessEmail: 'a@b', billingPincode: '043005', billingLine1: 'x', billingCity: 'Ooty', billingState: 'TN' };
    assert.deepEqual(validateGstForm(v), {
      businessType: 'This field is required.',
      gstin: 'Enter a valid 15-character GSTIN (e.g. 33AABCT1332L1ZZ).',
      businessPhone: 'Enter 10 to 15 digits, optionally starting with +.',
      businessEmail: 'Enter a valid email address.',
      billingPincode: 'Enter a valid 6-digit pincode.',
    });
    const ok = { ...start(), gstin: '33aabct1332l1zz', businessPhone: '+91 98765 43210', businessEmail: 'a@b.in', billingLine1: '1 Main', billingCity: 'Ooty', billingState: 'TN', billingPincode: '643005' };
    assert.deepEqual(validateGstForm(ok), {});
    assert.equal(validateGstForm({ ...ok, businessEmail: `${'a'.repeat(250)}@b.in` }).businessEmail, 'Enter a valid email address.');
    // Billing address fields are required (the design marks them *).
    assert.deepEqual(Object.keys(validateGstForm(start())).sort(), ['billingCity', 'billingLine1', 'billingPincode', 'billingState']);
  });

  it('PATCH body carries ONLY the changed fields, normalised', () => {
    const s = start();
    assert.deepEqual(buildPatchBody(s, { ...s }, { canManageGst: true }), {});
    assert.deepEqual(buildPatchBody(s, { ...s, contactPerson: '  Mrs. Devi ', businessPhone: '+91 98765-43210' }, { canManageGst: true }), {
      contactPerson: 'Mrs. Devi',
      businessPhone: '+919876543210',
    });
    // A whitespace-only edit is not a change.
    assert.deepEqual(buildPatchBody(s, { ...s, businessName: ' Srini Traders ' }, { canManageGst: true }), {});
    // Clearing an optional field sends null.
    assert.deepEqual(buildPatchBody(s, { ...s, contactPerson: '' }, { canManageGst: true }), { contactPerson: null });
  });

  it('GSTIN, registered name and GST address are sent only with customer.gst_details.manage; GSTIN upper-cased', () => {
    const s = start();
    const edited = { ...s, gstin: '33aabct1332l1zz', registeredBusinessName: 'Srini Traders Pvt Ltd', gstRegisteredAddress: '1 Main Rd' };
    assert.deepEqual(buildPatchBody(s, edited, { canManageGst: true }), {
      gstin: '33AABCT1332L1ZZ',
      registeredBusinessName: 'Srini Traders Pvt Ltd',
      gstRegisteredAddress: '1 Main Rd',
    });
    assert.deepEqual(buildPatchBody(s, edited, { canManageGst: false }), {});
  });

  it('billing goes whole as businessAddress when any part changed, null when all emptied', () => {
    const s = start();
    assert.deepEqual(
      buildPatchBody(s, { ...s, billingLine1: '44 Industrial Estate', billingCity: 'Ooty', billingState: 'Tamil Nadu', billingPincode: '643005' }, { canManageGst: true }),
      { businessAddress: { line1: '44 Industrial Estate', line2: null, city: 'Ooty', state: 'Tamil Nadu', pincode: '643005' } },
    );
    const withAddr = formFromDetail(detail({ businessAddress: ADDRESS }));
    assert.deepEqual(buildPatchBody(withAddr, { ...withAddr, billingCity: 'Coonoor' }, { canManageGst: true }), {
      businessAddress: { line1: '44 Industrial Estate', line2: null, city: 'Coonoor', state: 'Tamil Nadu', pincode: '643005' },
    });
    const cleared = { ...withAddr, billingLine1: '', billingLine2: '', billingCity: '', billingState: '', billingPincode: '' };
    assert.deepEqual(buildPatchBody(withAddr, cleared, { canManageGst: true }), { businessAddress: null });
  });

  it('Save is enabled only for a changed and valid form', () => {
    const withAddr = formFromDetail(detail({ businessAddress: ADDRESS }));
    assert.equal(canSave(withAddr, withAddr, { canManageGst: true }), false);
    assert.equal(canSave(withAddr, { ...withAddr, contactPerson: 'Devi' }, { canManageGst: true }), true);
    assert.equal(canSave(withAddr, { ...withAddr, gstin: 'BAD' }, { canManageGst: true }), false);
    // A change to a GST field the caller may not send is not a change.
    assert.equal(canSave(withAddr, { ...withAddr, gstin: '33AABCT1332L1ZZ' }, { canManageGst: false }), false);
  });

  it('maps a 422 problem `errors` map (keys prefixed `body.`) onto the form fields', () => {
    assert.deepEqual(
      fieldErrorsFromServer({
        'body.gstin': ['Must be a valid 15-character GSTIN'],
        'body.businessAddress.pincode': ['Must be a valid 6-digit Indian pincode'],
        'body.businessAddress': ['Required'],
        'body.unknownField': ['Unrecognized key'],
      }),
      {
        fields: {
          gstin: 'Must be a valid 15-character GSTIN',
          billingPincode: 'Must be a valid 6-digit Indian pincode',
          billingLine1: 'Required',
        },
        other: ['Unrecognized key'],
      },
    );
    assert.deepEqual(fieldErrorsFromServer(undefined), { fields: {}, other: [] });
  });
});
