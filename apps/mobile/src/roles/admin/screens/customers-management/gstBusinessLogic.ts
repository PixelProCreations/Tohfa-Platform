/**
 * Pure helpers for the GST & Business list and the GST & Business Details page
 * (BR-323, owner design 2026-12-16). No React, no react-native, so plain-Node
 * vitest covers them.
 *
 * The Recorded/Incomplete decision is the SERVER's (`gstRecordStatus`,
 * `missingRequired`); this file only turns those codes into text. The form
 * validation here mirrors the server's checks so a user sees the mistake before
 * the round trip; the server's 422 field errors are mapped back onto the same
 * fields (`fieldErrorsFromServer`). GST is recorded, never verified: nothing
 * here sends `gstVerified`.
 */
import type {
  AdminCustomerAddressDto,
  AdminCustomerDetailDto,
  AdminCustomerListItemDto,
  CustomerAddressInput,
  CustomerListSummaryDto,
  GstMissingItem,
  GstRecordStatus,
  UpdateAdminCustomerBody,
} from '../../api/customers';
import { t, type TranslationKey } from '../../i18n';
import { formatAdminDay, formatAdminTime } from '../../utils/datetime';

/** Same pattern as the server (`GSTIN_PATTERN`, customers_gstin_format_chk). */
const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$/;
/** BR-323 / BR-180 business phone, after spaces, dashes and brackets are removed. */
const PHONE_PATTERN = /^\+?[0-9]{10,15}$/;
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PINCODE_PATTERN = /^[1-9][0-9]{5}$/;
const EMAIL_MAX = 254;

export const GST_LIST_PERMISSION = 'customer.list.view';
export const GST_DETAIL_PERMISSION = 'customer.detail.view';
export const GST_EDIT_PERMISSION = 'customer.profile.edit';
export const GST_MANAGE_PERMISSION = 'customer.gst_details.manage';

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------
export type GstListFilter = 'ALL' | GstRecordStatus;
export const GST_LIST_FILTERS: readonly GstListFilter[] = ['ALL', 'RECORDED', 'INCOMPLETE'];

/** The `gstRecord` list parameter for a filter choice (ALL sends none). */
export function gstRecordParam(filter: GstListFilter): GstRecordStatus | undefined {
  return filter === 'ALL' ? undefined : filter;
}

export function isBusinessCustomer(dto: Pick<AdminCustomerListItemDto, 'customerType'>): boolean {
  return dto.customerType === 'B2B' || dto.customerType === 'HORECA';
}

/** A business customer without a server status is shown as Incomplete, never as Recorded. */
export function recordStatusOf(dto: { gstRecordStatus?: GstRecordStatus | null | undefined }): GstRecordStatus {
  return dto.gstRecordStatus === 'RECORDED' ? 'RECORDED' : 'INCOMPLETE';
}

/** '7 business customers · 2 incomplete' over the whole visible set (the list summary), '' before it loads. */
export function summaryLine(summary: CustomerListSummaryDto | undefined): string {
  if (summary === undefined) return '';
  return t('gstBusiness.summary', {
    total: String(summary.business ?? 0),
    incomplete: String(summary.businessIncomplete ?? 0),
  });
}

const present = (value: string | null | undefined): value is string => typeof value === 'string' && value.trim() !== '';

/** The card title: the business name, else the customer's own name. */
export function cardTitle(dto: Pick<AdminCustomerListItemDto, 'businessName' | 'name'>): string {
  return present(dto.businessName) ? dto.businessName.trim() : dto.name;
}

/** '44 Industrial Estate, Ooty, 643005' (line 1, line 2, city, pincode). */
export function billingOneLine(address: AdminCustomerAddressDto): string {
  return [address.line1, address.line2, address.city, address.pincode]
    .filter(present)
    .map((part) => part.trim())
    .join(t('gstBusiness.meta.addressJoin'));
}

function customerTypeText(type: AdminCustomerListItemDto['customerType']): string {
  return t(`gstBusiness.type.${type}` as TranslationKey);
}

/** 'CUS-1012 · B2B · Wholesale trader · Mr. Sundar' (a missing part is left out). */
export function cardMetaLine1(
  dto: Pick<AdminCustomerListItemDto, 'customerCode' | 'customerType' | 'businessType' | 'contactPerson'>,
): string {
  return [dto.customerCode, customerTypeText(dto.customerType), dto.businessType, dto.contactPerson]
    .filter(present)
    .join(t('gstBusiness.meta.join'));
}

/**
 * 'GSTIN 33AABCN1234F1Z5 · 44 Industrial Estate, Ooty, 643005 · Updated 5 Oct 2026'
 * or 'GSTIN Missing · No billing address recorded · Updated 24 Sep 2026'. For a
 * masked actor the billing address key is absent (BR-92), which is not the same
 * as "none recorded".
 */
export function cardMetaLine2(
  dto: Pick<AdminCustomerListItemDto, 'gstin' | 'businessAddress' | 'updatedAt' | 'piiMasked' | 'createdAt'>,
): string {
  const gstin = present(dto.gstin) ? t('gstBusiness.meta.gstin', { gstin: dto.gstin }) : t('gstBusiness.meta.gstinMissing');
  const billing =
    dto.businessAddress === undefined && dto.piiMasked
      ? t('gstBusiness.meta.billingHidden')
      : dto.businessAddress === null || dto.businessAddress === undefined
        ? t('gstBusiness.meta.noBillingAddress')
        : billingOneLine(dto.businessAddress);
  const updated = t('gstBusiness.meta.updated', { date: formatAdminDay(dto.updatedAt ?? dto.createdAt) });
  return [gstin, billing, updated].join(t('gstBusiness.meta.join'));
}

// ---------------------------------------------------------------------------
// Details summary card
// ---------------------------------------------------------------------------
/** 'None', or 'GSTIN, Billing address'. */
export function missingText(codes: readonly GstMissingItem[] | undefined): string {
  if (codes === undefined || codes.length === 0) return t('gstBusiness.details.none');
  return codes.map((code) => t(`gstBusiness.missing.${code}` as TranslationKey)).join(t('gstBusiness.missing.join'));
}

/** 'None' for zero, else the count. */
export function invoicesText(count: number | undefined): string {
  return count === undefined || count === 0 ? t('gstBusiness.details.none') : String(count);
}

/** '5 Oct 2026, 10:00 AM' in IST. */
export function lastUpdatedText(iso: string): string {
  return t('gstBusiness.details.dateTime', { date: formatAdminDay(iso), time: formatAdminTime(iso) });
}

export function statusText(status: GstRecordStatus): string {
  return t(`gstBusiness.status.${status}` as TranslationKey);
}

export function customerTypeLabel(type: AdminCustomerDetailDto['customerType']): string {
  return customerTypeText(type);
}

// ---------------------------------------------------------------------------
// Form
// ---------------------------------------------------------------------------
export const GST_FORM_FIELDS = [
  'businessName',
  'businessType',
  'contactPerson',
  'businessPhone',
  'businessEmail',
  'gstin',
  'registeredBusinessName',
  'gstRegisteredAddress',
  'billingLine1',
  'billingLine2',
  'billingCity',
  'billingState',
  'billingPincode',
] as const;
export type GstFormField = (typeof GST_FORM_FIELDS)[number];
export type GstFormValues = Record<GstFormField, string>;
export type GstFormErrors = Partial<Record<GstFormField, string>>;

/** Fields the design marks `*`. */
export const GST_REQUIRED_FIELDS: readonly GstFormField[] = [
  'businessName',
  'businessType',
  'billingLine1',
  'billingCity',
  'billingState',
  'billingPincode',
];

/** Fields that need `customer.gst_details.manage` (BR-323 rule 6). */
export const GST_SCOPED_FIELDS: readonly GstFormField[] = ['gstin', 'registeredBusinessName', 'gstRegisteredAddress'];

const BILLING_FIELDS: readonly GstFormField[] = ['billingLine1', 'billingLine2', 'billingCity', 'billingState', 'billingPincode'];

const orEmpty = (value: string | null | undefined): string => value ?? '';

export function formFromDetail(detail: AdminCustomerDetailDto): GstFormValues {
  const address = detail.businessAddress ?? null;
  return {
    businessName: orEmpty(detail.businessName),
    businessType: orEmpty(detail.businessType),
    contactPerson: orEmpty(detail.contactPerson),
    businessPhone: orEmpty(detail.businessPhone),
    businessEmail: orEmpty(detail.businessEmail),
    gstin: orEmpty(detail.gstin),
    registeredBusinessName: orEmpty(detail.registeredBusinessName),
    gstRegisteredAddress: orEmpty(detail.gstRegisteredAddress),
    billingLine1: orEmpty(address?.line1),
    billingLine2: orEmpty(address?.line2),
    billingCity: orEmpty(address?.city),
    billingState: orEmpty(address?.state),
    billingPincode: orEmpty(address?.pincode),
  };
}

export function normalizeGstinInput(raw: string): string | null {
  const normalized = raw.trim().toUpperCase();
  return normalized === '' ? null : normalized;
}

export function isValidGstin(gstin: string): boolean {
  return GSTIN_PATTERN.test(gstin);
}

/** Spaces, dashes, dots and brackets typed into a phone number are dropped before it is checked or sent. */
export function normalizePhoneInput(raw: string): string {
  return raw.replace(/[\s\-().]/g, '');
}

/** The value as it would be sent: trimmed; GSTIN upper-cased; phone without separators. */
function normalized(field: GstFormField, raw: string): string {
  if (field === 'gstin') return raw.trim().toUpperCase();
  if (field === 'businessPhone') return normalizePhoneInput(raw);
  return raw.trim();
}

/** Client-side checks, mirroring the server's: an error message per bad field, {} when the form is valid. */
export function validateGstForm(values: GstFormValues): GstFormErrors {
  const errors: GstFormErrors = {};
  for (const field of GST_REQUIRED_FIELDS) {
    if (normalized(field, values[field]) === '') errors[field] = t('gstBusiness.validation.required');
  }
  const gstin = normalized('gstin', values.gstin);
  if (gstin !== '' && !isValidGstin(gstin)) errors.gstin = t('gstBusiness.validation.gstin');
  const phone = normalized('businessPhone', values.businessPhone);
  if (phone !== '' && !PHONE_PATTERN.test(phone)) errors.businessPhone = t('gstBusiness.validation.phone');
  const email = normalized('businessEmail', values.businessEmail);
  if (email !== '' && (email.length > EMAIL_MAX || !EMAIL_PATTERN.test(email))) errors.businessEmail = t('gstBusiness.validation.email');
  const pincode = normalized('billingPincode', values.billingPincode);
  if (pincode !== '' && !PINCODE_PATTERN.test(pincode)) errors.billingPincode = t('gstBusiness.validation.pincode');
  return errors;
}

const nullable = (value: string): string | null => (value === '' ? null : value);

/**
 * The PATCH body with ONLY the changed fields (compared after normalising), so
 * an unchanged field is never re-sent and the audit row names only what moved.
 * GST registration fields are left out unless the caller may manage them. The
 * billing address is sent whole when any of its fields changed (the server
 * stores a new address row); all billing fields emptied sends `null`.
 */
export function buildPatchBody(
  initial: GstFormValues,
  current: GstFormValues,
  options: { canManageGst: boolean },
): UpdateAdminCustomerBody {
  const changed = (field: GstFormField): boolean => normalized(field, initial[field]) !== normalized(field, current[field]);
  const value = (field: GstFormField): string | null => nullable(normalized(field, current[field]));
  const body: UpdateAdminCustomerBody = {};
  if (changed('businessName')) body.businessName = value('businessName');
  if (changed('businessType')) body.businessType = value('businessType');
  if (changed('contactPerson')) body.contactPerson = value('contactPerson');
  if (changed('businessPhone')) body.businessPhone = value('businessPhone');
  if (changed('businessEmail')) body.businessEmail = value('businessEmail');
  if (options.canManageGst) {
    if (changed('gstin')) body.gstin = value('gstin');
    if (changed('registeredBusinessName')) body.registeredBusinessName = value('registeredBusinessName');
    if (changed('gstRegisteredAddress')) body.gstRegisteredAddress = value('gstRegisteredAddress');
  }
  if (BILLING_FIELDS.some(changed)) {
    const allEmpty = BILLING_FIELDS.every((field) => normalized(field, current[field]) === '');
    if (allEmpty) {
      body.businessAddress = null;
    } else {
      const address: CustomerAddressInput = {
        line1: normalized('billingLine1', current.billingLine1),
        line2: value('billingLine2'),
        city: normalized('billingCity', current.billingCity),
        state: normalized('billingState', current.billingState),
        pincode: normalized('billingPincode', current.billingPincode),
      };
      body.businessAddress = address;
    }
  }
  return body;
}

export function hasChanges(initial: GstFormValues, current: GstFormValues, options: { canManageGst: boolean }): boolean {
  return Object.keys(buildPatchBody(initial, current, options)).length > 0;
}

/** Save is offered only for a valid form that changed something. */
export function canSave(initial: GstFormValues, current: GstFormValues, options: { canManageGst: boolean }): boolean {
  return hasChanges(initial, current, options) && Object.keys(validateGstForm(current)).length === 0;
}

const SERVER_FIELD: Record<string, GstFormField> = {
  businessName: 'businessName',
  businessType: 'businessType',
  contactPerson: 'contactPerson',
  businessPhone: 'businessPhone',
  businessEmail: 'businessEmail',
  gstin: 'gstin',
  registeredBusinessName: 'registeredBusinessName',
  gstRegisteredAddress: 'gstRegisteredAddress',
  businessAddress: 'billingLine1',
  'businessAddress.line1': 'billingLine1',
  'businessAddress.line2': 'billingLine2',
  'businessAddress.city': 'billingCity',
  'businessAddress.state': 'billingState',
  'businessAddress.pincode': 'billingPincode',
};

/**
 * A 422's field errors (`ApiError.fieldErrors`, `body.` already stripped) onto
 * the form's fields. Keys the form has no input for are returned in `other`.
 */
export function fieldErrorsFromServer(fieldErrors: Record<string, string>): { fields: GstFormErrors; other: string[] } {
  const fields: GstFormErrors = {};
  const other: string[] = [];
  for (const [key, message] of Object.entries(fieldErrors)) {
    const field = SERVER_FIELD[key];
    if (field === undefined) other.push(message);
    else if (fields[field] === undefined) fields[field] = message;
  }
  return { fields, other };
}
