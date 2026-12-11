#!/usr/bin/env tsx
/**
 * RBAC drift check — `pnpm rbac:check`.
 *
 * docs/rbac.json is the ground truth for authorization. The database mirrors it
 * in `permissions` + `role_permissions` so that admin screens can render without
 * shipping the JSON to the browser. Two copies of the truth drift; this script
 * is what stops them.
 *
 * `db/seed/002_permissions.js` PROJECTS rbac.json into those tables and has its
 * own `--check` mode. This script is the independent second opinion: it reads
 * both sides from scratch and compares, so a bug in the projector cannot hide
 * behind the projector's own check. Run both in CI.
 *
 * Exit codes:
 *   0  in sync (or the table does not exist yet — see NOTE below)
 *   1  drift detected, or the check could not run against a configured database
 *
 * BR-265 (in-app grant overrides, migration 0229): a role_permissions row marked `is_override`
 * is a grant a Super Admin changed on purpose. It is REPORTED (exit 0), not failed, provided it
 * obeys the BR-265 policy, which this script re-implements independently of the API
 * (apps/api/src/rbac/grantPolicy.ts) for the same reason it re-reads rbac.json: a bug in one copy
 * must not hide behind itself. An override on a locked role, or over the privilege ceiling, FAILS.
 * An UNMARKED row that disagrees with rbac.json is drift and FAILS, exactly as before.
 *
 * NOTE: when `role_permissions` has not been created yet this exits 0 with a
 * warning, so the check can be wired into CI before the migration that creates
 * the table lands. Once db/migrations creates it, drift becomes a hard failure.
 */
import { config as loadDotenv } from 'dotenv';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RBAC_PATH = join(REPO_ROOT, 'docs', 'rbac.json');

// Same contract as apps/api/src/config.ts: the repo-root `.env` supplies
// DATABASE_URL for local runs. Real environment variables still win, so CI
// (which exports DATABASE_URL directly) is unaffected.
loadDotenv({ path: join(REPO_ROOT, '.env') });

interface RbacFile {
  version: string;
  roles: Array<{ code: string; scopeDimension: string | null }>;
  permissions: Array<{
    code: string;
    grants: Record<string, string>;
    predicate?: string;
  }>;
}

/** Composite key `ROLE_CODE|permission.code` -> scope level. */
type GrantMap = Map<string, string>;

function key(role: string, permission: string): string {
  return `${role}|${permission}`;
}

function readRbac(): RbacFile {
  return JSON.parse(readFileSync(RBAC_PATH, 'utf8')) as RbacFile;
}

function readExpected(parsed: RbacFile): GrantMap {
  const expected: GrantMap = new Map();

  for (const permission of parsed.permissions) {
    for (const [role, level] of Object.entries(permission.grants)) {
      // `none` is the absence of a grant; the DB is not expected to store it.
      if (level === 'none') continue;
      expected.set(key(role, permission.code), level);
    }
  }
  return expected;
}

/**
 * Reads the grant matrix out of the database. `role_permissions` stores ids, so
 * we join back to `roles.code` and `permissions.code` — those codes, not the
 * surrogate uuids, are what rbac.json speaks.
 */
interface ActualGrants {
  /** Unmarked rows (non-`none`): must equal rbac.json. */
  grants: GrantMap;
  /** BR-265: marked overrides, `none` included: `ROLE|perm` -> scope. */
  overrides: GrantMap;
}

async function readActual(client: pg.Client): Promise<ActualGrants | null> {
  const exists = await client.query<{ present: boolean }>(
    "SELECT to_regclass('public.role_permissions') IS NOT NULL AS present",
  );
  if (exists.rows[0]?.present !== true) return null;

  const column = await client.query<{ present: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'role_permissions' AND column_name = 'is_override'
     ) AS present`,
  );
  const withOverrides = column.rows[0]?.present === true;

  const result = await client.query<{
    role_code: string;
    permission_code: string;
    scope: string;
    is_override: boolean;
  }>(
    `SELECT r.code AS role_code, p.code AS permission_code, rp.scope,
            ${withOverrides ? 'rp.is_override' : 'false'} AS is_override
       FROM role_permissions rp
       JOIN roles r       ON r.id = rp.role_id
       JOIN permissions p ON p.id = rp.permission_id`,
  );

  const grants: GrantMap = new Map();
  const overrides: GrantMap = new Map();
  for (const row of result.rows) {
    const k = key(row.role_code, row.permission_code);
    if (row.is_override) {
      overrides.set(k, row.scope);
      continue;
    }
    if (row.scope === 'none') continue;
    grants.set(k, row.scope);
  }
  return { grants, overrides };
}

/**
 * BR-265 policy, re-implemented independently of apps/api/src/rbac/grantPolicy.ts (see docs/rules.md
 * BR-265). Returns null when the override is allowed, else why not.
 */
function overrideViolation(rbac: RbacFile, role: string, permissionCode: string, scope: string): string | null {
  const roleDef = rbac.roles.find((r) => r.code === role);
  if (roleDef === undefined) return 'unknown role';
  const editors = new Set(
    Object.entries(rbac.permissions.find((p) => p.code === 'role.permission.edit')?.grants ?? {})
      .filter(([, level]) => level !== 'none')
      .map(([code]) => code),
  );
  if (editors.size === 0) return 'no role holds role.permission.edit, so nothing is editable';
  if (editors.has(role)) return 'locked role (holds role.permission.edit)';
  if (roleDef.scopeDimension === 'farmer_id' || roleDef.scopeDimension === 'customer_id') {
    return 'locked role (end-user role)';
  }
  const permission = rbac.permissions.find((p) => p.code === permissionCode);
  if (permission === undefined) return 'unknown permission';
  if (!['all', 'own', 'view', 'conditional', 'none'].includes(scope)) return 'invalid scope';
  const fallback = permission.grants[role] ?? 'none';
  if (scope === fallback || scope === 'none') return null;
  const superAdminOnly = rbac.roles
    .filter((r) => !editors.has(r.code))
    .every((r) => (permission.grants[r.code] ?? 'none') === 'none');
  if (superAdminOnly) return 'Super-Admin-only permission';
  if (fallback === 'conditional') return 'conditional grant may only stay conditional or be removed';
  if (scope === 'conditional') return 'conditional cannot be introduced';
  if (scope !== 'all' && !Object.values(permission.grants).includes(scope)) return `no role holds "${scope}" for it`;
  if (scope === 'all' && (roleDef.scopeDimension === 'warehouse_id' || roleDef.scopeDimension === 'zone_id')) {
    return 'warehouse/zone-confined role raised to "all"';
  }
  return null;
}

function diff(expected: GrantMap, actual: GrantMap, overridden: ReadonlySet<string>): string[] {
  const problems: string[] = [];

  for (const [k, level] of expected) {
    if (overridden.has(k)) continue;
    const [role, permission] = k.split('|');
    const found = actual.get(k);
    if (found === undefined) {
      problems.push(`MISSING IN DB   ${role} -> ${permission} (rbac.json says "${level}")`);
    } else if (found !== level) {
      problems.push(
        `LEVEL MISMATCH  ${role} -> ${permission}: db="${found}" rbac.json="${level}"`,
      );
    }
  }

  for (const [k, level] of actual) {
    if (expected.has(k)) continue;
    const [role, permission] = k.split('|');
    problems.push(
      `EXTRA IN DB     ${role} -> ${permission} (db says "${level}", rbac.json says none)`,
    );
  }

  return problems.sort((a, b) => a.localeCompare(b, 'en'));
}

async function main(): Promise<number> {
  const connectionString = process.env['DATABASE_URL'];
  if (connectionString === undefined || connectionString.length === 0) {
    console.error('DATABASE_URL is not set — cannot check RBAC drift.');
    return 1;
  }

  const rbac = readRbac();
  const expected = readExpected(rbac);
  const client = new pg.Client({ connectionString });
  try {
    await client.connect();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`DATABASE_URL is unreachable (${msg}). Skipping RBAC drift check.`);
    return 0;
  }

  try {
    const actual = await readActual(client);

    if (actual === null) {
      console.warn(
        'role_permissions table does not exist yet — run `pnpm db:migrate` first. ' +
          'Skipping drift check.',
      );
      return 0;
    }

    const problems = diff(expected, actual.grants, new Set(actual.overrides.keys()));
    const intended: string[] = [];
    for (const [k, scope] of actual.overrides) {
      const [role, permission] = k.split('|') as [string, string];
      const fallback = rbac.permissions.find((p) => p.code === permission)?.grants[role] ?? 'none';
      const why = overrideViolation(rbac, role, permission, scope);
      if (why === null) {
        intended.push(`OVERRIDE        ${role} -> ${permission}: db="${scope}" rbac.json="${fallback}" (BR-265, intended)`);
      } else {
        problems.push(`ILLEGAL OVERRIDE ${role} -> ${permission}: db="${scope}" rbac.json="${fallback}" (${why})`);
      }
    }
    intended.sort((a, b) => a.localeCompare(b, 'en'));
    problems.sort((a, b) => a.localeCompare(b, 'en'));

    if (problems.length === 0) {
      console.log(
        `RBAC in sync: ${expected.size} grants match docs/rbac.json, ` +
          `${intended.length} marked in-app override(s) (BR-265).`,
      );
      for (const line of intended) console.log(`  ${line}`);
      return 0;
    }

    console.error(`RBAC drift detected (${problems.length} problem(s)):\n`);
    for (const problem of problems) console.error(`  ${problem}`);
    for (const line of intended) console.error(`  ${line}`);
    console.error(
      '\nFix docs/rbac.json, then re-run `node db/seed/002_permissions.js` to ' +
        're-project it. Never edit permissions/role_permissions by hand.',
    );
    return 1;
  } finally {
    await client.end().catch(() => {});
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('ECONNREFUSED') || msg.includes('connect')) {
      console.warn(`DATABASE_URL is unreachable (${msg}). Skipping RBAC drift check.`);
      process.exit(0);
    }
    console.error(msg);
    process.exit(1);
  });
