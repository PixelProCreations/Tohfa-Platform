/**
 * BR-312 (owner design 2026-12-16): the pure logic behind the GST & Business
 * list and the GST & Business Details page. Plain Node: no React.
 */
import { describe, expect, it } from 'vitest';
import type { AdminCustomerDetailDto, AdminCustomerListItemDto } from '../api/customers';
import { t } from '../i18n';
import {
  GST_LIST_FILTERS,
  billingOneLine,
  buildPatchBody,
  canSave,
  cardMetaLine1,
  cardMetaLine2,
  cardTitle,
  fieldErrorsFromServer,
  formFromDetail,
  gstRecordParam,
  invoicesText,
  isValidGstin,
  missingText,
  normalizeGstinInput,
  recordStatusOf,
  summaryLine,
  validateGstForm,
  type GstFormValues,
} from '../screens/customers-management/gstBusinessLogic';

const ADDRESS = {
  id: 'a1',
  label: 'OFFICE',
  line1: '44 Industrial Estate',
  line2: null,
  city: 'Ooty',
  state: 'Tamil Nadu',
  pincode: '643005',
  isDefault: false,
};

function item(overrides: Partial<AdminCustomerListItemDto> = {}): AdminCustomerListItemDto {
  return {
    id: 'c1',
    customerCode: 'CUS-1012',
    name: 'Sundar Raman',
    mobileMasked: '******3210',
    customerType: 'B2B',
    businessName: 'Nilgiri Traders',
    businessType: 'Wholesale trader',
    gstin: '33AABCN1234F1Z5',
    gstVerified: false,
    status: 'ACTIVE',
    isNew: false,
    preferredWarehouseId: null,
    totalOrders: 0,
    lastActivityAt: null,
    piiMasked: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    contactPerson: 'Mr. Sundar',
    businessAddress: ADDRESS,
    gstRecordStatus: 'RECORDED',
    missingRequired: [],
    updatedAt: '2026-10-05T04:30:00.000Z',
    ...overrides,
  };
}

function detail(overrides: Partial<AdminCustomerDetailDto> = {}): AdminCustomerDetailDto {
  return {
    id: 'c1',
    customerCode: 'CUS-1012',
    name: 'Sundar Raman',
    mobileMasked: '******3210',
    customerType: 'B2B',
    businessName: 'Nilgiri Traders',
    businessType: 'Wholesale trader',
    gstin: '33AABCN1234F1Z5',
    gstVerified: false,
    status: 'ACTIVE',
    isNew: false,
    preferredWarehouseId: null,
    totalOrders: 0,
    lifetimeValue: '0.00' as AdminCustomerDetailDto['lifetimeValue'],
    walletBalance: '0.00' as AdminCustomerDetailDto['walletBalance'],
    lastOrderAt: null,
    lastActivityAt: null,
    piiMasked: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    contactPerson: 'Mr. Sundar',
    businessPhone: '+914232441234',
    businessEmail: 'accounts@nilgiri.example',
    registeredBusinessName: null,
    gstRegisteredAddress: null,
    businessAddress: ADDRESS,
    gstRecordStatus: 'RECORDED',
    missingRequired: [],
    invoicesIssued: 0,
    updatedAt: '2026-10-05T04:30:00.000Z',
    ...overrides,
  };
}

const GST = { canManageGst: true };

describe('BR-312 GST & Business list', () => {
  it('BR-312: the summary line counts the whole visible business set from the list summary, not the loaded page', () => {
    expect(summaryLine({ total: 30, active: 3, new: 1, individual: 23, business: 7, businessIncomplete: 2 })).toBe(
      '7 business customers · 2 incomplete',
    );
    expect(summaryLine(undefined)).toBe('');
  });

  it('BR-312: the filter is All / Recorded / Incomplete and maps to the server gstRecord parameter', () => {
    expect(GST_LIST_FILTERS).toEqual(['ALL', 'RECORDED', 'INCOMPLETE']);
    expect(gstRecordParam('ALL')).toBeUndefined();
    expect(gstRecordParam('RECORDED')).toBe('RECORDED');
    expect(gstRecordParam('INCOMPLETE')).toBe('INCOMPLETE');
  });

  it('BR-312: meta line 1 is code · type · business type · contact person, leaving out what is missing', () => {
    expect(cardMetaLine1(item())).toBe('CUS-1012 · B2B · Wholesale trader · Mr. Sundar');
    expect(cardMetaLine1(item({ customerType: 'HORECA', businessType: null, contactPerson: null }))).toBe('CUS-1012 · HORECA');
  });

  it('BR-312: meta line 2 shows the GSTIN, the billing address on one line and the updated date', () => {
    expect(cardMetaLine2(item())).toBe('GSTIN 33AABCN1234F1Z5 · 44 Industrial Estate, Ooty, 643005 · Updated 5 Oct 2026');
    expect(cardMetaLine2(item({ gstin: null, businessAddress: null, updatedAt: '2026-09-24T06:00:00.000Z' }))).toBe(
      'GSTIN Missing · No billing address recorded · Updated 24 Sep 2026',
    );
  });

  it('BR-312 / BR-92: a masked actor (no businessAddress key) sees "hidden", not "No billing address recorded"', () => {
    const masked = item({ piiMasked: true });
    delete masked.businessAddress;
    expect(cardMetaLine2(masked)).toContain('Billing address hidden');
  });

  it('BR-312: the status shown is the server status; a missing one is never shown as Recorded', () => {
    expect(recordStatusOf(item())).toBe('RECORDED');
    expect(recordStatusOf(item({ gstRecordStatus: 'INCOMPLETE' }))).toBe('INCOMPLETE');
    const withoutStatus = item();
    delete withoutStatus.gstRecordStatus;
    expect(recordStatusOf(withoutStatus)).toBe('INCOMPLETE');
  });

  it('the card title is the business name, falling back to the customer name; the address joins line 2 when present', () => {
    expect(cardTitle(item())).toBe('Nilgiri Traders');
    expect(cardTitle(item({ businessName: ' ' }))).toBe('Sundar Raman');
    expect(billingOneLine({ ...ADDRESS, line2: 'Near bus stand' })).toBe('44 Industrial Estate, Near bus stand, Ooty, 643005');
  });
});

describe('BR-312 GST & Business Details summary', () => {
  it('BR-312: missing items are shown from the server codes, "None" when nothing is missing', () => {
    expect(missingText([])).toBe('None');
    expect(missingText(['GSTIN', 'BILLING_ADDRESS'])).toBe('GSTIN, Billing address');
    expect(missingText(['BUSINESS_NAME', 'BUSINESS_TYPE'])).toBe('Legal/business name, Business type');
  });

  it('BR-312: invoices issued is "None" for zero, else the count', () => {
    expect(invoicesText(0)).toBe('None');
    expect(invoicesText(undefined)).toBe('None');
    expect(invoicesText(3)).toBe('3');
  });

  it('BR-312: the page shows a fixed "not verified" status and no verified toggle text exists', () => {
    expect(t('gstBusiness.field.gstStatusValue')).toBe('Not verified (no verification service is integrated)');
    expect(t('gstBusiness.field.verificationRefValue')).toBe('Not supported');
    expect(t('gstBusiness.field.gstinHelper')).toBe('Format is checked; it is recorded, not verified with GST.');
  });
});

describe('BR-312 GST & Business Details form', () => {
  const initial = formFromDetail(detail());

  it('BR-312: the form starts from the detail, nulls as empty strings', () => {
    expect(initial).toMatchObject({
      businessName: 'Nilgiri Traders',
      businessPhone: '+914232441234',
      registeredBusinessName: '',
      billingLine1: '44 Industrial Estate',
      billingLine2: '',
      billingPincode: '643005',
    });
  });

  it('BR-312: required fields (legal name, type, billing line 1, city, state, pincode) and formats are checked', () => {
    expect(validateGstForm(initial)).toEqual({});
    const bad: GstFormValues = {
      ...initial,
      businessName: ' ',
      businessType: '',
      billingCity: '',
      gstin: '33aabcn1234f1z',
      businessPhone: '12345',
      businessEmail: 'nope',
      billingPincode: '043005',
    };
    expect(Object.keys(validateGstForm(bad)).sort()).toEqual(
      ['billingCity', 'billingPincode', 'businessEmail', 'businessName', 'businessPhone', 'businessType', 'gstin'].sort(),
    );
    // GSTIN may be empty (the record is then Incomplete, which is allowed to be saved).
    expect(validateGstForm({ ...initial, gstin: '' })).toEqual({});
    // A lower-case GSTIN and a spaced phone are normalised, not refused.
    expect(validateGstForm({ ...initial, gstin: ' 33aabcn1234f1z5 ', businessPhone: '+91 4232 44-1234' })).toEqual({});
  });

  it('BR-312: the PATCH body carries ONLY the changed fields, normalised, and never gstVerified', () => {
    expect(buildPatchBody(initial, initial, GST)).toEqual({});
    expect(buildPatchBody(initial, { ...initial, businessName: ' Nilgiri Traders ' }, GST)).toEqual({});
    const body = buildPatchBody(initial, { ...initial, contactPerson: 'Ms. Kavya', gstin: '33aabcn1234f1z6', businessPhone: '' }, GST);
    expect(body).toEqual({ contactPerson: 'Ms. Kavya', gstin: '33AABCN1234F1Z6', businessPhone: null });
    expect(body).not.toHaveProperty('gstVerified');
  });

  it('BR-312: GST registration fields are left out without customer.gst_details.manage', () => {
    const current = { ...initial, gstin: '33AABCN1234F1Z6', registeredBusinessName: 'X Pvt Ltd', contactPerson: 'A' };
    expect(buildPatchBody(initial, current, { canManageGst: false })).toEqual({ contactPerson: 'A' });
  });

  it('BR-312: a changed billing field sends the whole billing address; all billing fields emptied sends null', () => {
    expect(buildPatchBody(initial, { ...initial, billingCity: 'Coonoor' }, GST)).toEqual({
      businessAddress: { line1: '44 Industrial Estate', line2: null, city: 'Coonoor', state: 'Tamil Nadu', pincode: '643005' },
    });
    const emptied = { ...initial, billingLine1: '', billingCity: '', billingState: '', billingPincode: '' };
    expect(buildPatchBody(initial, emptied, GST)).toEqual({ businessAddress: null });
  });

  it('BR-312: Save is enabled only for a valid form that changed', () => {
    expect(canSave(initial, initial, GST)).toBe(false);
    expect(canSave(initial, { ...initial, contactPerson: 'B' }, GST)).toBe(true);
    expect(canSave(initial, { ...initial, contactPerson: 'B', businessPhone: '1' }, GST)).toBe(false);
  });

  it('BR-312: a server 422 is mapped onto the form fields, billing sub-fields included', () => {
    const mapped = fieldErrorsFromServer({
      businessPhone: 'Must be 10 to 15 digits',
      'businessAddress.pincode': 'Must be a valid 6-digit Indian pincode',
      gstin: 'Must be a valid 15-character GSTIN',
      preferredWarehouseId: 'Preferred warehouse not found',
    });
    expect(mapped.fields).toEqual({
      businessPhone: 'Must be 10 to 15 digits',
      billingPincode: 'Must be a valid 6-digit Indian pincode',
      gstin: 'Must be a valid 15-character GSTIN',
    });
    expect(mapped.other).toEqual(['Preferred warehouse not found']);
  });

  it('normalises and validates Indian 15-character GSTINs (kept from the earlier screen)', () => {
    expect(normalizeGstinInput('  ')).toBeNull();
    expect(normalizeGstinInput(' 33aabct1332l1zz ')).toBe('33AABCT1332L1ZZ');
    expect(isValidGstin('33AABCT1332L1ZZ')).toBe(true);
    expect(isValidGstin('INVALID')).toBe(false);
  });
});
