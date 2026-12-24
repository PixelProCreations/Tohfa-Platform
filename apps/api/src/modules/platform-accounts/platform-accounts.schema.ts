/**
 * BR-331: TOHFA platform bank accounts. Bodies ported verbatim from origin/Dev
 * `apps/api/src/modules/platform-accounts/platform-accounts.ts`; must match docs/openapi.yaml
 * (`PlatformBankAccount*` schemas).
 */
import { z } from 'zod';

export const accountIdParams = z.object({ id: z.string().uuid('id must be a UUID') }).strict();

export const accountTypes = ['CURRENT', 'ESCROW', 'SAVINGS'] as const;
export const accountPurposes = ['COLLECTIONS', 'PAYOUTS', 'GENERAL'] as const;

export type PlatformAccountType = (typeof accountTypes)[number];
export type PlatformAccountPurpose = (typeof accountPurposes)[number];

export const createPlatformAccountBody = z
  .object({
    accountName: z.string().trim().min(2).max(160),
    bankName: z.string().trim().min(2).max(160),
    accountNumber: z.string().trim().regex(/^[0-9]{6,22}$/, 'Account number must be 6-22 digits'),
    ifscCode: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Invalid IFSC code'),
    branch: z.string().trim().min(1).max(160).optional(),
    accountType: z.enum(accountTypes).default('CURRENT'),
    purpose: z.enum(accountPurposes).default('GENERAL'),
    isPrimary: z.boolean().default(false),
  })
  .strict();

/** Bank details are immutable once added: only status, primary flag and purpose change. */
export const updatePlatformAccountBody = z
  .object({
    isActive: z.boolean().optional(),
    isPrimary: z.boolean().optional(),
    purpose: z.enum(accountPurposes).optional(),
  })
  .strict()
  .refine((v) => v.isActive !== undefined || v.isPrimary !== undefined || v.purpose !== undefined, {
    message: 'At least one field must be provided',
  });

export type CreatePlatformAccountBody = z.infer<typeof createPlatformAccountBody>;
export type UpdatePlatformAccountBody = z.infer<typeof updatePlatformAccountBody>;

/** The response shape. The account number only ever leaves the server as `****<last4>`. */
export interface PlatformBankAccountView {
  id: string;
  accountName: string;
  bankName: string;
  accountNumberMasked: string;
  ifscCode: string;
  branch: string | null;
  accountType: string;
  purpose: string;
  isPrimary: boolean;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string | null;
}

export interface PlatformBankAccountList {
  items: PlatformBankAccountView[];
}
