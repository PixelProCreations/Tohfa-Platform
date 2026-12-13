/**
 * Shared plumbing for every demo-seed stage: the context a stage receives, how an actor is
 * rebuilt from the database (so a service sees exactly the roles a logged-in user would carry),
 * scope resolution through the real RBAC resolver, and the date and geometry helpers.
 *
 * WHY actors and scopes are resolved, not hand-built: a stage must only be able to do what the
 * real user could do through the API. `scopeFor` goes through `resolveScope` over docs/rbac.json
 * and throws when the role has no grant, so a stage that tries to act outside a role fails loudly
 * instead of quietly writing data no screen could have produced.
 */
import type { Actor } from '../../auth/requireAuth.js';
import type { RoleAssignment } from '../../auth/jwt.js';
import type { Executor } from '../../db/pool.js';
import { resolveScope, type ResolvedScope } from '../../rbac/requirePermission.js';

export interface DemoSeedContext {
  /** The executor for the stage's own reads and the few raw writes that have no service path. */
  db: Executor;
  log: (message: string) => void;
}

export interface DemoStage {
  /** 'A', 'B', ... Stages run in array order; a stage may rely on every stage before it. */
  key: string;
  title: string;
  run(ctx: DemoSeedContext): Promise<void>;
}

/** Rebuild the Actor a logged-in user would have: live role assignments plus farmer/customer ids. */
export async function loadActor(db: Executor, userId: string): Promise<Actor> {
  const roles = await db.query<{ code: RoleAssignment['code']; warehouse_id: string | null; zone_id: string | null }>(
    `SELECT r.code, ur.warehouse_id, ur.zone_id
       FROM user_roles ur JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = $1 AND ur.valid_from <= now() AND (ur.valid_to IS NULL OR ur.valid_to > now())
      ORDER BY r.hierarchy_level, r.code`,
    [userId],
  );
  const farmer = await db.query<{ id: string }>(
    `SELECT id FROM farmers WHERE user_id = $1 AND deleted_at IS NULL`,
    [userId],
  );
  const customer = await db.query<{ id: string }>(
    `SELECT id FROM customers WHERE user_id = $1 AND deleted_at IS NULL`,
    [userId],
  );
  return {
    userId,
    roles: roles.rows.map((row) => ({
      code: row.code,
      ...(row.warehouse_id === null ? {} : { warehouseId: row.warehouse_id }),
      ...(row.zone_id === null ? {} : { zoneId: row.zone_id }),
    })),
    farmerId: farmer.rows[0]?.id ?? null,
    customerId: customer.rows[0]?.id ?? null,
  };
}

/** The scope the real middleware would attach for `permission`; throws when the actor has none. */
export function scopeFor(actor: Actor, permission: string): ResolvedScope {
  const scope = resolveScope(actor, permission);
  if (scope === null) {
    throw new Error(
      `demo seed: user ${actor.userId} (${actor.roles.map((r) => r.code).join(', ') || 'no roles'}) ` +
        `has no grant for ${permission} in docs/rbac.json`,
    );
  }
  return scope;
}

/** Today's calendar date in Asia/Kolkata, YYYY-MM-DD (the date every BR-48 check uses). */
export function todayKolkata(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** `date` (YYYY-MM-DD) shifted by `days` calendar days. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const SQUARE_METRES_PER_ACRE = 4046.8564224;
const METRES_PER_DEGREE_LAT = 110_574;
const METRES_PER_DEGREE_LNG_AT_EQUATOR = 111_320;

/**
 * A closed square GeoJSON polygon of roughly `acres` centred on the point, in [lng, lat] order
 * (what the app's step-3 map editor sends and ST_GeomFromGeoJSON expects).
 */
export function squarePolygon(
  centre: { lat: number; lng: number },
  acres: number,
): { type: 'Polygon'; coordinates: number[][][] } {
  const side = Math.sqrt(acres * SQUARE_METRES_PER_ACRE);
  const halfLat = side / 2 / METRES_PER_DEGREE_LAT;
  const halfLng = side / 2 / (METRES_PER_DEGREE_LNG_AT_EQUATOR * Math.cos((centre.lat * Math.PI) / 180));
  const round = (value: number) => Math.round(value * 1e7) / 1e7;
  const south = round(centre.lat - halfLat);
  const north = round(centre.lat + halfLat);
  const west = round(centre.lng - halfLng);
  const east = round(centre.lng + halfLng);
  return {
    type: 'Polygon',
    coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
  };
}
