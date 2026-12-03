import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../../audit/auditLog.js';
import { requireAuth } from '../../auth/requireAuth.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope, type ResolvedScope } from '../../rbac/requirePermission.js';

export const accountIdParams = z.object({ id: z.string().uuid('id must be a UUID') }).strict();

export const accountTypes = ['CURRENT', 'ESCROW', 'SAVINGS'] as const;
export const accountPurposes = ['COLLECTIONS', 'PAYOUTS', 'GENERAL'] as const;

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

interface PlatformAccountRow {
  id: string;
  account_name: string;
  bank_name: string;
  account_number_last4: string;
  ifsc_code: string;
  branch: string | null;
  account_type: string;
  purpose: string;
  is_primary: boolean;
  is_active: boolean;
  created_by: string;
  created_at: Date;
  updated_at: Date | null;
}

function mapAccount(r: PlatformAccountRow): PlatformBankAccountView {
  return {
    id: r.id,
    accountName: r.account_name,
    bankName: r.bank_name,
    accountNumberMasked: `****${r.account_number_last4}`,
    ifscCode: r.ifsc_code,
    branch: r.branch,
    accountType: r.account_type,
    purpose: r.purpose,
    isPrimary: r.is_primary,
    isActive: r.is_active,
    createdBy: r.created_by,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at ? r.updated_at.toISOString() : null,
  };
}

export async function listPlatformAccounts(db: Executor): Promise<{ items: PlatformBankAccountView[] }> {
  const res = await db.query<PlatformAccountRow>(
    `SELECT id, account_name, bank_name, account_number_last4, ifsc_code, branch,
            account_type, purpose, is_primary, is_active, created_by, created_at, updated_at
       FROM platform_bank_accounts
      ORDER BY is_primary DESC, is_active DESC, created_at DESC`,
  );
  return { items: res.rows.map(mapAccount) };
}

export async function createPlatformAccount(
  scope: ResolvedScope,
  body: z.infer<typeof createPlatformAccountBody>,
): Promise<PlatformBankAccountView> {
  const last4 = body.accountNumber.slice(-4);
  const hash = crypto.createHash('sha256').update(body.accountNumber).digest('hex');

  return withTransaction(async (tx) => {
    if (body.isPrimary) {
      await tx.query(`UPDATE platform_bank_accounts SET is_primary = false, updated_at = now() WHERE is_primary = true`);
    }

    const res = await tx.query<PlatformAccountRow>(
      `INSERT INTO platform_bank_accounts (
         account_name, bank_name, account_number_last4, account_number_hash,
         ifsc_code, branch, account_type, purpose, is_primary, is_active, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, $10)
       RETURNING id, account_name, bank_name, account_number_last4, ifsc_code, branch,
                 account_type, purpose, is_primary, is_active, created_by, created_at, updated_at`,
      [
        body.accountName,
        body.bankName,
        last4,
        hash,
        body.ifscCode,
        body.branch ?? null,
        body.accountType,
        body.purpose,
        body.isPrimary,
        scope.userId,
      ],
    );
    const created = mapAccount(res.rows[0]!);

    await writeAuditLog(tx, {
      actorId: scope.userId,
      actorRole: scope.roleCode,
      actionCode: 'system.config.manage',
      entityType: 'platform_bank_account',
      entityId: created.id,
      after: {
        id: created.id,
        bankName: created.bankName,
        accountNumberMasked: created.accountNumberMasked,
        ifscCode: created.ifscCode,
        isPrimary: created.isPrimary,
      },
    });
    return created;
  });
}

export async function updatePlatformAccount(
  scope: ResolvedScope,
  id: string,
  body: z.infer<typeof updatePlatformAccountBody>,
): Promise<PlatformBankAccountView> {
  return withTransaction(async (tx) => {
    const prevRes = await tx.query<PlatformAccountRow>(
      `SELECT id, account_name, bank_name, account_number_last4, ifsc_code, branch,
              account_type, purpose, is_primary, is_active, created_by, created_at, updated_at
         FROM platform_bank_accounts WHERE id = $1::uuid FOR UPDATE`,
      [id],
    );
    const prev = prevRes.rows[0];
    if (!prev) {
      throw new AppError('NOT_FOUND', { detail: `Platform bank account ${id} not found.` });
    }

    if (body.isPrimary === true) {
      await tx.query(
        `UPDATE platform_bank_accounts SET is_primary = false, updated_at = now() WHERE is_primary = true AND id <> $1::uuid`,
        [id],
      );
    }

    const res = await tx.query<PlatformAccountRow>(
      `UPDATE platform_bank_accounts
          SET is_active = COALESCE($2, is_active),
              is_primary = COALESCE($3, is_primary),
              purpose = COALESCE($4, purpose),
              updated_at = now()
        WHERE id = $1::uuid
      RETURNING id, account_name, bank_name, account_number_last4, ifsc_code, branch,
                account_type, purpose, is_primary, is_active, created_by, created_at, updated_at`,
      [id, body.isActive ?? null, body.isPrimary ?? null, body.purpose ?? null],
    );
    const updated = mapAccount(res.rows[0]!);

    await writeAuditLog(tx, {
      actorId: scope.userId,
      actorRole: scope.roleCode,
      actionCode: 'system.config.manage',
      entityType: 'platform_bank_account',
      entityId: id,
      before: { isActive: prev.is_active, isPrimary: prev.is_primary, purpose: prev.purpose },
      after: { isActive: updated.isActive, isPrimary: updated.isPrimary, purpose: updated.purpose },
    });
    return updated;
  });
}

export const adminPlatformAccountsRouter: Router = Router();

adminPlatformAccountsRouter.get(
  '/',
  requireAuth,
  requirePermission('system.config.manage'),
  asyncHandler(async (_req, res) => {
    res.json(await listPlatformAccounts(pool));
  }),
);

adminPlatformAccountsRouter.post(
  '/',
  requireAuth,
  requirePermission('system.config.manage'),
  validate({ body: createPlatformAccountBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createPlatformAccountBody);
    res.status(201).json(await createPlatformAccount(scope, body));
  }),
);

adminPlatformAccountsRouter.patch(
  '/:id',
  requireAuth,
  requirePermission('system.config.manage'),
  validate({ params: accountIdParams, body: updatePlatformAccountBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', accountIdParams);
    const body = getValidated(req, 'body', updatePlatformAccountBody);
    res.json(await updatePlatformAccount(scope, id, body));
  }),
);
