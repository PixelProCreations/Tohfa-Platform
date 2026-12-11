/**
 * BR-265: runtime overlay of in-app grant overrides on top of docs/rbac.json.
 *
 *   effective grant (permission, role) = valid DB override ?? rbac.json default
 *
 * WHY AN IN-PROCESS CACHE. `resolveScope` is synchronous and runs on every request; it cannot wait
 * for a query each time. The overrides (a handful of rows) are therefore held in memory and the
 * middleware keeps them fresh: at most every `ttlMs` it reads the single-row version counter
 * (`rbac_override_version`, bumped in the same transaction as every override change) and reloads
 * the overrides only when the version moved. A save in THIS process reloads at once
 * (`refreshGrantOverrides`), so the very next request here uses the new grants. Other instances
 * pick the change up on their next version check, i.e. within `ttlMs` (RBAC_OVERRIDE_TTL_MS,
 * default 5 s). There is no cross-instance push (the app has no Redis pub/sub); that bounded
 * staleness is the documented limitation of BR-265.
 *
 * FAIL CLOSED.
 *  - `enableGrantOverrides` throws when the first load fails, so the server refuses to start.
 *  - When a due version check (or reload) fails, the request is refused with 503
 *    AUTHORIZATION_UNAVAILABLE. It never falls back to rbac.json, because a REMOVED grant only
 *    exists as an override: falling back would silently restore it.
 *  - A stored override that breaks the BR-265 policy (grantPolicy.ts) is ignored and logged: the
 *    rbac.json default applies, i.e. what the repo ships.
 *  - In production, a process that never enabled the overlay refuses every permission check (503):
 *    forgetting to wire it must not mean "removed grants are back".
 *
 * MODES. `static` (the default: unit tests, scripts) means "rbac.json only", exactly as before
 * BR-265. server.ts switches to `dynamic` with the PostgreSQL source before it listens.
 */
import type { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { config } from '../config.js';
import type { Executor } from '../db/pool.js';
import { AppError } from '../http/problem.js';
import { logger } from '../logger.js';
import { checkGrantOverride } from './grantPolicy.js';
import { loadRbac } from './loadRbac.js';

export interface GrantOverrideRow {
  roleCode: string;
  permissionCode: string;
  scope: string;
}

export interface GrantOverrideSnapshot {
  version: string;
  rows: GrantOverrideRow[];
}

/** Where the overrides live. The PostgreSQL one is `pgGrantOverrideSource`; tests use memory. */
export interface GrantOverrideSource {
  /** The current override version. Cheap: called at most once per TTL per process. */
  currentVersion(): Promise<string>;
  /** Version and rows read from ONE snapshot, so they always belong together. */
  load(): Promise<GrantOverrideSnapshot>;
}

export interface GrantOverrideOptions {
  /** How long a verified cache is trusted before the version is checked again. */
  ttlMs?: number;
  /** Clock, for tests. */
  now?: () => number;
}

interface DynamicState {
  mode: 'dynamic';
  source: GrantOverrideSource;
  ttlMs: number;
  now: () => number;
  version: string;
  /** `${roleCode}|${permissionCode}` -> scope, valid overrides only. */
  overrides: Map<string, ScopeLevel>;
  ignored: number;
  /** When the cache was last confirmed current. 0 forces a check on the next request. */
  verifiedAt: number;
  inflight: Promise<void> | null;
}

type State = { mode: 'static' } | DynamicState;

let state: State = { mode: 'static' };

const key = (role: string, permission: string): string => `${role}|${permission}`;

function buildOverrides(rows: readonly GrantOverrideRow[]): { overrides: Map<string, ScopeLevel>; ignored: number } {
  const rbac = loadRbac();
  const overrides = new Map<string, ScopeLevel>();
  let ignored = 0;
  for (const row of rows) {
    const violation = checkGrantOverride(rbac, row.roleCode, row.permissionCode, row.scope);
    if (violation !== null) {
      ignored += 1;
      logger.error(
        { roleCode: row.roleCode, permissionCode: row.permissionCode, scope: row.scope, violation },
        'BR-265: ignoring a stored grant override that breaks the grant policy; the rbac.json default applies',
      );
      continue;
    }
    overrides.set(key(row.roleCode, row.permissionCode), row.scope as ScopeLevel);
  }
  return { overrides, ignored };
}

/**
 * The grant `role` holds for `permissionCode`: a valid override when one is loaded, else the
 * rbac.json default. Throws on an unknown permission code (a typo must never fail open).
 */
export function effectiveGrant(permissionCode: string, role: RoleCode): ScopeLevel {
  const fallback = loadRbac().grantFor(permissionCode, role);
  if (state.mode === 'static') return fallback;
  return state.overrides.get(key(role, permissionCode)) ?? fallback;
}

/** Switch to the DB overlay. Throws (the caller must not start serving) if the first load fails. */
export async function enableGrantOverrides(
  source: GrantOverrideSource,
  options: GrantOverrideOptions = {},
): Promise<void> {
  const now = options.now ?? Date.now;
  const startedAt = now();
  const snapshot = await source.load();
  const { overrides, ignored } = buildOverrides(snapshot.rows);
  state = {
    mode: 'dynamic',
    source,
    ttlMs: options.ttlMs ?? config.RBAC_OVERRIDE_TTL_MS,
    now,
    version: snapshot.version,
    overrides,
    ignored,
    verifiedAt: startedAt,
    inflight: null,
  };
  logger.info({ version: snapshot.version, overrides: overrides.size, ignored }, 'BR-265: grant overrides loaded');
}

/** Back to rbac.json only. Tests. */
export function disableGrantOverrides(): void {
  state = { mode: 'static' };
}

export function grantOverridesStatus(): { mode: 'static' | 'dynamic'; version: string | null; applied: number; ignored: number } {
  if (state.mode === 'static') return { mode: 'static', version: null, applied: 0, ignored: 0 };
  return { mode: 'dynamic', version: state.version, applied: state.overrides.size, ignored: state.ignored };
}

async function verify(current: DynamicState): Promise<void> {
  const startedAt = current.now();
  const version = await current.source.currentVersion();
  if (version !== current.version) {
    const snapshot = await current.source.load();
    const { overrides, ignored } = buildOverrides(snapshot.rows);
    current.overrides = overrides;
    current.ignored = ignored;
    current.version = snapshot.version;
    logger.info({ version: snapshot.version, overrides: overrides.size, ignored }, 'BR-265: grant overrides reloaded');
  }
  // Stamped with the time the check STARTED: conservative under a slow query.
  current.verifiedAt = startedAt;
}

/**
 * True when the cache may be used without an await: static mode outside production, or a dynamic
 * cache verified within the TTL. Lets the middleware stay synchronous on its hot path.
 */
export function grantOverridesAreFresh(): boolean {
  const current = state;
  if (current.mode === 'static') return !config.isProduction;
  return current.now() - current.verifiedAt < current.ttlMs;
}

/**
 * Make sure the cache is current enough to authorise a request. No-op in static mode (outside
 * production) and within the TTL. Throws AppError AUTHORIZATION_UNAVAILABLE (503) when the
 * overrides cannot be verified.
 */
export async function ensureGrantOverridesFresh(): Promise<void> {
  const current = state;
  if (current.mode === 'static') {
    if (config.isProduction) {
      throw new AppError('AUTHORIZATION_UNAVAILABLE', {
        detail: 'Grant overrides are not loaded in this process.',
      });
    }
    return;
  }
  if (current.now() - current.verifiedAt < current.ttlMs) return;

  // Concurrent requests share one check.
  current.inflight ??= verify(current).finally(() => {
    current.inflight = null;
  });
  try {
    await current.inflight;
  } catch (error) {
    logger.error({ err: error }, 'BR-265: grant overrides could not be verified; refusing (fail closed)');
    throw new AppError('AUTHORIZATION_UNAVAILABLE', {
      detail: 'Access rights could not be verified. Try again shortly.',
      cause: error,
    });
  }
}

/** Reload now, ignoring the TTL. Called after a save so the next request uses the new grants. */
export async function refreshGrantOverrides(): Promise<void> {
  if (state.mode === 'static') return;
  state.verifiedAt = 0;
  await ensureGrantOverridesFresh();
}

/** The PostgreSQL source. `db` is the pool in production; a test passes its transaction client. */
export function pgGrantOverrideSource(db: Executor): GrantOverrideSource {
  return {
    async currentVersion() {
      const result = await db.query<{ version: string }>('SELECT version::text AS version FROM rbac_override_version');
      const row = result.rows[0];
      if (row === undefined) throw new Error('rbac_override_version has no row');
      return row.version;
    },
    async load() {
      // One statement, one snapshot: the version always matches the rows it is cached with.
      const result = await db.query<{ version: string | null; overrides: GrantOverrideRow[] }>(
        `SELECT (SELECT version::text FROM rbac_override_version) AS version,
                COALESCE((
                  SELECT json_agg(json_build_object('roleCode', r.code, 'permissionCode', p.code, 'scope', rp.scope))
                    FROM role_permissions rp
                    JOIN roles r       ON r.id = rp.role_id
                    JOIN permissions p ON p.id = rp.permission_id
                   WHERE rp.is_override
                ), '[]'::json) AS overrides`,
      );
      const row = result.rows[0];
      if (row === undefined || row.version === null) throw new Error('rbac_override_version has no row');
      return { version: row.version, rows: row.overrides };
    },
  };
}

