import { api } from '../../../shell/api/client';

// ---------------------------------------------------------------------------
// Admin-managed master lists ("catalog options") that fill the farmer app's
// dropdowns: animal type and breed, tree / plant type, tool / equipment /
// machinery name and fuel type.
//
// GET /farmers/me/catalog-options?kind=&parentId=  (farmer.catalog_options.view)
// The server returns ACTIVE options only, already sorted by sortOrder then
// name. Nothing here is a business rule: the lists only help the farmer type
// less. Every record still stores free text (breed, speciesName, asset name,
// fuelType) except the animal species, which is the option's `code`.
// ---------------------------------------------------------------------------

export const catalogOptionKinds = [
  'LIVESTOCK_SPECIES',
  'LIVESTOCK_BREED',
  'PLANT_TYPE',
  'TOOL',
  'EQUIPMENT',
  'MACHINERY',
  'FUEL_TYPE',
] as const;
export type CatalogOptionKind = (typeof catalogOptionKinds)[number];

export interface CatalogOption {
  id: string;
  kind: CatalogOptionKind;
  /** LIVESTOCK_BREED: the species option's id. Null for every other kind. */
  parentId: string | null;
  code: string;
  name: string;
  nameTa: string | null;
}

export interface ListCatalogOptionsResponse {
  items: CatalogOption[];
}

/** The response did not carry an `items` array: treated like a failed load. */
export class MalformedCatalogOptionsError extends Error {
  constructor() {
    super('catalog-options response has no items array');
    this.name = 'MalformedCatalogOptionsError';
  }
}

function isCatalogOption(value: unknown): value is CatalogOption {
  if (typeof value !== 'object' || value === null) return false;
  const o = value as Record<string, unknown>;
  return typeof o['id'] === 'string' && typeof o['code'] === 'string' && typeof o['name'] === 'string';
}

/**
 * GET /farmers/me/catalog-options?kind=&parentId=
 *
 * Rows missing an id / code / name are dropped rather than shown blank. A
 * body without an `items` array throws, so the caller falls back to free text.
 */
export async function listCatalogOptions(
  kind: CatalogOptionKind,
  parentId?: string,
  signal?: AbortSignal,
): Promise<ListCatalogOptionsResponse> {
  const params = new URLSearchParams();
  params.append('kind', kind);
  if (parentId !== undefined) params.append('parentId', parentId);
  const body = await api.get<unknown>(`/farmers/me/catalog-options?${params.toString()}`, signal);
  const items = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) throw new MalformedCatalogOptionsError();
  return {
    items: items.filter(isCatalogOption).map((o) => ({
      id: o.id,
      kind: o.kind,
      parentId: typeof o.parentId === 'string' ? o.parentId : null,
      code: o.code,
      name: o.name,
      nameTa: typeof o.nameTa === 'string' && o.nameTa.trim() !== '' ? o.nameTa : null,
    })),
  };
}
