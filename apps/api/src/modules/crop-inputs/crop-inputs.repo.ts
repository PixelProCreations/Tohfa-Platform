import { parseMoney, type Money } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import type {
  CreateCropInputBody,
  InputType,
  InputUnit,
  UpdateCropInputBody,
} from './crop-inputs.schema.js';

export interface CropInputRecord {
  id: string;
  farmerId: string;
  farmCropId: string;
  inputType: InputType;
  inputName: string;
  appliedOn: string;
  quantity: number;
  unit: InputUnit;
  nitrogenPct: number | null;
  phosphorusPct: number | null;
  potassiumPct: number | null;
  applicationMethod: string | null;
  /** 2dp decimal string from `cost_inr::text`, never a float (CLAUDE.md 2.2). */
  costInr: Money | null;
  notes: string | null;
  /** BR-56k (0085): why it was applied, the pest it targets, and who applied it. Free text, nullable. */
  purpose: string | null;
  targetPest: string | null;
  appliedBy: string | null;
  /** BR-311: farmer-set 'YYYY-MM-DD' (from `next_application_date::text`), null = none. Never computed. */
  nextApplicationDate: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface CropInputCursor {
  createdAt: string;
  id: string;
}

/** A row of the farm-wide list (BR-56h): the per-crop record plus the crop and plot display names. */
export interface FarmCropInputRecord extends CropInputRecord {
  cropName: string;
  plotName: string;
}

/**
 * Keyset position in the farm-wide list, which is ordered (applied_on, created_at, id) DESC.
 * `createdAt` keeps Postgres' full microsecond precision: a millisecond ISO string would make
 * two rows created in the same millisecond compare wrongly and a page boundary could skip one.
 */
export interface FarmCropInputCursor {
  appliedOn: string;
  createdAt: string;
  id: string;
}

/** Keyset position in the BR-311 pending list, ordered (next_application_date, id) ASCENDING. */
export interface PendingNextApplicationCursor {
  nextApplicationDate: string;
  id: string;
}

export interface FarmCropInputFilters {
  inputType?: InputType | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

interface CropInputRow {
  id: string;
  farmer_id: string;
  farm_crop_id: string;
  input_type: string;
  input_name: string;
  applied_on: string;
  quantity: string | number;
  unit: string;
  nitrogen_pct: string | number | null;
  phosphorus_pct: string | number | null;
  potassium_pct: string | number | null;
  application_method: string | null;
  cost_inr: string | null;
  notes: string | null;
  purpose: string | null;
  target_pest: string | null;
  applied_by: string | null;
  next_application_date: string | null;
  created_at: Date;
  updated_at: Date | null;
}

function mapRow(row: CropInputRow): CropInputRecord {
  return {
    id: row.id,
    farmerId: row.farmer_id,
    farmCropId: row.farm_crop_id,
    inputType: row.input_type as InputType,
    inputName: row.input_name,
    appliedOn: String(row.applied_on).slice(0, 10),
    quantity: Number(row.quantity),
    unit: row.unit as InputUnit,
    nitrogenPct: row.nitrogen_pct !== null ? Number(row.nitrogen_pct) : null,
    phosphorusPct: row.phosphorus_pct !== null ? Number(row.phosphorus_pct) : null,
    potassiumPct: row.potassium_pct !== null ? Number(row.potassium_pct) : null,
    applicationMethod: row.application_method,
    costInr: row.cost_inr !== null ? parseMoney(row.cost_inr) : null,
    notes: row.notes,
    purpose: row.purpose,
    targetPest: row.target_pest,
    appliedBy: row.applied_by,
    nextApplicationDate: row.next_application_date === null ? null : String(row.next_application_date).slice(0, 10),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at ? row.updated_at.toISOString() : null,
  };
}

/** Normalises a validated cost string to 2dp Money for the numeric(10,2) parameter; absent or null is SQL NULL. */
function costParam(cost: string | null | undefined): Money | null {
  return cost === undefined || cost === null ? null : parseMoney(cost);
}

/**
 * BR-307: the crop's reference values as the farmer may see them. Exactly these six keys: the
 * admin columns of crop_reference_values (updated_by, timestamps) are never selected.
 */
export interface CropReferenceBlock {
  soilPhMin: number | null;
  soilPhMax: number | null;
  nKgPerHa: number | null;
  pKgPerHa: number | null;
  kKgPerHa: number | null;
  note: string | null;
}

export interface PlantingReferenceRecord {
  /** farm_crops.crop_id: the crop master row whose values these are. */
  cropId: string;
  /** null when the planting's crop has no crop_reference_values row. */
  reference: CropReferenceBlock | null;
  /** plots.area_acres of the planting's plot, null when not recorded. */
  plotAreaAcres: number | null;
}

interface PlantingReferenceRow {
  crop_id: string;
  area_acres: string | null;
  has_reference: boolean;
  soil_ph_min: string | null;
  soil_ph_max: string | null;
  n_kg_per_ha: string | null;
  p_kg_per_ha: string | null;
  k_kg_per_ha: string | null;
  note: string | null;
}

/** pg returns numeric as a string (db/pool.ts); these reference numbers go out as JSON numbers. */
function numericOrNull(value: string | null): number | null {
  return value === null ? null : Number(value);
}

export interface CropInputsRepo {
  lockFarmer(db: Executor, farmerId: string): Promise<void>;
  checkFarmCropBelongsToFarmer(db: Executor, farmerId: string, farmCropId: string): Promise<boolean>;
  findCropInputById(
    db: Executor,
    farmerId: string,
    farmCropId: string,
    id: string,
  ): Promise<CropInputRecord | null>;
  listCropInputs(
    db: Executor,
    farmerId: string,
    farmCropId: string,
    limit: number,
    cursor?: CropInputCursor,
  ): Promise<{ items: CropInputRecord[]; next: CropInputCursor | null }>;
  createCropInput(
    db: Executor,
    farmerId: string,
    farmCropId: string,
    data: CreateCropInputBody,
  ): Promise<CropInputRecord>;
  updateCropInput(
    db: Executor,
    farmerId: string,
    farmCropId: string,
    id: string,
    patch: UpdateCropInputBody,
  ): Promise<CropInputRecord | null>;
  softDeleteCropInput(
    db: Executor,
    farmerId: string,
    farmCropId: string,
    id: string,
  ): Promise<boolean>;
  getAllActiveInputsForCrop(
    db: Executor,
    farmerId: string,
    farmCropId: string,
  ): Promise<CropInputRecord[]>;
  listFarmerCropInputs(
    db: Executor,
    farmerId: string,
    filters: FarmCropInputFilters,
    limit: number,
    cursor?: FarmCropInputCursor,
  ): Promise<{ items: FarmCropInputRecord[]; next: FarmCropInputCursor | null }>;
  /**
   * BR-311: the farmer's own live rows with a next application date that are not superseded
   * (another live row of the same planting, same lower(trim(input_name)), strictly later applied_on),
   * soonest date first then id. Overdue rows are included.
   */
  listFarmerPendingNextApplications(
    db: Executor,
    farmerId: string,
    filters: FarmCropInputFilters,
    limit: number,
    cursor?: PendingNextApplicationCursor,
  ): Promise<{ items: FarmCropInputRecord[]; next: PendingNextApplicationCursor | null }>;
  /**
   * BR-307: the planting's plot area and its crop's reference values, or null when the planting
   * is not this farmer's (the same owner join as checkFarmCropBelongsToFarmer, repeated so this
   * query can never answer for someone else's planting on its own).
   */
  getPlantingReference(db: Executor, farmerId: string, farmCropId: string): Promise<PlantingReferenceRecord | null>;
}

export const cropInputsRepo: CropInputsRepo = {
  async getPlantingReference(db, farmerId, farmCropId) {
    const result = await db.query<PlantingReferenceRow>(
      `SELECT fc.crop_id, p.area_acres,
              (r.crop_id IS NOT NULL) AS has_reference,
              r.soil_ph_min, r.soil_ph_max, r.n_kg_per_ha, r.p_kg_per_ha, r.k_kg_per_ha, r.note
         FROM farm_crops fc
         JOIN plots p ON fc.plot_id = p.id
         JOIN farms f ON p.farm_id = f.id
         LEFT JOIN crop_reference_values r ON r.crop_id = fc.crop_id
        WHERE fc.id = $1
          AND f.farmer_id = $2
          AND fc.deleted_at IS NULL
          AND p.deleted_at IS NULL
          AND f.deleted_at IS NULL`,
      [farmCropId, farmerId],
    );
    const row = result.rows[0];
    if (row === undefined) return null;
    return {
      cropId: row.crop_id,
      plotAreaAcres: numericOrNull(row.area_acres),
      reference: row.has_reference
        ? {
            soilPhMin: numericOrNull(row.soil_ph_min),
            soilPhMax: numericOrNull(row.soil_ph_max),
            nKgPerHa: numericOrNull(row.n_kg_per_ha),
            pKgPerHa: numericOrNull(row.p_kg_per_ha),
            kKgPerHa: numericOrNull(row.k_kg_per_ha),
            note: row.note,
          }
        : null,
    };
  },

  async lockFarmer(db, farmerId) {
    await db.query(`SELECT id FROM farmers WHERE id = $1 FOR UPDATE`, [farmerId]);
  },

  async checkFarmCropBelongsToFarmer(db, farmerId, farmCropId) {
    const result = await db.query<{ exists: boolean }>(
      `SELECT EXISTS(
         SELECT 1
           FROM farm_crops fc
           JOIN plots p ON fc.plot_id = p.id
           JOIN farms f ON p.farm_id = f.id
          WHERE fc.id = $1
            AND f.farmer_id = $2
            AND fc.deleted_at IS NULL
            AND p.deleted_at IS NULL
            AND f.deleted_at IS NULL
       ) AS exists`,
      [farmCropId, farmerId],
    );
    return result.rows[0]?.exists ?? false;
  },

  async findCropInputById(db, farmerId, farmCropId, id) {
    const result = await db.query<CropInputRow>(
      `SELECT id, farmer_id, farm_crop_id, input_type, input_name,
              applied_on::text, quantity, unit, nitrogen_pct, phosphorus_pct,
              potassium_pct, application_method, cost_inr::text, notes, purpose, target_pest, applied_by, next_application_date::text,
              created_at, updated_at
         FROM crop_inputs
        WHERE id = $1 AND farmer_id = $2 AND farm_crop_id = $3 AND deleted_at IS NULL`,
      [id, farmerId, farmCropId],
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  },

  async listCropInputs(db, farmerId, farmCropId, limit, cursor) {
    const params: unknown[] = [farmerId, farmCropId, limit + 1];
    let cursorClause = '';

    if (cursor) {
      params.push(cursor.createdAt, cursor.id);
      cursorClause = 'AND (created_at, id) < ($4::timestamptz, $5::uuid)';
    }

    const result = await db.query<CropInputRow>(
      `SELECT id, farmer_id, farm_crop_id, input_type, input_name,
              applied_on::text, quantity, unit, nitrogen_pct, phosphorus_pct,
              potassium_pct, application_method, cost_inr::text, notes, purpose, target_pest, applied_by, next_application_date::text,
              created_at, updated_at
         FROM crop_inputs
        WHERE farmer_id = $1 AND farm_crop_id = $2 AND deleted_at IS NULL
              ${cursorClause}
     ORDER BY created_at DESC, id DESC
        LIMIT $3`,
      params,
    );

    const hasMore = result.rows.length > limit;
    const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
    const items = rows.map(mapRow);

    let next: CropInputCursor | null = null;
    if (hasMore && items.length > 0) {
      const last = items[items.length - 1];
      if (last) {
        next = { createdAt: last.createdAt, id: last.id };
      }
    }

    return { items, next };
  },

  async createCropInput(db, farmerId, farmCropId, data) {
    const result = await db.query<CropInputRow>(
      `INSERT INTO crop_inputs (
         farmer_id, farm_crop_id, input_type, input_name, applied_on,
         quantity, unit, nitrogen_pct, phosphorus_pct, potassium_pct,
         application_method, cost_inr, notes, purpose, target_pest, applied_by, next_application_date
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       RETURNING id, farmer_id, farm_crop_id, input_type, input_name,
                 applied_on::text, quantity, unit, nitrogen_pct, phosphorus_pct,
                 potassium_pct, application_method, cost_inr::text, notes, purpose, target_pest, applied_by, next_application_date::text,
                 created_at, updated_at`,
      [
        farmerId,
        farmCropId,
        data.inputType,
        data.inputName,
        data.appliedOn,
        data.quantity,
        data.unit,
        data.nitrogenPct ?? null,
        data.phosphorusPct ?? null,
        data.potassiumPct ?? null,
        data.applicationMethod ?? null,
        costParam(data.costInr),
        data.notes ?? null,
        data.purpose ?? null,
        data.targetPest ?? null,
        data.appliedBy ?? null,
        data.nextApplicationDate ?? null,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error('INSERT failed to return row');
    return mapRow(row);
  },

  async updateCropInput(db, farmerId, farmCropId, id, patch) {
    const sets: string[] = ['updated_at = now()'];
    const params: unknown[] = [id, farmerId, farmCropId];

    const addSet = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };

    if ('inputType' in patch && patch.inputType !== undefined) addSet('input_type', patch.inputType);
    if ('inputName' in patch && patch.inputName !== undefined) addSet('input_name', patch.inputName);
    if ('appliedOn' in patch && patch.appliedOn !== undefined) addSet('applied_on', patch.appliedOn);
    if ('quantity' in patch && patch.quantity !== undefined) addSet('quantity', patch.quantity);
    if ('unit' in patch && patch.unit !== undefined) addSet('unit', patch.unit);
    if ('nitrogenPct' in patch) addSet('nitrogen_pct', patch.nitrogenPct ?? null);
    if ('phosphorusPct' in patch) addSet('phosphorus_pct', patch.phosphorusPct ?? null);
    if ('potassiumPct' in patch) addSet('potassium_pct', patch.potassiumPct ?? null);
    if ('applicationMethod' in patch) addSet('application_method', patch.applicationMethod ?? null);
    if ('costInr' in patch) addSet('cost_inr', costParam(patch.costInr));
    if ('notes' in patch) addSet('notes', patch.notes ?? null);
    if ('purpose' in patch) addSet('purpose', patch.purpose ?? null);
    if ('targetPest' in patch) addSet('target_pest', patch.targetPest ?? null);
    if ('appliedBy' in patch) addSet('applied_by', patch.appliedBy ?? null);
    if ('nextApplicationDate' in patch) addSet('next_application_date', patch.nextApplicationDate ?? null);

    const result = await db.query<CropInputRow>(
      `UPDATE crop_inputs
          SET ${sets.join(', ')}
        WHERE id = $1 AND farmer_id = $2 AND farm_crop_id = $3 AND deleted_at IS NULL
    RETURNING id, farmer_id, farm_crop_id, input_type, input_name,
              applied_on::text, quantity, unit, nitrogen_pct, phosphorus_pct,
              potassium_pct, application_method, cost_inr::text, notes, purpose, target_pest, applied_by, next_application_date::text,
              created_at, updated_at`,
      params,
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  },

  async softDeleteCropInput(db, farmerId, farmCropId, id) {
    const result = await db.query(
      `UPDATE crop_inputs
          SET deleted_at = now()
        WHERE id = $1 AND farmer_id = $2 AND farm_crop_id = $3 AND deleted_at IS NULL`,
      [id, farmerId, farmCropId],
    );
    return (result.rowCount ?? 0) > 0;
  },

  async getAllActiveInputsForCrop(db, farmerId, farmCropId) {
    const result = await db.query<CropInputRow>(
      `SELECT id, farmer_id, farm_crop_id, input_type, input_name,
              applied_on::text, quantity, unit, nitrogen_pct, phosphorus_pct,
              potassium_pct, application_method, cost_inr::text, notes, purpose, target_pest, applied_by, next_application_date::text,
              created_at, updated_at
         FROM crop_inputs
        WHERE farmer_id = $1 AND farm_crop_id = $2 AND deleted_at IS NULL
     ORDER BY applied_on ASC, created_at ASC`,
      [farmerId, farmCropId],
    );
    return result.rows.map(mapRow);
  },

  async listFarmerCropInputs(db, farmerId, filters, limit, cursor) {
    // Ownership is checked twice on purpose: crop_inputs.farmer_id AND the farm_crops -> plots -> farms
    // chain, the same join checkFarmCropBelongsToFarmer uses, so a row whose farmer_id disagrees with
    // its crop's owner can never surface. Crop STATUS is not filtered: a HARVESTED or FAILED crop's
    // inputs are history the farmer still needs. Only soft-deleted crops/plots/farms are excluded,
    // matching the per-crop routes, which 404 on those.
    const params: unknown[] = [farmerId];
    const conditions: string[] = [];
    const add = (sql: (n: number) => string, value: unknown) => {
      params.push(value);
      conditions.push(sql(params.length));
    };

    if (filters.inputType !== undefined) add((n) => `ci.input_type = $${n}`, filters.inputType);
    if (filters.from !== undefined) add((n) => `ci.applied_on >= $${n}::date`, filters.from);
    if (filters.to !== undefined) add((n) => `ci.applied_on <= $${n}::date`, filters.to);
    if (cursor) {
      params.push(cursor.appliedOn, cursor.createdAt, cursor.id);
      const n = params.length;
      conditions.push(
        `(ci.applied_on, ci.created_at, ci.id) < ($${n - 2}::date, $${n - 1}::timestamptz, $${n}::uuid)`,
      );
    }
    params.push(limit + 1);
    const limitParam = params.length;

    const result = await db.query<CropInputRow & { created_at_cursor: string; crop_name: string; plot_name: string }>(
      `SELECT ci.id, ci.farmer_id, ci.farm_crop_id, ci.input_type, ci.input_name,
              ci.applied_on::text AS applied_on, ci.quantity, ci.unit, ci.nitrogen_pct, ci.phosphorus_pct,
              ci.potassium_pct, ci.application_method, ci.cost_inr::text AS cost_inr, ci.notes, ci.purpose, ci.target_pest, ci.applied_by, ci.next_application_date::text AS next_application_date,
              ci.created_at, ci.updated_at,
              to_char(ci.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at_cursor,
              cm.name AS crop_name, p.name AS plot_name
         FROM crop_inputs ci
         JOIN farm_crops fc ON fc.id = ci.farm_crop_id
         JOIN plots p ON p.id = fc.plot_id
         JOIN farms f ON f.id = p.farm_id
         JOIN crop_master cm ON cm.id = fc.crop_id
        WHERE ci.farmer_id = $1
          AND f.farmer_id = $1
          AND ci.deleted_at IS NULL
          AND fc.deleted_at IS NULL
          AND p.deleted_at IS NULL
          AND f.deleted_at IS NULL
          ${conditions.map((c) => `AND ${c}`).join('\n          ')}
     ORDER BY ci.applied_on DESC, ci.created_at DESC, ci.id DESC
        LIMIT $${limitParam}`,
      params,
    );

    const hasMore = result.rows.length > limit;
    const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
    const items: FarmCropInputRecord[] = rows.map((row) => ({
      ...mapRow(row),
      cropName: row.crop_name,
      plotName: row.plot_name,
    }));

    const lastRow = rows[rows.length - 1];
    const next: FarmCropInputCursor | null =
      hasMore && lastRow
        ? {
            appliedOn: String(lastRow.applied_on).slice(0, 10),
            createdAt: lastRow.created_at_cursor,
            id: lastRow.id,
          }
        : null;

    return { items, next };
  },

  async listFarmerPendingNextApplications(db, farmerId, filters, limit, cursor) {
    // Same double ownership check as listFarmerCropInputs (crop_inputs.farmer_id AND the farms chain).
    // Superseded = the same input (lower(trim(name))) applied again LATER on the same planting by a
    // live row; strictly later, so two rows logged the same day do not hide each other, and a
    // deleted later row does not count. Overdue rows are deliberately not filtered out (BR-311).
    const params: unknown[] = [farmerId];
    const conditions: string[] = [];
    const add = (sql: (n: number) => string, value: unknown) => {
      params.push(value);
      conditions.push(sql(params.length));
    };

    if (filters.inputType !== undefined) add((n) => `ci.input_type = $${n}`, filters.inputType);
    if (filters.from !== undefined) add((n) => `ci.applied_on >= $${n}::date`, filters.from);
    if (filters.to !== undefined) add((n) => `ci.applied_on <= $${n}::date`, filters.to);
    if (cursor) {
      params.push(cursor.nextApplicationDate, cursor.id);
      const n = params.length;
      conditions.push(`(ci.next_application_date, ci.id) > ($${n - 1}::date, $${n}::uuid)`);
    }
    params.push(limit + 1);
    const limitParam = params.length;

    const result = await db.query<CropInputRow & { crop_name: string; plot_name: string }>(
      `SELECT ci.id, ci.farmer_id, ci.farm_crop_id, ci.input_type, ci.input_name,
              ci.applied_on::text AS applied_on, ci.quantity, ci.unit, ci.nitrogen_pct, ci.phosphorus_pct,
              ci.potassium_pct, ci.application_method, ci.cost_inr::text AS cost_inr, ci.notes, ci.purpose, ci.target_pest, ci.applied_by, ci.next_application_date::text AS next_application_date,
              ci.created_at, ci.updated_at,
              cm.name AS crop_name, p.name AS plot_name
         FROM crop_inputs ci
         JOIN farm_crops fc ON fc.id = ci.farm_crop_id
         JOIN plots p ON p.id = fc.plot_id
         JOIN farms f ON f.id = p.farm_id
         JOIN crop_master cm ON cm.id = fc.crop_id
        WHERE ci.farmer_id = $1
          AND f.farmer_id = $1
          AND ci.deleted_at IS NULL
          AND ci.next_application_date IS NOT NULL
          AND fc.deleted_at IS NULL
          AND p.deleted_at IS NULL
          AND f.deleted_at IS NULL
          AND NOT EXISTS (
                SELECT 1
                  FROM crop_inputs later
                 WHERE later.farm_crop_id = ci.farm_crop_id
                   AND later.deleted_at IS NULL
                   AND lower(btrim(later.input_name)) = lower(btrim(ci.input_name))
                   AND later.applied_on > ci.applied_on
          )
          ${conditions.map((c) => `AND ${c}`).join('\n          ')}
     ORDER BY ci.next_application_date ASC, ci.id ASC
        LIMIT $${limitParam}`,
      params,
    );

    const hasMore = result.rows.length > limit;
    const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
    const items: FarmCropInputRecord[] = rows.map((row) => ({
      ...mapRow(row),
      cropName: row.crop_name,
      plotName: row.plot_name,
    }));

    const last = items[items.length - 1];
    const next: PendingNextApplicationCursor | null =
      hasMore && last && last.nextApplicationDate !== null
        ? { nextApplicationDate: last.nextApplicationDate, id: last.id }
        : null;

    return { items, next };
  },
};
