/**
 * BR-81: Sub Warehouse Admin staffing (list and create).
 *
 * Who may create is decided by the permission (`admin.sub_wh_admin.create`: Super, Tohfa and Main admin;
 * docs/rbac.json `creationRules` for SUB_WH_ADMIN lists the same three, BR-28) and is tested against both.
 * This service decides the rest:
 *  - BR-25: the assignment names exactly one warehouse; a missing one is `WAREHOUSE_REQUIRED` (422);
 *  - the warehouse must exist and be active (422) and be inside the creator's scope (404, BR-30);
 *  - a warehouse holds at most `system_config.sub_wh_admin_max_per_warehouse` live admins (409). The
 *    warehouse row is locked first, so two concurrent creates cannot both squeeze under the cap;
 *  - the account, the admin profile, the assignment and ONE masked audit row are one transaction.
 *    The audit image names the role, warehouse and admin code only: never the name or the mobile.
 *  - a taken mobile is 409 and the message never echoes it: an admin is never attached to an
 *    existing account.
 *  - BR-253: the optional login details (email, alternate mobile, ID proof, emergency number) are
 *    checked before any write and stored in the same transaction (shared with POST /admin/accounts,
 *    admin-accounts/admin-login-details.ts); a taken email is 409 ADMIN_EMAIL_TAKEN. The audit row
 *    names the details provided, never a value.
 */
import type { Executor } from '../../db/pool.js';
import { pool, withTransaction } from '../../db/pool.js';
import { writeAuditLog } from '../../audit/auditLog.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { warehouseScopeFilter, warehouseVisible } from '../../rbac/warehouseScope.js';
import { confineToAssignedWarehouses, warehouseExists, warehouseNotFound } from './scope.js';
import { subAdminsRepo, type SubAdminsRepo } from './sub-admins.repo.js';
import {
  adminLoginDetailsRepo,
  assertLoginDetails,
  loginDetailsOf,
  providedLoginDetailFields,
  saveLoginDetails,
  type AdminLoginDetailsRepo,
} from '../admin-accounts/admin-login-details.js';
import type {
  CreateSubAdminBody,
  CreatedSubAdmin,
  ListSubAdminsQuery,
  ListSubAdminsResponse,
} from './sub-admins.schema.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface SubAdminsServiceDeps {
  repo: SubAdminsRepo;
  /** BR-253 login details of a created account (users.email + admin_profiles). */
  loginDetailsRepo: AdminLoginDetailsRepo;
  db: Executor;
  runTx: TransactionRunner;
}

export interface SubAdminsService {
  create(scope: ResolvedScope, body: CreateSubAdminBody): Promise<CreatedSubAdmin>;
  list(scope: ResolvedScope, query: ListSubAdminsQuery): Promise<ListSubAdminsResponse>;
}

function isMobileTaken(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === '23505' &&
    (error as { constraint?: unknown }).constraint === 'uq_users_mobile_live'
  );
}

function isAdminCodeTaken(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === '23505' &&
    (error as { constraint?: unknown }).constraint === 'admin_profiles_admin_code_key'
  );
}

const invalidWarehouse = (detail: string): AppError =>
  new AppError('VALIDATION_FAILED', { detail: 'One or more fields are invalid.', errors: { 'body.warehouseId': [detail] } });

export function createSubAdminsService(deps: Partial<SubAdminsServiceDeps> = {}): SubAdminsService {
  const repo = deps.repo ?? subAdminsRepo;
  const loginDetailsRepo = deps.loginDetailsRepo ?? adminLoginDetailsRepo;
  const db = deps.db ?? pool;
  const runTx: TransactionRunner = deps.runTx ?? ((fn) => withTransaction(fn));

  return {
    async create(scope, body) {
      const warehouseId = body.warehouseId ?? null;
      if (warehouseId === null) {
        // BR-25a: a SUB_WH_ADMIN assignment without a warehouse is invalid, and says so by code.
        throw new AppError('WAREHOUSE_REQUIRED', {
          detail: 'A Sub Warehouse Admin must be assigned to exactly one warehouse.',
          errors: { 'body.warehouseId': ['Required.'] },
        });
      }
      // BR-253: cross-field checks on the login details, before any write.
      assertLoginDetails(body.mobile, body);
      // The full ID number stops here: only its last 4 go on (BR-253).
      const details = loginDetailsOf(body);
      const detailFields = providedLoginDetailFields(details);

      return runTx(async (tx) => {
        if (!warehouseVisible(confineToAssignedWarehouses(scope), warehouseId)) throw warehouseNotFound(warehouseId);

        const warehouse = await repo.lockWarehouse(tx, warehouseId);
        if (warehouse === null) throw invalidWarehouse('No such warehouse.');
        if (!warehouse.isActive) throw invalidWarehouse('This warehouse is not active.');

        const max = await repo.maxPerWarehouse(tx);
        if ((await repo.countLive(tx, warehouseId)) >= max) {
          throw new AppError('CONFLICT', {
            detail: `This warehouse already has the maximum of ${max} Sub Warehouse Admins.`,
          });
        }

        let userId: string;
        try {
          userId = await repo.insertUser(tx, { fullName: body.fullName, mobile: body.mobile });
        } catch (error) {
          if (isMobileTaken(error)) {
            throw new AppError('CONFLICT', {
              detail: 'That mobile number is already registered.',
              errors: { 'body.mobile': ['Already registered.'] },
            });
          }
          throw error;
        }
        let adminCode: string;
        try {
          adminCode = await repo.insertProfile(tx, { userId, createdBy: scope.userId });
        } catch (error) {
          if (isAdminCodeTaken(error)) {
            throw new AppError('CONFLICT', { detail: 'An admin profile with that admin code already exists.' });
          }
          throw error;
        }
        await saveLoginDetails(loginDetailsRepo, tx, userId, details);
        const assignedAt = await repo.insertAssignment(tx, { userId, warehouseId, assignedBy: scope.userId });

        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'admin.sub_wh_admin.create',
          entityType: 'user',
          entityId: userId,
          warehouseId,
          after: { role: 'SUB_WH_ADMIN', warehouseId, adminCode },
          ...(detailFields.length > 0 ? { changedFields: detailFields } : {}),
        });

        return {
          userId,
          adminCode,
          fullName: body.fullName,
          status: 'ACTIVE',
          warehouseId,
          assignedAt: assignedAt.toISOString(),
          ...details,
        };
      });
    },

    async list(scope, query) {
      const confined = confineToAssignedWarehouses(scope);
      if (query.warehouseId !== undefined) {
        if (!warehouseVisible(confined, query.warehouseId) || !(await warehouseExists(db, query.warehouseId))) {
          throw warehouseNotFound(query.warehouseId);
        }
      }
      const { items, total } = await repo.list(db, {
        scope: warehouseScopeFilter(confined, 'ur.warehouse_id', 1),
        warehouseId: query.warehouseId ?? null,
        page: query.page,
        pageSize: query.pageSize,
      });
      return { items, page: query.page, pageSize: query.pageSize, total };
    },
  };
}

export const subAdminsService: SubAdminsService = createSubAdminsService();
