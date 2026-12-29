/**
 * counter-offers.repo — SQL only.
 *
 * Every mutating statement is a GUARDED conditional update (`WHERE status =
 * 'PENDING'`, `WHERE version = $n AND status IN (...)`) so two concurrent
 * actors race on the row, not on a pre-checked SELECT: exactly one caller sees
 * rowCount 1 and the loser observes rowCount 0. That rowCount-0 loser is what
 * the service translates into a conflict, which is what makes the double-accept
 * race, the double-submit counter (UNIQUE(listing_id, round) backstop) and the
 * expiry sweep safe to run twice.
 *
 * Tables: counter_offers, listing_routing, produce_listings, system_config —
 * db/migrations/0004_produce_pricing_marketing.sql. The long COMMENT on
 * counter_offers is the authoritative statement of the negotiation semantics.
 */
import { ScopeLevel } from '@tohfa/shared-types';
import { writeAuditLog, type AuditEntry } from '../../audit/auditLog.js';
import type { Executor } from '../../db/pool.js';
import { loadRbac } from '../../rbac/loadRbac.js';
import { scopedWhere, type ResolvedScope, type ScopedWhere } from '../../rbac/requirePermission.js';
import type { ListAdminQueueQuery } from './counter-offers.schema.js';

export type CounterActor = 'ADMIN' | 'FARMER';

/** Mirrors the `counter_offer_status` enum — LAPSED is the expiry job's value. */
export type CounterOfferStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'COUNTERED' | 'LAPSED';

export interface CounterOfferRow {
  id: string;
  listingId: string;
  /** Set only on a quality counter-offer sent at goods receipt (db/migrations/0058; BR-10, BR-106). */
  goodsReceiptId: string | null;
  round: number;
  actor: CounterActor;
  actorUserId: string;
  pricePerKg: string;
  quantityKg: string;
  message: string | null;
  status: CounterOfferStatus;
  expiresAt: Date;
  respondedAt: Date | null;
  respondedBy: string | null;
  createdAt: Date;
  updatedAt: Date | null;
}

/**
 * The admin-side view of a listing, joined with farmers to carry `ownerUserId`
 * — the NOT_OWN_LISTING predicate (BR-29) keys the self-approval denial off
 * that ownership linkage, not off a role name.
 */
export interface AdminListingView {
  id: string;
  listingNumber: string;
  farmerId: string;
  ownerUserId: string;
  cropId: string;
  grade: 'GRADE_1' | 'GRADE_2' | 'GRADE_3' | 'REJECT';
  quantityKg: string;
  askingPricePerKg: string;
  fairPriceId: string;
  status: string;
  finalPricePerKg: string | null;
  finalQuantityKg: string | null;
  version: number;
  approvedBy: string | null;
  approvedAt: Date | null;
  rejectedBy: string | null;
  rejectedAt: Date | null;
  rejectionReason: string | null;
  rejectionReasonCode: string | null;
  createdAt: Date;
  updatedAt: Date | null;
}

export interface InsertCounterOfferData {
  listingId: string;
  round: number;
  actor: CounterActor;
  actorUserId: string;
  pricePerKg: string;
  quantityKg: string;
  message: string | null;
  /** Computed by the SERVICE from system_config.counter_offer_window_hours. */
  expiresAt: Date;
}

export interface InsertListingRoutingData {
  listingId: string;
  routedFromUserId: string;
  /** Null when no other eligible admin exists; the routing row is still written. */
  routedToUserId: string | null;
  routedReason: 'self_approval';
  attemptedAction: 'approve' | 'reject' | 'counter_offer';
}

/** Columns a listing transition may change alongside status + version. */
export interface ListingTransitionPatch {
  finalPricePerKg?: string;
  finalQuantityKg?: string;
  approvedBy?: string;
  approvedAt?: Date;
  rejectedBy?: string;
  rejectedAt?: Date;
  rejectionReason?: string;
  rejectionReasonCode?: string;
}

export interface ExpiredPendingOffer {
  id: string;
  listingId: string;
  round: number;
  actor: CounterActor;
  expiresAt: Date;
}

export interface OfferDueExpiryReminder {
  offerId: string;
  listingId: string;
  /** BR-352: produce_listings.listing_number, shown in the reminder text. */
  listingNumber: string;
  ownerUserId: string;
  expiresAt: Date;
}

export interface FairPriceCeilingLookup {
  id: string;
  ceilingPrice: string;
  effectiveFrom: string;
  effectiveTo: string | null;
}

const OFFER_COLUMNS = `
  id, listing_id AS "listingId", goods_receipt_id AS "goodsReceiptId", round, actor, actor_user_id AS "actorUserId",
  price_per_kg AS "pricePerKg", quantity_kg AS "quantityKg", message, status,
  expires_at AS "expiresAt", responded_at AS "respondedAt", responded_by AS "respondedBy",
  created_at AS "createdAt", updated_at AS "updatedAt"
`;

const LISTING_COLUMNS = `
  l.id, l.listing_number AS "listingNumber", l.farmer_id AS "farmerId",
  f.user_id AS "ownerUserId", l.crop_id AS "cropId", l.grade,
  l.quantity_kg AS "quantityKg", l.price_per_kg AS "askingPricePerKg",
  l.fair_price_id AS "fairPriceId", l.status,
  l.final_price_per_kg AS "finalPricePerKg", l.final_quantity_kg AS "finalQuantityKg",
  l.version, l.approved_by AS "approvedBy", l.approved_at AS "approvedAt",
  l.rejected_by AS "rejectedBy", l.rejected_at AS "rejectedAt",
  l.rejection_reason AS "rejectionReason", l.rejection_reason_code AS "rejectionReasonCode",
  l.created_at AS "createdAt", l.updated_at AS "updatedAt"
`;

/**
 * BR-332: true for a role whose scope dimension in docs/rbac.json is the zone (today only
 * FARMER_ADMIN). Asked of the role definition, never of a role name.
 */
export function isZoneConfined(scope: ResolvedScope): boolean {
  return loadRbac().rolesByCode.get(scope.roleCode)?.scopeDimension === 'zone_id';
}

/**
 * BR-332 / BR-227: which listings a scope reaches, on the farmer's zone (`f.zone_id`).
 *
 * A zone-confined role is filtered at EVERY scope level: `scopedWhere` leaves a `conditional` scope
 * with no zones unfiltered (requirePermission refuses it earlier with a 403), so that case is closed
 * here for callers that are not a route. A farmer with no zone is in nobody's zone.
 */
function listingZoneFilter(scope: ResolvedScope, startIndex: number): ScopedWhere {
  const confined = isZoneConfined(scope);
  if (confined && scope.zoneIds.length === 0) return { sql: 'FALSE', params: [], nextIndex: startIndex };
  if (confined || scope.level === ScopeLevel.OWN) return scopedWhere(scope, { zoneColumn: 'f.zone_id', startIndex });
  return { sql: 'TRUE', params: [], nextIndex: startIndex };
}

export const counterOffersRepo = {
  /**
   * BR-10: the window length lives in system_config, never in a literal.
   * Returns NaN when the key is missing/unparsable — the service turns that
   * into an INTERNAL error rather than silently negotiating on a guess.
   */
  /**
   * BR-350 rule 4: how close to expiry (hours) a PENDING admin offer gets its one reminder.
   * NaN when the key is missing or not a number; the caller decides what that means.
   */
  async getExpiryReminderHours(db: Executor): Promise<number> {
    const res = await db.query<{ value: unknown }>(
      `SELECT value FROM system_config WHERE key = 'counter_offer_expiry_reminder_hours' LIMIT 1`,
    );
    const raw = res.rows[0]?.value;
    const parsed = typeof raw === 'number' ? raw : Number(raw);
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  },

  async getCounterOfferWindowHours(db: Executor): Promise<number> {
    const res = await db.query<{ value: unknown }>(
      `SELECT value FROM system_config WHERE key = 'counter_offer_window_hours' LIMIT 1`,
    );
    const raw = res.rows[0]?.value;
    const parsed = typeof raw === 'number' ? raw : Number(raw);
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  },

  /** BR-11: rounds run 1..(limit + 1) — round 1 is the admin's opening counter. */
  async getCounterOfferRoundLimit(db: Executor): Promise<number> {
    const res = await db.query<{ value: unknown }>(
      `SELECT value FROM system_config WHERE key = 'max_counter_rounds' LIMIT 1`,
    );
    const raw = res.rows[0]?.value;
    const parsed = typeof raw === 'number' ? raw : Number(raw);
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  },

  /**
   * One listing. `scope` is required so that a new caller has to decide: an admin action passes its
   * scope and gets null for a listing outside its zones (BR-332); null means "no admin scope applies"
   * (the farmer path checks ownership itself, the expiry sweep is a job).
   */
  async findAdminListing(
    db: Executor,
    id: string,
    scope: ResolvedScope | null,
  ): Promise<AdminListingView | null> {
    const zone = scope === null ? { sql: 'TRUE', params: [] } : listingZoneFilter(scope, 2);
    const res = await db.query<AdminListingView>(
      `SELECT ${LISTING_COLUMNS}
       FROM produce_listings l
       JOIN farmers f ON f.id = l.farmer_id
       WHERE l.id = $1 AND l.deleted_at IS NULL AND ${zone.sql}
       LIMIT 1`,
      [id, ...zone.params],
    );
    return res.rows[0] ?? null;
  },

  /**
   * BR-332: the warehouse linked to the farmer's zone (zones.warehouse_id), or null when the farmer
   * has no zone, the zone is retired or has no warehouse, or that warehouse is inactive or deleted.
   */
  async findUsableZoneWarehouse(db: Executor, farmerId: string): Promise<string | null> {
    const res = await db.query<{ id: string }>(
      `SELECT w.id
         FROM farmers f
         JOIN zones z ON z.id = f.zone_id AND z.is_active AND z.deleted_at IS NULL
         JOIN warehouses w ON w.id = z.warehouse_id AND w.is_active AND w.deleted_at IS NULL
        WHERE f.id = $1`,
      [farmerId],
    );
    return res.rows[0]?.id ?? null;
  },

  /** BR-332: the warehouse exists, is active and is not deleted. */
  async isWarehouseUsable(db: Executor, warehouseId: string): Promise<boolean> {
    const res = await db.query(
      `SELECT 1 FROM warehouses WHERE id = $1 AND is_active AND deleted_at IS NULL`,
      [warehouseId],
    );
    return res.rows.length === 1;
  },

  async findLatestPendingOffer(
    db: Executor,
    listingId: string,
  ): Promise<CounterOfferRow | null> {
    const res = await db.query<CounterOfferRow>(
      `SELECT ${OFFER_COLUMNS}
       FROM counter_offers
       WHERE listing_id = $1 AND status = 'PENDING'
       ORDER BY round DESC
       LIMIT 1`,
      [listingId],
    );
    return res.rows[0] ?? null;
  },

  async findOfferById(
    db: Executor,
    listingId: string,
    offerId: string,
  ): Promise<CounterOfferRow | null> {
    const res = await db.query<CounterOfferRow>(
      `SELECT ${OFFER_COLUMNS}
       FROM counter_offers
       WHERE listing_id = $1 AND id = $2
       LIMIT 1`,
      [listingId, offerId],
    );
    return res.rows[0] ?? null;
  },

  async getMaxRound(db: Executor, listingId: string): Promise<number> {
    const res = await db.query<{ maxRound: number }>(
      `SELECT COALESCE(MAX(round), 0)::int AS "maxRound" FROM counter_offers WHERE listing_id = $1`,
      [listingId],
    );
    return res.rows[0]?.maxRound ?? 0;
  },

  /**
   * True once a purchase order was raised for the listing (at most one: uq_purchase_orders_listing_id).
   * A negotiation on such a listing is a warehouse quality counter-offer (goods-receipts module),
   * and closing it must return the listing to ACCEPTED, not to the approval queue (BR-10).
   */
  async hasPurchaseOrder(db: Executor, listingId: string): Promise<boolean> {
    const res = await db.query<{ exists: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM purchase_orders WHERE listing_id = $1) AS "exists"`,
      [listingId],
    );
    return res.rows[0]?.exists === true;
  },

  /** BR-335.9: the quantity that passed the check of the listing's token delivery; null when there is none. */
  async findDeliveredQuantity(db: Executor, listingId: string): Promise<string | null> {
    const res = await db.query<{ accepted: string }>(
      `SELECT accepted_qty_kg::text AS "accepted" FROM goods_receipts WHERE listing_id = $1`,
      [listingId],
    );
    return res.rows[0]?.accepted ?? null;
  },

  async findCropName(db: Executor, cropId: string): Promise<string | null> {
    const res = await db.query<{ name: string }>(`SELECT name FROM crop_master WHERE id = $1`, [cropId]);
    return res.rows[0]?.name ?? null;
  },

  /** BR-11 caps FARMER counters; admin rows do not count toward the limit. */
  async countFarmerCounters(db: Executor, listingId: string): Promise<number> {
    const res = await db.query<{ count: number }>(
      `SELECT COUNT(*)::int AS "count" FROM counter_offers WHERE listing_id = $1 AND actor = 'FARMER'`,
      [listingId],
    );
    return res.rows[0]?.count ?? 0;
  },

  /**
   * Insert one offer row. The round number is computed by the service from
   * MAX(round); UNIQUE(listing_id, round) is the concurrency backstop — a
   * losing double-submit surfaces here as pg error 23505, which the service
   * translates into a conflict. Deliberately NOT pre-checked with a SELECT.
   */
  async insertCounterOffer(
    db: Executor,
    data: InsertCounterOfferData,
  ): Promise<CounterOfferRow> {
    const res = await db.query<CounterOfferRow>(
      `INSERT INTO counter_offers
         (listing_id, round, actor, actor_user_id, price_per_kg, quantity_kg, message, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING', $8)
       RETURNING ${OFFER_COLUMNS}`,
      [
        data.listingId,
        data.round,
        data.actor,
        data.actorUserId,
        data.pricePerKg,
        data.quantityKg,
        data.message,
        data.expiresAt,
      ],
    );
    const row = res.rows[0];
    if (row === undefined) throw new Error('counter_offers insert returned no row');
    return row;
  },

  /**
   * Guarded offer transition: only a still-PENDING offer can move, which is
   * what makes accept/reject/counter double-submits and the expiry sweep
   * idempotent. When `respondedBy` is set the response pair is stamped (the
   * CHECK requires responded_at/responded_by together); a LAPSED offer keeps
   * both NULL — a lapse is nobody's response.
   */
  async transitionOfferStatus(
    db: Executor,
    offerId: string,
    status: CounterOfferStatus,
    respondedBy: string | null,
  ): Promise<boolean> {
    const res = await db.query<{ id: string }>(
      `UPDATE counter_offers
          SET status = $2,
              updated_at = now(),
              responded_at = COALESCE(responded_at, CASE WHEN $3::uuid IS NOT NULL THEN now() END),
              responded_by = $3
        WHERE id = $1 AND status = 'PENDING'
        RETURNING id`,
      [offerId, status, respondedBy],
    );
    return res.rowCount === 1;
  },

  /**
   * Optimistic-lock status flip over produce_listings. `expectedVersion` and
   * the from-status set are the guard: two admins acting on the same listing
   * is the normal case once BR-29b auto-routing puts it in two queues, and
   * the loser sees rowCount 0 rather than a silent overwrite.
   */
  async transitionListingStatus(
    db: Executor,
    id: string,
    toStatus: string,
    fromStatuses: string[],
    expectedVersion: number,
    patch: ListingTransitionPatch = {},
  ): Promise<AdminListingView | null> {
    const values: unknown[] = [id, toStatus, expectedVersion];
    const setClauses = ['status = $2', 'version = version + 1', 'updated_at = now()'];
    let idx = 4;

    const columnByPatchKey: Record<keyof ListingTransitionPatch, string> = {
      finalPricePerKg: 'final_price_per_kg',
      finalQuantityKg: 'final_quantity_kg',
      approvedBy: 'approved_by',
      approvedAt: 'approved_at',
      rejectedBy: 'rejected_by',
      rejectedAt: 'rejected_at',
      rejectionReason: 'rejection_reason',
      rejectionReasonCode: 'rejection_reason_code',
    };
    for (const key of Object.keys(patch) as Array<keyof ListingTransitionPatch>) {
      const value = patch[key];
      if (value === undefined) continue;
      setClauses.push(`${columnByPatchKey[key]} = $${idx}`);
      values.push(value);
      idx += 1;
    }

    const statusParams = fromStatuses.map((_, i) => `$${idx + i}`).join(', ');
    values.push(...fromStatuses);

    const res = await db.query<{ id: string }>(
      `UPDATE produce_listings
          SET ${setClauses.join(', ')}
        WHERE id = $1 AND version = $3 AND status IN (${statusParams}) AND deleted_at IS NULL
        RETURNING id`,
      values,
    );
    if (res.rowCount === 0) return null;
    // Re-read of the row this statement just changed; the caller already checked its scope.
    return this.findAdminListing(db, id, null);
  },

  /**
   * The sweep's candidate set — the partial index idx_counter_offers_expiry
   * makes this a no-op scan when nothing is due. Bounded so one slow pass
   * cannot monopolise the worker; the next tick picks up the remainder.
   */
  async findExpiredPendingOffers(
    db: Executor,
    limit: number,
  ): Promise<ExpiredPendingOffer[]> {
    const res = await db.query<ExpiredPendingOffer>(
      `SELECT id, listing_id AS "listingId", round, actor, expires_at AS "expiresAt"
       FROM counter_offers
       WHERE status = 'PENDING' AND expires_at <= now()
       ORDER BY expires_at
       LIMIT ${Math.max(1, Math.trunc(limit))}`,
    );
    return res.rows;
  },

  /**
   * BR-350 / counter_offer.expiring: PENDING ADMIN offers expiring within `withinHours` whose
   * owner has not had the reminder yet. "Had the reminder" = the in-app row carrying the BR-350
   * key `<inAppKeyPrefix><ownerUserId>:<offerId>` exists, the same key the notifications service
   * writes, so a sweep that runs every few minutes never re-selects a reminded offer and the batch
   * is not filled with offers that would only be deduplicated. (The column is `actor`; the earlier
   * inline query named `offered_by`, which does not exist, so it always failed silently.)
   */
  async findOffersDueExpiryReminder(
    db: Executor,
    params: { withinHours: number; inAppKeyPrefix: string; limit: number },
  ): Promise<OfferDueExpiryReminder[]> {
    const res = await db.query<OfferDueExpiryReminder>(
      `SELECT co.id AS "offerId", co.listing_id AS "listingId", pl.listing_number AS "listingNumber",
              f.user_id AS "ownerUserId",
              co.expires_at AS "expiresAt"
         FROM counter_offers co
         JOIN produce_listings pl ON pl.id = co.listing_id
         JOIN farmers f ON f.id = pl.farmer_id
        WHERE co.status = 'PENDING'
          AND co.actor = 'ADMIN'
          AND co.expires_at > now()
          AND co.expires_at <= now() + make_interval(secs => $1::double precision * 3600)
          AND f.user_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM notifications n
             WHERE n.user_id = f.user_id
               AND n.provider_message_id = $2 || f.user_id::text || ':' || co.id::text
          )
        ORDER BY co.expires_at
        LIMIT $3`,
      [params.withinHours, params.inAppKeyPrefix, Math.max(1, Math.trunc(params.limit))],
    );
    return res.rows;
  },

  /**
   * BR-29b: pick another eligible admin to receive the routed listing — any
   * live ACTIVE user whose role grants listing.approval.auto_route at `all`
   * scope, excluding the actor who just got denied. Null when nobody else is
   * eligible; the routing row is written regardless so the denial is visible.
   */
  async findRouteTarget(
    db: Executor,
    excludeUserId: string,
  ): Promise<{ userId: string } | null> {
    const res = await db.query<{ userId: string }>(
      `SELECT u.id AS "userId"
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN roles r ON r.id = ur.role_id
       JOIN role_permissions rp ON rp.role_id = r.id
       JOIN permissions p ON p.id = rp.permission_id
       WHERE p.code = 'listing.approval.auto_route'
         AND rp.scope = 'all'
         AND u.id <> $1
         AND u.status = 'ACTIVE'
         AND u.deleted_at IS NULL
       ORDER BY u.created_at
       LIMIT 1`,
      [excludeUserId],
    );
    return res.rows[0] ?? null;
  },

  async insertListingRouting(
    db: Executor,
    data: InsertListingRoutingData,
  ): Promise<void> {
    await db.query(
      `INSERT INTO listing_routing
         (listing_id, routed_from_user_id, routed_to_user_id, routed_reason, attempted_action)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        data.listingId,
        data.routedFromUserId,
        data.routedToUserId,
        data.routedReason,
        data.attemptedAction,
      ],
    );
  },

  /**
   * Thin delegate so services write audits through the repo boundary — the
   * SQL and the shared writeAuditLog helper stay in one place and the service
   * stays mockable without a real database.
   */
  async recordAudit(db: Executor, entry: AuditEntry): Promise<string> {
    return writeAuditLog(db, entry);
  },

  /**
   * GET /admin/listings — paginated admin approval queue.
   *
   * Returns listings joined with crops and farmer names, with the active
   * counter-offer (if any) embedded so the UI can render the countdown
   * without a second fetch. Uses keyset pagination on (created_at, id) so
   * new rows that arrive mid-scroll don’t cause duplicates.
   */
  async listAdminQueue(
    db: Executor,
    query: ListAdminQueueQuery,
    scope?: ResolvedScope,
  ): Promise<{
    items: unknown[];
    summary: {
      total: number;
      pending: number;
      counterOffered: number;
      approved: number;
      rejected: number;
      expired: number;
    };
    page: { nextCursor: string | null; hasMore: boolean };
  }> {
    const conditions: string[] = ['l.deleted_at IS NULL'];
    const values: unknown[] = [];
    let idx = 1;

    if (scope) {
      const zoneFilter = listingZoneFilter(scope, idx);
      conditions.push(zoneFilter.sql);
      values.push(...zoneFilter.params);
      idx = zoneFilter.nextIndex;
    }

    if (query.status) {
      conditions.push(`l.status = $${idx}`);
      values.push(query.status);
      idx += 1;
    }
    if (query.cropId) {
      conditions.push(`l.crop_id = $${idx}`);
      values.push(query.cropId);
      idx += 1;
    }
    if (query.zoneId) {
      // zone_id lives on farmers, not produce_listings
      conditions.push(`f.zone_id = $${idx}`);
      values.push(query.zoneId);
      idx += 1;
    }

    // Snapshot filtered conditions before adding cursor/limit so summary reflects the whole filter set.
    const filterWhere = `WHERE ${conditions.join(' AND ')}`;
    const filterValues = [...values];

    if (query.cursor) {
      // cursor = base64(createdAt.toISOString() + '|' + id)
      const decoded = Buffer.from(query.cursor, 'base64').toString('utf8');
      const [cursorAt, cursorId] = decoded.split('|');
      if (cursorAt && cursorId) {
        conditions.push(`(l.created_at, l.id) < ($${idx}, $${idx + 1})`);
        values.push(cursorAt, cursorId);
        idx += 2;
      }
    }

    const limit = query.limit + 1; // fetch one extra to detect hasMore
    values.push(limit);

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const res = await db.query<{
      id: string;
      listingNumber: string;
      farmerId: string;
      farmerName: string | null;
      tohfaFarmerId: string | null;
      zoneId: string | null;
      cropId: string;
      cropName: string;
      grade: string;
      quantityKg: string;
      askingPricePerKg: string;
      ceilingPricePerKg: string | null;
      finalPricePerKg: string | null;
      finalQuantityKg: string | null;
      status: string;
      counterRoundsUsed: number;
      activeOfferId: string | null;
      activeOfferRound: number | null;
      activeOfferPrice: string | null;
      activeOfferQty: string | null;
      activeOfferMsg: string | null;
      activeOfferOfferedBy: string | null;
      activeOfferExpiresAt: Date | null;
      activeOfferStatus: string | null;
      rejectionReason: string | null;
      rejectionReasonCode: string | null;
      version: number;
      createdAt: Date;
      updatedAt: Date | null;
    }>(
      `SELECT
        l.id,
        l.listing_number                     AS "listingNumber",
        l.farmer_id                          AS "farmerId",
        u.full_name                          AS "farmerName",
        f.tohfa_farmer_id                    AS "tohfaFarmerId",
        f.zone_id                            AS "zoneId",
        l.crop_id                            AS "cropId",
        c.name                               AS "cropName",
        l.grade,
        l.quantity_kg                        AS "quantityKg",
        l.price_per_kg                       AS "askingPricePerKg",
        fp.ceiling_price                     AS "ceilingPricePerKg",
        l.final_price_per_kg                 AS "finalPricePerKg",
        l.final_quantity_kg                  AS "finalQuantityKg",
        l.status,
        COALESCE(co_counts.cnt, 0)::int      AS "counterRoundsUsed",
        co.id                                AS "activeOfferId",
        co.round                             AS "activeOfferRound",
        co.price_per_kg                      AS "activeOfferPrice",
        co.quantity_kg                       AS "activeOfferQty",
        co.message                           AS "activeOfferMsg",
        co.actor                             AS "activeOfferOfferedBy",
        co.expires_at                        AS "activeOfferExpiresAt",
        co.status                            AS "activeOfferStatus",
        l.rejection_reason                   AS "rejectionReason",
        l.rejection_reason_code              AS "rejectionReasonCode",
        l.version,
        l.created_at                         AS "createdAt",
        l.updated_at                         AS "updatedAt"
       FROM produce_listings l
       JOIN farmers f       ON f.id = l.farmer_id
       JOIN users  u        ON u.id = f.user_id
       JOIN crop_master c   ON c.id = l.crop_id
       LEFT JOIN fair_prices fp ON fp.id = l.fair_price_id
       LEFT JOIN counter_offers co
         ON co.listing_id = l.id AND co.status = 'PENDING'
       LEFT JOIN (
         SELECT listing_id, COUNT(*)::int AS cnt
         FROM counter_offers
         WHERE actor = 'FARMER'
         GROUP BY listing_id
       ) co_counts ON co_counts.listing_id = l.id
       ${where}
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT $${idx}`,
      values,
    );

    const hasMore = res.rows.length > query.limit;
    const rows = hasMore ? res.rows.slice(0, query.limit) : res.rows;
    const lastRow = rows[rows.length - 1];
    const nextCursor = hasMore && lastRow
      ? Buffer.from(`${lastRow.createdAt.toISOString()}|${lastRow.id}`).toString('base64')
      : null;

    const items = rows.map((r) => ({
      id: r.id,
      listingNumber: r.listingNumber,
      farmerId: r.farmerId,
      farmerName: r.farmerName,
      tohfaFarmerId: r.tohfaFarmerId,
      zoneId: r.zoneId,
      cropId: r.cropId,
      cropName: r.cropName,
      grade: r.grade,
      quantityKg: r.quantityKg,
      askingPricePerKg: r.askingPricePerKg,
      ceilingPricePerKg: r.ceilingPricePerKg,
      finalPricePerKg: r.finalPricePerKg,
      finalQuantityKg: r.finalQuantityKg,
      status: r.status,
      counterRoundsUsed: r.counterRoundsUsed,
      activeCounterOffer: r.activeOfferId
        ? {
            id: r.activeOfferId,
            listingId: r.id,
            round: r.activeOfferRound,
            offeredBy: r.activeOfferOfferedBy,
            pricePerKg: r.activeOfferPrice,
            quantityKg: r.activeOfferQty,
            message: r.activeOfferMsg,
            status: r.activeOfferStatus,
            expiresAt: r.activeOfferExpiresAt,
          }
        : null,
      rejectionReason: r.rejectionReason,
      rejectionReasonCode: r.rejectionReasonCode,
      version: r.version,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));

    const summaryRes = await db.query<{
      total: number;
      pending: number;
      counterOffered: number;
      approved: number;
      rejected: number;
      expired: number;
    }>(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE l.status = 'PENDING_APPROVAL')::int AS pending,
              COUNT(*) FILTER (WHERE l.status = 'COUNTER_OFFERED')::int AS "counterOffered",
              COUNT(*) FILTER (WHERE l.status IN ('ACCEPTED', 'FULFILLED'))::int AS approved,
              COUNT(*) FILTER (WHERE l.status = 'REJECTED')::int AS rejected,
              COUNT(*) FILTER (WHERE l.status = 'EXPIRED')::int AS expired
         FROM produce_listings l
         JOIN farmers f ON f.id = l.farmer_id
        ${filterWhere}`,
      filterValues,
    );
    const summary = summaryRes.rows[0] ?? {
      total: 0,
      pending: 0,
      counterOffered: 0,
      approved: 0,
      rejected: 0,
      expired: 0,
    };

    return { items, summary, page: { nextCursor, hasMore } };
  },

  async findAdminQueueItemById(
    db: Executor,
    id: string,
    scope?: ResolvedScope,
  ): Promise<unknown | null> {
    const conditions: string[] = ['l.id = $1', 'l.deleted_at IS NULL'];
    const values: unknown[] = [id];
    if (scope) {
      const zoneFilter = listingZoneFilter(scope, 2);
      conditions.push(zoneFilter.sql);
      values.push(...zoneFilter.params);
    }

    const res = await db.query<{
      id: string;
      listingNumber: string;
      farmerId: string;
      farmerName: string | null;
      tohfaFarmerId: string | null;
      zoneId: string | null;
      cropId: string;
      cropName: string;
      grade: string;
      quantityKg: string;
      askingPricePerKg: string;
      ceilingPricePerKg: string | null;
      finalPricePerKg: string | null;
      finalQuantityKg: string | null;
      status: string;
      counterRoundsUsed: number;
      activeOfferId: string | null;
      activeOfferRound: number | null;
      activeOfferPrice: string | null;
      activeOfferQty: string | null;
      activeOfferMsg: string | null;
      activeOfferOfferedBy: string | null;
      activeOfferExpiresAt: Date | null;
      activeOfferStatus: string | null;
      rejectionReason: string | null;
      rejectionReasonCode: string | null;
      version: number;
      createdAt: Date;
      updatedAt: Date | null;
    }>(
      `SELECT
        l.id,
        l.listing_number                     AS "listingNumber",
        l.farmer_id                          AS "farmerId",
        u.full_name                          AS "farmerName",
        f.tohfa_farmer_id                    AS "tohfaFarmerId",
        f.zone_id                            AS "zoneId",
        l.crop_id                            AS "cropId",
        c.name                               AS "cropName",
        l.grade,
        l.quantity_kg                        AS "quantityKg",
        l.price_per_kg                       AS "askingPricePerKg",
        fp.ceiling_price                     AS "ceilingPricePerKg",
        l.final_price_per_kg                 AS "finalPricePerKg",
        l.final_quantity_kg                  AS "finalQuantityKg",
        l.status,
        COALESCE(co_counts.cnt, 0)::int      AS "counterRoundsUsed",
        co.id                                AS "activeOfferId",
        co.round                             AS "activeOfferRound",
        co.price_per_kg                      AS "activeOfferPrice",
        co.quantity_kg                       AS "activeOfferQty",
        co.message                           AS "activeOfferMsg",
        co.actor                             AS "activeOfferOfferedBy",
        co.expires_at                        AS "activeOfferExpiresAt",
        co.status                            AS "activeOfferStatus",
        l.rejection_reason                   AS "rejectionReason",
        l.rejection_reason_code              AS "rejectionReasonCode",
        l.version,
        l.created_at                         AS "createdAt",
        l.updated_at                         AS "updatedAt"
       FROM produce_listings l
       JOIN farmers f       ON f.id = l.farmer_id
       JOIN users  u        ON u.id = f.user_id
       JOIN crop_master c   ON c.id = l.crop_id
       LEFT JOIN fair_prices fp ON fp.id = l.fair_price_id
       LEFT JOIN counter_offers co
         ON co.listing_id = l.id AND co.status = 'PENDING'
       LEFT JOIN (
         SELECT listing_id, COUNT(*)::int AS cnt
         FROM counter_offers
         WHERE actor = 'FARMER'
         GROUP BY listing_id
       ) co_counts ON co_counts.listing_id = l.id
       WHERE ${conditions.join(' AND ')}
       LIMIT 1`,
      values,
    );

    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      listingNumber: r.listingNumber,
      farmerId: r.farmerId,
      farmerName: r.farmerName,
      tohfaFarmerId: r.tohfaFarmerId,
      zoneId: r.zoneId,
      cropId: r.cropId,
      cropName: r.cropName,
      grade: r.grade,
      quantityKg: r.quantityKg,
      askingPricePerKg: r.askingPricePerKg,
      ceilingPricePerKg: r.ceilingPricePerKg,
      finalPricePerKg: r.finalPricePerKg,
      finalQuantityKg: r.finalQuantityKg,
      status: r.status,
      counterRoundsUsed: r.counterRoundsUsed,
      activeCounterOffer: r.activeOfferId
        ? {
            id: r.activeOfferId,
            listingId: r.id,
            round: r.activeOfferRound,
            offeredBy: r.activeOfferOfferedBy,
            pricePerKg: r.activeOfferPrice,
            quantityKg: r.activeOfferQty,
            message: r.activeOfferMsg,
            status: r.activeOfferStatus,
            expiresAt: r.activeOfferExpiresAt,
          }
        : null,
      rejectionReason: r.rejectionReason,
      rejectionReasonCode: r.rejectionReasonCode,
      version: r.version,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  },

  async findEffectiveFairPrice(
    db: Executor,
    cropId: string,
    grade: string,
    effectiveDate: string,
  ): Promise<FairPriceCeilingLookup | null> {
    const res = await db.query<{
      id: string;
      ceiling_price: string;
      effective_from: string;
      effective_to: string | null;
    }>(
      `SELECT id, ceiling_price::text, effective_from::text, effective_to::text
       FROM fair_prices
       WHERE crop_id = $1
         AND grade = $2
         AND effective_from <= $3::date
         AND (effective_to IS NULL OR effective_to >= $3::date)
       ORDER BY effective_from DESC
       LIMIT 1`,
      [cropId, grade, effectiveDate],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      ceilingPrice: row.ceiling_price,
      effectiveFrom: row.effective_from,
      effectiveTo: row.effective_to,
    };
  },
};

export type CounterOffersRepo = typeof counterOffersRepo;
