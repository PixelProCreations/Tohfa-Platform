/**
 * BR-300: role grants edited in-app (DB overrides) overlay docs/rbac.json at runtime.
 *
 * Layers covered here (no database):
 *  1. the grant-editing policy (locked roles, privilege ceiling), table-driven over docs/rbac.json
 *  2. the in-process overlay: effective grant = rbac.json default overlaid by valid overrides,
 *     refreshed by version check, failing closed when the overrides cannot be verified
 *  3. the real requirePermission middleware behind a real token: the very next request after a
 *     refresh uses the new grants (grant added -> 403 becomes 200; grant removed -> 200 becomes 403)
 */
import type { Server } from 'node:http';
import express from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { requireAuth } from '../auth/requireAuth.js';
import { signAccessToken } from '../auth/jwt.js';
import { errorHandler } from '../http/errorHandler.js';
import { IDS, anActor } from '../test/factories.js';
import { loadRbac } from './loadRbac.js';
import {
  checkGrantOverride,
  editableRoles,
  isRoleEditable,
  isSuperAdminOnlyByDesign,
} from './grantPolicy.js';
import {
  disableGrantOverrides,
  effectiveGrant,
  enableGrantOverrides,
  ensureGrantOverridesFresh,
  grantOverridesStatus,
  refreshGrantOverrides,
  type GrantOverrideRow,
  type GrantOverrideSource,
} from './grantOverrides.js';
import { requirePermission, resolveScope } from './requirePermission.js';

const rbac = loadRbac();
const ADMIN_EDITABLE = [RoleCode.TOHFA_ADMIN, RoleCode.FARMER_ADMIN, RoleCode.MAIN_WH_ADMIN, RoleCode.SUB_WH_ADMIN];

/** A permission MAIN_WH_ADMIN does not hold and that is not Super-Admin-only by design. */
function grantableToMainWh(): string {
  const found = rbac.document.permissions.find(
    (p) => p.grants.MAIN_WH_ADMIN === ScopeLevel.NONE && !isSuperAdminOnlyByDesign(rbac, p.code) && p.predicate === undefined,
  );
  if (found === undefined) throw new Error('fixture: no grantable permission for MAIN_WH_ADMIN');
  return found.code;
}

/** In-memory override store with a monotonically increasing version, like the DB one. */
function memorySource(initial: GrantOverrideRow[] = []) {
  let rows = [...initial];
  let version = 1;
  const calls = { version: 0, load: 0 };
  let failing = false;
  const source: GrantOverrideSource = {
    async currentVersion() {
      calls.version += 1;
      if (failing) throw new Error('db down');
      return String(version);
    },
    async load() {
      calls.load += 1;
      if (failing) throw new Error('db down');
      return { version: String(version), rows: [...rows] };
    },
  };
  return {
    source,
    calls,
    set(next: GrantOverrideRow[]) {
      rows = [...next];
      version += 1;
    },
    fail(on: boolean) {
      failing = on;
    },
  };
}

afterEach(() => {
  disableGrantOverrides();
});

describe('BR-300 grant-editing policy (docs/rbac.json-derived)', () => {
  it('BR-300a: SUPER_ADMIN, FARMER and CUSTOMER are locked; the four staff admin roles are editable', () => {
    expect([...editableRoles(rbac)].sort()).toEqual([...ADMIN_EDITABLE].sort());
    for (const locked of [RoleCode.SUPER_ADMIN, RoleCode.FARMER, RoleCode.CUSTOMER]) {
      expect(isRoleEditable(rbac, locked), locked).toBe(false);
      expect(checkGrantOverride(rbac, locked, 'auth.session.login', ScopeLevel.NONE)).toBe('ROLE_LOCKED');
    }
    expect(isRoleEditable(rbac, 'NOT_A_ROLE')).toBe(false);
  });

  it('BR-300a: role.permission.edit can never be removed from SUPER_ADMIN (the role is locked)', () => {
    expect(checkGrantOverride(rbac, RoleCode.SUPER_ADMIN, 'role.permission.edit', ScopeLevel.NONE)).toBe('ROLE_LOCKED');
  });

  it('BR-300b: an unknown permission code is refused', () => {
    expect(checkGrantOverride(rbac, RoleCode.TOHFA_ADMIN, 'no.such.permission', ScopeLevel.ALL)).toBe('UNKNOWN_PERMISSION');
  });

  it('BR-300c (ceiling): a Super-Admin-only-by-design permission can never be granted to an editable role, at any scope', () => {
    const saOnly = rbac.document.permissions.filter((p) => isSuperAdminOnlyByDesign(rbac, p.code)).map((p) => p.code);
    // Every role but SUPER_ADMIN holds `none` by default; role.permission.edit and the fair price ceiling are among them.
    expect(saOnly).toContain('role.permission.edit');
    expect(saOnly).toContain('pricing.fair_price.set');
    expect(saOnly).toContain('payout.approve_above_10k');
    expect(saOnly).not.toContain('auth.session.login');
    for (const code of saOnly) {
      for (const role of ADMIN_EDITABLE) {
        for (const level of [ScopeLevel.ALL, ScopeLevel.OWN, ScopeLevel.VIEW]) {
          expect(checkGrantOverride(rbac, role, code, level), `${role} ${code} ${level}`).toBe('SUPER_ADMIN_ONLY');
        }
        // Removing (or keeping) `none` is always allowed.
        expect(checkGrantOverride(rbac, role, code, ScopeLevel.NONE)).toBeNull();
      }
    }
  });

  it('BR-300d: CONDITIONAL cannot be newly introduced; a conditional default keeps its predicate (only conditional or none)', () => {
    // listing.approve: FARMER_ADMIN conditional (NOT_OWN_LISTING), MAIN_WH_ADMIN none.
    expect(checkGrantOverride(rbac, RoleCode.MAIN_WH_ADMIN, 'listing.approve', ScopeLevel.CONDITIONAL)).toBe('CONDITIONAL_NOT_DEFAULT');
    expect(checkGrantOverride(rbac, RoleCode.TOHFA_ADMIN, 'warehouse.all.view', ScopeLevel.CONDITIONAL)).toBe('CONDITIONAL_NOT_DEFAULT');
    expect(checkGrantOverride(rbac, RoleCode.FARMER_ADMIN, 'listing.approve', ScopeLevel.ALL)).toBe('PREDICATE_MUST_STAY');
    expect(checkGrantOverride(rbac, RoleCode.FARMER_ADMIN, 'listing.approve', ScopeLevel.VIEW)).toBe('PREDICATE_MUST_STAY');
    expect(checkGrantOverride(rbac, RoleCode.FARMER_ADMIN, 'listing.approve', ScopeLevel.CONDITIONAL)).toBeNull();
    expect(checkGrantOverride(rbac, RoleCode.FARMER_ADMIN, 'listing.approve', ScopeLevel.NONE)).toBeNull();
  });

  it('BR-300e (ceiling): a scope no role holds for that permission in rbac.json is refused (handlers were not written for it)', () => {
    const p = rbac.document.permissions.find(
      (perm) =>
        !isSuperAdminOnlyByDesign(rbac, perm.code) &&
        perm.predicate === undefined &&
        !Object.values(perm.grants).includes(ScopeLevel.OWN) &&
        perm.grants.TOHFA_ADMIN === ScopeLevel.NONE,
    );
    expect(p, 'fixture permission').toBeDefined();
    expect(checkGrantOverride(rbac, RoleCode.TOHFA_ADMIN, p!.code, ScopeLevel.OWN)).toBe('SCOPE_NOT_IN_USE');
  });

  it('BR-300f (ceiling): a warehouse/zone-confined role cannot be raised to `all` where its default is not `all`', () => {
    const forSub = rbac.document.permissions.find(
      (p) => !isSuperAdminOnlyByDesign(rbac, p.code) && p.predicate === undefined && p.grants.SUB_WH_ADMIN === ScopeLevel.NONE,
    )!;
    expect(checkGrantOverride(rbac, RoleCode.SUB_WH_ADMIN, forSub.code, ScopeLevel.ALL)).toBe('DIMENSION_ESCAPE');
    const forFa = rbac.document.permissions.find(
      (p) => !isSuperAdminOnlyByDesign(rbac, p.code) && p.predicate === undefined && p.grants.FARMER_ADMIN === ScopeLevel.NONE,
    )!;
    expect(checkGrantOverride(rbac, RoleCode.FARMER_ADMIN, forFa.code, ScopeLevel.ALL)).toBe('DIMENSION_ESCAPE');
    // A role without a scope dimension may be raised to `all`.
    expect(checkGrantOverride(rbac, RoleCode.MAIN_WH_ADMIN, grantableToMainWh(), ScopeLevel.ALL)).toBeNull();
  });

  it('BR-84q / BR-265: the Sub Warehouse Admin staff grants stay confined in-app: never `all`, the past-day correction can only be added at `own`, and Sub cannot gain staff writes at `all`', () => {
    // The 2026-12-11 owner instruction gives Sub `own` on the three staff codes; an override may
    // remove them (none) but never widen them past its one warehouse (BR-30).
    for (const code of ['admin.staff.list_view', 'admin.staff.attendance.view', 'admin.staff.attendance.mark']) {
      expect(rbac.grantFor(code, RoleCode.SUB_WH_ADMIN), code).toBe(ScopeLevel.OWN);
      expect(checkGrantOverride(rbac, RoleCode.SUB_WH_ADMIN, code, ScopeLevel.ALL), code).toBe('DIMENSION_ESCAPE');
      expect(checkGrantOverride(rbac, RoleCode.SUB_WH_ADMIN, code, ScopeLevel.NONE), code).toBeNull();
    }
    // Today-only for Sub is the ABSENCE of admin.staff.attendance.correct. A Super Admin may lift it
    // in-app for Sub only at `own` (its warehouse), never at `all`.
    expect(rbac.grantFor('admin.staff.attendance.correct', RoleCode.SUB_WH_ADMIN)).toBe(ScopeLevel.NONE);
    expect(isSuperAdminOnlyByDesign(rbac, 'admin.staff.attendance.correct')).toBe(false);
    expect(checkGrantOverride(rbac, RoleCode.SUB_WH_ADMIN, 'admin.staff.attendance.correct', ScopeLevel.ALL)).toBe('DIMENSION_ESCAPE');
    expect(checkGrantOverride(rbac, RoleCode.SUB_WH_ADMIN, 'admin.staff.attendance.correct', ScopeLevel.OWN)).toBeNull();
    expect(checkGrantOverride(rbac, RoleCode.SUB_WH_ADMIN, 'admin.staff.manage', ScopeLevel.ALL)).toBe('DIMENSION_ESCAPE');
  });

  it('BR-84q / BR-265: the Sub Warehouse Admin staff grants stay confined in-app: never `all`, the past-day correction can only be added at `own`, and Sub cannot gain staff writes at `all`', () => {
    // The 2026-12-11 owner instruction gives Sub `own` on the three staff codes; an override may
    // remove them (none) but never widen them past its one warehouse (BR-30).
    for (const code of ['admin.staff.list_view', 'admin.staff.attendance.view', 'admin.staff.attendance.mark']) {
      expect(rbac.grantFor(code, RoleCode.SUB_WH_ADMIN), code).toBe(ScopeLevel.OWN);
      expect(checkGrantOverride(rbac, RoleCode.SUB_WH_ADMIN, code, ScopeLevel.ALL), code).toBe('DIMENSION_ESCAPE');
      expect(checkGrantOverride(rbac, RoleCode.SUB_WH_ADMIN, code, ScopeLevel.NONE), code).toBeNull();
    }
    // Today-only for Sub is the ABSENCE of admin.staff.attendance.correct. A Super Admin may lift it
    // in-app for Sub only at `own` (its warehouse), never at `all`.
    expect(rbac.grantFor('admin.staff.attendance.correct', RoleCode.SUB_WH_ADMIN)).toBe(ScopeLevel.NONE);
    expect(isSuperAdminOnlyByDesign(rbac, 'admin.staff.attendance.correct')).toBe(false);
    expect(checkGrantOverride(rbac, RoleCode.SUB_WH_ADMIN, 'admin.staff.attendance.correct', ScopeLevel.ALL)).toBe('DIMENSION_ESCAPE');
    expect(checkGrantOverride(rbac, RoleCode.SUB_WH_ADMIN, 'admin.staff.attendance.correct', ScopeLevel.OWN)).toBeNull();
    expect(checkGrantOverride(rbac, RoleCode.SUB_WH_ADMIN, 'admin.staff.manage', ScopeLevel.ALL)).toBe('DIMENSION_ESCAPE');
  });

  it('BR-300g: the default itself is always a legal value (a reset of that entry)', () => {
    for (const p of rbac.document.permissions) {
      for (const role of ADMIN_EDITABLE) {
        expect(checkGrantOverride(rbac, role, p.code, rbac.grantFor(p.code, role)), `${role} ${p.code}`).toBeNull();
      }
    }
  });
});

describe('BR-300 runtime overlay', () => {
  it('BR-300h: with overrides disabled (unit tests, scripts) the effective grant is exactly rbac.json', () => {
    for (const p of rbac.document.permissions.slice(0, 50)) {
      for (const role of rbac.rolesByCode.keys()) expect(effectiveGrant(p.code, role)).toBe(rbac.grantFor(p.code, role));
    }
  });

  it('BR-300h: a valid override replaces the default; an invalid one (locked role, ceiling) is ignored', async () => {
    const target = grantableToMainWh();
    const mem = memorySource([
      { roleCode: 'MAIN_WH_ADMIN', permissionCode: target, scope: 'all' },
      { roleCode: 'MAIN_WH_ADMIN', permissionCode: 'role.definition.view', scope: 'none' },
      // Ignored: locked role, SA-only permission, unknown permission, unknown role.
      { roleCode: 'SUPER_ADMIN', permissionCode: 'role.permission.edit', scope: 'none' },
      { roleCode: 'TOHFA_ADMIN', permissionCode: 'role.permission.edit', scope: 'all' },
      { roleCode: 'TOHFA_ADMIN', permissionCode: 'no.such.permission', scope: 'all' },
      { roleCode: 'NOBODY', permissionCode: target, scope: 'all' },
    ]);
    await enableGrantOverrides(mem.source, { ttlMs: 60_000 });
    expect(effectiveGrant(target, RoleCode.MAIN_WH_ADMIN)).toBe(ScopeLevel.ALL);
    expect(effectiveGrant('role.definition.view', RoleCode.MAIN_WH_ADMIN)).toBe(ScopeLevel.NONE);
    expect(effectiveGrant('role.permission.edit', RoleCode.SUPER_ADMIN)).toBe(ScopeLevel.ALL);
    expect(effectiveGrant('role.permission.edit', RoleCode.TOHFA_ADMIN)).toBe(ScopeLevel.NONE);
    expect(grantOverridesStatus()).toMatchObject({ mode: 'dynamic', version: '1', applied: 2, ignored: 4 });

    const actor = anActor({ userId: IDS.userSuperAdmin, roles: [{ code: RoleCode.MAIN_WH_ADMIN }] });
    expect(resolveScope(actor, target)?.level).toBe(ScopeLevel.ALL);
    expect(resolveScope(actor, 'role.definition.view')).toBeNull();
  });

  it('BR-300i: the version is re-checked after the TTL, and the overrides reloaded only when it changed', async () => {
    let now = 1_000;
    const mem = memorySource();
    await enableGrantOverrides(mem.source, { ttlMs: 5_000, now: () => now });
    expect(mem.calls).toEqual({ version: 0, load: 1 });

    now += 4_999;
    await ensureGrantOverridesFresh();
    expect(mem.calls.version).toBe(0); // within TTL: no query at all

    now += 2;
    await ensureGrantOverridesFresh();
    expect(mem.calls).toEqual({ version: 1, load: 1 }); // version unchanged: no reload

    const target = grantableToMainWh();
    mem.set([{ roleCode: 'MAIN_WH_ADMIN', permissionCode: target, scope: 'all' }]); // another instance saved
    now += 5_001;
    await ensureGrantOverridesFresh();
    expect(mem.calls).toEqual({ version: 2, load: 2 });
    expect(effectiveGrant(target, RoleCode.MAIN_WH_ADMIN)).toBe(ScopeLevel.ALL);
  });

  it('BR-300i: refreshGrantOverrides (called after a save) reloads at once, ignoring the TTL', async () => {
    const mem = memorySource();
    await enableGrantOverrides(mem.source, { ttlMs: 60_000 });
    const target = grantableToMainWh();
    mem.set([{ roleCode: 'MAIN_WH_ADMIN', permissionCode: target, scope: 'all' }]);
    await refreshGrantOverrides();
    expect(effectiveGrant(target, RoleCode.MAIN_WH_ADMIN)).toBe(ScopeLevel.ALL);
  });

  it('BR-300j: fails closed: overrides that cannot be verified refuse the request (503), never fall back to rbac.json', async () => {
    let now = 0;
    const mem = memorySource();
    await enableGrantOverrides(mem.source, { ttlMs: 1_000, now: () => now });
    mem.fail(true);
    now += 1_001;
    await expect(ensureGrantOverridesFresh()).rejects.toMatchObject({ code: 'AUTHORIZATION_UNAVAILABLE', status: 503 });
    // Still refused on the next call (no "verified" stamp was written by the failure).
    await expect(ensureGrantOverridesFresh()).rejects.toMatchObject({ code: 'AUTHORIZATION_UNAVAILABLE' });
    mem.fail(false);
    await expect(ensureGrantOverridesFresh()).resolves.toBeUndefined();
  });

  it('BR-300j: enabling fails (the server must not start) when the overrides cannot be loaded', async () => {
    const mem = memorySource();
    mem.fail(true);
    await expect(enableGrantOverrides(mem.source)).rejects.toThrow();
    expect(grantOverridesStatus().mode).toBe('static');
  });
});

describe('BR-300k: the very next request after a refresh uses the new grants (real middleware, real token)', () => {
  let server: Server;
  const target = grantableToMainWh();
  const mainWh = `Bearer ${signAccessToken({ sub: IDS.userTohfaAdmin, roles: [{ code: RoleCode.MAIN_WH_ADMIN }], farmerId: null, customerId: null })}`;

  beforeAll(() => {
    const app = express();
    app.get('/target', requireAuth, requirePermission(target), (req, res) => {
      res.json({ level: req.scope?.level });
    });
    app.get('/roles-view', requireAuth, requirePermission('role.definition.view'), (req, res) => {
      res.json({ level: req.scope?.level });
    });
    app.use(errorHandler);
    server = app.listen(0);
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('grant added -> a previously 403 route now passes; grant removed -> now 403', async () => {
    const mem = memorySource();
    await enableGrantOverrides(mem.source, { ttlMs: 60_000 });

    expect((await request(server).get('/target').set('Authorization', mainWh)).status).toBe(403);
    expect((await request(server).get('/roles-view').set('Authorization', mainWh)).status).toBe(200);

    mem.set([
      { roleCode: 'MAIN_WH_ADMIN', permissionCode: target, scope: 'all' },
      { roleCode: 'MAIN_WH_ADMIN', permissionCode: 'role.definition.view', scope: 'none' },
    ]);
    await refreshGrantOverrides();

    const added = await request(server).get('/target').set('Authorization', mainWh);
    expect(added.status).toBe(200);
    expect(added.body).toEqual({ level: 'all' });
    expect((await request(server).get('/roles-view').set('Authorization', mainWh)).status).toBe(403);

    mem.set([]); // reset to defaults
    await refreshGrantOverrides();
    expect((await request(server).get('/target').set('Authorization', mainWh)).status).toBe(403);
    expect((await request(server).get('/roles-view').set('Authorization', mainWh)).status).toBe(200);
  });

  it('the middleware answers 503 AUTHORIZATION_UNAVAILABLE when the overrides cannot be verified', async () => {
    let now = 0;
    const mem = memorySource();
    await enableGrantOverrides(mem.source, { ttlMs: 10, now: () => now });
    mem.fail(true);
    now += 11;
    const res = await request(server).get('/roles-view').set('Authorization', mainWh);
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('AUTHORIZATION_UNAVAILABLE');
  });
});
