/**
 * Role definitions (BR-109) and in-app grant editing (BR-265).
 *
 * READ SCOPE. `role.definition.view` is `all` for SUPER/TOHFA and `view` for the three
 * warehouse/zone admin roles. Role definitions are not warehouse, zone or farmer rows, so there is
 * nothing to narrow: every caller holding the code reads the same list.
 *
 * WRITE (BR-265). `role.permission.edit` (SUPER_ADMIN only) sets grants of an editable role as DB
 * overrides of docs/rbac.json. The rules live in rbac/grantPolicy.ts and are checked BEFORE the
 * transaction opens; inside it the role row is locked (two edits of one role are serialized), the
 * changed grants are written, the override version is bumped and ONE audit row records the
 * before/after, all with the same client. Saving what is already stored writes nothing and audits
 * nothing. After the commit this process's grant cache is reloaded, so the very next request uses
 * the new grants; other instances follow within RBAC_OVERRIDE_TTL_MS (rbac/grantOverrides.ts).
 */
import { ScopeLevel, type RoleCode } from '@tohfa/shared-types';
import { writeAuditLog, type AuditEntry } from '../../audit/auditLog.js';
import type { Executor } from '../../db/pool.js';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { logger } from '../../logger.js';
import { checkGrantOverride, isRoleEditable, type GrantViolation } from '../../rbac/grantPolicy.js';
import { refreshGrantOverrides } from '../../rbac/grantOverrides.js';
import { loadRbac, type Rbac } from '../../rbac/loadRbac.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { rolesRepo, type GrantRow, type GrantStateRow, type OverrideRow, type RoleRow, type RolesRepo } from './roles.repo.js';
import type { GrantScope, RoleDefinition, RoleListResponse, UpdateRolePermissionsBody } from './roles.schema.js';

export interface RolesServiceDeps {
  repo: RolesRepo;
  db: Executor;
  /** Runs `fn` in one transaction. The pool's `withTransaction` by default. */
  transaction: <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;
  audit: (tx: Executor, entry: AuditEntry) => Promise<string>;
  /** Called after a committed change. Reloads this process's grant cache by default. */
  onGrantsChanged: () => Promise<void>;
  rbac: () => Rbac;
}

export interface RolesService {
  list(scope: ResolvedScope): Promise<RoleListResponse>;
  get(scope: ResolvedScope, code: string): Promise<RoleDefinition>;
  /** BR-265: set grants of an editable role (PATCH semantics). */
  updatePermissions(scope: ResolvedScope, code: string, body: UpdateRolePermissionsBody): Promise<RoleDefinition>;
  /** BR-265: drop every override of an editable role (back to docs/rbac.json). */
  resetPermissions(scope: ResolvedScope, code: string): Promise<RoleDefinition>;
}

const VIOLATION_MESSAGE: Record<GrantViolation, string> = {
  UNKNOWN_ROLE: 'Unknown role.',
  ROLE_LOCKED: 'This role cannot be edited.',
  UNKNOWN_PERMISSION: 'Unknown permission code.',
  INVALID_SCOPE: 'Not a valid scope.',
  SUPER_ADMIN_ONLY: 'This permission is Super Admin only by design and cannot be granted to another role.',
  CONDITIONAL_NOT_DEFAULT: '"conditional" can only be kept where docs/rbac.json grants it, never introduced.',
  PREDICATE_MUST_STAY: 'This grant is conditional by design; it can only stay "conditional" or be removed.',
  SCOPE_NOT_IN_USE: 'No role holds this permission at that scope, so it is not supported for it.',
  DIMENSION_ESCAPE: 'A warehouse- or zone-confined role cannot be given "all" here.',
};

interface GrantSnapshot {
  permissionCode: string;
  scope: GrantScope;
  isOverride: boolean;
}

function defaultScopeOf(rbac: Rbac, permissionCode: string, roleCode: string): GrantScope {
  const permission = rbac.byCode.get(permissionCode);
  // A row for a permission rbac.json no longer has is never enforced; report it as `none`.
  if (permission === undefined) return ScopeLevel.NONE;
  return permission.grants[roleCode as RoleCode] ?? ScopeLevel.NONE;
}

function isoOrNull(value: Date | string | null): string | null {
  if (value === null) return null;
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

function assemble(rbac: Rbac, roles: RoleRow[], grants: GrantRow[], overrides: OverrideRow[]): RoleDefinition[] {
  const byRole = new Map<string, RoleDefinition['permissions']>();
  for (const { roleCode, ...grant } of grants) {
    const list = byRole.get(roleCode) ?? [];
    list.push({ ...grant, defaultScope: defaultScopeOf(rbac, grant.code, roleCode) });
    byRole.set(roleCode, list);
  }
  const overridesByRole = new Map<string, RoleDefinition['overrides']>();
  for (const row of overrides) {
    const list = overridesByRole.get(row.roleCode) ?? [];
    list.push({
      permissionCode: row.permissionCode,
      scope: row.scope,
      defaultScope: defaultScopeOf(rbac, row.permissionCode, row.roleCode),
      updatedBy: row.updatedBy,
      updatedAt: isoOrNull(row.updatedAt),
    });
    overridesByRole.set(row.roleCode, list);
  }
  return roles.map((role) => ({
    code: role.code,
    name: role.name,
    level: role.level,
    scopeDimension: role.scopeDimension,
    summary: role.summary,
    permissions: byRole.get(role.code) ?? [],
    editable: isRoleEditable(rbac, role.code),
    overrides: overridesByRole.get(role.code) ?? [],
  }));
}

function sortByCode<T extends { permissionCode: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.permissionCode.localeCompare(b.permissionCode, 'en'));
}

export function createRolesService(deps: Partial<RolesServiceDeps> = {}): RolesService {
  const repo = deps.repo ?? rolesRepo;
  const db = deps.db ?? pool;
  const transaction = deps.transaction ?? ((fn) => withTransaction(fn));
  const audit = deps.audit ?? writeAuditLog;
  const onGrantsChanged = deps.onGrantsChanged ?? refreshGrantOverrides;
  const rbacOf = deps.rbac ?? (() => loadRbac());

  async function get(code: string): Promise<RoleDefinition> {
    const rbac = rbacOf();
    const roles = await repo.listRoles(db, code);
    if (roles.length === 0) {
      throw new AppError('NOT_FOUND', { detail: `No role with code "${code}".` });
    }
    // Sequential on purpose: `db` may be a single transaction client.
    const grants = await repo.listGrants(db, code);
    const overrides = await repo.listOverrides(db, code);
    return assemble(rbac, roles, grants, overrides)[0]!;
  }

  /** 404 for an unknown role, 409 ROLE_LOCKED for a locked one. Nothing is read or written first. */
  function assertEditable(rbac: Rbac, code: string): void {
    if (!rbac.rolesByCode.has(code as RoleCode)) {
      throw new AppError('NOT_FOUND', { detail: `No role with code "${code}".` });
    }
    if (!isRoleEditable(rbac, code)) {
      throw new AppError('ROLE_LOCKED', {
        detail: `The access of ${code} cannot be edited in the app.`,
        meta: { roleCode: code },
      });
    }
  }

  /** After a COMMITTED change: reload the cache. A failure here must not report the save as failed. */
  async function afterCommit(code: string): Promise<void> {
    try {
      await onGrantsChanged();
    } catch (error) {
      // refreshGrantOverrides already forced the next request to re-verify (and fail closed if it
      // still cannot), so the committed change is never silently ignored.
      logger.error({ err: error, roleCode: code }, 'BR-265: grant cache refresh after save failed');
    }
  }

  return {
    async list(_scope) {
      const rbac = rbacOf();
      const roles = await repo.listRoles(db);
      const grants = await repo.listGrants(db);
      const overrides = await repo.listOverrides(db);
      return { items: assemble(rbac, roles, grants, overrides) };
    },

    async get(_scope, code) {
      return get(code);
    },

    async updatePermissions(scope, code, body) {
      const rbac = rbacOf();
      assertEditable(rbac, code);

      const unknown: Record<string, string[]> = {};
      body.grants.forEach((grant, index) => {
        if (!rbac.byCode.has(grant.permissionCode)) {
          unknown[`body.grants.${index}.permissionCode`] = ['Unknown permission code.'];
        }
      });
      if (Object.keys(unknown).length > 0) {
        throw new AppError('VALIDATION_FAILED', { detail: 'Unknown permission code.', errors: unknown });
      }

      const errors: Record<string, string[]> = {};
      const violations: Array<{ permissionCode: string; scope: GrantScope; reason: GrantViolation }> = [];
      body.grants.forEach((grant, index) => {
        const reason = checkGrantOverride(rbac, code, grant.permissionCode, grant.scope);
        if (reason !== null) {
          errors[`body.grants.${index}.scope`] = [VIOLATION_MESSAGE[reason]];
          violations.push({ permissionCode: grant.permissionCode, scope: grant.scope, reason });
        }
      });
      if (violations.length > 0) {
        throw new AppError('ROLE_GRANT_NOT_ALLOWED', {
          detail: 'One or more grants are over the privilege ceiling for this role (BR-265).',
          errors,
          meta: { roleCode: code, violations },
        });
      }

      const changed = await transaction(async (tx) => {
        const locked = await repo.lockRole(tx, code);
        if (locked === null) throw new AppError('NOT_FOUND', { detail: `No role with code "${code}".` });
        const current = new Map<string, GrantStateRow>();
        for (const row of await repo.listRoleGrantState(tx, locked.id)) current.set(row.permissionCode, row);

        const before: GrantSnapshot[] = [];
        const after: GrantSnapshot[] = [];
        for (const grant of body.grants) {
          const defaultScope = defaultScopeOf(rbac, grant.permissionCode, code);
          const isOverride = grant.scope !== defaultScope;
          const have = current.get(grant.permissionCode);
          if (have !== undefined && have.scope === grant.scope && have.isOverride === isOverride) continue;
          before.push({
            permissionCode: grant.permissionCode,
            scope: have?.scope ?? ScopeLevel.NONE,
            isOverride: have?.isOverride ?? false,
          });
          after.push({ permissionCode: grant.permissionCode, scope: grant.scope, isOverride });
        }
        if (after.length === 0) return false;

        for (const grant of after) {
          await repo.writeGrant(tx, {
            roleId: locked.id,
            permissionCode: grant.permissionCode,
            scope: grant.scope,
            predicate: grant.scope === ScopeLevel.CONDITIONAL ? (rbac.permission(grant.permissionCode).predicate ?? null) : null,
            isOverride: grant.isOverride,
            actorId: scope.userId,
          });
        }
        await repo.bumpOverrideVersion(tx);
        await audit(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'role.permission.edit',
          entityType: 'role',
          entityId: locked.id,
          before: { roleCode: code, grants: sortByCode(before) },
          after: { roleCode: code, grants: sortByCode(after) },
          changedFields: after.map((g) => g.permissionCode).sort(),
        });
        return true;
      });

      if (changed) await afterCommit(code);
      return get(code);
    },

    async resetPermissions(scope, code) {
      const rbac = rbacOf();
      assertEditable(rbac, code);

      const changed = await transaction(async (tx) => {
        const locked = await repo.lockRole(tx, code);
        if (locked === null) throw new AppError('NOT_FOUND', { detail: `No role with code "${code}".` });
        const overridden = (await repo.listRoleGrantState(tx, locked.id)).filter((row) => row.isOverride);
        if (overridden.length === 0) return false;

        const before: GrantSnapshot[] = [];
        const after: GrantSnapshot[] = [];
        for (const row of overridden) {
          const defaultScope = defaultScopeOf(rbac, row.permissionCode, code);
          before.push({ permissionCode: row.permissionCode, scope: row.scope, isOverride: true });
          after.push({ permissionCode: row.permissionCode, scope: defaultScope, isOverride: false });
          await repo.writeGrant(tx, {
            roleId: locked.id,
            permissionCode: row.permissionCode,
            scope: defaultScope,
            predicate:
              defaultScope === ScopeLevel.CONDITIONAL ? (rbac.byCode.get(row.permissionCode)?.predicate ?? null) : null,
            isOverride: false,
            actorId: scope.userId,
          });
        }
        await repo.bumpOverrideVersion(tx);
        await audit(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'role.permission.reset',
          entityType: 'role',
          entityId: locked.id,
          before: { roleCode: code, grants: sortByCode(before) },
          after: { roleCode: code, grants: sortByCode(after) },
          changedFields: after.map((g) => g.permissionCode).sort(),
        });
        return true;
      });

      if (changed) await afterCommit(code);
      return get(code);
    },
  };
}

export const rolesService: RolesService = createRolesService();
