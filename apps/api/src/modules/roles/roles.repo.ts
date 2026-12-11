/**
 * Role definitions (BR-109) and in-app grant editing (BR-265). SQL only.
 *
 * Reads the `roles`, `permissions` and `role_permissions` tables that db/seed/002_permissions.js
 * syncs from docs/rbac.json. A grant of `none` is an explicit row in role_permissions; it is
 * filtered out of the granted list. Since BR-265 a row may be an in-app override
 * (`is_override`); its `scope` is then the effective, overriding value.
 */
import type { Executor } from '../../db/pool.js';
import type { GrantScope, RolePermissionGrant } from './roles.schema.js';

export interface RoleRow {
  code: string;
  name: string;
  level: number;
  scopeDimension: 'warehouse_id' | 'zone_id' | 'farmer_id' | 'customer_id' | null;
  summary: string | null;
}

export interface GrantRow extends Omit<RolePermissionGrant, 'defaultScope'> {
  roleCode: string;
}

export interface OverrideRow {
  roleCode: string;
  permissionCode: string;
  scope: GrantScope;
  updatedBy: string | null;
  updatedAt: Date | null;
}

/** One role's row for one permission, `none` included. */
export interface GrantStateRow {
  permissionCode: string;
  scope: GrantScope;
  isOverride: boolean;
}

export interface WriteGrantInput {
  roleId: string;
  permissionCode: string;
  scope: GrantScope;
  /** The permission's predicate for a `conditional` grant, else null (the DB CHECK insists). */
  predicate: string | null;
  isOverride: boolean;
  /** Stamped as override_by only when isOverride. */
  actorId: string;
}

export interface RolesRepo {
  /** Every role (or the one with `code`), ordered by hierarchy level then code. */
  listRoles(db: Executor, code?: string): Promise<RoleRow[]>;
  /** Granted (non-`none`) permissions of every role (or of `code`), ordered by permission code. */
  listGrants(db: Executor, code?: string): Promise<GrantRow[]>;
  /** BR-265: in-app overrides of every role (or of `code`), removals included, by permission code. */
  listOverrides(db: Executor, code?: string): Promise<OverrideRow[]>;
  /**
   * BR-265: lock the role row (FOR UPDATE) for the rest of the caller's transaction, so two edits
   * of one role are serialized. Null when the role does not exist.
   */
  lockRole(db: Executor, code: string): Promise<{ id: string } | null>;
  /** BR-265: every role_permissions row of the role, `none` included. */
  listRoleGrantState(db: Executor, roleId: string): Promise<GrantStateRow[]>;
  /** BR-265: set one grant of a role (insert when the seed never wrote the row). */
  writeGrant(db: Executor, input: WriteGrantInput): Promise<void>;
  /** BR-265: bump rbac_override_version, in the same transaction as the grant writes. */
  bumpOverrideVersion(db: Executor): Promise<void>;
}

export const rolesRepo: RolesRepo = {
  async listRoles(db, code) {
    const result = await db.query<RoleRow>(
      `SELECT r.code, r.name, r.hierarchy_level::int AS level, r.scope_dimension AS "scopeDimension", r.summary
         FROM roles r
        WHERE ($1::text IS NULL OR r.code = $1)
        ORDER BY r.hierarchy_level, r.code`,
      [code ?? null],
    );
    return result.rows;
  },

  async listGrants(db, code) {
    const result = await db.query<GrantRow>(
      `SELECT r.code AS "roleCode", p.code, p.module, p.description, rp.scope, rp.predicate,
              rp.is_override AS "isOverride"
         FROM role_permissions rp
         JOIN roles r ON r.id = rp.role_id
         JOIN permissions p ON p.id = rp.permission_id
        WHERE rp.scope <> 'none'
          AND ($1::text IS NULL OR r.code = $1)
        ORDER BY r.code, p.code`,
      [code ?? null],
    );
    return result.rows;
  },

  async listOverrides(db, code) {
    const result = await db.query<OverrideRow>(
      `SELECT r.code AS "roleCode", p.code AS "permissionCode", rp.scope,
              rp.override_by AS "updatedBy", rp.override_at AS "updatedAt"
         FROM role_permissions rp
         JOIN roles r ON r.id = rp.role_id
         JOIN permissions p ON p.id = rp.permission_id
        WHERE rp.is_override
          AND ($1::text IS NULL OR r.code = $1)
        ORDER BY r.code, p.code`,
      [code ?? null],
    );
    return result.rows;
  },

  async lockRole(db, code) {
    const result = await db.query<{ id: string }>('SELECT id FROM roles WHERE code = $1 FOR UPDATE', [code]);
    return result.rows[0] ?? null;
  },

  async listRoleGrantState(db, roleId) {
    const result = await db.query<GrantStateRow>(
      `SELECT p.code AS "permissionCode", rp.scope, rp.is_override AS "isOverride"
         FROM role_permissions rp
         JOIN permissions p ON p.id = rp.permission_id
        WHERE rp.role_id = $1`,
      [roleId],
    );
    return result.rows;
  },

  async writeGrant(db, input) {
    const result = await db.query(
      `INSERT INTO role_permissions (role_id, permission_id, scope, predicate, is_override, override_by, override_at, updated_at)
       SELECT $1::uuid, p.id, $3, $4, $5::boolean,
              CASE WHEN $5::boolean THEN $6::uuid END,
              CASE WHEN $5::boolean THEN now() END,
              now()
         FROM permissions p
        WHERE p.code = $2
       ON CONFLICT (role_id, permission_id) DO UPDATE SET
         scope       = EXCLUDED.scope,
         predicate   = EXCLUDED.predicate,
         is_override = EXCLUDED.is_override,
         override_by = EXCLUDED.override_by,
         override_at = EXCLUDED.override_at,
         updated_at  = now()`,
      [input.roleId, input.permissionCode, input.scope, input.predicate, input.isOverride, input.actorId],
    );
    if (result.rowCount !== 1) {
      // The permission exists in rbac.json but not in the table: the seed has not run. Never
      // pretend the grant was saved.
      throw new Error(`permission ${input.permissionCode} is not in the permissions table; run db/seed/002_permissions.js`);
    }
  },

  async bumpOverrideVersion(db) {
    const result = await db.query('UPDATE rbac_override_version SET version = version + 1, updated_at = now()');
    if (result.rowCount !== 1) throw new Error('rbac_override_version has no row');
  },
};
