/**
 * Platform bank accounts API (apps/api/src/modules/platform-accounts/platform-accounts.ts):
 *   GET   /admin/platform-accounts        system.config.manage
 *   POST  /admin/platform-accounts        system.config.manage   (audit-logged)
 *   PATCH /admin/platform-accounts/{id}   system.config.manage   (audit-logged)
 *
 * NOTE: the task brief named `platform.account.view` / `platform.account.manage`,
 * but those codes are not in docs/rbac.json and the router actually guards all
 * three routes with `system.config.manage`. This file documents what the server
 * enforces.
 *
 * DTOs mirror the module's zod schemas and `PlatformBankAccountView`. The full
 * account number is only ever sent on create; the API stores last-4 plus a hash
 * and returns it masked (`****1234`).
 *
 * No UI imports, so the Main Warehouse admin can reuse this module.
 */
import { adminGet, adminPatch, adminPost, type AdminWriteOptions } from './http';

export type PlatformAccountType = 'CURRENT' | 'ESCROW' | 'SAVINGS';
export type PlatformAccountPurpose = 'COLLECTIONS' | 'PAYOUTS' | 'GENERAL';

/** `PlatformBankAccountView`. */
export interface PlatformBankAccountView {
  id: string;
  accountName: string;
  bankName: string;
  accountNumberMasked: string;
  ifscCode: string;
  branch: string | null;
  accountType: PlatformAccountType;
  purpose: PlatformAccountPurpose;
  isPrimary: boolean;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string | null;
}

/** `{ items }` (not paged). */
export interface PlatformAccountList {
  items: PlatformBankAccountView[];
}

/**
 * `createPlatformAccountBody` (strict). accountNumber is 6-22 digits; ifscCode
 * is uppercased server-side and must match ^[A-Z]{4}0[A-Z0-9]{6}$. The server
 * defaults accountType to CURRENT, purpose to GENERAL, isPrimary to false.
 */
export interface CreatePlatformAccountDto {
  accountName: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  branch?: string | undefined;
  accountType?: PlatformAccountType | undefined;
  purpose?: PlatformAccountPurpose | undefined;
  isPrimary?: boolean | undefined;
}

/** `updatePlatformAccountBody` (strict; at least one field required, else 422). */
export interface UpdatePlatformAccountDto {
  isActive?: boolean | undefined;
  isPrimary?: boolean | undefined;
  purpose?: PlatformAccountPurpose | undefined;
}

export function listPlatformAccounts(signal?: AbortSignal): Promise<PlatformAccountList> {
  return adminGet<PlatformAccountList>('/admin/platform-accounts', undefined, signal);
}

export function createPlatformAccount(
  body: CreatePlatformAccountDto,
  options?: AdminWriteOptions,
): Promise<PlatformBankAccountView> {
  return adminPost<PlatformBankAccountView>('/admin/platform-accounts', body, options);
}

export function updatePlatformAccount(
  id: string,
  body: UpdatePlatformAccountDto,
  options?: AdminWriteOptions,
): Promise<PlatformBankAccountView> {
  return adminPatch<PlatformBankAccountView>(`/admin/platform-accounts/${encodeURIComponent(id)}`, body, options);
}
