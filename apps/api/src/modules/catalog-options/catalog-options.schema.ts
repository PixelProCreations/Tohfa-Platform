/**
 * Catalog options (BR-274): the admin-managed master lists behind the farmer app's dropdowns.
 * Zod schemas and inferred types only — no SQL, no HTTP, no business rules. Mirrors
 * docs/openapi.yaml (CatalogOption*, /admin/catalog-options, /farmers/me/catalog-options) and
 * db/migrations/0237_catalog_options.sql.
 */
import { z } from 'zod';

/**
 * catalog_options.kind. The CHECK catalog_options_kind_chk holds the same nine values (0237, plus
 * APPLICATION_METHOD and INPUT_PURPOSE from 0256, BR-306).
 */
export const catalogOptionKinds = [
  'LIVESTOCK_SPECIES',
  'LIVESTOCK_BREED',
  'PLANT_TYPE',
  'TOOL',
  'EQUIPMENT',
  'MACHINERY',
  'FUEL_TYPE',
  'APPLICATION_METHOD',
  'INPUT_PURPOSE',
] as const;
export type CatalogOptionKind = (typeof catalogOptionKinds)[number];

/** The only kind with a parent (a PARENT_KIND option). */
export const PARENTED_KIND: CatalogOptionKind = 'LIVESTOCK_BREED';
/** The kind a PARENTED_KIND option's parent must be. */
export const PARENT_KIND: CatalogOptionKind = 'LIVESTOCK_SPECIES';

/**
 * The kinds with a code, each with the base a name with no Latin letter or digit falls back to.
 * The code is what a farmer record stores (livestock_animals.species, crop_inputs.purpose), so it
 * is derived once at create time and never changes (BR-274, BR-306). Every other kind has none:
 * catalog_options_code_only_for_coded_kinds_chk (0256) holds the same two kinds.
 */
export const CODED_KIND_FALLBACK: Readonly<Partial<Record<CatalogOptionKind, string>>> = {
  LIVESTOCK_SPECIES: 'SPECIES',
  INPUT_PURPOSE: 'PURPOSE',
};

const optionName = z.string().trim().min(1).max(120);
const sortOrder = z.number().int().min(0).max(100_000);
const booleanQuery = z.enum(['true', 'false']).transform((v) => v === 'true');

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/**
 * GET /v1/admin/catalog-options. `kind` is required. `parentId` only applies to LIVESTOCK_BREED
 * (the service refuses it on other kinds); omitted on breeds, every breed is listed, grouped by
 * species. `includeInactive` defaults to false: retired options (and the breeds of a retired
 * species) are listed only when it is `true`.
 */
export const adminListCatalogOptionsQuery = z
  .object({
    kind: z.enum(catalogOptionKinds),
    parentId: z.string().uuid().optional(),
    includeInactive: booleanQuery.default('false'),
  })
  .strict();
export type AdminListCatalogOptionsQuery = z.infer<typeof adminListCatalogOptionsQuery>;

/** GET /v1/farmers/me/catalog-options. Always active options only, so no includeInactive. */
export const farmerListCatalogOptionsQuery = z
  .object({
    kind: z.enum(catalogOptionKinds),
    parentId: z.string().uuid().optional(),
  })
  .strict();
export type FarmerListCatalogOptionsQuery = z.infer<typeof farmerListCatalogOptionsQuery>;

/**
 * POST /v1/admin/catalog-options. There is no `code` field: a species or purpose code is derived
 * from the name by the server (BR-274, BR-306) and no other kind has one. New options start active.
 */
export const createCatalogOptionBody = z
  .object({
    kind: z.enum(catalogOptionKinds),
    parentId: z.string().uuid().optional(),
    name: optionName,
    nameTa: optionName.nullable().optional(),
    sortOrder: sortOrder.optional(),
  })
  .strict();
export type CreateCatalogOptionBody = z.infer<typeof createCatalogOptionBody>;

/**
 * PATCH /v1/admin/catalog-options/{id}. kind, parentId and code are immutable (BR-274), so they
 * are not fields here: `.strict()` turns an attempt to send them into a 422.
 */
export const updateCatalogOptionBody = z
  .object({
    name: optionName.optional(),
    nameTa: optionName.nullable().optional(),
    sortOrder: sortOrder.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((body) => Object.values(body).some((v) => v !== undefined), { message: 'At least one field must be supplied' });
export type UpdateCatalogOptionBody = z.infer<typeof updateCatalogOptionBody>;

export const catalogOptionIdParams = z.object({ id: z.string().uuid() }).strict();

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

/** One option as the ADMIN endpoints return it. */
export const adminCatalogOption = z
  .object({
    id: z.string().uuid(),
    kind: z.enum(catalogOptionKinds),
    parentId: z.string().uuid().nullable(),
    code: z.string().nullable(),
    name: z.string(),
    nameTa: z.string().nullable(),
    sortOrder: z.number().int(),
    isActive: z.boolean(),
    /** How many live farmer records currently carry this option's text (see catalog-options.repo.ts). */
    usageCount: z.number().int().min(0),
  })
  .strict();
export type AdminCatalogOption = z.infer<typeof adminCatalogOption>;

export const adminCatalogOptionList = z.object({ items: z.array(adminCatalogOption) }).strict();
export type AdminCatalogOptionList = z.infer<typeof adminCatalogOptionList>;

/**
 * One option as the FARMER endpoint returns it. An allow-list (root CLAUDE.md §2.5): adding a
 * column to the table never adds it here. No usage counts, no audit fields.
 */
export const farmerCatalogOption = z
  .object({
    id: z.string().uuid(),
    kind: z.enum(catalogOptionKinds),
    parentId: z.string().uuid().nullable(),
    code: z.string().nullable(),
    name: z.string(),
    nameTa: z.string().nullable(),
  })
  .strict();
export type FarmerCatalogOption = z.infer<typeof farmerCatalogOption>;

export const farmerCatalogOptionList = z.object({ items: z.array(farmerCatalogOption) }).strict();
export type FarmerCatalogOptionList = z.infer<typeof farmerCatalogOptionList>;
