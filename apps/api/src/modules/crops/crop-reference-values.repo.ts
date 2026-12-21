/**
 * BR-307: SQL for crop_reference_values (migration 0258). Every function takes an Executor so the
 * service can run the crop lock, the upsert and the audit row on one transaction.
 *
 * pg returns numeric columns as strings (db/pool.ts sets that parser so money never becomes a
 * float). These are not money, they are admin-typed reference numbers with at most two decimals,
 * and the API contract carries them as JSON numbers, so they are converted here in the mapper.
 */
import type { Executor } from '../../db/pool.js';

export interface CropReferenceValuesInput {
  soilPhMin: number | null;
  soilPhMax: number | null;
  nKgPerHa: number | null;
  pKgPerHa: number | null;
  kKgPerHa: number | null;
  note: string | null;
}

export interface CropReferenceValuesRecord extends CropReferenceValuesInput {
  cropId: string;
  updatedBy: string | null;
  updatedAt: string | null;
}

interface CropReferenceValuesRow {
  crop_id: string;
  soil_ph_min: string | null;
  soil_ph_max: string | null;
  n_kg_per_ha: string | null;
  p_kg_per_ha: string | null;
  k_kg_per_ha: string | null;
  note: string | null;
  updated_by: string | null;
  updated_at: Date | null;
}

const COLUMNS = `crop_id, soil_ph_min, soil_ph_max, n_kg_per_ha, p_kg_per_ha, k_kg_per_ha,
                 note, updated_by, updated_at`;

/** numeric -> JSON number (null stays null). */
export function numericOrNull(value: string | null): number | null {
  return value === null ? null : Number(value);
}

function toRecord(row: CropReferenceValuesRow): CropReferenceValuesRecord {
  return {
    cropId: row.crop_id,
    soilPhMin: numericOrNull(row.soil_ph_min),
    soilPhMax: numericOrNull(row.soil_ph_max),
    nKgPerHa: numericOrNull(row.n_kg_per_ha),
    pKgPerHa: numericOrNull(row.p_kg_per_ha),
    kKgPerHa: numericOrNull(row.k_kg_per_ha),
    note: row.note,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at === null ? null : row.updated_at.toISOString(),
  };
}

export interface CropReferenceValuesRepo {
  /**
   * True when the crop exists and is not soft-deleted. With `forUpdate` the crop row is locked, so
   * two concurrent PUTs on one crop are serialised and each audit row's `before` is the state the
   * write really replaced.
   */
  findLiveCrop(db: Executor, cropId: string, opts?: { forUpdate?: boolean }): Promise<boolean>;
  /** The saved set, or null when the crop has none. */
  find(db: Executor, cropId: string): Promise<CropReferenceValuesRecord | null>;
  /** Insert or fully replace the crop's set (every column written, nulls included). */
  upsert(
    db: Executor,
    cropId: string,
    values: CropReferenceValuesInput,
    updatedBy: string,
  ): Promise<CropReferenceValuesRecord>;
}

export const cropReferenceValuesRepo: CropReferenceValuesRepo = {
  async findLiveCrop(db, cropId, opts = {}) {
    const result = await db.query(
      `SELECT id FROM crop_master WHERE id = $1 AND deleted_at IS NULL${opts.forUpdate === true ? ' FOR UPDATE' : ''}`,
      [cropId],
    );
    return result.rowCount === 1;
  },

  async find(db, cropId) {
    const result = await db.query<CropReferenceValuesRow>(
      `SELECT ${COLUMNS} FROM crop_reference_values WHERE crop_id = $1`,
      [cropId],
    );
    const row = result.rows[0];
    return row === undefined ? null : toRecord(row);
  },

  async upsert(db, cropId, values, updatedBy) {
    // updated_at is set on INSERT too (the touch trigger only fires on UPDATE), so a first save
    // reports when it happened instead of null.
    const result = await db.query<CropReferenceValuesRow>(
      `INSERT INTO crop_reference_values
         (crop_id, soil_ph_min, soil_ph_max, n_kg_per_ha, p_kg_per_ha, k_kg_per_ha, note, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
       ON CONFLICT (crop_id) DO UPDATE SET
         soil_ph_min   = EXCLUDED.soil_ph_min,
         soil_ph_max   = EXCLUDED.soil_ph_max,
         n_kg_per_ha = EXCLUDED.n_kg_per_ha,
         p_kg_per_ha = EXCLUDED.p_kg_per_ha,
         k_kg_per_ha = EXCLUDED.k_kg_per_ha,
         note          = EXCLUDED.note,
         updated_by    = EXCLUDED.updated_by,
         updated_at    = now()
       RETURNING ${COLUMNS}`,
      [
        cropId,
        values.soilPhMin,
        values.soilPhMax,
        values.nKgPerHa,
        values.pKgPerHa,
        values.kKgPerHa,
        values.note,
        updatedBy,
      ],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('crop_reference_values upsert returned no row');
    return toRecord(row);
  },
};
