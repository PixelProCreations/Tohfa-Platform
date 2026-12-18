/**
 * BR-312: is a business customer's GST & business record complete?
 *
 * The ONE place the Recorded/Incomplete decision is made for a single customer: the list items and
 * the detail both call `gstRecord()`. The list's whole-set count and `gstRecord` filter need the
 * same decision inside SQL; `GST_INCOMPLETE_SQL` in customers.repo.ts mirrors this function item by
 * item, so a change here must be made there too (both cite BR-312).
 *
 * Pure: no I/O, no Request, no scope. `gstVerified` is deliberately NOT an input: this release has
 * no GST verification service, so a GSTIN is recorded (format-checked), never verified.
 */

/** Same pattern as the `customers_gstin_format_chk` constraint (0006) and the app's `isValidGstin`. */
export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$/;

/** The 6-digit Indian pincode, as `customer_addresses_pincode_check`. */
const PINCODE_PATTERN = /^[1-9][0-9]{5}$/;

/** Codes, never display text, in this fixed order (BR-312 rule 3). */
export const gstMissingItems = ['BUSINESS_NAME', 'BUSINESS_TYPE', 'GSTIN', 'BILLING_ADDRESS'] as const;
export type GstMissingItem = (typeof gstMissingItems)[number];

export const gstRecordStatuses = ['RECORDED', 'INCOMPLETE'] as const;
export type GstRecordStatus = (typeof gstRecordStatuses)[number];

export interface GstRecordInput {
  customerType: 'RETAIL' | 'B2B' | 'HORECA';
  businessName: string | null;
  businessType: string | null;
  gstin: string | null;
  businessAddress: { line1: string; city: string; state: string | null; pincode: string } | null;
}

export interface GstRecord {
  /** null for a RETAIL customer: it has no GST & business record. */
  gstRecordStatus: GstRecordStatus | null;
  missingRequired: GstMissingItem[];
}

const present = (value: string | null): boolean => value !== null && value.trim().length > 0;

export function gstRecord(input: GstRecordInput): GstRecord {
  if (input.customerType === 'RETAIL') return { gstRecordStatus: null, missingRequired: [] };
  const address = input.businessAddress;
  const checks: Record<GstMissingItem, boolean> = {
    BUSINESS_NAME: present(input.businessName),
    BUSINESS_TYPE: present(input.businessType),
    GSTIN: input.gstin !== null && GSTIN_PATTERN.test(input.gstin),
    BILLING_ADDRESS:
      address !== null &&
      present(address.line1) &&
      present(address.city) &&
      present(address.state) &&
      PINCODE_PATTERN.test(address.pincode),
  };
  const missingRequired = gstMissingItems.filter((item) => !checks[item]);
  return { gstRecordStatus: missingRequired.length === 0 ? 'RECORDED' : 'INCOMPLETE', missingRequired };
}
