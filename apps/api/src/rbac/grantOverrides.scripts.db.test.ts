/**
 * BR-265: the rbac.json projector (db/seed/002_permissions.js) and the independent drift check
 * (`pnpm rbac:check`, scripts/check-rbac-drift.ts) against marked overrides.
 *
 * Both scripts open their own connection and commit, so they cannot run inside a rolled-back test
 * transaction. Instead each test copies `roles`, `permissions` and `role_permissions` into a
 * throw-away schema of the (local, test) database, points the scripts at it with
 * `search_path`, and drops the schema afterwards. The public tables are never written.
 */
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type pg from 'pg';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { ScopeLevel } from '@tohfa/shared-types';
import { REPO_ROOT } from '../paths.js';
import { databaseReady, describeIfDatabase } from '../test/factories.js';
import { isSuperAdminOnlyByDesign } from './grantPolicy.js';
import { loadRbac } from './loadRbac.js';

const rbac = loadRbac();
const GRANTABLE = rbac.document.permissions.find(
  (p) => p.grants.MAIN_WH_ADMIN === ScopeLevel.NONE && !isSuperAdminOnlyByDesign(rbac, p.code) && p.predicate === undefined,
)!.code;
const TA_HELD = rbac.document.permissions.find((p) => p.grants.TOHFA_ADMIN === ScopeLevel.ALL && p.predicate === undefined)!.code;

describeIfDatabase('BR-265 seed and rbac:check honour marked overrides (isolated schema)', () => {
  let pool: pg.Pool;
  let schema: string | null = null;

  beforeAll(async () => {
    expect(await databaseReady('rbac_override_version'), 'the database is reachable and migrated (0229)').toBe(true);
    ({ pool } = await import('../db/pool.js'));
  });

  afterEach(async () => {
    if (schema !== null) await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    schema = null;
  });

  async function isolatedCopy(): Promise<string> {
    schema = `br265_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    await pool.query(`CREATE SCHEMA ${schema}`);
    for (const table of ['roles', 'permissions', 'role_permissions']) {
      await pool.query(`CREATE TABLE ${schema}.${table} (LIKE public.${table} INCLUDING ALL)`);
      await pool.query(`INSERT INTO ${schema}.${table} SELECT * FROM public.${table}`);
    }
    return schema;
  }

  function urlFor(target: string): string {
    const url = new URL(process.env['DATABASE_URL']!);
    url.searchParams.set('options', `-c search_path=${target},public`);
    return url.toString();
  }

  function run(target: string, args: string[]): { status: number | null; out: string } {
    const result = spawnSync(process.execPath, args, {
      cwd: REPO_ROOT,
      env: { ...process.env, DATABASE_URL: urlFor(target), NODE_ENV: 'test' },
      encoding: 'utf8',
      timeout: 60_000,
    });
    return { status: result.status, out: `${result.stdout}\n${result.stderr}` };
  }
  const seed = (target: string, ...flags: string[]) => run(target, [join(REPO_ROOT, 'db/seed/002_permissions.js'), ...flags]);
  const driftCheck = (target: string) => run(target, ['--import', 'tsx', join(REPO_ROOT, 'scripts/check-rbac-drift.ts')]);

  async function setGrant(target: string, role: string, perm: string, scope: string, isOverride: boolean): Promise<void> {
    await pool.query(
      `UPDATE ${target}.role_permissions rp
          SET scope = $3, predicate = NULL, is_override = $4,
              override_at = CASE WHEN $4 THEN now() END
        WHERE rp.role_id = (SELECT id FROM ${target}.roles WHERE code = $1)
          AND rp.permission_id = (SELECT id FROM ${target}.permissions WHERE code = $2)`,
      [role, perm, scope, isOverride],
    );
  }
  async function grantOf(target: string, role: string, perm: string) {
    const r = await pool.query<{ scope: string; is_override: boolean }>(
      `SELECT rp.scope, rp.is_override FROM ${target}.role_permissions rp
         JOIN ${target}.roles r ON r.id = rp.role_id JOIN ${target}.permissions p ON p.id = rp.permission_id
        WHERE r.code = $1 AND p.code = $2`,
      [role, perm],
    );
    return r.rows[0];
  }

  it('BR-265q: re-running the seed does not clobber a marked override, but still repairs unmarked drift', async () => {
    const target = await isolatedCopy();
    await setGrant(target, 'MAIN_WH_ADMIN', GRANTABLE, 'all', true);
    await setGrant(target, 'TOHFA_ADMIN', TA_HELD, 'view', false); // accidental drift

    const check = seed(target, '--check');
    expect(check.status, check.out).toBe(1);
    expect(check.out).toContain(TA_HELD);
    expect(check.out).toMatch(/override/i);

    const applied = seed(target);
    expect(applied.status, applied.out).toBe(0);
    expect(await grantOf(target, 'MAIN_WH_ADMIN', GRANTABLE)).toEqual({ scope: 'all', is_override: true });
    expect(await grantOf(target, 'TOHFA_ADMIN', TA_HELD)).toEqual({ scope: 'all', is_override: false });

    const after = seed(target, '--check');
    expect(after.status, after.out).toBe(0);
  });

  it('BR-265r: rbac:check reports a marked override as intended (exit 0) and fails an unmarked mismatch (exit 1)', async () => {
    const target = await isolatedCopy();
    await setGrant(target, 'MAIN_WH_ADMIN', GRANTABLE, 'all', true);
    const ok = driftCheck(target);
    expect(ok.status, ok.out).toBe(0);
    expect(ok.out).toContain('OVERRIDE');
    expect(ok.out).toContain(GRANTABLE);

    await setGrant(target, 'TOHFA_ADMIN', TA_HELD, 'view', false);
    const drift = driftCheck(target);
    expect(drift.status, drift.out).toBe(1);
    expect(drift.out).toContain(TA_HELD);
  });

  it('BR-265r: rbac:check fails an override that the policy forbids (locked role, over the ceiling)', async () => {
    const target = await isolatedCopy();
    await setGrant(target, 'SUPER_ADMIN', 'role.permission.edit', 'none', true);
    const locked = driftCheck(target);
    expect(locked.status, locked.out).toBe(1);
    expect(locked.out).toContain('role.permission.edit');

    await setGrant(target, 'SUPER_ADMIN', 'role.permission.edit', 'all', false);
    await setGrant(target, 'TOHFA_ADMIN', 'pricing.fair_price.set', 'all', true);
    const ceiling = driftCheck(target);
    expect(ceiling.status, ceiling.out).toBe(1);
    expect(ceiling.out).toContain('pricing.fair_price.set');
  });
});
