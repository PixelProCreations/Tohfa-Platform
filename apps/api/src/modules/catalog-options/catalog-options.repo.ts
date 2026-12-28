/**
 * Catalog options (BR-274) — SQL only. Every function takes an `Executor` so the service can run
 * it inside its own transaction.
 *
 * USAGE COUNTS. `usageCount` is how many live (not soft-deleted) farmer records currently carry
 * an option's text. Farmer records hold free text, never an id of this table (BR-274), so the
 * match is by text, ignoring case and surrounding spaces:
 *
 *   LIVESTOCK_SPECIES  livestock_animals.species = option.code (exact: it is a code)
 *   LIVESTOCK_BREED    livestock_animals.breed, among animals of the breed's species only
 *   PLANT_TYPE         tree_plantings.species_name
 *   TOOL / EQUIPMENT / MACHINERY   farm_assets.name of that category
 *   FUEL_TYPE          farm_assets.fuel_type (any category)
 *   APPLICATION_METHOD crop_inputs.application_method (BR-306: the app stores the method's name)
 *   INPUT_PURPOSE      crop_inputs.purpose = option.code (exact: it is a code, BR-56k)
 *
 * Every animal counts whatever its lifecycle status (a sold animal still records its breed). The
 * counts come from ONE grouped sub-query joined to the list, never a query per option.
 */
import type { Executor } from '../../db/pool.js';
import type { CatalogOptionKind } from './catalog-options.schema.js';

export interface CatalogOptionRow {
  id: string;
  kind: CatalogOptionKind;
  parentId: string | null;
  code: string | null;
  name: string;
  nameTa: string | null;
  sortOrder: number;
  isActive: boolean;
}

export interface AdminCatalogOptionRow extends CatalogOptionRow {
  usageCount: number;
}

export interface InsertCatalogOptionData {
  kind: CatalogOptionKind;
  parentId: string | null;
  code: string | null;
  name: string;
  nameTa: string | null;
  sortOrder: number;
  createdBy: string;
}

export interface CatalogOptionPatch {
  name?: string | undefined;
  nameTa?: string | null | undefined;
  sortOrder?: number | undefined;
  isActive?: boolean | undefined;
}

export interface CatalogOptionsRepo {
  /** One kind (optionally one parent), with usage counts. `includeInactive: false` hides retired
   *  options and the breeds of a retired species. */
  listAdmin(db: Executor, f: { kind: CatalogOptionKind; parentId?: string | undefined; includeInactive: boolean }): Promise<AdminCatalogOptionRow[]>;
  findAdminById(db: Executor, id: string): Promise<AdminCatalogOptionRow | null>;
  /** Active options of one kind (a breed also needs an active species). */
  listActive(db: Executor, f: { kind: CatalogOptionKind; parentId?: string | undefined }): Promise<CatalogOptionRow[]>;
  findById(db: Executor, id: string): Promise<CatalogOptionRow | null>;
  /** The option of (kind, parent) with this name ignoring case, active or not. */
  findByName(db: Executor, f: { kind: CatalogOptionKind; parentId: string | null; name: string; excludeId?: string | undefined }): Promise<CatalogOptionRow | null>;
  /** Codes of `kind` equal to `base` or of the form `base_<anything>`, retired options included.
   *  Per kind: codes are unique per kind (uq_catalog_options_kind_code, BR-306). */
  findTakenCodes(db: Executor, base: string, kind: CatalogOptionKind): Promise<string[]>;
  /** max(sort_order) + 10 within (kind, parent); 10 for an empty list. */
  nextSortOrder(db: Executor, kind: CatalogOptionKind, parentId: string | null): Promise<number>;
  insert(db: Executor, data: InsertCatalogOptionData): Promise<string>;
  update(db: Executor, id: string, patch: CatalogOptionPatch): Promise<boolean>;
  /** BR-274: livestock_animals.species must name an ACTIVE species (livestock.service.ts). */
  isActiveSpeciesCode(db: Executor, code: string): Promise<boolean>;
}

interface OptionDbRow {
  id: string;
  kind: CatalogOptionKind;
  parent_id: string | null;
  code: string | null;
  name: string;
  name_ta: string | null;
  sort_order: number;
  is_active: boolean;
  usage_count?: number;
}

const COLUMNS = `co.id, co.kind, co.parent_id, co.code, co.name, co.name_ta, co.sort_order, co.is_active`;

function toRow(r: OptionDbRow): CatalogOptionRow {
  return {
    id: r.id,
    kind: r.kind,
    parentId: r.parent_id,
    code: r.code,
    name: r.name,
    nameTa: r.name_ta,
    sortOrder: r.sort_order,
    isActive: r.is_active,
  };
}

function toAdminRow(r: OptionDbRow): AdminCatalogOptionRow {
  return { ...toRow(r), usageCount: r.usage_count ?? 0 };
}

/**
 * The grouped usage sub-query `u` for one kind and the condition joining it to option `co` (with
 * its parent `p`). `kind` comes from a closed enum, never from request text, so the fragments are
 * fixed strings; the one value that varies (the asset category) is bound as $1.
 */
function usageJoin(kind: CatalogOptionKind): { sql: string; on: string; params: unknown[] } {
  switch (kind) {
    case 'LIVESTOCK_SPECIES':
      return {
        sql: `SELECT species AS key, count(*)::int AS n FROM livestock_animals WHERE deleted_at IS NULL GROUP BY species`,
        on: `u.key = co.code`,
        params: [],
      };
    case 'LIVESTOCK_BREED':
      return {
        sql: `SELECT species, lower(btrim(breed)) AS key, count(*)::int AS n
                FROM livestock_animals
               WHERE deleted_at IS NULL AND breed IS NOT NULL
               GROUP BY species, lower(btrim(breed))`,
        on: `u.species = p.code AND u.key = lower(co.name)`,
        params: [],
      };
    case 'PLANT_TYPE':
      return {
        sql: `SELECT lower(btrim(species_name)) AS key, count(*)::int AS n FROM tree_plantings WHERE deleted_at IS NULL GROUP BY 1`,
        on: `u.key = lower(co.name)`,
        params: [],
      };
    case 'TOOL':
    case 'EQUIPMENT':
    case 'MACHINERY':
      return {
        sql: `SELECT lower(btrim(name)) AS key, count(*)::int AS n FROM farm_assets WHERE deleted_at IS NULL AND category = $1 GROUP BY 1`,
        on: `u.key = lower(co.name)`,
        params: [kind],
      };
    case 'FUEL_TYPE':
      return {
        sql: `SELECT lower(btrim(fuel_type)) AS key, count(*)::int AS n FROM farm_assets WHERE deleted_at IS NULL AND fuel_type IS NOT NULL GROUP BY 1`,
        on: `u.key = lower(co.name)`,
        params: [],
      };
    case 'APPLICATION_METHOD':
      return {
        sql: `SELECT lower(btrim(application_method)) AS key, count(*)::int AS n
                FROM crop_inputs
               WHERE deleted_at IS NULL AND application_method IS NOT NULL
               GROUP BY 1`,
        on: `u.key = lower(co.name)`,
        params: [],
      };
    case 'INPUT_PURPOSE':
      return {
        sql: `SELECT purpose AS key, count(*)::int AS n FROM crop_inputs WHERE deleted_at IS NULL AND purpose IS NOT NULL GROUP BY purpose`,
        on: `u.key = co.code`,
        params: [],
      };
  }
}

/** Retired options are hidden, and so is a breed whose species is retired. */
const VISIBLE = `co.is_active AND (co.parent_id IS NULL OR p.is_active)`;

/** sortOrder then name; breeds of several species are grouped by their species' own order. */
const ORDER = `ORDER BY p.sort_order NULLS FIRST, lower(p.name) NULLS FIRST, co.sort_order, lower(co.name), co.id`;

/** A bound filter: `sql` receives the placeholder (`$n`) its value was given. */
interface BoundFilter {
  sql: (placeholder: string) => string;
  value: unknown;
}

async function selectAdmin(
  db: Executor,
  kind: CatalogOptionKind,
  filters: BoundFilter[],
  plainConditions: string[] = [],
): Promise<AdminCatalogOptionRow[]> {
  const usage = usageJoin(kind);
  const params: unknown[] = [...usage.params, kind];
  const conditions = [`co.kind = $${params.length}`];
  for (const f of filters) {
    params.push(f.value);
    conditions.push(f.sql(`$${params.length}`));
  }
  conditions.push(...plainConditions);
  const { rows } = await db.query<OptionDbRow>(
    `SELECT ${COLUMNS}, coalesce(u.n, 0)::int AS usage_count
       FROM catalog_options co
       LEFT JOIN catalog_options p ON p.id = co.parent_id
       LEFT JOIN (${usage.sql}) u ON ${usage.on}
      WHERE ${conditions.join(' AND ')}
      ${ORDER}`,
    params,
  );
  return rows.map(toAdminRow);
}

export const catalogOptionsRepo: CatalogOptionsRepo = {
  async listAdmin(db, f) {
    const filters: BoundFilter[] = f.parentId === undefined ? [] : [{ sql: (p) => `co.parent_id = ${p}`, value: f.parentId }];
    return selectAdmin(db, f.kind, filters, f.includeInactive ? [] : [VISIBLE]);
  },

  async findAdminById(db, id) {
    const kindRow = await db.query<{ kind: CatalogOptionKind }>(`SELECT kind FROM catalog_options WHERE id = $1`, [id]);
    const kind = kindRow.rows[0]?.kind;
    if (kind === undefined) return null;
    const rows = await selectAdmin(db, kind, [{ sql: (p) => `co.id = ${p}`, value: id }]);
    return rows[0] ?? null;
  },

  async listActive(db, f) {
    const params: unknown[] = [f.kind];
    if (f.parentId !== undefined) params.push(f.parentId);
    const { rows } = await db.query<OptionDbRow>(
      `SELECT ${COLUMNS}
         FROM catalog_options co
         LEFT JOIN catalog_options p ON p.id = co.parent_id
        WHERE co.kind = $1 ${f.parentId === undefined ? '' : 'AND co.parent_id = $2'} AND ${VISIBLE}
        ${ORDER}`,
      params,
    );
    return rows.map(toRow);
  },

  async findById(db, id) {
    const { rows } = await db.query<OptionDbRow>(`SELECT ${COLUMNS} FROM catalog_options co WHERE co.id = $1`, [id]);
    return rows[0] === undefined ? null : toRow(rows[0]);
  },

  async findByName(db, f) {
    const { rows } = await db.query<OptionDbRow>(
      `SELECT ${COLUMNS} FROM catalog_options co
        WHERE co.kind = $1
          AND co.parent_id IS NOT DISTINCT FROM $2::uuid
          AND lower(co.name) = lower($3)
          AND ($4::uuid IS NULL OR co.id <> $4::uuid)
        LIMIT 1`,
      [f.kind, f.parentId, f.name, f.excludeId ?? null],
    );
    return rows[0] === undefined ? null : toRow(rows[0]);
  },

  async findTakenCodes(db, base, kind) {
    // `_` is a LIKE wildcard, so the prefix test is done with left() instead of LIKE.
    const { rows } = await db.query<{ code: string }>(
      `SELECT code FROM catalog_options
        WHERE kind = $2 AND code IS NOT NULL AND (code = $1 OR left(code, length($1) + 1) = $1 || '_')`,
      [base, kind],
    );
    return rows.map((r) => r.code);
  },

  async nextSortOrder(db, kind, parentId) {
    const { rows } = await db.query<{ next: number }>(
      `SELECT (coalesce(max(sort_order), 0) + 10)::int AS next
         FROM catalog_options WHERE kind = $1 AND parent_id IS NOT DISTINCT FROM $2::uuid`,
      [kind, parentId],
    );
    return Math.min(rows[0]?.next ?? 10, 100_000);
  },

  async insert(db, data) {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO catalog_options (kind, parent_id, code, name, name_ta, sort_order, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [data.kind, data.parentId, data.code, data.name, data.nameTa, data.sortOrder, data.createdBy],
    );
    const id = rows[0]?.id;
    if (id === undefined) throw new Error('catalog_options insert returned no row');
    return id;
  },

  async update(db, id, patch) {
    const sets: string[] = [];
    const params: unknown[] = [id];
    const set = (column: string, value: unknown): void => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if (patch.name !== undefined) set('name', patch.name);
    if (patch.nameTa !== undefined) set('name_ta', patch.nameTa);
    if (patch.sortOrder !== undefined) set('sort_order', patch.sortOrder);
    if (patch.isActive !== undefined) set('is_active', patch.isActive);
    // An all-undefined patch still touches the row (updated_at), so the audit row has a change to point at.
    if (sets.length === 0) sets.push('name = name');
    const result = await db.query(`UPDATE catalog_options SET ${sets.join(', ')} WHERE id = $1`, params);
    return (result.rowCount ?? 0) > 0;
  },

  async isActiveSpeciesCode(db, code) {
    const { rows } = await db.query(
      `SELECT 1 FROM catalog_options WHERE kind = 'LIVESTOCK_SPECIES' AND code = $1 AND is_active`,
      [code],
    );
    return rows.length > 0;
  },
};
