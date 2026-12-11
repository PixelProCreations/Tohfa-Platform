/**
 * BR-265: Super Admin edits role grants in-app (`PUT /roles/{code}/permissions`,
 * `DELETE /roles/{code}/permissions/overrides`). The edits are DB overrides of docs/rbac.json.
 *
 * Layers:
 *  1. service against a fake repo (locked roles, codes, ceiling, transaction + audit, idempotency,
 *     reset, cache refresh after commit)
 *  2. the router: only SUPER_ADMIN reaches the write routes (403 before any SQL)
 *  3. PostgreSQL (rolled back): real repo, audit row in the same transaction and rolled back with
 *     it, row lock serializing edits of one role, cache refresh effective on the next check
 */
import type { Server } from 'node:http';
import express from 'express';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { writeAuditLog, type AuditEntry } from '../../audit/auditLog.js';
import { requireAuth } from '../../auth/requireAuth.js';
import { signAccessToken } from '../../auth/jwt.js';
import type { Executor } from '../../db/pool.js';
import { errorHandler } from '../../http/errorHandler.js';
import { AppError } from '../../http/problem.js';
import { isSuperAdminOnlyByDesign } from '../../rbac/grantPolicy.js';
import {
  disableGrantOverrides,
  enableGrantOverrides,
  pgGrantOverrideSource,
  refreshGrantOverrides,
} from '../../rbac/grantOverrides.js';
import { loadRbac } from '../../rbac/loadRbac.js';
import { requirePermission } from '../../rbac/requirePermission.js';
import { insertUser } from '../../test/dbFixtures.js';
import { aScope, databaseReady, describeIfDatabase, IDS } from '../../test/factories.js';
import {
  rolesRepo,
  type GrantStateRow,
  type OverrideRow,
  type RolesRepo,
  type WriteGrantInput,
} from './roles.repo.js';
import { roleDefinition, updateRolePermissionsBody } from './roles.schema.js';
import { createRolesService } from './roles.service.js';

const rbac = loadRbac();
const saScope = aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN, permission: 'role.permission.edit' });

/** A permission MAIN_WH_ADMIN does not hold that may legally be granted to it at `all`. */
const GRANTABLE = rbac.document.permissions.find(
  (p) => p.grants.MAIN_WH_ADMIN === ScopeLevel.NONE && !isSuperAdminOnlyByDesign(rbac, p.code) && p.predicate === undefined,
)!.code;

// ---------------------------------------------------------------------------
// Fake repo: role_permissions as rbac.json seeded it, with override flags.
// ---------------------------------------------------------------------------
interface FakeState {
  grants: Map<string, { scope: string; isOverride: boolean; overrideBy: string | null }>;
  version: number;
  writes: WriteGrantInput[];
  txLog: string[];
}

function fakeRepo(): { repo: RolesRepo; state: FakeState } {
  const state: FakeState = { grants: new Map(), version: 0, writes: [], txLog: [] };
  for (const p of rbac.document.permissions) {
    for (const role of rbac.rolesByCode.keys()) {
      state.grants.set(`${role}|${p.code}`, { scope: rbac.grantFor(p.code, role), isOverride: false, overrideBy: null });
    }
  }
  const roleId = (code: string) => `role-${code}`;
  const repo: RolesRepo = {
    async listRoles(_db, code) {
      return rbac.document.roles
        .filter((r) => code === undefined || r.code === code)
        .map((r) => ({ code: r.code, name: r.name, level: r.level, scopeDimension: r.scopeDimension, summary: r.summary ?? null }));
    },
    async listGrants(_db, code) {
      const rows = [];
      for (const [key, g] of state.grants) {
        const [role, perm] = key.split('|') as [string, string];
        if ((code !== undefined && role !== code) || g.scope === 'none') continue;
        const p = rbac.permission(perm);
        rows.push({
          roleCode: role,
          code: perm,
          module: p.module,
          description: p.description ?? '',
          scope: g.scope as 'all',
          predicate: g.scope === 'conditional' ? (p.predicate ?? null) : null,
          isOverride: g.isOverride,
        });
      }
      return rows.sort((a, b) => a.code.localeCompare(b.code));
    },
    async listOverrides(_db, code) {
      const rows: OverrideRow[] = [];
      for (const [key, g] of state.grants) {
        const [role, perm] = key.split('|') as [string, string];
        if ((code !== undefined && role !== code) || !g.isOverride) continue;
        rows.push({ roleCode: role, permissionCode: perm, scope: g.scope as 'all', updatedBy: g.overrideBy, updatedAt: new Date('2026-12-10T00:00:00Z') });
      }
      return rows;
    },
    async lockRole(db, code) {
      state.txLog.push(`lock:${String((db as { tag?: string }).tag)}`);
      return rbac.rolesByCode.has(code as RoleCode) ? { id: roleId(code) } : null;
    },
    async listRoleGrantState(_db, id) {
      const rows: GrantStateRow[] = [];
      for (const [key, g] of state.grants) {
        const [role, perm] = key.split('|') as [string, string];
        if (roleId(role) === id) rows.push({ permissionCode: perm, scope: g.scope as 'all', isOverride: g.isOverride });
      }
      return rows;
    },
    async writeGrant(db, input) {
      state.txLog.push(`write:${String((db as { tag?: string }).tag)}`);
      state.writes.push(input);
      const role = input.roleId.replace(/^role-/, '');
      state.grants.set(`${role}|${input.permissionCode}`, {
        scope: input.scope,
        isOverride: input.isOverride,
        overrideBy: input.isOverride ? input.actorId : null,
      });
    },
    async bumpOverrideVersion(db) {
      state.txLog.push(`bump:${String((db as { tag?: string }).tag)}`);
      state.version += 1;
    },
  };
  return { repo, state };
}

function harness() {
  const { repo, state } = fakeRepo();
  const audits: AuditEntry[] = [];
  const tx = { tag: 'tx' } as unknown as Executor;
  const onGrantsChanged = vi.fn(async () => {
    state.txLog.push('refresh');
  });
  const service = createRolesService({
    repo,
    db: { tag: 'db' } as unknown as Executor,
    transaction: async (fn) => {
      state.txLog.push('begin');
      const result = await fn(tx);
      state.txLog.push('commit');
      return result;
    },
    audit: async (client, entry) => {
      state.txLog.push(`audit:${String((client as { tag?: string }).tag)}`);
      audits.push(entry);
      return 'audit-id';
    },
    onGrantsChanged,
  });
  return { service, state, audits, onGrantsChanged };
}

async function caught(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

describe('BR-265 request body', () => {
  it('BR-265b: scope must be a ScopeLevel; codes must be unique; the list may not be empty; no extra keys', () => {
    expect(updateRolePermissionsBody.safeParse({ grants: [{ permissionCode: 'a.b', scope: 'all' }] }).success).toBe(true);
    expect(updateRolePermissionsBody.safeParse({ grants: [{ permissionCode: 'a.b', scope: 'none' }] }).success).toBe(true);
    expect(updateRolePermissionsBody.safeParse({ grants: [{ permissionCode: 'a.b', scope: 'everything' }] }).success).toBe(false);
    expect(updateRolePermissionsBody.safeParse({ grants: [] }).success).toBe(false);
    expect(updateRolePermissionsBody.safeParse({ grants: [{ permissionCode: 'a.b', scope: 'all', extra: 1 }] }).success).toBe(false);
    expect(updateRolePermissionsBody.safeParse({ grants: [{ permissionCode: 'a.b', scope: 'all' }], role: 'X' }).success).toBe(false);
    expect(
      updateRolePermissionsBody.safeParse({
        grants: [
          { permissionCode: 'a.b', scope: 'all' },
          { permissionCode: 'a.b', scope: 'none' },
        ],
      }).success,
    ).toBe(false);
  });
});

describe('BR-265 roles service (fake repo)', () => {
  it('BR-265a: SUPER_ADMIN, FARMER and CUSTOMER are locked: 409 ROLE_LOCKED, nothing written, no audit', async () => {
    const { service, state, audits } = harness();
    for (const locked of ['SUPER_ADMIN', 'FARMER', 'CUSTOMER']) {
      const error = await caught(
        service.updatePermissions(saScope, locked, { grants: [{ permissionCode: 'role.permission.edit', scope: 'none' }] }),
      );
      expect(error.code).toBe('ROLE_LOCKED');
      expect(error.status).toBe(409);
      expect((await caught(service.resetPermissions(saScope, locked))).code).toBe('ROLE_LOCKED');
    }
    expect(state.writes).toEqual([]);
    expect(audits).toEqual([]);
    expect(state.grants.get('SUPER_ADMIN|role.permission.edit')?.scope).toBe('all');
  });

  it('BR-265b: an unknown role is 404; an unknown permission is 422 on body.grants.<i>.permissionCode', async () => {
    const { service, state } = harness();
    expect((await caught(service.updatePermissions(saScope, 'NOPE', { grants: [{ permissionCode: GRANTABLE, scope: 'all' }] }))).status).toBe(404);
    expect((await caught(service.resetPermissions(saScope, 'NOPE'))).status).toBe(404);
    const error = await caught(
      service.updatePermissions(saScope, 'MAIN_WH_ADMIN', {
        grants: [
          { permissionCode: GRANTABLE, scope: 'all' },
          { permissionCode: 'no.such.permission', scope: 'all' },
        ],
      }),
    );
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.status).toBe(422);
    expect(Object.keys(error.errors ?? {})).toEqual(['body.grants.1.permissionCode']);
    expect(state.writes).toEqual([]);
  });

  it('BR-265c..f: a grant over the privilege ceiling is 422 ROLE_GRANT_NOT_ALLOWED naming each entry; nothing is written', async () => {
    const { service, state, audits } = harness();
    const error = await caught(
      service.updatePermissions(saScope, 'TOHFA_ADMIN', {
        grants: [
          { permissionCode: GRANTABLE, scope: 'all' },
          { permissionCode: 'role.permission.edit', scope: 'all' },
          { permissionCode: 'pricing.fair_price.set', scope: 'view' },
          { permissionCode: 'warehouse.all.view', scope: 'conditional' },
        ],
      }),
    );
    expect(error.code).toBe('ROLE_GRANT_NOT_ALLOWED');
    expect(error.status).toBe(422);
    expect(Object.keys(error.errors ?? {}).sort()).toEqual(['body.grants.1.scope', 'body.grants.2.scope', 'body.grants.3.scope']);
    expect(error.meta?.['violations']).toEqual([
      { permissionCode: 'role.permission.edit', scope: 'all', reason: 'SUPER_ADMIN_ONLY' },
      { permissionCode: 'pricing.fair_price.set', scope: 'view', reason: 'SUPER_ADMIN_ONLY' },
      { permissionCode: 'warehouse.all.view', scope: 'conditional', reason: 'CONDITIONAL_NOT_DEFAULT' },
    ]);
    expect(state.writes).toEqual([]);
    expect(audits).toEqual([]);

    const fa = await caught(
      service.updatePermissions(saScope, 'FARMER_ADMIN', { grants: [{ permissionCode: 'listing.approve', scope: 'all' }] }),
    );
    expect(fa.meta?.['violations']).toEqual([{ permissionCode: 'listing.approve', scope: 'all', reason: 'PREDICATE_MUST_STAY' }]);
  });

  it('BR-265l: a change writes the grants, bumps the version and ONE audit row inside the transaction, then refreshes the cache after commit', async () => {
    const { service, state, audits, onGrantsChanged } = harness();
    const result = await service.updatePermissions(saScope, 'MAIN_WH_ADMIN', {
      grants: [
        { permissionCode: GRANTABLE, scope: 'all' },
        { permissionCode: 'role.definition.view', scope: 'none' },
        { permissionCode: 'auth.session.login', scope: 'all' }, // unchanged default: not a change
      ],
    });

    expect(state.txLog).toEqual(['begin', 'lock:tx', 'write:tx', 'write:tx', 'bump:tx', 'audit:tx', 'commit', 'refresh']);
    expect(onGrantsChanged).toHaveBeenCalledTimes(1);
    expect(state.writes).toEqual([
      { roleId: 'role-MAIN_WH_ADMIN', permissionCode: GRANTABLE, scope: 'all', predicate: null, isOverride: true, actorId: IDS.userSuperAdmin },
      { roleId: 'role-MAIN_WH_ADMIN', permissionCode: 'role.definition.view', scope: 'none', predicate: null, isOverride: true, actorId: IDS.userSuperAdmin },
    ]);
    expect(state.version).toBe(1);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: IDS.userSuperAdmin,
      actorRole: 'SUPER_ADMIN',
      actionCode: 'role.permission.edit',
      entityType: 'role',
      entityId: 'role-MAIN_WH_ADMIN',
      changedFields: [GRANTABLE, 'role.definition.view'].sort(),
      before: {
        roleCode: 'MAIN_WH_ADMIN',
        grants: expect.arrayContaining([
          { permissionCode: GRANTABLE, scope: 'none', isOverride: false },
          { permissionCode: 'role.definition.view', scope: 'view', isOverride: false },
        ]),
      },
      after: {
        roleCode: 'MAIN_WH_ADMIN',
        grants: expect.arrayContaining([
          { permissionCode: GRANTABLE, scope: 'all', isOverride: true },
          { permissionCode: 'role.definition.view', scope: 'none', isOverride: true },
        ]),
      },
    });

    // The response shows, per grant, whether it is an override and its default.
    expect(roleDefinition.parse(result)).toEqual(result);
    expect(result.editable).toBe(true);
    expect(result.permissions.find((p) => p.code === GRANTABLE)).toMatchObject({ scope: 'all', isOverride: true, defaultScope: 'none' });
    expect(result.permissions.find((p) => p.code === 'auth.session.login')).toMatchObject({ isOverride: false, defaultScope: 'all' });
    expect(result.permissions.map((p) => p.code)).not.toContain('role.definition.view');
    expect(result.overrides).toEqual(
      expect.arrayContaining([
        { permissionCode: GRANTABLE, scope: 'all', defaultScope: 'none', updatedBy: IDS.userSuperAdmin, updatedAt: '2026-12-10T00:00:00.000Z' },
        { permissionCode: 'role.definition.view', scope: 'none', defaultScope: 'view', updatedBy: IDS.userSuperAdmin, updatedAt: '2026-12-10T00:00:00.000Z' },
      ]),
    );
  });

  it('BR-265m: saving the same grants again is a no-op: no write, no version bump, no audit, no refresh', async () => {
    const { service, state, audits, onGrantsChanged } = harness();
    const body = { grants: [{ permissionCode: GRANTABLE, scope: 'all' as const }] };
    await service.updatePermissions(saScope, 'MAIN_WH_ADMIN', body);
    await service.updatePermissions(saScope, 'MAIN_WH_ADMIN', body);
    expect(state.writes).toHaveLength(1);
    expect(state.version).toBe(1);
    expect(audits).toHaveLength(1);
    expect(onGrantsChanged).toHaveBeenCalledTimes(1);

    const allDefaults = await service.updatePermissions(saScope, 'TOHFA_ADMIN', {
      grants: [{ permissionCode: 'auth.session.login', scope: 'all' }],
    });
    expect(allDefaults.overrides).toEqual([]);
    expect(audits).toHaveLength(1);
  });

  it('BR-265m: setting a grant back to its rbac.json default clears the override flag', async () => {
    const { service, state } = harness();
    await service.updatePermissions(saScope, 'MAIN_WH_ADMIN', { grants: [{ permissionCode: GRANTABLE, scope: 'all' }] });
    const back = await service.updatePermissions(saScope, 'MAIN_WH_ADMIN', { grants: [{ permissionCode: GRANTABLE, scope: 'none' }] });
    expect(state.grants.get(`MAIN_WH_ADMIN|${GRANTABLE}`)).toEqual({ scope: 'none', isOverride: false, overrideBy: null });
    expect(back.overrides).toEqual([]);
  });

  it('BR-265d: a conditional default kept as conditional keeps its predicate', async () => {
    const { service, state } = harness();
    await service.updatePermissions(saScope, 'FARMER_ADMIN', { grants: [{ permissionCode: 'listing.approve', scope: 'none' }] });
    await service.updatePermissions(saScope, 'FARMER_ADMIN', { grants: [{ permissionCode: 'listing.approve', scope: 'conditional' }] });
    expect(state.writes.at(-1)).toMatchObject({ scope: 'conditional', predicate: 'NOT_OWN_LISTING', isOverride: false });
  });

  it('BR-265n: reset restores every override of the role to its default, audited once; a second reset is a no-op', async () => {
    const { service, state, audits, onGrantsChanged } = harness();
    await service.updatePermissions(saScope, 'MAIN_WH_ADMIN', {
      grants: [
        { permissionCode: GRANTABLE, scope: 'all' },
        { permissionCode: 'role.definition.view', scope: 'none' },
      ],
    });
    state.txLog.length = 0;
    const reset = await service.resetPermissions(saScope, 'MAIN_WH_ADMIN');
    expect(reset.overrides).toEqual([]);
    expect(state.grants.get(`MAIN_WH_ADMIN|${GRANTABLE}`)).toEqual({ scope: 'none', isOverride: false, overrideBy: null });
    expect(state.grants.get('MAIN_WH_ADMIN|role.definition.view')).toEqual({ scope: 'view', isOverride: false, overrideBy: null });
    expect(state.txLog).toEqual(['begin', 'lock:tx', 'write:tx', 'write:tx', 'bump:tx', 'audit:tx', 'commit', 'refresh']);
    expect(audits.at(-1)).toMatchObject({ actionCode: 'role.permission.reset', entityType: 'role', changedFields: [GRANTABLE, 'role.definition.view'].sort() });
    expect(onGrantsChanged).toHaveBeenCalledTimes(2);

    await service.resetPermissions(saScope, 'MAIN_WH_ADMIN');
    expect(audits).toHaveLength(2);
    expect(onGrantsChanged).toHaveBeenCalledTimes(2);
  });

  it('BR-265l: a failed cache refresh after commit does not report the committed save as failed', async () => {
    const { repo } = fakeRepo();
    const service = createRolesService({
      repo,
      db: {} as Executor,
      transaction: async (fn) => fn({} as Executor),
      audit: async () => 'a',
      onGrantsChanged: async () => {
        throw new Error('db blip');
      },
    });
    const result = await service.updatePermissions(saScope, 'MAIN_WH_ADMIN', { grants: [{ permissionCode: GRANTABLE, scope: 'all' }] });
    expect(result.overrides).toHaveLength(1);
  });
});

describe('BR-265 roles router', () => {
  let server: Server;
  const token = (roles: Array<{ code: RoleCode; warehouseId?: string; zoneId?: string }>, extra: { farmerId?: string; customerId?: string } = {}): string =>
    `Bearer ${signAccessToken({ sub: IDS.userSuperAdmin, roles, farmerId: extra.farmerId ?? null, customerId: extra.customerId ?? null })}`;
  const body = { grants: [{ permissionCode: GRANTABLE, scope: 'all' }] };

  beforeAll(() => {
    server = createApp().listen(0);
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('BR-265o: both write routes are 401 without a token', async () => {
    expect((await request(server).put('/v1/roles/MAIN_WH_ADMIN/permissions').send(body)).status).toBe(401);
    expect((await request(server).delete('/v1/roles/MAIN_WH_ADMIN/permissions/overrides')).status).toBe(401);
  });

  it('BR-265o: only SUPER_ADMIN holds role.permission.edit: every other role is 403 before any SQL', async () => {
    for (const auth of [
      token([{ code: RoleCode.TOHFA_ADMIN }]),
      token([{ code: RoleCode.FARMER_ADMIN, zoneId: IDS.zoneNorth }]),
      token([{ code: RoleCode.MAIN_WH_ADMIN }]),
      token([{ code: RoleCode.SUB_WH_ADMIN, warehouseId: IDS.warehouseOoty }]),
      token([{ code: RoleCode.FARMER }], { farmerId: IDS.farmer }),
      token([{ code: RoleCode.CUSTOMER }], { customerId: IDS.customer }),
    ]) {
      const put = await request(server).put('/v1/roles/MAIN_WH_ADMIN/permissions').set('Authorization', auth).send(body);
      expect(put.status).toBe(403);
      expect(put.body.code).toBe('FORBIDDEN');
      expect((await request(server).delete('/v1/roles/MAIN_WH_ADMIN/permissions/overrides').set('Authorization', auth)).status).toBe(403);
    }
  });

  it('BR-265b: an invalid body is 422 before the service runs', async () => {
    const sa = token([{ code: RoleCode.SUPER_ADMIN }]);
    const res = await request(server)
      .put('/v1/roles/MAIN_WH_ADMIN/permissions')
      .set('Authorization', sa)
      .send({ grants: [{ permissionCode: GRANTABLE, scope: 'superuser' }] });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });
});

describeIfDatabase('BR-265 roles grants (PostgreSQL, rolled back)', () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    expect(await databaseReady('rbac_override_version'), 'the database is reachable and migrated (0229)').toBe(true);
    ({ pool } = await import('../../db/pool.js'));
  });
  afterEach(() => {
    disableGrantOverrides();
  });

  async function inRollback<T>(fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      return await fn(client);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }

  /** The service's transaction, nested in the test's as a savepoint so it can roll back alone. */
  const savepoint =
    (client: pg.PoolClient) =>
    async <T>(fn: (tx: Executor) => Promise<T>): Promise<T> => {
      await client.query('SAVEPOINT br265');
      try {
        const result = await fn(client);
        await client.query('RELEASE SAVEPOINT br265');
        return result;
      } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT br265');
        throw error;
      }
    };

  async function grantOf(tx: Executor, role: string, perm: string) {
    const r = await tx.query<{ scope: string; is_override: boolean; override_by: string | null }>(
      `SELECT rp.scope, rp.is_override, rp.override_by FROM role_permissions rp
         JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
        WHERE r.code = $1 AND p.code = $2`,
      [role, perm],
    );
    return r.rows[0];
  }
  const auditCount = async (tx: Executor, actor: string) =>
    Number((await tx.query<{ n: string }>(`SELECT count(*) AS n FROM audit_log WHERE actor_id = $1 AND action_code LIKE 'role.permission.%'`, [actor])).rows[0]!.n);
  const version = async (tx: Executor) => (await tx.query<{ v: string }>('SELECT version::text AS v FROM rbac_override_version')).rows[0]!.v;

  it('BR-265l (PostgreSQL): the override is stored with who/when, the version bumps, the audit row is in the same transaction', async () => {
    await inRollback(async (tx) => {
      const actor = await insertUser(tx, 'ADMIN', 'BR-265 Super Admin');
      const service = createRolesService({ repo: rolesRepo, db: tx, transaction: savepoint(tx), onGrantsChanged: async () => {} });
      const v0 = await version(tx);
      const result = await service.updatePermissions(aScope({ ...saScope, userId: actor }), 'MAIN_WH_ADMIN', {
        grants: [{ permissionCode: GRANTABLE, scope: 'all' }],
      });
      expect(roleDefinition.parse(result)).toEqual(result);
      expect(await grantOf(tx, 'MAIN_WH_ADMIN', GRANTABLE)).toEqual({ scope: 'all', is_override: true, override_by: actor });
      expect(BigInt(await version(tx))).toBe(BigInt(v0) + 1n);
      expect(await auditCount(tx, actor)).toBe(1);
      expect(result.overrides).toEqual([
        expect.objectContaining({ permissionCode: GRANTABLE, scope: 'all', defaultScope: 'none', updatedBy: actor }),
      ]);

      // Idempotent replay: no audit row, no version bump.
      await service.updatePermissions(aScope({ ...saScope, userId: actor }), 'MAIN_WH_ADMIN', { grants: [{ permissionCode: GRANTABLE, scope: 'all' }] });
      expect(await auditCount(tx, actor)).toBe(1);
      expect(BigInt(await version(tx))).toBe(BigInt(v0) + 1n);

      // Reset to default: audited, flag cleared.
      const reset = await service.resetPermissions(aScope({ ...saScope, userId: actor }), 'MAIN_WH_ADMIN');
      expect(reset.overrides).toEqual([]);
      expect(await grantOf(tx, 'MAIN_WH_ADMIN', GRANTABLE)).toEqual({ scope: 'none', is_override: false, override_by: null });
      expect(await auditCount(tx, actor)).toBe(2);
    });
  });

  it('BR-265l (PostgreSQL): when the transaction fails after the audit insert, the grants AND the audit row roll back together', async () => {
    await inRollback(async (tx) => {
      const actor = await insertUser(tx, 'ADMIN', 'BR-265 Super Admin');
      const service = createRolesService({
        repo: rolesRepo,
        db: tx,
        transaction: savepoint(tx),
        audit: async (client, entry) => {
          await writeAuditLog(client, entry);
          throw new Error('boom after audit');
        },
        onGrantsChanged: async () => {},
      });
      await expect(
        service.updatePermissions(aScope({ ...saScope, userId: actor }), 'MAIN_WH_ADMIN', { grants: [{ permissionCode: GRANTABLE, scope: 'all' }] }),
      ).rejects.toThrow('boom after audit');
      expect(await grantOf(tx, 'MAIN_WH_ADMIN', GRANTABLE)).toEqual({ scope: 'none', is_override: false, override_by: null });
      expect(await auditCount(tx, actor)).toBe(0);
    });
  });

  it('BR-265p (PostgreSQL): edits of one role are serialized by a row lock on the role', async () => {
    const a = await pool.connect();
    const b = await pool.connect();
    try {
      await a.query('BEGIN');
      await b.query('BEGIN');
      expect(await rolesRepo.lockRole(a, 'MAIN_WH_ADMIN')).not.toBeNull();
      await b.query(`SET LOCAL lock_timeout = '200ms'`);
      await expect(rolesRepo.lockRole(b, 'MAIN_WH_ADMIN')).rejects.toMatchObject({ code: '55P03' });
      await b.query('ROLLBACK');
      await b.query('BEGIN');
      // Another role is not blocked.
      expect(await rolesRepo.lockRole(b, 'TOHFA_ADMIN')).not.toBeNull();
    } finally {
      await a.query('ROLLBACK').catch(() => {});
      await b.query('ROLLBACK').catch(() => {});
      a.release();
      b.release();
    }
  });

  it('BR-265k (PostgreSQL): after a save, the very next authorization check of the affected role uses the new grants', async () => {
    await inRollback(async (tx) => {
      const actor = await insertUser(tx, 'ADMIN', 'BR-265 Super Admin');
      await enableGrantOverrides(pgGrantOverrideSource(tx), { ttlMs: 60_000 });
      const service = createRolesService({ repo: rolesRepo, db: tx, transaction: savepoint(tx), onGrantsChanged: refreshGrantOverrides });

      const app = express();
      app.get('/target', requireAuth, requirePermission(GRANTABLE), (_req, res) => res.json({ ok: true }));
      app.get('/roles-view', requireAuth, requirePermission('role.definition.view'), (_req, res) => res.json({ ok: true }));
      app.use(errorHandler);
      const mainWh = `Bearer ${signAccessToken({ sub: IDS.userTohfaAdmin, roles: [{ code: RoleCode.MAIN_WH_ADMIN }], farmerId: null, customerId: null })}`;

      expect((await request(app).get('/target').set('Authorization', mainWh)).status).toBe(403);
      expect((await request(app).get('/roles-view').set('Authorization', mainWh)).status).toBe(200);

      await service.updatePermissions(aScope({ ...saScope, userId: actor }), 'MAIN_WH_ADMIN', {
        grants: [
          { permissionCode: GRANTABLE, scope: 'all' },
          { permissionCode: 'role.definition.view', scope: 'none' },
        ],
      });
      expect((await request(app).get('/target').set('Authorization', mainWh)).status).toBe(200);
      expect((await request(app).get('/roles-view').set('Authorization', mainWh)).status).toBe(403);

      await service.resetPermissions(aScope({ ...saScope, userId: actor }), 'MAIN_WH_ADMIN');
      expect((await request(app).get('/target').set('Authorization', mainWh)).status).toBe(403);
      expect((await request(app).get('/roles-view').set('Authorization', mainWh)).status).toBe(200);
    });
  });

  it('BR-265a (PostgreSQL): a locked role is refused before any lock or write', async () => {
    await inRollback(async (tx) => {
      const service = createRolesService({ repo: rolesRepo, db: tx, transaction: savepoint(tx), onGrantsChanged: async () => {} });
      const error = await caught(
        service.updatePermissions(saScope, 'SUPER_ADMIN', { grants: [{ permissionCode: 'role.permission.edit', scope: 'none' }] }),
      );
      expect(error.code).toBe('ROLE_LOCKED');
      expect(await grantOf(tx, 'SUPER_ADMIN', 'role.permission.edit')).toMatchObject({ scope: 'all', is_override: false });
    });
  });
});
