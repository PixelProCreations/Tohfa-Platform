/**
 * Pure helpers for the GST & Business screen (no React, no react-native,
 * so plain-Node vitest covers them).
 */
import type { AdminCustomerListItemDto } from '../../api/customers';

export type GstFilter = 'All' | 'Pending' | 'Verified';

const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$/;

export function isBusinessCustomer(dto: Pick<AdminCustomerListItemDto, 'customerType'>): boolean {
  return dto.customerType === 'B2B' || dto.customerType === 'HORECA';
}

export function hasCompleteBusinessDetails(
  dto: Pick<AdminCustomerListItemDto, 'businessName' | 'gstin' | 'gstVerified'>,
): boolean {
  const hasName = typeof dto.businessName === 'string' && dto.businessName.trim().length > 0;
  const hasGstin = typeof dto.gstin === 'string' && dto.gstin.trim().length > 0;
  return hasName && hasGstin && dto.gstVerified === true;
}

export function filterGstBusinessCustomers(
  items: readonly AdminCustomerListItemDto[],
  filter: GstFilter,
): AdminCustomerListItemDto[] {
  const businesses = items.filter(isBusinessCustomer);
  if (filter === 'All') return businesses;
  if (filter === 'Verified') return businesses.filter(hasCompleteBusinessDetails);
  return businesses.filter((item) => !hasCompleteBusinessDetails(item));
}

export function normalizeGstinInput(raw: string): string | null {
  const normalized = raw.trim().toUpperCase();
  return normalized === '' ? null : normalized;
}

export function isValidGstin(gstin: string): boolean {
  return GSTIN_PATTERN.test(gstin);
}
