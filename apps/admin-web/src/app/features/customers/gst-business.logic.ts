/**
 * Pure logic for the GST & Business list (view `gst_business`) and GST & Business Details (view
 * `gst_detail`), BR-323. No Angular, so plain-Node tests cover it
 * (test/customers-gst-business.logic.test.ts).
 *
 * Copied rule for rule from the Super Admin mobile module, the source of truth (Dev:
 * apps/mobile/src/roles/admin/screens/customers-management/gstBusinessLogic.ts). The Recorded /
 * Incomplete decision is the SERVER's (`gstRecordStatus`, `missingRequired`); this file only turns
 * those codes into text. Validation mirrors the server's checks so a mistake shows before the round
 * trip; the server's 422 field errors are mapped back onto the same fields. GST is recorded, never
 * verified: nothing here sends `gstVerified`.
 */
import { formatAdminDay } from '../approvals/approvals.logic';
import {
  formatAdminTime,
  type AdminCustomerAddressDto,
  type AdminCustomerDetailDto,
  type AdminCustomerListItemDto,
  type CustomerAddressInput,
  type CustomerListSummaryDto,
  type CustomerType,
  type GstMissingItem,
  type GstRecordStatus,
  type ListCustomersParams,
  type UpdateAdminCustomerBody,
} from './customers.logic';
import { GST_BUSINESS_STRINGS as G } from './customers.strings';

// ─── Permissions (docs/rbac.json) ────────────────────────────────────────────

export const GST_LIST_PERMISSION = 'customer.list.view';
export const GST_DETAIL_PERMISSION = 'customer.detail.view';
export const GST_EDIT_PERMISSION = 'customer.profile.edit';
/** BR-323 rule 6: GSTIN, registered name and GST address also need this code. */
export const GST_MANAGE_PERMISSION = 'customer.gst_details.manage';

/** Same patterns as the server (customers.schema.ts, customers_gstin_format_chk). */
const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$/;
/** BR-323 / BR-180 business phone, after spaces, dashes, dots and brackets are removed. */
const PHONE_PATTERN = /^\+?[0-9]{10,15}$/;
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PINCODE_PATTERN = /^[1-9][0-9]{5}$/;
const EMAIL_MAX = 254;

// ─── List ────────────────────────────────────────────────────────────────────

/** Mobile's page size for this list. */
export const GST_LIST_PAGE_SIZE = 50;

export type GstListFilter = 'ALL' | GstRecordStatus;
export const GST_LIST_FILTERS: readonly GstListFilter[] = ['ALL', 'RECORDED', 'INCOMPLETE'];

/** The `gstRecord` list parameter for a filter choice (ALL sends none). */
export function gstRecordParam(filter: GstListFilter): GstRecordStatus | undefined {
  return filter === 'ALL' ? undefined : filter;
}

/**
 * GET /admin/customers for this screen: business customers only (`segment=BUSINESS`), the record
 * filter server-side so it holds across pages, 50 a page.
 */
export function gstListParams(q: string | undefined, filter: GstListFilter, cursor: string | undefined): ListCustomersParams {
  return { q, segment: 'BUSINESS', gstRecord: gstRecordParam(filter), cursor, limit: GST_LIST_PAGE_SIZE };
}

/** A business customer without a server status is shown as Incomplete, never as Recorded. */
export function recordStatusOf(dto: { gstRecordStatus?: GstRecordStatus | null | undefined }): GstRecordStatus {
  return dto.gstRecordStatus === 'RECORDED' ? 'RECORDED' : 'INCOMPLETE';
}

export function statusText(status: GstRecordStatus): string {
  return G.STATUS[status];
}

/** '7 business customers · 2 incomplete' over the whole visible set (the list summary); '' before it loads. */
export function summaryLine(summary: CustomerListSummaryDto | undefined): string {
  if (summary === undefined) return '';
  return G.SUMMARY(summary.business ?? 0, summary.businessIncomplete ?? 0);
}

function present(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** The card title: the business name, else the customer's own name. */
export function cardTitle(dto: Pick<AdminCustomerListItemDto, 'businessName' | 'name'>): string {
  return present(dto.businessName) ? dto.businessName.trim() : dto.name;
}

/** '44 Industrial Estate, Ooty, 643005' (line 1, line 2, city, pincode). */
export function billingOneLine(address: AdminCustomerAddressDto): string {
  return [address.line1, address.line2, address.city, address.pincode]
    .filter(present)
    .map((part) => part.trim())
    .join(G.ADDRESS_JOIN);
}

export function customerTypeLabel(type: CustomerType): string {
  return G.TYPE[type] ?? type;
}

/** 'CUS-1012 · B2B · Wholesale trader · Mr. Sundar' (a missing part is left out). */
export function cardMetaLine1(
  dto: Pick<AdminCustomerListItemDto, 'customerCode' | 'customerType' | 'businessType' | 'contactPerson'>,
): string {
  return [dto.customerCode, customerTypeLabel(dto.customerType), dto.businessType, dto.contactPerson].filter(present).join(G.META_JOIN);
}

/**
 * 'GSTIN 33AABCN1234F1Z5 · 44 Industrial Estate, Ooty, 643005 · Updated 5 Oct 2026' or
 * 'GSTIN Missing · No billing address recorded · Updated 24 Sep 2026'. For a masked actor the
 * billing address key is ABSENT (BR-92), which is not the same as "none recorded".
 */
export function cardMetaLine2(
  dto: Pick<AdminCustomerListItemDto, 'gstin' | 'businessAddress' | 'updatedAt' | 'piiMasked' | 'createdAt'>,
): string {
  const gstin = present(dto.gstin) ? G.META_GSTIN(dto.gstin) : G.META_GSTIN_MISSING;
  const billing =
    dto.businessAddress === undefined && dto.piiMasked
      ? G.META_BILLING_HIDDEN
      : dto.businessAddress === null || dto.businessAddress === undefined
        ? G.META_NO_BILLING
        : billingOneLine(dto.businessAddress);
  const updated = G.META_UPDATED(formatAdminDay(dto.updatedAt ?? dto.createdAt));
  return [gstin, billing, updated].join(G.META_JOIN);
}

export interface GstCardView {
  id: string;
  title: string;
  status: GstRecordStatus;
  incomplete: boolean;
  badgeLabel: string;
  meta1: string;
  meta2: string;
  a11yLabel: string;
}

export function toGstCardView(dto: AdminCustomerListItemDto): GstCardView {
  const status = recordStatusOf(dto);
  const title = cardTitle(dto);
  return {
    id: dto.id,
    title,
    status,
    incomplete: status === 'INCOMPLETE',
    badgeLabel: statusText(status),
    meta1: cardMetaLine1(dto),
    meta2: cardMetaLine2(dto),
    a11yLabel: G.CARD_A11Y(title),
  };
}

// ─── Details summary card ────────────────────────────────────────────────────

/** 'None', or 'GSTIN, Billing address'. */
export function missingText(codes: readonly GstMissingItem[] | undefined): string {
  if (codes === undefined || codes.length === 0) return G.NONE;
  return codes.map((code) => G.MISSING[code] ?? code).join(G.MISSING_JOIN);
}

/** 'None' for zero, else the count. */
export function invoicesText(count: number | undefined): string {
  return count === undefined || count === 0 ? G.NONE : String(count);
}

/** '5 Oct 2026, 10:00 AM' in IST. */
export function lastUpdatedText(iso: string): string {
  return G.DATE_TIME(formatAdminDay(iso), formatAdminTime(iso));
}

export function isBusinessType(type: CustomerType): boolean {
  return type === 'B2B' || type === 'HORECA';
}

/** View needs customer.detail.view; editing needs customer.profile.edit AND customer.gst_details.manage. */
export function gstDetailAccess(can: (code: string) => boolean): { canView: boolean; canManageGst: boolean; editable: boolean } {
  const canView = can(GST_DETAIL_PERMISSION);
  const canManageGst = can(GST_MANAGE_PERMISSION);
  return { canView, canManageGst, editable: can(GST_EDIT_PERMISSION) && canManageGst };
}

/** The detail's back: the GST & Business list (mobile setSubScreen('gstBusiness')). */
export function gstDetailBack(): { view: 'gst_business' } {
  return { view: 'gst_business' };
}

// ─── Form ────────────────────────────────────────────────────────────────────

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
export const GST_REQUIRED_FIELDS: readonly GstFormField[] = ['businessName', 'businessType', 'billingLine1', 'billingCity', 'billingState', 'billingPincode'];

/** The three form sections, in mobile's order. */
export const GST_IDENTITY_FIELDS: readonly GstFormField[] = ['businessName', 'businessType', 'contactPerson', 'businessPhone', 'businessEmail'];
export const GST_REGISTRATION_FIELDS: readonly GstFormField[] = ['gstin', 'registeredBusinessName', 'gstRegisteredAddress'];
export const GST_BILLING_FIELDS: readonly GstFormField[] = ['billingLine1', 'billingLine2', 'billingCity', 'billingState', 'billingPincode'];

/** Fields the server leaves out for a masked (own-scope) actor (BR-92): read-only for that actor. */
const PERSONAL_FIELDS: readonly GstFormField[] = ['businessPhone', 'businessEmail', ...GST_BILLING_FIELDS];

export function isGstFieldEditable(field: GstFormField, editable: boolean, piiMasked: boolean): boolean {
  return editable && !(piiMasked && PERSONAL_FIELDS.includes(field));
}

/** Per-field input options (mobile FIELD_INPUT). */
export interface GstFieldInput {
  type: 'text' | 'tel' | 'email';
  inputMode?: 'numeric' | 'tel' | 'email';
  maxLength?: number;
  placeholder?: string;
  multiline?: boolean;
  uppercase?: boolean;
}

export function gstFieldInput(field: GstFormField): GstFieldInput {
  switch (field) {
    case 'businessType':
      return { type: 'text', placeholder: G.BUSINESS_TYPE_PLACEHOLDER };
    case 'businessPhone':
      return { type: 'tel', inputMode: 'tel', maxLength: 20 };
    case 'businessEmail':
      return { type: 'email', inputMode: 'email' };
    case 'gstin':
      return { type: 'text', maxLength: 15, placeholder: G.GSTIN_PLACEHOLDER, uppercase: true };
    case 'gstRegisteredAddress':
      return { type: 'text', multiline: true };
    case 'billingPincode':
      return { type: 'text', inputMode: 'numeric', maxLength: 6 };
    default:
      return { type: 'text' };
  }
}

export function gstFieldLabel(field: GstFormField): string {
  const label = G.FIELD[field];
  return GST_REQUIRED_FIELDS.includes(field) ? G.REQUIRED(label) : label;
}

function orEmpty(value: string | null | undefined): string {
  return value ?? '';
}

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

/** Spaces, dashes, dots and brackets typed into a phone number are dropped before it is checked or sent. */
function normalizePhoneInput(raw: string): string {
  return raw.replace(/[\s\-().]/g, '');
}

/** The value as it would be sent: trimmed; GSTIN upper-cased; phone without separators. */
function normalized(field: GstFormField, raw: string): string {
  if (field === 'gstin') return raw.trim().toUpperCase();
  if (field === 'businessPhone') return normalizePhoneInput(raw);
  return raw.trim();
}

/** Client-side checks, mirroring the server's: a message per bad field, {} when the form is valid. */
export function validateGstForm(values: GstFormValues): GstFormErrors {
  const errors: GstFormErrors = {};
  for (const field of GST_REQUIRED_FIELDS) {
    if (normalized(field, values[field]) === '') errors[field] = G.VALIDATION.required;
  }
  const gstin = normalized('gstin', values.gstin);
  if (gstin !== '' && !GSTIN_PATTERN.test(gstin)) errors.gstin = G.VALIDATION.gstin;
  const phone = normalized('businessPhone', values.businessPhone);
  if (phone !== '' && !PHONE_PATTERN.test(phone)) errors.businessPhone = G.VALIDATION.phone;
  const email = normalized('businessEmail', values.businessEmail);
  if (email !== '' && (email.length > EMAIL_MAX || !EMAIL_PATTERN.test(email))) errors.businessEmail = G.VALIDATION.email;
  const pincode = normalized('billingPincode', values.billingPincode);
  if (pincode !== '' && !PINCODE_PATTERN.test(pincode)) errors.billingPincode = G.VALIDATION.pincode;
  return errors;
}

function nullable(value: string): string | null {
  return value === '' ? null : value;
}

/**
 * The PATCH body with ONLY the changed fields (compared after normalising), so an unchanged field
 * is never re-sent and the audit row names only what moved. GST registration fields are left out
 * unless the caller may manage them. The billing address is sent whole when any of its fields
 * changed (the server stores a new address row); all billing fields emptied sends `null`.
 */
export function buildPatchBody(initial: GstFormValues, current: GstFormValues, options: { canManageGst: boolean }): UpdateAdminCustomerBody {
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
  if (GST_BILLING_FIELDS.some(changed)) {
    const allEmpty = GST_BILLING_FIELDS.every((field) => normalized(field, current[field]) === '');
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

/** Save is offered only for a valid form that changed something. */
export function canSave(initial: GstFormValues, current: GstFormValues, options: { canManageGst: boolean }): boolean {
  return Object.keys(buildPatchBody(initial, current, options)).length > 0 && Object.keys(validateGstForm(current)).length === 0;
}

const SERVER_FIELD: Readonly<Record<string, GstFormField>> = {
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
 * A 422 problem's `errors` map (keys like `body.gstin`, values a list of messages) onto the form's
 * fields, first message per field. Keys the form has no input for are returned in `other`.
 */
export function fieldErrorsFromServer(errors: Readonly<Record<string, readonly string[] | string>> | undefined): {
  fields: GstFormErrors;
  other: string[];
} {
  const fields: GstFormErrors = {};
  const other: string[] = [];
  for (const [rawKey, raw] of Object.entries(errors ?? {})) {
    const message = typeof raw === 'string' ? raw : raw[0];
    if (message === undefined) continue;
    const field = SERVER_FIELD[rawKey.replace(/^body\./, '')];
    if (field === undefined) other.push(message);
    else if (fields[field] === undefined) fields[field] = message;
  }
  return { fields, other };
}
