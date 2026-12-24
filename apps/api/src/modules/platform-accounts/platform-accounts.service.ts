/**
 * BR-331: TOHFA platform bank accounts (Settings > TOHFA Bank Account Management, Super Admin).
 * Ported from origin/Dev `platform-accounts.ts` into the four-file module layout.
 *
 * Why the account number is hashed and never echoed: the full number is accepted once, on create,
 * and is then reduced to its last 4 digits (for display) and a SHA-256 hash (for future duplicate
 * checks). Responses and audit rows carry only `****<last4>`, so neither an API consumer nor an
 * audit-log reader can recover it.
 *
 * Why demote-then-write inside one transaction: at most one account is primary. The demotion and
 * the insert/update share a client, so a failure leaves the old primary in place.
 */
import crypto from 'node:crypto';
import { writeAuditLog } from '../../audit/auditLog.js';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { platformAccountsRepo, type PlatformAccountRow, type PlatformAccountsRepo } from './platform-accounts.repo.js';
import type {
  CreatePlatformAccountBody,
  PlatformBankAccountList,
  PlatformBankAccountView,
  UpdatePlatformAccountBody,
} from './platform-accounts.schema.js';

const ACTION_CODE = 'system.config.manage';
const ENTITY_TYPE = 'platform_bank_account';

const iso = (value: Date | string): string => (value instanceof Date ? value : new Date(value)).toISOString();

export function maskAccountNumber(last4: string): string {
  return `****${last4}`;
}

function toView(r: PlatformAccountRow): PlatformBankAccountView {
  return {
    id: r.id,
    accountName: r.accountName,
    bankName: r.bankName,
    accountNumberMasked: maskAccountNumber(r.accountNumberLast4),
    ifscCode: r.ifscCode,
    branch: r.branch,
    accountType: r.accountType,
    purpose: r.purpose,
    isPrimary: r.isPrimary,
    isActive: r.isActive,
    createdBy: r.createdBy,
    createdAt: iso(r.createdAt),
    updatedAt: r.updatedAt === null ? null : iso(r.updatedAt),
  };
}

export interface PlatformAccountsService {
  list(): Promise<PlatformBankAccountList>;
  create(scope: ResolvedScope, body: CreatePlatformAccountBody): Promise<PlatformBankAccountView>;
  update(scope: ResolvedScope, id: string, body: UpdatePlatformAccountBody): Promise<PlatformBankAccountView>;
}

export function createPlatformAccountsService(repo: PlatformAccountsRepo = platformAccountsRepo): PlatformAccountsService {
  return {
    async list() {
      const rows = await repo.list(pool);
      return { items: rows.map(toView) };
    },

    async create(scope, body) {
      const last4 = body.accountNumber.slice(-4);
      const hash = crypto.createHash('sha256').update(body.accountNumber).digest('hex');

      return withTransaction(async (tx) => {
        if (body.isPrimary) await repo.clearPrimary(tx, null);
        const created = toView(
          await repo.insert(tx, {
            accountName: body.accountName,
            bankName: body.bankName,
            accountNumberLast4: last4,
            accountNumberHash: hash,
            ifscCode: body.ifscCode,
            branch: body.branch ?? null,
            accountType: body.accountType,
            purpose: body.purpose,
            isPrimary: body.isPrimary,
            createdBy: scope.userId,
          }),
        );
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: ACTION_CODE,
          entityType: ENTITY_TYPE,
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
    },

    async update(scope, id, body) {
      return withTransaction(async (tx) => {
        const prev = await repo.findByIdForUpdate(tx, id);
        if (!prev) {
          throw new AppError('NOT_FOUND', { detail: `Platform bank account ${id} not found.` });
        }
        if (body.isPrimary === true) await repo.clearPrimary(tx, id);

        const updated = toView(
          await repo.update(tx, id, { isActive: body.isActive, isPrimary: body.isPrimary, purpose: body.purpose }),
        );
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: ACTION_CODE,
          entityType: ENTITY_TYPE,
          entityId: id,
          before: { isActive: prev.isActive, isPrimary: prev.isPrimary, purpose: prev.purpose },
          after: { isActive: updated.isActive, isPrimary: updated.isPrimary, purpose: updated.purpose },
        });
        return updated;
      });
    },
  };
}

export const platformAccountsService: PlatformAccountsService = createPlatformAccountsService();
