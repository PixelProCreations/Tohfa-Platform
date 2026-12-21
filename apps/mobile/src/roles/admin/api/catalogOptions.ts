/**
 * BR-274: admin-managed master lists ("catalog options") that fill the farmer app's dropdowns: plant types, livestock
 * species and their breeds, tools, equipment, machinery and fuel types, and (BR-306) the crop-input application
 * methods and input purposes (docs/openapi.yaml):
 *
 *   GET    /admin/catalog-options?kind=&parentId=&includeInactive=true   admin.catalog_options.manage
 *   POST   /admin/catalog-options                                       admin.catalog_options.manage
 *   PATCH  /admin/catalog-options/{id}                                  admin.catalog_options.manage
 *
 * There is no DELETE: retiring an option is PATCH isActive=false. It only hides the option from farmers'
 * dropdowns; farmer records that already point at it keep it. kind, parentId and code are fixed once created
 * (the server generates the code from the name for a LIVESTOCK_SPECIES and an INPUT_PURPOSE; every other kind,
 * APPLICATION_METHOD included, has code null), so neither the POST nor the PATCH body ever carries a code.
 *
 * None of these writes moves money, so none sends an Idempotency-Key. No UI imports.
 */
import { adminGet, adminPatch, adminPost } from './http';
import { adminKeys } from './queryKeys';

export const CATALOG_OPTIONS_MODULE = 'catalogOptions';

export type CatalogOptionKind =
  | 'LIVESTOCK_SPECIES'
  | 'LIVESTOCK_BREED'
  | 'PLANT_TYPE'
  | 'TOOL'
  | 'EQUIPMENT'
  | 'MACHINERY'
  | 'FUEL_TYPE'
  /** BR-306: how a crop input is applied; code null (the farmer's log stores the method NAME). */
  | 'APPLICATION_METHOD'
  /** BR-306: why a crop input is applied; the server derives an immutable code (the log stores the CODE). */
  | 'INPUT_PURPOSE';

export interface CatalogOptionDto {
  id: string;
  kind: CatalogOptionKind;
  /** The species id for a LIVESTOCK_BREED; null for every other kind. */
  parentId: string | null;
  /**
   * Server-generated from the name and immutable; only a LIVESTOCK_SPECIES and an INPUT_PURPOSE have one, every
   * other kind sends null.
   */
  code: string | null;
  name: string;
  nameTa: string | null;
  sortOrder: number;
  isActive: boolean;
  /** How many farmer records currently use this option. Informational only. */
  usageCount: number;
}

export interface CatalogOptionListDto {
  items: CatalogOptionDto[];
}

export interface CatalogOptionListParams {
  kind: CatalogOptionKind;
  /**
   * LIVESTOCK_BREED only: narrows the breeds to one species (422 on any other kind). Left out on a breed list, the
   * server returns every breed of every species (the Livestock KPI cards use that).
   */
  parentId?: string | undefined;
}

export interface CreateCatalogOptionBody {
  kind: CatalogOptionKind;
  parentId?: string | undefined;
  name: string;
  nameTa?: string | undefined;
  sortOrder?: number | undefined;
}

export interface UpdateCatalogOptionBody {
  name?: string | undefined;
  /** null clears a Tamil name that was set. */
  nameTa?: string | null | undefined;
  sortOrder?: number | undefined;
  isActive?: boolean | undefined;
}

/** Every option of one kind (and parent), retired ones included: the admin list shows both. */
export function listCatalogOptions(params: CatalogOptionListParams, signal?: AbortSignal): Promise<CatalogOptionListDto> {
  return adminGet<CatalogOptionListDto>(
    '/admin/catalog-options',
    {
      kind: params.kind,
      ...(params.parentId === undefined ? {} : { parentId: params.parentId }),
      includeInactive: true,
    },
    signal,
  );
}

export function createCatalogOption(body: CreateCatalogOptionBody): Promise<CatalogOptionDto> {
  // An allow-list, so a stray form field never reaches the strict server schema. Empty values are left out.
  const allowed: CreateCatalogOptionBody = { kind: body.kind, name: body.name };
  if (body.parentId !== undefined && body.parentId !== '') allowed.parentId = body.parentId;
  if (body.nameTa !== undefined && body.nameTa !== '') allowed.nameTa = body.nameTa;
  if (body.sortOrder !== undefined) allowed.sortOrder = body.sortOrder;
  return adminPost<CatalogOptionDto>('/admin/catalog-options', allowed);
}

export function updateCatalogOption(id: string, body: UpdateCatalogOptionBody): Promise<CatalogOptionDto> {
  return adminPatch<CatalogOptionDto>(`/admin/catalog-options/${encodeURIComponent(id)}`, body);
}

export const catalogOptionKeys = {
  list: (params: CatalogOptionListParams) =>
    adminKeys.scoped(CATALOG_OPTIONS_MODULE, undefined, { resource: 'list', kind: params.kind, parentId: params.parentId ?? null }),
};
