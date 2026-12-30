/**
 * Admin farmer directory and profile (BR-108): SQL only.
 *
 * Every read that can reach a farmer of another zone/warehouse takes the caller's scope as a
 * `ScopedWhere` fragment built by the service (numbered from $1) and ANDs it into the WHERE clause,
 * so an out-of-scope farmer is simply not returned. This file decides nothing about who may see
 * what. The sub-resource reads (land, certificates, documents, payout destinations, subscription)
 * take a farmer id the service has already proven visible.
 *
 * The rating tier is resolved IN SQL from `rating_tier_config` (BR-04a) so the directory can filter
 * and page on it. `TIER_JOIN` is the same lookup as `farmRatingsRepo.resolveTierForScore`: the config
 * generation with the latest `effective_from` that is not in the future, then the band
 * `min_score <= score < max_score` (open-ended when `max_score` is null), first by `sort_order`.
 */
import type { Executor } from '../../db/pool.js';
import { CURSOR_TAGS, encodeKeysetCursor, requireKeysetCursor } from '../../http/keysetCursor.js';
import { MICRO_TS_SQL } from '../../http/microTimestamp.js';
import type { ScopedWhere } from '../../rbac/requirePermission.js';
import { LISTING_QUALIFYING_CERT_TYPES } from '../certifications/certifications.schema.js';
import type {
  AdminFarmerCertificationSummary,
  AdminFarmerFarmProfile,
  AdminFarmerFilters,
  AdminFarmerLandLocation,
  AdminFarmerListItem,
  AdminFarmerPayoutDestination,
  AdminFarmerSubscription,
} from './admin-farmers.schema.js';

const TIER_JOIN = `
  LEFT JOIN LATERAL (
    SELECT t.tier_code, t.label
      FROM rating_tier_config t
     WHERE f.overall_rating IS NOT NULL
       AND t.effective_from = (SELECT MAX(effective_from) FROM rating_tier_config WHERE effective_from <= CURRENT_DATE)
       AND f.overall_rating >= t.min_score
       AND (t.max_score IS NULL OR f.overall_rating < t.max_score)
     ORDER BY t.sort_order
     LIMIT 1
  ) rt ON true`;

/** Joins every farmer read needs: the login user, the zone (scope + display) and the tier. */
const FARMER_FROM = `
  FROM farmers f
  JOIN users u ON u.id = f.user_id AND u.deleted_at IS NULL
  LEFT JOIN zones z ON z.id = f.zone_id
  ${TIER_JOIN}`;

interface FarmerBaseRow {
  id: string;
  user_id: string;
  tohfa_farmer_id: string;
  full_name: string;
  mobile: string;
  account_status: string;
  application_status: string;
  kyc_status: string;
  zone_id: string | null;
  zone_code: string | null;
  zone_name: string | null;
  overall_rating: string | null;
  tier_code: string | null;
  tier_label: string | null;
  is_market_blocked: boolean;
  created_at: Date;
}

const BASE_COLUMNS = `
  f.id, f.user_id, f.tohfa_farmer_id, u.full_name, u.mobile, u.status AS account_status,
  f.application_status::text AS application_status, f.kyc_status::text AS kyc_status,
  z.id AS zone_id, z.code AS zone_code, z.name AS zone_name,
  f.overall_rating::text AS overall_rating, rt.tier_code, rt.label AS tier_label,
  f.is_market_blocked, f.created_at`;

/** Profile fields as stored. `aadhaarLast4` is the only Aadhaar value this module ever reads. */
export interface FarmerProfileRow {
  id: string;
  userId: string;
  tohfaFarmerId: string;
  fullName: string;
  mobile: string;
  email: string | null;
  accountStatus: string;
  applicationStatus: string;
  kycStatus: string;
  zone: { id: string; code: string; name: string } | null;
  aadhaarLast4: string | null;
  dob: string | null;
  gender: string | null;
  farmingExperienceYears: number | null;
  farmingType: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  village: string | null;
  taluk: string | null;
  district: string;
  pincode: string | null;
  isMarketBlocked: boolean;
  marketBlockReason: string | null;
  overallRating: number | null;
  ratingTier: { code: string; label: string } | null;
  approvedAt: Date | null;
  createdAt: Date;
}

export interface FarmerDocumentRow {
  id: string;
  farmerId: string;
  docType: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number | null;
  isMandatory: boolean;
  verificationStatus: string;
  verifiedBy: string | null;
  verifiedAt: Date | null;
  rejectReason: string | null;
  createdAt: Date;
}

/** Columns of `users` the profile edit may write. */
export interface UserPatch {
  fullName?: string;
  email?: string | null;
  mobile?: string;
}

/** Columns of `farmers` the profile edit may write. */
export interface FarmerPatch {
  dob?: string | null;
  gender?: string | null;
  farmingExperienceYears?: number | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  village?: string | null;
  taluk?: string | null;
  district?: string;
  pincode?: string | null;
  aadhaarLast4?: string;
}

export interface ListArgs {
  filters: AdminFarmerFilters;
  /** Scope fragment from the service, numbered from $1. */
  scope: ScopedWhere;
  limit: number;
  cursor?: string | undefined;
}

export interface ListResult {
  items: AdminFarmerListItem[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface FarmerSummaryResult {
  totalFarmers: number;
  pendingApplications: number;
  activeFarmers: number;
  deactivatedFarmers: number;
  inactiveFarmers: number;
  expiredCertifications: number;
  activeSubscriptions: number;
  approvalInbox: number;
  /** BR-313: live farmers with no zone, inside the caller's scope (always present, 0 when none). */
  unassignedFarmers: number;
  /** BR-313: every live zone in the caller's scope, active or not. */
  zones: Array<{
    id: string;
    code: string;
    name: string;
    isActive: boolean;
    count: number;
    ratio: number;
    /** farmers.kyc_status = 'VERIFIED' */
    verifiedCount: number;
    /** farmers.kyc_status = 'PENDING' (REJECTED is in neither bucket) */
    pendingCount: number;
    /** farmers.farming_type, trimmed and upper-cased; null = not recorded. Sums to `count`. */
    farmingTypes: Array<{ type: string | null; count: number }>;
  }>;
}

export interface AdminFarmersRepo {
  list(db: Executor, args: ListArgs): Promise<ListResult>;
  /**
   * `scope` confines farmers (columns `f.*`, `z.warehouse_id`); `zoneScope` confines the zone list
   * (columns `z.id`, `z.warehouse_id`) so a zone outside the caller's scope is absent (BR-313).
   */
  getSummary(db: Executor, scope: ScopedWhere, zoneScope: ScopedWhere): Promise<FarmerSummaryResult>;
  /** The farmer's profile if it exists, is live and is inside `scope`; null otherwise. */
  findProfile(db: Executor, farmerId: string, scope: ScopedWhere): Promise<FarmerProfileRow | null>;
  /** True when the farmer exists, is live and is inside `scope`. */
  isVisible(db: Executor, farmerId: string, scope: ScopedWhere): Promise<boolean>;
  /** Row-locks the farmer and its user for an edit (FOR UPDATE), inside `scope`. */
  lockFarmer(db: Executor, farmerId: string, scope: ScopedWhere): Promise<boolean>;
  findLandLocations(db: Executor, farmerId: string): Promise<AdminFarmerLandLocation[]>;
  /** BR-108h: farm count, total area, crop names and water sources of the farmer's live farms. */
  findFarmProfile(db: Executor, farmerId: string): Promise<AdminFarmerFarmProfile>;
  findCertificationSummary(db: Executor, farmerId: string): Promise<AdminFarmerCertificationSummary>;
  updateUser(db: Executor, userId: string, patch: UserPatch): Promise<void>;
  updateFarmer(db: Executor, farmerId: string, patch: FarmerPatch): Promise<void>;
  listDocuments(db: Executor, farmerId: string): Promise<FarmerDocumentRow[]>;
  /** The farmer's live document, row-locked for the verification decision; null if not the farmer's. */
  findDocumentForUpdate(db: Executor, farmerId: string, documentId: string): Promise<FarmerDocumentRow | null>;
  markDocumentVerified(db: Executor, documentId: string, verifiedBy: string): Promise<FarmerDocumentRow>;
  listPayoutDestinations(db: Executor, farmerId: string): Promise<AdminFarmerPayoutDestination[]>;
  findCurrentSubscription(db: Executor, farmerId: string): Promise<AdminFarmerSubscription['current']>;
  extendSubscription?(
    db: Executor,
    farmerId: string,
    params: { months?: number | undefined; periodEnd?: string | undefined; actorId: string; reason: string },
  ): Promise<string>;
  waiveSubscription?(
    db: Executor,
    farmerId: string,
    params: { tier: 'FREE' | 'PAID'; months: number; periodEnd?: string | undefined; actorId: string; reason: string },
  ): Promise<string>;
  /** `system_config.value` (parsed JSON) for `key`, or undefined when no row exists. */
  getConfig(db: Executor, key: string): Promise<unknown>;
  updateFarmerStatus(
    db: Executor,
    farmerId: string,
    params: {
      userStatus: 'ACTIVE' | 'DISABLED';
      isActive: boolean;
      isMarketBlocked: boolean;
      marketBlockReason: string | null;
      actorId: string;
      reason: string;
      isReactivation?: boolean;
    },
  ): Promise<void>;
  createFarmer(
    db: Executor,
    params: {
      fullName: string;
      mobile: string;
      email?: string | null | undefined;
      zoneId: string;
      village: string;
      taluk?: string | null | undefined;
      district: string;
      pincode?: string | null | undefined;
      aadhaarLast4?: string | null | undefined;
      farmingExperienceYears?: number | null | undefined;
      addressLine1?: string | null | undefined;
    },
  ): Promise<string>;
}

/** Shift a `scopedWhere` fragment so its placeholders start at `startIndex`. */
function renumber(scope: ScopedWhere, startIndex: number): ScopedWhere {
  if (scope.params.length === 0) return { ...scope, nextIndex: startIndex };
  let next = startIndex;
  const sql = scope.sql.replace(/\$(\d+)/g, () => `$${next++}`);
  return { sql, params: scope.params, nextIndex: next };
}

/** `%`, `_` and `\` in user input are literals, not wildcards. */
function likePattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

const toNumber = (value: string | number | null): number | null => (value === null ? null : Number(value));

function zoneOf(row: FarmerBaseRow): FarmerProfileRow['zone'] {
  return row.zone_id === null ? null : { id: row.zone_id, code: row.zone_code ?? '', name: row.zone_name ?? '' };
}

function tierOf(row: FarmerBaseRow): FarmerProfileRow['ratingTier'] {
  return row.tier_code === null ? null : { code: row.tier_code, label: row.tier_label ?? row.tier_code };
}

function toListItem(
  row: FarmerBaseRow & { land_location_count: number; village: string | null; farming_type: string | null; area_acres: string | null },
): AdminFarmerListItem {
  return {
    id: row.id,
    tohfaFarmerId: row.tohfa_farmer_id,
    fullName: row.full_name,
    mobile: row.mobile,
    accountStatus: row.account_status as AdminFarmerListItem['accountStatus'],
    applicationStatus: row.application_status as AdminFarmerListItem['applicationStatus'],
    kycStatus: row.kyc_status as AdminFarmerListItem['kycStatus'],
    zone: zoneOf(row),
    overallRating: toNumber(row.overall_rating),
    ratingTier: tierOf(row) as AdminFarmerListItem['ratingTier'],
    landLocationCount: row.land_location_count,
    isMarketBlocked: row.is_market_blocked,
    createdAt: row.created_at.toISOString(),
    village: row.village,
    farmingType: row.farming_type,
    areaAcres: row.area_acres,
  };
}

const DOCUMENT_COLUMNS = `
  id, farmer_id, doc_type, storage_key, mime_type, size_bytes::text AS size_bytes, is_mandatory,
  verification_status::text AS verification_status, verified_by, verified_at, reject_reason, created_at`;

interface DocumentDbRow {
  id: string;
  farmer_id: string;
  doc_type: string;
  storage_key: string;
  mime_type: string;
  size_bytes: string | null;
  is_mandatory: boolean;
  verification_status: string;
  verified_by: string | null;
  verified_at: Date | null;
  reject_reason: string | null;
  created_at: Date;
}

function toDocument(row: DocumentDbRow): FarmerDocumentRow {
  return {
    id: row.id,
    farmerId: row.farmer_id,
    docType: row.doc_type,
    storageKey: row.storage_key,
    mimeType: row.mime_type,
    sizeBytes: toNumber(row.size_bytes),
    isMandatory: row.is_mandatory,
    verificationStatus: row.verification_status,
    verifiedBy: row.verified_by,
    verifiedAt: row.verified_at,
    rejectReason: row.reject_reason,
    createdAt: row.created_at,
  };
}

/** Patch key -> column. Only these columns can ever be written by the profile edit. */
const USER_COLUMNS: Record<keyof UserPatch, string> = { fullName: 'full_name', email: 'email', mobile: 'mobile' };
const FARMER_COLUMNS: Record<keyof FarmerPatch, string> = {
  dob: 'dob',
  gender: 'gender',
  farmingExperienceYears: 'farming_experience_years',
  addressLine1: 'address_line1',
  addressLine2: 'address_line2',
  village: 'village',
  taluk: 'taluk',
  district: 'district',
  pincode: 'pincode',
  aadhaarLast4: 'aadhaar_last4',
};

async function updateColumns(
  db: Executor,
  table: 'users' | 'farmers',
  id: string,
  patch: Record<string, unknown>,
  columns: Record<string, string>,
): Promise<void> {
  const params: unknown[] = [id];
  const sets: string[] = [];
  for (const [key, value] of Object.entries(patch)) {
    const column = columns[key];
    if (column === undefined || value === undefined) continue;
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  }
  if (sets.length === 0) return;
  await db.query(`UPDATE ${table} SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, params);
}

export const adminFarmersRepo: AdminFarmersRepo = {
  async list(db, { filters, scope, limit, cursor }) {
    const scoped = renumber(scope, 1);
    const params: unknown[] = [...scoped.params];
    const conditions = ['f.deleted_at IS NULL', scoped.sql];

    if (filters.q !== undefined) {
      params.push(likePattern(filters.q));
      conditions.push(
        `(u.full_name ILIKE $${params.length} ESCAPE '\\' OR u.mobile ILIKE $${params.length} ESCAPE '\\' OR f.tohfa_farmer_id ILIKE $${params.length} ESCAPE '\\' OR z.name ILIKE $${params.length} ESCAPE '\\')`,
      );
    }
    if (filters.status !== undefined) {
      params.push(filters.status);
      conditions.push(`u.status = $${params.length}`);
    }
    if (filters.zoneId !== undefined) {
      params.push(filters.zoneId);
      conditions.push(`f.zone_id = $${params.length}::uuid`);
    }
    if (filters.ratingTier !== undefined) {
      params.push(filters.ratingTier);
      conditions.push(`rt.tier_code = $${params.length}`);
    }
    if (cursor !== undefined && cursor.length > 0) {
      // Keyset on (created_at, id), matching the ORDER BY (http/keysetCursor.ts).
      const after = requireKeysetCursor(CURSOR_TAGS.adminFarmers, cursor);
      params.push(after.ts, after.id);
      conditions.push(`(f.created_at, f.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }
    params.push(limit + 1);

    const result = await db.query<
      FarmerBaseRow & {
        land_location_count: number;
        village: string | null;
        farming_type: string | null;
        area_acres: string | null;
        cursor_ts: string;
      }
    >(
      `SELECT ${BASE_COLUMNS},
              (SELECT count(*)::int FROM farms fm WHERE fm.farmer_id = f.id AND fm.deleted_at IS NULL) AS land_location_count,
              f.village, f.farming_type,
              (SELECT ROUND(SUM(fm.area_acres), 2)::text FROM farms fm WHERE fm.farmer_id = f.id AND fm.deleted_at IS NULL) AS area_acres,
              ${MICRO_TS_SQL('f.created_at')} AS cursor_ts
         ${FARMER_FROM}
        WHERE ${conditions.join(' AND ')}
        ORDER BY f.created_at DESC, f.id DESC
        LIMIT $${params.length}`,
      params,
    );

    const hasMore = result.rows.length > limit;
    const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
    const last = rows[rows.length - 1];
    const nextCursor =
      hasMore && last !== undefined ? encodeKeysetCursor(CURSOR_TAGS.adminFarmers, { ts: last.cursor_ts, id: last.id }) : null;
    return { items: rows.map(toListItem), nextCursor, hasMore };
  },

  async findProfile(db, farmerId, scope) {
    const scoped = renumber(scope, 2);
    const result = await db.query<
      FarmerBaseRow & {
        email: string | null;
        aadhaar_last4: string | null;
        dob: string | null;
        gender: string | null;
        farming_experience_years: number | null;
        farming_type: string | null;
        address_line1: string | null;
        address_line2: string | null;
        village: string | null;
        taluk: string | null;
        district: string;
        pincode: string | null;
        market_block_reason: string | null;
        approved_at: Date | null;
      }
    >(
      `SELECT ${BASE_COLUMNS}, u.email, f.aadhaar_last4, f.dob::text AS dob, f.gender, f.farming_experience_years, f.farming_type,
              f.address_line1, f.address_line2, f.village, f.taluk, f.district, f.pincode,
              f.market_block_reason, f.approved_at
         ${FARMER_FROM}
        WHERE f.id = $1 AND f.deleted_at IS NULL AND ${scoped.sql}`,
      [farmerId, ...scoped.params],
    );
    const row = result.rows[0];
    if (row === undefined) return null;
    return {
      id: row.id,
      userId: row.user_id,
      tohfaFarmerId: row.tohfa_farmer_id,
      fullName: row.full_name,
      mobile: row.mobile,
      email: row.email,
      accountStatus: row.account_status,
      applicationStatus: row.application_status,
      kycStatus: row.kyc_status,
      zone: zoneOf(row),
      aadhaarLast4: row.aadhaar_last4,
      dob: row.dob,
      gender: row.gender,
      farmingExperienceYears: row.farming_experience_years,
      farmingType: row.farming_type,
      addressLine1: row.address_line1,
      addressLine2: row.address_line2,
      village: row.village,
      taluk: row.taluk,
      district: row.district,
      pincode: row.pincode,
      isMarketBlocked: row.is_market_blocked,
      marketBlockReason: row.market_block_reason,
      overallRating: toNumber(row.overall_rating),
      ratingTier: tierOf(row),
      approvedAt: row.approved_at,
      createdAt: row.created_at,
    };
  },

  async isVisible(db, farmerId, scope) {
    const scoped = renumber(scope, 2);
    const result = await db.query(
      `SELECT 1
         FROM farmers f
         JOIN users u ON u.id = f.user_id AND u.deleted_at IS NULL
         LEFT JOIN zones z ON z.id = f.zone_id
        WHERE f.id = $1 AND f.deleted_at IS NULL AND ${scoped.sql}`,
      [farmerId, ...scoped.params],
    );
    return result.rows.length > 0;
  },

  async lockFarmer(db, farmerId, scope) {
    const scoped = renumber(scope, 2);
    // The zone join is only for the scope predicate; it is outer, so it is not locked.
    const result = await db.query(
      `SELECT 1
         FROM farmers f
         JOIN users u ON u.id = f.user_id AND u.deleted_at IS NULL
         LEFT JOIN zones z ON z.id = f.zone_id
        WHERE f.id = $1 AND f.deleted_at IS NULL AND ${scoped.sql}
          FOR UPDATE OF f, u`,
      [farmerId, ...scoped.params],
    );
    return result.rows.length > 0;
  },

  async findLandLocations(db, farmerId) {
    const result = await db.query<{
      id: string;
      name: string;
      survey_number: string | null;
      area_acres: string | null;
      address: string | null;
      village: string | null;
      taluk: string | null;
      district: string;
      centroid_lat: string | null;
      centroid_lng: string | null;
      has_boundary: boolean;
      boundary_geojson: Record<string, unknown> | null;
      is_primary: boolean;
      created_at: Date;
      water_sources: string[];
      notes: string | null;
      boundary_area_acres: string | null;
      plots: Array<{
        id: string;
        name: string;
        areaAcres: number | null;
        soilType: string | null;
        irrigationType: string | null;
        sunExposure: string | null;
      }>;
    }>(
      `SELECT fm.id, fm.name, fm.survey_number, fm.area_acres::text AS area_acres, fm.address, fm.village,
              fm.taluk, fm.district, fm.centroid_lat::text AS centroid_lat, fm.centroid_lng::text AS centroid_lng,
              fm.boundary IS NOT NULL AS has_boundary, ST_AsGeoJSON(fm.boundary)::json AS boundary_geojson,
              fm.is_primary, fm.created_at,
              -- BR-108i: trimmed, blanks dropped, recorded order kept (the farmer's own list).
              ARRAY(SELECT btrim(ws.v) FROM unnest(fm.water_sources) WITH ORDINALITY AS ws(v, n)
                     WHERE btrim(ws.v) <> '' ORDER BY ws.n) AS water_sources,
              NULLIF(btrim(fm.notes), '') AS notes,
              fm.boundary_area_acres::text AS boundary_area_acres,
              COALESCE((
                SELECT json_agg(json_build_object(
                         'id', p.id, 'name', p.name, 'areaAcres', p.area_acres, 'soilType', p.soil_type,
                         'irrigationType', p.irrigation_type, 'sunExposure', p.sun_exposure)
                       ORDER BY p.created_at, p.id)
                  FROM plots p
                 WHERE p.farm_id = fm.id AND p.deleted_at IS NULL
              ), '[]'::json) AS plots
         FROM farms fm
        WHERE fm.farmer_id = $1 AND fm.deleted_at IS NULL
        ORDER BY fm.is_primary DESC, fm.created_at, fm.id`,
      [farmerId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      surveyNumber: row.survey_number,
      areaAcres: toNumber(row.area_acres),
      address: row.address,
      village: row.village,
      taluk: row.taluk,
      district: row.district,
      centroid:
        row.centroid_lat === null || row.centroid_lng === null
          ? null
          : { lat: Number(row.centroid_lat), lng: Number(row.centroid_lng) },
      hasBoundary: row.has_boundary,
      boundary: row.boundary_geojson ?? null,
      isPrimary: row.is_primary,
      createdAt: row.created_at.toISOString(),
      waterSources: row.water_sources,
      notes: row.notes,
      boundaryAreaAcres: toNumber(row.boundary_area_acres),
      plots: row.plots.map((plot) => ({ ...plot, areaAcres: toNumber(plot.areaAcres) })),
    }));
  },

  async findFarmProfile(db, farmerId) {
    // BR-108h. Only live rows: a deleted farm, plot or planting is not part of the farm today,
    // and a FAILED planting is not something the farm grows. Selects no name, survey number,
    // centroid or boundary, so none can leak into the summary.
    const result = await db.query<{
      farm_count: number;
      total_area_acres: string | null;
      crop_names: string[];
      water_sources: string[];
    }>(
      `WITH live AS (
         SELECT fm.id, fm.area_acres, fm.water_sources
           FROM farms fm
          WHERE fm.farmer_id = $1 AND fm.deleted_at IS NULL
       )
       SELECT (SELECT count(*)::int FROM live) AS farm_count,
              (SELECT sum(area_acres)::text FROM live) AS total_area_acres,
              COALESCE((
                SELECT array_agg(c.name ORDER BY c.name)
                  FROM (SELECT DISTINCT cm.name
                          FROM live
                          JOIN plots p ON p.farm_id = live.id AND p.deleted_at IS NULL
                          JOIN farm_crops fc ON fc.plot_id = p.id AND fc.deleted_at IS NULL AND fc.status <> 'FAILED'
                          JOIN crop_master cm ON cm.id = fc.crop_id) c
              ), '{}'::text[]) AS crop_names,
              COALESCE((
                SELECT array_agg(w.source ORDER BY w.source)
                  FROM (SELECT DISTINCT btrim(ws) AS source
                          FROM live CROSS JOIN LATERAL unnest(live.water_sources) AS ws
                         WHERE btrim(ws) <> '') w
              ), '{}'::text[]) AS water_sources`,
      [farmerId],
    );
    const row = result.rows[0]!;
    return {
      farmCount: row.farm_count,
      totalAreaAcres: toNumber(row.total_area_acres),
      cropNames: row.crop_names,
      waterSources: row.water_sources,
    };
  },

  async findCertificationSummary(db, farmerId) {
    // "Today" is the Asia/Kolkata date, as everywhere certificates are judged (certifications.repo.ts).
    const result = await db.query<{
      total: number;
      verified_current: number;
      verified_expired: number;
      unverified: number;
      rejected: number;
      expired: number;
      qualifying: number;
      next_qualifying_expiry: string | null;
    }>(
      `WITH today AS (SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date AS d)
       SELECT count(*)::int AS total,
              -- VERIFIED is split on expiry so a lapsed verified certificate is never reported as
              -- live (BR-108c). A certificate expiring today is still current, as in BR-02.
              -- expires_on is NOT NULL today; a NULL would be treated as non-expiring.
              count(*) FILTER (WHERE c.verification_status = 'VERIFIED'
                                 AND (c.expires_on IS NULL OR c.expires_on >= today.d))::int AS verified_current,
              count(*) FILTER (WHERE c.verification_status = 'VERIFIED' AND c.expires_on < today.d)::int AS verified_expired,
              count(*) FILTER (WHERE c.verification_status = 'UNVERIFIED')::int AS unverified,
              count(*) FILTER (WHERE c.verification_status = 'REJECTED')::int AS rejected,
              -- Any status: deliberately overlaps the buckets above.
              count(*) FILTER (WHERE c.expires_on < today.d)::int AS expired,
              count(*) FILTER (WHERE c.verification_status = 'VERIFIED' AND c.expires_on >= today.d
                                 AND c.cert_type::text = ANY($2::text[]))::int AS qualifying,
              (min(c.expires_on) FILTER (WHERE c.verification_status = 'VERIFIED' AND c.expires_on >= today.d
                                           AND c.cert_type::text = ANY($2::text[])))::text AS next_qualifying_expiry
         FROM certifications c, today
        WHERE c.farmer_id = $1 AND c.deleted_at IS NULL`,
      [farmerId, LISTING_QUALIFYING_CERT_TYPES],
    );
    const row = result.rows[0]!;
    return {
      total: row.total,
      verified: row.verified_current + row.verified_expired,
      verifiedCurrent: row.verified_current,
      verifiedExpired: row.verified_expired,
      unverified: row.unverified,
      rejected: row.rejected,
      expired: row.expired,
      qualifying: row.qualifying,
      nextQualifyingExpiry: row.next_qualifying_expiry,
    };
  },

  async updateUser(db, userId, patch) {
    await updateColumns(db, 'users', userId, patch as Record<string, unknown>, USER_COLUMNS);
  },

  async updateFarmer(db, farmerId, patch) {
    await updateColumns(db, 'farmers', farmerId, patch as Record<string, unknown>, FARMER_COLUMNS);
  },

  async listDocuments(db, farmerId) {
    const result = await db.query<DocumentDbRow>(
      `SELECT ${DOCUMENT_COLUMNS}
         FROM farmer_documents
        WHERE farmer_id = $1 AND deleted_at IS NULL
        ORDER BY created_at, id`,
      [farmerId],
    );
    return result.rows.map(toDocument);
  },

  async findDocumentForUpdate(db, farmerId, documentId) {
    const result = await db.query<DocumentDbRow>(
      `SELECT ${DOCUMENT_COLUMNS}
         FROM farmer_documents
        WHERE id = $1 AND farmer_id = $2 AND deleted_at IS NULL
          FOR UPDATE`,
      [documentId, farmerId],
    );
    const row = result.rows[0];
    return row === undefined ? null : toDocument(row);
  },

  async markDocumentVerified(db, documentId, verifiedBy) {
    const result = await db.query<DocumentDbRow>(
      `UPDATE farmer_documents
          SET verification_status = 'VERIFIED', verified_by = $2, verified_at = now(), reject_reason = NULL,
              updated_at = now()
        WHERE id = $1
        RETURNING ${DOCUMENT_COLUMNS}`,
      [documentId, verifiedBy],
    );
    return toDocument(result.rows[0]!);
  },

  async listPayoutDestinations(db, farmerId) {
    // account_number_token is deliberately not selected: it never leaves the database (BR-53a).
    const result = await db.query<{
      id: string;
      account_holder_name: string;
      account_number_last4: string | null;
      ifsc: string | null;
      bank_name: string | null;
      branch_name: string | null;
      upi_vpa: string | null;
      is_verified: boolean;
      is_default: boolean;
      created_at: Date;
    }>(
      `SELECT id, account_holder_name, account_number_last4, ifsc, bank_name, branch_name, upi_vpa,
              is_verified, is_default, created_at
         FROM farmer_bank_accounts
        WHERE farmer_id = $1 AND deleted_at IS NULL
        ORDER BY is_default DESC, created_at DESC, id DESC`,
      [farmerId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      kind: row.upi_vpa !== null ? ('UPI' as const) : ('BANK' as const),
      accountHolderName: row.account_holder_name,
      accountNumberLast4: row.account_number_last4,
      ifsc: row.ifsc,
      bankName: row.bank_name,
      branchName: row.branch_name,
      upiVpa: row.upi_vpa,
      isVerified: row.is_verified,
      isDefault: row.is_default,
      createdAt: row.created_at.toISOString(),
    }));
  },

  async findCurrentSubscription(db, farmerId) {
    const result = await db.query<{ tier: string; status: string; period_start: string; period_end: string }>(
      `SELECT tier, status, period_start::text AS period_start, period_end::text AS period_end
         FROM farmer_subscriptions
        WHERE farmer_id = $1
        ORDER BY (status IN ('ACTIVE', 'WAIVED')) DESC, period_end DESC, created_at DESC
        LIMIT 1`,
      [farmerId],
    );
    const row = result.rows[0];
    if (row === undefined) return null;
    return {
      tier: row.tier as 'FREE' | 'PAID',
      status: row.status as 'ACTIVE' | 'EXPIRED' | 'CANCELLED' | 'WAIVED',
      periodStart: row.period_start,
      periodEnd: row.period_end,
    };
  },

  async extendSubscription(db, farmerId, params) {
    const existing = await db.query<{ id: string; period_end: string }>(
      `SELECT id, period_end::text AS period_end
         FROM farmer_subscriptions
        WHERE farmer_id = $1 AND status IN ('ACTIVE', 'WAIVED')
        ORDER BY period_end DESC, created_at DESC
        LIMIT 1`,
      [farmerId],
    );

    const row = existing.rows[0];
    if (row !== undefined) {
      const updated = await db.query<{ id: string }>(
        `UPDATE farmer_subscriptions
            SET period_end = COALESCE($2::date, (GREATEST(period_end, CURRENT_DATE) + ($3 || ' months')::interval)::date),
                updated_at = now()
          WHERE id = $1
          RETURNING id`,
        [row.id, params.periodEnd ?? null, params.months ?? 1],
      );
      return updated.rows[0]!.id;
    }

    await db.query(
      `UPDATE farmer_subscriptions SET status = 'EXPIRED', updated_at = now() WHERE farmer_id = $1 AND status = 'ACTIVE'`,
      [farmerId],
    );
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO farmer_subscriptions (farmer_id, tier, amount, period_start, period_end, status)
       VALUES (
         $1, 'PAID', 0, CURRENT_DATE,
         COALESCE($2::date, (CURRENT_DATE + ($3 || ' months')::interval)::date),
         'ACTIVE'
       )
       RETURNING id`,
      [farmerId, params.periodEnd ?? null, params.months ?? 1],
    );
    return inserted.rows[0]!.id;
  },

  async waiveSubscription(db, farmerId, params) {
    await db.query(
      `UPDATE farmer_subscriptions
          SET status = 'EXPIRED', updated_at = now()
        WHERE farmer_id = $1 AND status = 'ACTIVE'`,
      [farmerId],
    );
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO farmer_subscriptions (farmer_id, tier, amount, period_start, period_end, status, waived_by, waived_reason)
       VALUES (
         $1, $2, 0, CURRENT_DATE,
         COALESCE($3::date, (CURRENT_DATE + ($4 || ' months')::interval)::date),
         'WAIVED', $5, $6
       )
       RETURNING id`,
      [farmerId, params.tier, params.periodEnd ?? null, params.months, params.actorId, params.reason],
    );
    return inserted.rows[0]!.id;
  },

  async getConfig(db, key) {
    const result = await db.query<{ value: unknown }>(`SELECT value FROM system_config WHERE key = $1`, [key]);
    return result.rows[0]?.value;
  },

  async getSummary(db, scope, zoneScope) {
    const scoped = renumber(scope, 1);
    const params: unknown[] = [...scoped.params];
    const zoneScoped = renumber(zoneScope, 1);

    // 1. Farmer status counts
    const farmersCountsResult = await db.query<{
      total_farmers: string;
      active_farmers: string;
      deactivated_farmers: string;
      inactive_farmers: string;
      unassigned_farmers: string;
    }>(
      `SELECT
         COUNT(*)::text AS total_farmers,
         COUNT(*) FILTER (WHERE f.zone_id IS NULL)::text AS unassigned_farmers,
         COUNT(*) FILTER (WHERE u.status = 'ACTIVE')::text AS active_farmers,
         COUNT(*) FILTER (WHERE u.status = 'DISABLED')::text AS deactivated_farmers,
         COUNT(*) FILTER (WHERE u.status = 'PENDING')::text AS inactive_farmers
       FROM farmers f
       JOIN users u ON u.id = f.user_id AND u.deleted_at IS NULL
       LEFT JOIN zones z ON z.id = f.zone_id
       WHERE f.deleted_at IS NULL AND ${scoped.sql}`,
      params,
    );

    // 2. Pending applications & Approval inbox
    const applicationsResult = await db.query<{
      pending_applications: string;
      approval_inbox: string;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE status NOT IN ('APPROVED', 'REJECTED') AND is_draft = false)::text AS pending_applications,
         COUNT(*) FILTER (WHERE status IN ('SUBMITTED', 'DOCS_REVIEW') AND is_draft = false)::text AS approval_inbox
       FROM farmer_applications
       WHERE deleted_at IS NULL`,
    );

    // 3. Expired certifications
    const certsResult = await db.query<{ expired_certifications: string }>(
      `SELECT
         COUNT(*)::text AS expired_certifications
       FROM certifications c
       JOIN farmers f ON f.id = c.farmer_id AND f.deleted_at IS NULL
       WHERE c.expires_on < CURRENT_DATE`,
    );

    // 4. Active subscriptions
    const subsResult = await db.query<{ active_subscriptions: string }>(
      `SELECT
         COUNT(*)::text AS active_subscriptions
       FROM farmer_subscriptions s
       JOIN farmers f ON f.id = s.farmer_id AND f.deleted_at IS NULL
       WHERE s.status = 'ACTIVE'`,
    );

    // 5. Zone breakdown (BR-313). Every live zone in the caller's scope, active or not, so the
    // per-zone counts add up to the farmer total. Farmers are the same live farmers (live user)
    // the totals above count.
    const zonesResult = await db.query<{
      id: string;
      code: string;
      name: string;
      is_active: boolean;
      farmer_count: string;
      verified_count: string;
      pending_count: string;
    }>(
      `SELECT
         z.id,
         z.code,
         z.name,
         z.is_active,
         COUNT(f.id)::text AS farmer_count,
         COUNT(f.id) FILTER (WHERE f.kyc_status = 'VERIFIED')::text AS verified_count,
         COUNT(f.id) FILTER (WHERE f.kyc_status = 'PENDING')::text AS pending_count
       FROM zones z
       LEFT JOIN (
         farmers f
         JOIN users fu ON fu.id = f.user_id AND fu.deleted_at IS NULL
       ) ON f.zone_id = z.id AND f.deleted_at IS NULL
       WHERE z.deleted_at IS NULL AND ${zoneScoped.sql}
       GROUP BY z.id, z.code, z.name, z.is_active
       ORDER BY COUNT(f.id) DESC, z.name ASC`,
      zoneScoped.params,
    );

    // 6. Farming-type breakdown per zone. farming_type is free text captured at registration
    // ('Organic', 'ORGANIC', 'Natural'...), so it is grouped trimmed and upper-cased; blank = null.
    const typesResult = await db.query<{ zone_id: string; farming_type: string | null; type_count: string }>(
      `SELECT
         f.zone_id,
         NULLIF(UPPER(BTRIM(f.farming_type)), '') AS farming_type,
         COUNT(*)::text AS type_count
       FROM farmers f
       JOIN users fu ON fu.id = f.user_id AND fu.deleted_at IS NULL
       JOIN zones z ON z.id = f.zone_id AND z.deleted_at IS NULL
       WHERE f.deleted_at IS NULL AND ${zoneScoped.sql}
       GROUP BY f.zone_id, NULLIF(UPPER(BTRIM(f.farming_type)), '')
       ORDER BY COUNT(*) DESC, 2 ASC NULLS LAST`,
      zoneScoped.params,
    );
    const typesByZone = new Map<string, Array<{ type: string | null; count: number }>>();
    for (const r of typesResult.rows) {
      const list = typesByZone.get(r.zone_id) ?? [];
      list.push({ type: r.farming_type, count: parseInt(r.type_count, 10) });
      typesByZone.set(r.zone_id, list);
    }

    const fRow = farmersCountsResult.rows[0];
    const appRow = applicationsResult.rows[0];
    const certRow = certsResult.rows[0];
    const subRow = subsResult.rows[0];

    const totalFarmers = parseInt(fRow?.total_farmers ?? '0', 10);
    const zones = zonesResult.rows.map((r) => {
      const count = parseInt(r.farmer_count, 10);
      return {
        id: r.id,
        code: r.code,
        name: r.name,
        isActive: r.is_active,
        count,
        ratio: totalFarmers > 0 ? Number((count / totalFarmers).toFixed(2)) : 0,
        verifiedCount: parseInt(r.verified_count, 10),
        pendingCount: parseInt(r.pending_count, 10),
        farmingTypes: typesByZone.get(r.id) ?? [],
      };
    });

    return {
      totalFarmers,
      pendingApplications: parseInt(appRow?.pending_applications ?? '0', 10),
      activeFarmers: parseInt(fRow?.active_farmers ?? '0', 10),
      deactivatedFarmers: parseInt(fRow?.deactivated_farmers ?? '0', 10),
      inactiveFarmers: parseInt(fRow?.inactive_farmers ?? '0', 10),
      expiredCertifications: parseInt(certRow?.expired_certifications ?? '0', 10),
      activeSubscriptions: parseInt(subRow?.active_subscriptions ?? '0', 10),
      approvalInbox: parseInt(appRow?.approval_inbox ?? '0', 10),
      unassignedFarmers: parseInt(fRow?.unassigned_farmers ?? '0', 10),
      zones,
    };
  },

  async updateFarmerStatus(db, farmerId, params) {
    if (params.isReactivation) {
      await db.query(
        `UPDATE users
            SET status = 'ACTIVE',
                reactivated_at = now(),
                reactivated_by = $2,
                updated_at = now()
          WHERE id = (SELECT user_id FROM farmers WHERE id = $1)`,
        [farmerId, params.actorId],
      );
    } else {
      await db.query(
        `UPDATE users
            SET status = 'DISABLED',
                disabled_at = now(),
                disabled_by = $2,
                disabled_reason = $3,
                updated_at = now()
          WHERE id = (SELECT user_id FROM farmers WHERE id = $1)`,
        [farmerId, params.actorId, params.reason],
      );
    }

    await db.query(
      `UPDATE farmers
          SET is_market_blocked = $2,
              market_block_reason = $3,
              updated_at = now()
        WHERE id = $1`,
      [farmerId, params.isMarketBlocked, params.marketBlockReason],
    );

    // BR-238 (D8): disabling/deactivating cascades to pending listings,
    // counter-offers on those listings, and pending payouts in the same tx.
    if (!params.isReactivation) {
      const rejectReason = `Account disabled: ${params.reason}`;
      await db.query(
        `UPDATE produce_listings
            SET status = 'REJECTED',
                rejected_by = $2,
                rejected_at = now(),
                rejection_reason = $3,
                updated_at = now()
          WHERE farmer_id = $1
            AND status IN ('DRAFT', 'PENDING_APPROVAL', 'COUNTER_OFFERED')`,
        [farmerId, params.actorId, rejectReason],
      );

      await db.query(
        `UPDATE counter_offers
            SET status = 'REJECTED',
                responded_by = $2,
                responded_at = now(),
                updated_at = now()
          WHERE status = 'PENDING'
            AND listing_id IN (SELECT id FROM produce_listings WHERE farmer_id = $1)`,
        [farmerId, params.actorId],
      );

      await db.query(
        `UPDATE payouts
            SET status = 'REJECTED',
                rejected_by = $2,
                rejected_at = now(),
                rejection_reason = $3,
                updated_at = now()
          WHERE farmer_id = $1
            AND status IN ('REQUESTED', 'PENDING_APPROVAL')`,
        [farmerId, params.actorId, rejectReason],
      );
    }
  },

  async createFarmer(db, params) {
    const userRes = await db.query<{ id: string }>(
      `INSERT INTO users (mobile, full_name, email, user_type, status)
       VALUES ($1, $2, $3, 'FARMER', 'ACTIVE')
       ON CONFLICT (mobile) WHERE deleted_at IS NULL DO UPDATE
         SET full_name = EXCLUDED.full_name,
             email = COALESCE(EXCLUDED.email, users.email),
             status = 'ACTIVE',
             updated_at = now()
       RETURNING id`,
      [params.mobile, params.fullName, params.email ?? null],
    );
    const userId = userRes.rows[0]!.id;

    const tohfaFarmerId = `TOHFA-F-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const farmerRes = await db.query<{ id: string }>(
      `INSERT INTO farmers (
         user_id, tohfa_farmer_id, zone_id, village, taluk, district,
         pincode, aadhaar_last4, farming_experience_years, address_line1,
         application_status, kyc_status, is_market_blocked
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'APPROVED', 'VERIFIED', false)
       RETURNING id`,
      [
        userId,
        tohfaFarmerId,
        params.zoneId,
        params.village,
        params.taluk ?? null,
        params.district,
        params.pincode ?? null,
        params.aadhaarLast4 ?? null,
        params.farmingExperienceYears ?? null,
        params.addressLine1 ?? null,
      ],
    );
    return farmerRes.rows[0]!.id;
  },
};
