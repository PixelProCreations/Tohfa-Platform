/**
 * Admin Produce Control Calendar (BR-142): SQL Repository.
 *
 * Implements scoped read-only queries for produce records, detail, calendar grid,
 * day events, and filter options. Parameterised SQL only through Executor.
 */
import type { Executor } from '../../db/pool.js';
import { CURSOR_TAGS, decodeKeysetCursor, encodeKeysetCursor } from '../../http/keysetCursor.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope, ScopedWhere } from '../../rbac/requirePermission.js';
import {
  PRODUCE_EVENT_TYPES,
  type CommonProduceFilters,
  type CropRecordSummary,
  type ProduceCalendarDay,
  type ProduceCalendarEventItem,
  type ProduceEventType,
  type ProduceFilterCropOption,
  type ProduceFilterZoneOption,
  type ProduceRecordDetailResponse,
  type ProduceRecordStage,
} from './admin-produce.schema.js';

export interface ListProduceRecordsRepoArgs {
  filters: CommonProduceFilters;
  scope: ScopedWhere;
  limit: number;
  cursor?: string | undefined;
  includeTotal?: boolean | undefined;
}

export interface ListProduceRecordsRepoResult {
  items: CropRecordSummary[];
  nextCursor: string | null;
  hasMore: boolean;
  total?: number | undefined;
}

export interface GetProduceCalendarRepoArgs {
  month: string;
  filters: CommonProduceFilters;
  scope: ScopedWhere;
}

export interface ListProduceCalendarEventsRepoArgs {
  date: string;
  filters: CommonProduceFilters;
  scope: ScopedWhere;
  limit: number;
  cursor?: string | undefined;
}

/**
 * BR-255: the diary entry behind an ACTIVITY event as the repo reads it. A name is null only when
 * the key has no taxonomy row at all; the service then labels it with the humanised key.
 */
export interface ProduceCalendarEventRepoActivity {
  id: string;
  categoryKey: string;
  categoryName: string | null;
  categoryNameTa: string | null;
  subActivityKey: string;
  subActivityName: string | null;
  subActivityNameTa: string | null;
}

export type ProduceCalendarEventRepoItem = Omit<ProduceCalendarEventItem, 'activity'> & {
  activity: ProduceCalendarEventRepoActivity | null;
};

export interface ListProduceCalendarEventsRepoResult {
  items: ProduceCalendarEventRepoItem[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface AdminProduceRepo {
  listRecords(db: Executor, args: ListProduceRecordsRepoArgs): Promise<ListProduceRecordsRepoResult>;
  findRecordById(db: Executor, id: string, scope: ScopedWhere): Promise<ProduceRecordDetailResponse | null>;
  getCalendar(db: Executor, args: GetProduceCalendarRepoArgs): Promise<{ month: string; days: ProduceCalendarDay[] }>;
  listCalendarEvents(db: Executor, args: ListProduceCalendarEventsRepoArgs): Promise<ListProduceCalendarEventsRepoResult>;
  getFilterOptions(db: Executor, scope: ResolvedScope): Promise<{ zones: ProduceFilterZoneOption[]; crops: ProduceFilterCropOption[] }>;
}

function likePattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function renumber(scope: ScopedWhere, startIndex: number): ScopedWhere {
  if (scope.params.length === 0) return { ...scope, nextIndex: startIndex };
  let next = startIndex;
  const sql = scope.sql.replace(/\$(\d+)/g, () => `$${next++}`);
  return { sql, params: scope.params, nextIndex: next };
}

/*
 * Day-events keyset (BR-142, BR-255e).
 *
 * WHY three columns: (event_type, record_id) is not unique. One crop can complete several growth
 * stages on one day, and a farmer can log many diary entries against one crop on one day, so a
 * cursor over that pair alone skips or repeats rows at a page boundary. The third column, sub_id,
 * is the milestone id for GROWTH_STAGE and the diary entry id for ACTIVITY; PLANTING and HARVEST
 * happen at most once per crop and day and use the nil uuid. (event_rank, record_id, sub_id) is
 * then unique and the order is total.
 *
 * WHY a rank instead of event_type text: the pre-BR-255 order was alphabetical over the three
 * lifecycle types (GROWTH_STAGE, HARVEST, PLANTING). Ranking them 1..3 keeps that order, so a
 * cursor issued before BR-255 resumes where it did, and ACTIVITY (often many per day) is ranked
 * last instead of sorting ahead of everything as "A".
 *
 * Cursor wire format: [tag, eventType, recordId, subId]. A pre-BR-255 cursor is
 * [tag, eventType, recordId]; it means "strictly after that (eventType, recordId) pair", which is
 * exactly what it meant before.
 */
const EVENT_ORDER = ['GROWTH_STAGE', 'HARVEST', 'PLANTING', 'ACTIVITY'] as const satisfies readonly ProduceEventType[];
const NIL_UUID = '00000000-0000-0000-0000-000000000000';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function eventRank(type: ProduceEventType): number {
  return EVENT_ORDER.indexOf(type) + 1;
}

/** SQL for the rank of a bound event-type parameter; same numbers as `eventRank`. */
function eventRankSql(placeholder: string): string {
  return `array_position(ARRAY[${EVENT_ORDER.map((t) => `'${t}'`).join(', ')}]::text[], ${placeholder}::text)`;
}

interface EventCursor {
  eventType: ProduceEventType;
  recordId: string;
  /** null for a pre-BR-255 cursor, which carries no tie-breaker. */
  subId: string | null;
}

function isEventType(value: unknown): value is ProduceEventType {
  return typeof value === 'string' && (PRODUCE_EVENT_TYPES as readonly string[]).includes(value);
}

function encodeEventCursor(cursor: { eventType: string; recordId: string; subId: string }): string {
  return Buffer.from(
    JSON.stringify([CURSOR_TAGS.produceEvents, cursor.eventType, cursor.recordId, cursor.subId]),
    'utf8',
  ).toString('base64url');
}

function decodeEventCursor(raw: string): EventCursor | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!Array.isArray(parsed) || parsed[0] !== CURSOR_TAGS.produceEvents) return null;
    const [, eventType, recordId, subId] = parsed as unknown[];
    if (!isEventType(eventType) || typeof recordId !== 'string' || !UUID_RE.test(recordId)) return null;
    if (parsed.length === 3) return { eventType, recordId, subId: null };
    if (parsed.length === 4 && typeof subId === 'string' && UUID_RE.test(subId)) return { eventType, recordId, subId };
  } catch {
    // not valid
  }
  return null;
}

interface RecordRow {
  id: string;
  crop_id: string;
  crop_name: string;
  crop_botanical_name: string | null;
  seed_variety: string | null;
  farmer_id: string;
  tohfa_farmer_id: string;
  farmer_name: string;
  farm_id: string;
  farm_name: string;
  zone_id: string | null;
  zone_code: string | null;
  zone_name: string | null;
  plot_id: string;
  plot_name: string;
  area_acres: string | number | null;
  status: string;
  planted_on: string | null;
  expected_harvest_on: string | null;
  actual_harvest_on: string | null;
  expected_yield_kg: string | number | null;
  actual_yield_kg: string | number | null;
  created_at: Date;
  updated_at: Date | null;
  cursor_ts: string;
}

function mapRecordSummary(r: RecordRow): CropRecordSummary {
  return {
    id: r.id,
    crop: {
      id: r.crop_id,
      name: r.crop_name,
      botanicalName: r.crop_botanical_name,
    },
    variety: r.seed_variety,
    farmer: {
      id: r.farmer_id,
      tohfaFarmerId: r.tohfa_farmer_id,
      name: r.farmer_name,
    },
    farm: {
      id: r.farm_id,
      name: r.farm_name,
    },
    zone: r.zone_id ? { id: r.zone_id, code: r.zone_code ?? '', name: r.zone_name ?? '' } : null,
    plot: {
      id: r.plot_id,
      name: r.plot_name,
      areaAcres: r.area_acres !== null ? Number(r.area_acres) : null,
    },
    status: r.status as CropRecordSummary['status'],
    plantedOn: r.planted_on,
    expectedHarvestOn: r.expected_harvest_on,
    actualHarvestOn: r.actual_harvest_on,
    expectedYieldKg: r.expected_yield_kg !== null ? Number(r.expected_yield_kg) : null,
    actualYieldKg: r.actual_yield_kg !== null ? Number(r.actual_yield_kg) : null,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at ? r.updated_at.toISOString() : null,
  };
}

function buildFilterPredicates(filters: CommonProduceFilters, startIndex: number): { sqlParts: string[]; params: unknown[]; nextIndex: number } {
  const sqlParts: string[] = [];
  const params: unknown[] = [];
  let idx = startIndex;

  if (filters.farmerId) {
    sqlParts.push(`f.id = $${idx++}`);
    params.push(filters.farmerId);
  }
  if (filters.zoneId) {
    sqlParts.push(`f.zone_id = $${idx++}`);
    params.push(filters.zoneId);
  }
  if (filters.cropId) {
    sqlParts.push(`cm.id = $${idx++}`);
    params.push(filters.cropId);
  }
  if (filters.q) {
    sqlParts.push(`(cm.name ILIKE $${idx} ESCAPE '\\' OR cm.botanical_name ILIKE $${idx} ESCAPE '\\')`);
    params.push(likePattern(filters.q));
    idx++;
  }
  if (filters.status && filters.status.length > 0) {
    sqlParts.push(`fc.status = ANY($${idx++}::text[])`);
    params.push(filters.status);
  }

  return { sqlParts, params, nextIndex: idx };
}

/** Everything a crop record (`fc`) is joined to for display, visibility and scope. */
const CROP_CONTEXT_JOINS = `
  JOIN plots p ON p.id = fc.plot_id AND p.deleted_at IS NULL
  JOIN farms fm ON fm.id = p.farm_id AND fm.deleted_at IS NULL
  JOIN farmers f ON f.id = fm.farmer_id AND f.deleted_at IS NULL
  JOIN users u ON u.id = f.user_id AND u.deleted_at IS NULL
  JOIN crop_master cm ON cm.id = fc.crop_id AND cm.deleted_at IS NULL
  LEFT JOIN zones z ON z.id = f.zone_id AND z.deleted_at IS NULL
`;

const BASE_JOINS = `
  FROM farm_crops fc
  ${CROP_CONTEXT_JOINS}
`;

/*
 * BR-255: a diary entry reaches the calendar through its crop record (diary_entries.farm_crop_id),
 * so it is scoped, filtered and soft-delete-checked exactly like the crop's own events. The plot
 * shown is the crop's plot. BR-271: since 0234 farm_crop_id is NULL for a FARM entry (work not
 * about any crop); the INNER JOIN below drops those on purpose — this is a crop calendar. The
 * record detail's diary count (`WHERE farm_crop_id = $1`) excludes them the same way.
 */
const DIARY_JOINS = `
  FROM diary_entries de
  JOIN farm_crops fc ON fc.id = de.farm_crop_id AND fc.deleted_at IS NULL
  ${CROP_CONTEXT_JOINS}
`;

export const adminProduceRepo: AdminProduceRepo = {
  async listRecords(db: Executor, args: ListProduceRecordsRepoArgs): Promise<ListProduceRecordsRepoResult> {
    const whereClauses: string[] = ['fc.deleted_at IS NULL'];
    const params: unknown[] = [];
    let idx = 1;

    const filterBuild = buildFilterPredicates(args.filters, idx);
    whereClauses.push(...filterBuild.sqlParts);
    params.push(...filterBuild.params);
    idx = filterBuild.nextIndex;

    const scoped = renumber(args.scope, idx);
    whereClauses.push(scoped.sql);
    params.push(...scoped.params);
    idx = scoped.nextIndex;

    let total: number | undefined;
    if (args.includeTotal) {
      const countSql = `SELECT COUNT(*)::int AS count ${BASE_JOINS} WHERE ${whereClauses.join(' AND ')}`;
      const countRes = await db.query<{ count: number }>(countSql, params);
      total = countRes.rows[0]?.count ?? 0;
    }

    if (args.cursor) {
      const decoded = decodeKeysetCursor(CURSOR_TAGS.produceRecords, args.cursor);
      if (!decoded) {
        throw new AppError('VALIDATION_FAILED', {
          detail: 'cursor is not a value returned by this endpoint.',
          errors: { 'query.cursor': ['Invalid cursor.'] },
        });
      }
      whereClauses.push(`(fc.created_at, fc.id) < ($${idx++}::timestamptz, $${idx++}::uuid)`);
      params.push(decoded.ts, decoded.id);
    }

    params.push(args.limit + 1);
    const limitPlaceholder = `$${idx++}`;

    const selectSql = `
      SELECT
        fc.id,
        cm.id AS crop_id,
        cm.name AS crop_name,
        cm.botanical_name AS crop_botanical_name,
        fc.seed_variety,
        f.id AS farmer_id,
        f.tohfa_farmer_id,
        u.full_name AS farmer_name,
        fm.id AS farm_id,
        fm.name AS farm_name,
        z.id AS zone_id,
        z.code AS zone_code,
        z.name AS zone_name,
        p.id AS plot_id,
        p.name AS plot_name,
        p.area_acres,
        fc.status,
        to_char(fc.planted_on, 'YYYY-MM-DD') AS planted_on,
        to_char(fc.expected_harvest_on, 'YYYY-MM-DD') AS expected_harvest_on,
        to_char(fc.actual_harvest_on, 'YYYY-MM-DD') AS actual_harvest_on,
        fc.expected_yield_kg,
        fc.actual_yield_kg,
        fc.created_at,
        fc.updated_at,
        to_char(fc.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_ts
      ${BASE_JOINS}
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY fc.created_at DESC, fc.id DESC
      LIMIT ${limitPlaceholder}
    `;

    const res = await db.query<RecordRow>(selectSql, params);
    const hasMore = res.rows.length > args.limit;
    const rows = hasMore ? res.rows.slice(0, args.limit) : res.rows;
    const last = rows[rows.length - 1];
    const nextCursor = hasMore && last ? encodeKeysetCursor(CURSOR_TAGS.produceRecords, { ts: last.cursor_ts, id: last.id }) : null;

    return {
      items: rows.map(mapRecordSummary),
      nextCursor,
      hasMore,
      total,
    };
  },

  async findRecordById(db: Executor, id: string, scope: ScopedWhere): Promise<ProduceRecordDetailResponse | null> {
    const scoped = renumber(scope, 2);
    const sql = `
      SELECT
        fc.id,
        cm.id AS crop_id,
        cm.name AS crop_name,
        cm.botanical_name AS crop_botanical_name,
        fc.seed_variety,
        f.id AS farmer_id,
        f.tohfa_farmer_id,
        u.full_name AS farmer_name,
        fm.id AS farm_id,
        fm.name AS farm_name,
        z.id AS zone_id,
        z.code AS zone_code,
        z.name AS zone_name,
        p.id AS plot_id,
        p.name AS plot_name,
        p.area_acres,
        p.soil_type,
        p.irrigation_type,
        p.sun_exposure,
        fc.status,
        to_char(fc.planted_on, 'YYYY-MM-DD') AS planted_on,
        to_char(fc.expected_harvest_on, 'YYYY-MM-DD') AS expected_harvest_on,
        to_char(fc.actual_harvest_on, 'YYYY-MM-DD') AS actual_harvest_on,
        fc.expected_yield_kg,
        fc.actual_yield_kg,
        fc.created_at,
        fc.updated_at,
        to_char(fc.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_ts
      ${BASE_JOINS}
      WHERE fc.id = $1 AND fc.deleted_at IS NULL AND ${scoped.sql}
    `;

    const res = await db.query<RecordRow & { soil_type: string | null; irrigation_type: string | null; sun_exposure: string | null }>(sql, [id, ...scoped.params]);
    const row = res.rows[0];
    if (!row) return null;

    const stagesSql = `
      SELECT
        id,
        stage_code,
        stage_name,
        sequence_order,
        status,
        to_char(target_date, 'YYYY-MM-DD') AS target_date,
        to_char(completed_on, 'YYYY-MM-DD') AS completed_on
      FROM farm_crop_milestones
      WHERE farm_crop_id = $1 AND deleted_at IS NULL
      ORDER BY sequence_order ASC
    `;
    const stagesRes = await db.query<{
      id: string;
      stage_code: string;
      stage_name: string;
      sequence_order: number;
      status: string;
      target_date: string | null;
      completed_on: string | null;
    }>(stagesSql, [id]);

    const countsSql = `
      SELECT
        (SELECT count(*)::int FROM diary_entries WHERE farm_crop_id = $1 AND deleted_at IS NULL) AS diary_count,
        (SELECT count(*)::int FROM crop_inputs WHERE farm_crop_id = $1 AND deleted_at IS NULL) AS input_count
    `;
    const countsRes = await db.query<{ diary_count: number; input_count: number }>(countsSql, [id]);

    const baseSummary = mapRecordSummary(row);
    return {
      ...baseSummary,
      plot: {
        id: row.plot_id,
        name: row.plot_name,
        areaAcres: row.area_acres !== null ? Number(row.area_acres) : null,
        soilType: row.soil_type,
        irrigationType: row.irrigation_type,
        sunExposure: row.sun_exposure,
      },
      stages: stagesRes.rows.map((s) => ({
        id: s.id,
        stageCode: s.stage_code,
        stageName: s.stage_name,
        sequence: s.sequence_order,
        status: s.status as ProduceRecordStage['status'],
        targetDate: s.target_date,
        completedOn: s.completed_on,
      })),
      related: {
        diaryEntryCount: countsRes.rows[0]?.diary_count ?? 0,
        inputLogCount: countsRes.rows[0]?.input_count ?? 0,
      },
    };
  },

  async getCalendar(db: Executor, args: GetProduceCalendarRepoArgs): Promise<{ month: string; days: ProduceCalendarDay[] }> {
    const monthStart = `${args.month}-01`;
    const whereClauses: string[] = ['fc.deleted_at IS NULL'];
    const params: unknown[] = [monthStart];
    let idx = 2;

    const filterBuild = buildFilterPredicates(args.filters, idx);
    whereClauses.push(...filterBuild.sqlParts);
    params.push(...filterBuild.params);
    idx = filterBuild.nextIndex;

    const scoped = renumber(args.scope, idx);
    whereClauses.push(scoped.sql);
    params.push(...scoped.params);

    const baseWhere = whereClauses.join(' AND ');

    const plantingSql = `
      SELECT to_char(fc.planted_on, 'YYYY-MM-DD') AS day_date, count(*)::int AS cnt
      ${BASE_JOINS}
      WHERE ${baseWhere}
        AND fc.planted_on >= $1::date
        AND fc.planted_on < ($1::date + interval '1 month')
      GROUP BY fc.planted_on
    `;

    const growthSql = `
      SELECT to_char(m.completed_on, 'YYYY-MM-DD') AS day_date, count(*)::int AS cnt
      FROM farm_crop_milestones m
      JOIN farm_crops fc ON fc.id = m.farm_crop_id AND fc.deleted_at IS NULL
      ${CROP_CONTEXT_JOINS}
      WHERE m.deleted_at IS NULL
        AND m.status = 'COMPLETED'
        AND m.completed_on >= $1::date
        AND m.completed_on < ($1::date + interval '1 month')
        AND ${baseWhere}
      GROUP BY m.completed_on
    `;

    const harvestSql = `
      SELECT to_char(fc.actual_harvest_on, 'YYYY-MM-DD') AS day_date, count(*)::int AS cnt
      ${BASE_JOINS}
      WHERE ${baseWhere}
        AND fc.actual_harvest_on >= $1::date
        AND fc.actual_harvest_on < ($1::date + interval '1 month')
      GROUP BY fc.actual_harvest_on
    `;

    // BR-255: one per non-deleted diary entry, on its activity_on date.
    const activitySql = `
      SELECT to_char(de.activity_on, 'YYYY-MM-DD') AS day_date, count(*)::int AS cnt
      ${DIARY_JOINS}
      WHERE de.deleted_at IS NULL
        AND de.activity_on >= $1::date
        AND de.activity_on < ($1::date + interval '1 month')
        AND ${baseWhere}
      GROUP BY de.activity_on
    `;

    const [plantingRes, growthRes, harvestRes, activityRes] = await Promise.all([
      db.query<{ day_date: string; cnt: number }>(plantingSql, params),
      db.query<{ day_date: string; cnt: number }>(growthSql, params),
      db.query<{ day_date: string; cnt: number }>(harvestSql, params),
      db.query<{ day_date: string; cnt: number }>(activitySql, params),
    ]);

    type DayCounts = Omit<ProduceCalendarDay, 'date'>;
    const dayMap = new Map<string, DayCounts>();
    const add = (rows: Array<{ day_date: string; cnt: number }>, field: keyof DayCounts): void => {
      for (const r of rows) {
        const cur = dayMap.get(r.day_date) ?? { planting: 0, growthStage: 0, harvest: 0, activity: 0 };
        cur[field] += r.cnt;
        dayMap.set(r.day_date, cur);
      }
    };
    add(plantingRes.rows, 'planting');
    add(growthRes.rows, 'growthStage');
    add(harvestRes.rows, 'harvest');
    add(activityRes.rows, 'activity');

    const days: ProduceCalendarDay[] = [];
    const sortedDates = Array.from(dayMap.keys()).sort();
    for (const d of sortedDates) {
      const counts = dayMap.get(d)!;
      if (counts.planting > 0 || counts.growthStage > 0 || counts.harvest > 0 || counts.activity > 0) {
        days.push({ date: d, ...counts });
      }
    }

    return { month: args.month, days };
  },

  async listCalendarEvents(db: Executor, args: ListProduceCalendarEventsRepoArgs): Promise<ListProduceCalendarEventsRepoResult> {
    const whereClauses: string[] = ['fc.deleted_at IS NULL'];
    const params: unknown[] = [args.date];
    let idx = 2;

    const filterBuild = buildFilterPredicates(args.filters, idx);
    whereClauses.push(...filterBuild.sqlParts);
    params.push(...filterBuild.params);
    idx = filterBuild.nextIndex;

    const scoped = renumber(args.scope, idx);
    whereClauses.push(scoped.sql);
    params.push(...scoped.params);
    idx = scoped.nextIndex;

    const baseWhere = whereClauses.join(' AND ');

    const unionSql = `
      SELECT
        'PLANTING'::text AS event_type,
        ${eventRank('PLANTING')} AS event_rank,
        '${NIL_UUID}'::uuid AS sub_id,
        to_char(fc.planted_on, 'YYYY-MM-DD') AS event_date,
        NULL::text AS stage_code,
        NULL::text AS stage_name,
        fc.id AS record_id,
        cm.id AS crop_id,
        cm.name AS crop_name,
        f.id AS farmer_id,
        u.full_name AS farmer_name,
        z.id AS zone_id,
        z.name AS zone_name,
        p.id AS plot_id,
        p.name AS plot_name,
        NULL::text AS category_key,
        NULL::text AS category_name,
        NULL::text AS category_name_ta,
        NULL::text AS sub_activity_key,
        NULL::text AS sub_activity_name,
        NULL::text AS sub_activity_name_ta
      ${BASE_JOINS}
      WHERE ${baseWhere} AND fc.planted_on = $1::date

      UNION ALL

      SELECT
        'GROWTH_STAGE'::text AS event_type,
        ${eventRank('GROWTH_STAGE')} AS event_rank,
        m.id AS sub_id,
        to_char(m.completed_on, 'YYYY-MM-DD') AS event_date,
        m.stage_code,
        m.stage_name,
        fc.id AS record_id,
        cm.id AS crop_id,
        cm.name AS crop_name,
        f.id AS farmer_id,
        u.full_name AS farmer_name,
        z.id AS zone_id,
        z.name AS zone_name,
        p.id AS plot_id,
        p.name AS plot_name,
        NULL::text AS category_key,
        NULL::text AS category_name,
        NULL::text AS category_name_ta,
        NULL::text AS sub_activity_key,
        NULL::text AS sub_activity_name,
        NULL::text AS sub_activity_name_ta
      FROM farm_crop_milestones m
      JOIN farm_crops fc ON fc.id = m.farm_crop_id AND fc.deleted_at IS NULL
      ${CROP_CONTEXT_JOINS}
      WHERE m.deleted_at IS NULL
        AND m.status = 'COMPLETED'
        AND m.completed_on = $1::date
        AND ${baseWhere}

      UNION ALL

      SELECT
        'HARVEST'::text AS event_type,
        ${eventRank('HARVEST')} AS event_rank,
        '${NIL_UUID}'::uuid AS sub_id,
        to_char(fc.actual_harvest_on, 'YYYY-MM-DD') AS event_date,
        NULL::text AS stage_code,
        NULL::text AS stage_name,
        fc.id AS record_id,
        cm.id AS crop_id,
        cm.name AS crop_name,
        f.id AS farmer_id,
        u.full_name AS farmer_name,
        z.id AS zone_id,
        z.name AS zone_name,
        p.id AS plot_id,
        p.name AS plot_name,
        NULL::text AS category_key,
        NULL::text AS category_name,
        NULL::text AS category_name_ta,
        NULL::text AS sub_activity_key,
        NULL::text AS sub_activity_name,
        NULL::text AS sub_activity_name_ta
      ${BASE_JOINS}
      WHERE ${baseWhere} AND fc.actual_harvest_on = $1::date

      UNION ALL

      SELECT
        'ACTIVITY'::text AS event_type,
        ${eventRank('ACTIVITY')} AS event_rank,
        de.id AS sub_id,
        to_char(de.activity_on, 'YYYY-MM-DD') AS event_date,
        NULL::text AS stage_code,
        NULL::text AS stage_name,
        fc.id AS record_id,
        cm.id AS crop_id,
        cm.name AS crop_name,
        f.id AS farmer_id,
        u.full_name AS farmer_name,
        z.id AS zone_id,
        z.name AS zone_name,
        p.id AS plot_id,
        p.name AS plot_name,
        de.category_key,
        dac.name AS category_name,
        dac.name_ta AS category_name_ta,
        de.sub_activity_key,
        dsa.name AS sub_activity_name,
        dsa.name_ta AS sub_activity_name_ta
      ${DIARY_JOINS}
      -- By key, LEFT, and with no is_active filter (BR-255i/j): a type added after this code was
      -- written, or later renamed or deactivated, still labels its entries; no row is dropped.
      LEFT JOIN diary_activity_categories dac ON dac.key = de.category_key
      LEFT JOIN diary_sub_activities dsa ON dsa.key = de.sub_activity_key
      WHERE de.deleted_at IS NULL
        AND de.activity_on = $1::date
        AND ${baseWhere}
    `;

    interface EventRow {
      event_type: ProduceEventType;
      sub_id: string;
      event_date: string;
      stage_code: string | null;
      stage_name: string | null;
      record_id: string;
      crop_id: string;
      crop_name: string;
      farmer_id: string;
      farmer_name: string;
      zone_id: string | null;
      zone_name: string | null;
      plot_id: string;
      plot_name: string;
      category_key: string | null;
      category_name: string | null;
      category_name_ta: string | null;
      sub_activity_key: string | null;
      sub_activity_name: string | null;
      sub_activity_name_ta: string | null;
    }

    let cursorPredicate = '';
    if (args.cursor) {
      const decoded = decodeEventCursor(args.cursor);
      if (!decoded) {
        throw new AppError('VALIDATION_FAILED', {
          detail: 'cursor is not a value returned by this endpoint.',
          errors: { 'query.cursor': ['Invalid cursor.'] },
        });
      }
      if (decoded.subId === null) {
        cursorPredicate = `WHERE (event_rank, record_id) > (${eventRankSql(`$${idx++}`)}, $${idx++}::uuid)`;
        params.push(decoded.eventType, decoded.recordId);
      } else {
        cursorPredicate = `WHERE (event_rank, record_id, sub_id) > (${eventRankSql(`$${idx++}`)}, $${idx++}::uuid, $${idx++}::uuid)`;
        params.push(decoded.eventType, decoded.recordId, decoded.subId);
      }
    }

    params.push(args.limit + 1);
    const limitPlaceholder = `$${idx++}`;

    const wrappedSql = `
      SELECT * FROM (${unionSql}) AS ev
      ${cursorPredicate}
      ORDER BY event_rank ASC, record_id ASC, sub_id ASC
      LIMIT ${limitPlaceholder}
    `;

    const res = await db.query<EventRow>(wrappedSql, params);
    const hasMore = res.rows.length > args.limit;
    const rows = hasMore ? res.rows.slice(0, args.limit) : res.rows;
    const last = rows[rows.length - 1];
    const nextCursor =
      hasMore && last ? encodeEventCursor({ eventType: last.event_type, recordId: last.record_id, subId: last.sub_id }) : null;

    const items: ProduceCalendarEventRepoItem[] = rows.map((r) => ({
      eventType: r.event_type,
      date: r.event_date,
      stage: r.stage_code && r.stage_name ? { code: r.stage_code, name: r.stage_name } : null,
      record: {
        id: r.record_id,
        crop: { id: r.crop_id, name: r.crop_name },
        farmer: { id: r.farmer_id, name: r.farmer_name },
        zone: r.zone_id && r.zone_name ? { id: r.zone_id, name: r.zone_name } : null,
        plot: { id: r.plot_id, name: r.plot_name },
      },
      activity:
        r.event_type === 'ACTIVITY'
          ? {
              id: r.sub_id,
              categoryKey: r.category_key ?? '',
              categoryName: r.category_name,
              categoryNameTa: r.category_name_ta,
              subActivityKey: r.sub_activity_key ?? '',
              subActivityName: r.sub_activity_name,
              subActivityNameTa: r.sub_activity_name_ta,
            }
          : null,
    }));

    return { items, nextCursor, hasMore };
  },

  async getFilterOptions(db: Executor, scope: ResolvedScope): Promise<{ zones: ProduceFilterZoneOption[]; crops: ProduceFilterCropOption[] }> {
    let zonesSql = '';
    let zonesParams: unknown[] = [];

    if (scope.roleCode === 'FARMER_ADMIN' || (scope.zoneIds && scope.zoneIds.length > 0)) {
      const zoneIds = scope.zoneIds ?? [];
      if (zoneIds.length === 0) {
        zonesSql = 'SELECT id, code, name FROM zones WHERE FALSE';
      } else {
        zonesSql = `SELECT id, code, name FROM zones WHERE id = ANY($1::uuid[]) AND is_active = true AND deleted_at IS NULL ORDER BY name ASC`;
        zonesParams = [zoneIds];
      }
    } else if (scope.roleCode === 'SUB_WH_ADMIN' || (scope.warehouseIds && scope.warehouseIds.length > 0)) {
      const warehouseIds = scope.warehouseIds ?? [];
      if (warehouseIds.length === 0) {
        zonesSql = 'SELECT id, code, name FROM zones WHERE FALSE';
      } else {
        zonesSql = `SELECT id, code, name FROM zones WHERE warehouse_id = ANY($1::uuid[]) AND is_active = true AND deleted_at IS NULL ORDER BY name ASC`;
        zonesParams = [warehouseIds];
      }
    } else if (['SUPER_ADMIN', 'TOHFA_ADMIN', 'MAIN_WH_ADMIN'].includes(scope.roleCode)) {
      zonesSql = `SELECT id, code, name FROM zones WHERE is_active = true AND deleted_at IS NULL ORDER BY name ASC`;
    } else {
      zonesSql = 'SELECT id, code, name FROM zones WHERE FALSE';
    }

    const cropsSql = `
      SELECT id, name, botanical_name
      FROM crop_master
      WHERE is_active = true AND deleted_at IS NULL
      ORDER BY name ASC
    `;

    const [zonesRes, cropsRes] = await Promise.all([
      db.query<{ id: string; code: string; name: string }>(zonesSql, zonesParams),
      db.query<{ id: string; name: string; botanical_name: string | null }>(cropsSql),
    ]);

    return {
      zones: zonesRes.rows.map((z) => ({ id: z.id, code: z.code, name: z.name })),
      crops: cropsRes.rows.map((c) => ({ id: c.id, name: c.name, botanicalName: c.botanical_name })),
    };
  },
};

