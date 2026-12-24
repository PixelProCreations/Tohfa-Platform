/**
 * Pure logic behind TOHFA Bank Account Management (Settings, Super Admin; BR-331), copied rule for
 * rule from the Super Admin mobile screen (origin/Dev: apps/mobile/src/roles/admin/screens/warehouse/
 * profile-settings/TohfaBankAccountManagementScreen.tsx, designs M16-S10..S15) and its client
 * apps/mobile/src/roles/admin/api/platformAccounts.ts.
 *
 *   GET   /v1/admin/platform-accounts        list (every row; the screen shows the active ones)
 *   POST  /v1/admin/platform-accounts        Add Bank Account
 *   PATCH /v1/admin/platform-accounts/{id}   Make Primary ({ isPrimary: true }), Remove ({ isActive: false })
 *
 * All three are `system.config.manage`. None moves money, so none carries an Idempotency-Key.
 *
 * Deliberately NOT copied from mobile (it is fake data there): the "Find IFSC" lookup that invents
 * a bank and branch from the IFSC prefix (no IFSC directory exists on the server; here the button
 * only normalises and format-checks the code), and the pre-filled holder name and branch.
 */
import { formatAdminDay } from '../../approvals/approvals.logic';
import { errorMessage } from '../../customers/customers.logic';
import { bt, type BankStringKey } from './bank-accounts.strings';

export type PlatformAccountType = 'CURRENT' | 'ESCROW' | 'SAVINGS';
export type PlatformAccountPurpose = 'COLLECTIONS' | 'PAYOUTS' | 'GENERAL';

/** `PlatformBankAccount` (docs/openapi.yaml). */
export interface PlatformBankAccountDto {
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

export interface PlatformBankAccountListDto {
  items: PlatformBankAccountDto[];
}

/** `PlatformBankAccountCreateRequest`. */
export interface CreatePlatformAccountBody {
  accountName: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  branch?: string;
  accountType: PlatformAccountType;
  isPrimary: boolean;
}

/** `PlatformBankAccountUpdateRequest`: the two PATCHes the screen sends. */
export type UpdatePlatformAccountBody = { isPrimary: true } | { isActive: false };

export type AccountStatus = 'verified' | 'pending';

/** The screen's row model (mobile `TohfaBankAccount`). */
export interface BankAccountView {
  id: string;
  bankName: string;
  accountHolderName: string;
  /** Always the server's masked form (`****1234`): the full number never comes back. */
  accountNumber: string;
  ifscCode: string;
  branch: string;
  accountType: PlatformAccountType;
  isPrimary: boolean;
  /** The API has no verification workflow: mobile shows an active account as Verified. */
  status: AccountStatus;
  addedOn: string;
}

/** Mobile POPULAR_BANKS (the Select Bank picker). */
export const POPULAR_BANKS: readonly string[] = [
  'HDFC Bank',
  'State Bank of India',
  'ICICI Bank',
  'Axis Bank',
  'Kotak Mahindra Bank',
  'Punjab National Bank',
  'Bank of Baroda',
  'Canara Bank',
];

/** The two types the mobile form offers (ESCROW exists on the API but not on the form). */
export const FORM_ACCOUNT_TYPES: readonly PlatformAccountType[] = ['SAVINGS', 'CURRENT'];

export function accountTypeLabel(type: PlatformAccountType): string {
  return bt(`bank.type.${type}` as BankStringKey);
}

const IST_OFFSET_MS = 330 * 60 * 1000;

/** `h:mm AM` in IST, '' for an unparseable time. */
export function formatIstTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + IST_OFFSET_MS);
  const h = d.getUTCHours();
  const m = String(d.getUTCMinutes()).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Mobile formatAddedOn: `<day>, <time>`; the raw value when it cannot be read. */
export function formatAddedOn(iso: string): string {
  const day = formatAdminDay(iso);
  return day === '' ? iso : `${day}, ${formatIstTime(iso)}`;
}

/** Mobile mapPlatformAccount: an allow-list of named fields. */
export function mapPlatformAccount(dto: PlatformBankAccountDto): BankAccountView {
  return {
    id: dto.id,
    bankName: dto.bankName,
    accountHolderName: dto.accountName,
    accountNumber: dto.accountNumberMasked,
    ifscCode: dto.ifscCode,
    branch: dto.branch ?? '',
    accountType: dto.accountType,
    isPrimary: dto.isPrimary,
    status: dto.isActive ? 'verified' : 'pending',
    addedOn: formatAddedOn(dto.createdAt),
  };
}

/** Remove = PATCH isActive:false and the list still returns those rows, so (as mobile) hide them. */
export function visibleAccounts(list: PlatformBankAccountListDto | null | undefined): BankAccountView[] {
  return (list?.items ?? []).filter((a) => a.isActive).map(mapPlatformAccount);
}

export interface BankCounts {
  total: number;
  verified: number;
  pending: number;
}

export function bankCounts(accounts: readonly BankAccountView[]): BankCounts {
  return {
    total: accounts.length,
    verified: accounts.filter((a) => a.status === 'verified').length,
    pending: accounts.filter((a) => a.status === 'pending').length,
  };
}

/** The primary account, else the first one (mobile `primaryAccount`). */
export function primaryAccountOf(accounts: readonly BankAccountView[]): BankAccountView | null {
  return accounts.find((a) => a.isPrimary) ?? accounts[0] ?? null;
}

/** Mobile maskAccount (lists, dialogs): nine stars + last 4. Input is already `****1234`. */
export function maskAccount(num: string): string {
  if (!num || num.length < 4) return '****';
  return `*********${num.slice(-4)}`;
}

/** Mobile shortMaskAccount (primary card, details): six stars + last 4. */
export function shortMaskAccount(num: string): string {
  if (!num || num.length < 4) return '****';
  return `******${num.slice(-4)}`;
}

// ─── Add form (M16-S11) ──────────────────────────────────────────────────────

export interface BankForm {
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  confirmAccountNumber: string;
  ifscCode: string;
  accountType: PlatformAccountType;
  branch: string;
}

export function emptyBankForm(): BankForm {
  return { bankName: '', accountHolder: '', accountNumber: '', confirmAccountNumber: '', ifscCode: '', accountType: 'CURRENT', branch: '' };
}

/** Server pattern (BR-331 rule 2), applied after trim + upper-case. */
export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
/** Mobile's minimum is 8 digits; the server's maximum is 22, digits only. */
export const ACCOUNT_NUMBER_PATTERN = /^[0-9]{8,22}$/;

export function normaliseIfsc(raw: string): string {
  return raw.trim().toUpperCase();
}

export type BankFormErrorKey =
  | 'bank.validation.bankName'
  | 'bank.validation.holder'
  | 'bank.validation.number'
  | 'bank.validation.mismatch'
  | 'bank.validation.ifsc';

/** Mobile handleSubmitForm checks, in mobile's order; the first failure or null. */
export function bankFormError(form: BankForm): BankFormErrorKey | null {
  if (form.bankName.trim().length < 2) return 'bank.validation.bankName';
  if (form.accountHolder.trim().length < 2) return 'bank.validation.holder';
  if (!ACCOUNT_NUMBER_PATTERN.test(form.accountNumber.trim())) return 'bank.validation.number';
  if (form.accountNumber.trim() !== form.confirmAccountNumber.trim()) return 'bank.validation.mismatch';
  if (!IFSC_PATTERN.test(normaliseIfsc(form.ifscCode))) return 'bank.validation.ifsc';
  return null;
}

/** Mobile's POST body: the first account (no active one exists) becomes primary; blank branch is left out. */
export function buildCreateBody(form: BankForm, activeAccountCount: number): CreatePlatformAccountBody {
  const branch = form.branch.trim();
  return {
    accountName: form.accountHolder.trim(),
    bankName: form.bankName.trim(),
    accountNumber: form.accountNumber.trim(),
    ifscCode: normaliseIfsc(form.ifscCode),
    accountType: form.accountType,
    isPrimary: activeAccountCount === 0,
    ...(branch === '' ? {} : { branch }),
  };
}

/** The real part of mobile's "Find IFSC": normalise and format-check (no directory lookup exists). */
export function checkIfsc(raw: string): { ifsc: string; result: 'empty' | 'invalid' | 'valid' } {
  const ifsc = normaliseIfsc(raw);
  if (ifsc === '') return { ifsc, result: 'empty' };
  return { ifsc, result: IFSC_PATTERN.test(ifsc) ? 'valid' : 'invalid' };
}

// ─── Make primary / remove (M16-S14, M16-S15) ────────────────────────────────

/** Mobile safeguard: the primary cannot be removed while another active account exists. */
export function removeBlocked(account: BankAccountView | null | undefined, activeAccountCount: number): boolean {
  return !!account && account.isPrimary && activeAccountCount > 1;
}

/** Make Primary is offered only for an account that is not already primary. */
export function canMakePrimary(account: BankAccountView | null | undefined): boolean {
  return !!account && !account.isPrimary;
}

export const MAKE_PRIMARY_BODY: UpdatePlatformAccountBody = { isPrimary: true };
export const REMOVE_BODY: UpdatePlatformAccountBody = { isActive: false };

/** A 422 shows the server's first field message; every other failure the shared wording. */
export function bankErrorMessage(err: unknown): string {
  const p = (err as { problem?: { code?: unknown; errors?: unknown; detail?: unknown } } | null)?.problem;
  if (p?.code === 'VALIDATION_FAILED') {
    if (p.errors && typeof p.errors === 'object') {
      for (const value of Object.values(p.errors as Record<string, unknown>)) {
        const first = Array.isArray(value) ? value[0] : value;
        if (typeof first === 'string' && first !== '') return first;
      }
    }
    if (typeof p.detail === 'string' && p.detail !== '') return p.detail;
  }
  return errorMessage(err);
}
