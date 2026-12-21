/**
 * The decisions behind Farm Data > Plants / Livestock / Assets (the admin-managed master lists that fill the
 * farmer app's dropdowns), kept pure so plain-Node vitest can test them (tests/catalogOptions_api.test.ts).
 *
 * One list section and one form serve every tab; what changes is the scope:
 *   Plants    -> whichever of PLANT_TYPE / APPLICATION_METHOD / INPUT_PURPOSE its own kind switch shows (PLANT_TYPE
 *                first, so the tab opens as before). BR-306: methods and purposes are the crop-input dropdowns of the
 *                farmer's crop log, so they sit with the crop-side lists rather than with the farm Assets.
 *   Livestock -> LIVESTOCK_SPECIES, or LIVESTOCK_BREED under the species the admin opened (parentId)
 *   Assets    -> whichever of TOOL / EQUIPMENT / MACHINERY / FUEL_TYPE the kind switch shows
 */
import { ApiError } from '../../../../shell/api/client';
import { adminErrorKey } from '../../api/errors';
import type {
  CatalogOptionDto,
  CatalogOptionKind,
  CreateCatalogOptionBody,
  UpdateCatalogOptionBody,
} from '../../api/catalogOptions';
import { t, type TranslationKey } from '../../i18n';
import { matchesSearch } from './produceLogic';

/** The three Farm Data tabs that show a master list. */
export type CatalogTab = 'plants' | 'livestock' | 'assets';

export type AssetCatalogKind = 'TOOL' | 'EQUIPMENT' | 'MACHINERY' | 'FUEL_TYPE';

/** The Assets kind switch, left to right. */
export const ASSET_KINDS: readonly AssetCatalogKind[] = ['TOOL', 'EQUIPMENT', 'MACHINERY', 'FUEL_TYPE'];

/** The Plants tab's kinds (BR-306 added the crop-input methods and purposes). */
export type PlantCatalogKind = 'PLANT_TYPE' | 'APPLICATION_METHOD' | 'INPUT_PURPOSE';

/** The Plants kind switch, left to right. Its own group, so the Assets switch keeps its four kinds. */
export const PLANT_TAB_KINDS: readonly PlantCatalogKind[] = ['PLANT_TYPE', 'APPLICATION_METHOD', 'INPUT_PURPOSE'];

/** The species whose breeds are listed. */
export interface CatalogParent {
  id: string;
  name: string;
}

export interface CatalogScope {
  kind: CatalogOptionKind;
  /** Only for LIVESTOCK_BREED. */
  parent?: CatalogParent;
}

export function catalogScopeFor(
  tab: CatalogTab,
  assetKind: AssetCatalogKind,
  species: CatalogParent | null,
  plantKind: PlantCatalogKind = 'PLANT_TYPE',
): CatalogScope {
  if (tab === 'plants') return { kind: plantKind };
  if (tab === 'assets') return { kind: assetKind };
  return species === null ? { kind: 'LIVESTOCK_SPECIES' } : { kind: 'LIVESTOCK_BREED', parent: species };
}

/** Singular name of one option of the kind ("Plant type", "Breed"), for the form title. */
export const CATALOG_KIND_LABEL: Record<CatalogOptionKind, TranslationKey> = {
  PLANT_TYPE: 'produce.catalog.kind.PLANT_TYPE',
  LIVESTOCK_SPECIES: 'produce.catalog.kind.LIVESTOCK_SPECIES',
  LIVESTOCK_BREED: 'produce.catalog.kind.LIVESTOCK_BREED',
  TOOL: 'produce.catalog.kind.TOOL',
  EQUIPMENT: 'produce.catalog.kind.EQUIPMENT',
  MACHINERY: 'produce.catalog.kind.MACHINERY',
  FUEL_TYPE: 'produce.catalog.kind.FUEL_TYPE',
  APPLICATION_METHOD: 'produce.catalog.kind.APPLICATION_METHOD',
  INPUT_PURPOSE: 'produce.catalog.kind.INPUT_PURPOSE',
};

/** The bottom CTA of each list ("+ Add Plant Type"). */
export const CATALOG_ADD_LABEL: Record<CatalogOptionKind, TranslationKey> = {
  PLANT_TYPE: 'produce.catalog.add.PLANT_TYPE',
  LIVESTOCK_SPECIES: 'produce.catalog.add.LIVESTOCK_SPECIES',
  LIVESTOCK_BREED: 'produce.catalog.add.LIVESTOCK_BREED',
  TOOL: 'produce.catalog.add.TOOL',
  EQUIPMENT: 'produce.catalog.add.EQUIPMENT',
  MACHINERY: 'produce.catalog.add.MACHINERY',
  FUEL_TYPE: 'produce.catalog.add.FUEL_TYPE',
  APPLICATION_METHOD: 'produce.catalog.add.APPLICATION_METHOD',
  INPUT_PURPOSE: 'produce.catalog.add.INPUT_PURPOSE',
};

/** The heading above each list. Breeds use produce.catalog.heading.breeds with the species name instead. */
export const CATALOG_HEADING: Record<Exclude<CatalogOptionKind, 'LIVESTOCK_BREED'>, TranslationKey> = {
  PLANT_TYPE: 'produce.catalog.heading.PLANT_TYPE',
  LIVESTOCK_SPECIES: 'produce.catalog.heading.LIVESTOCK_SPECIES',
  TOOL: 'produce.catalog.heading.TOOL',
  EQUIPMENT: 'produce.catalog.heading.EQUIPMENT',
  MACHINERY: 'produce.catalog.heading.MACHINERY',
  FUEL_TYPE: 'produce.catalog.heading.FUEL_TYPE',
  APPLICATION_METHOD: 'produce.catalog.heading.APPLICATION_METHOD',
  INPUT_PURPOSE: 'produce.catalog.heading.INPUT_PURPOSE',
};

/** The Assets kind switch labels (plural). */
export const ASSET_KIND_LABEL: Record<AssetCatalogKind, TranslationKey> = {
  TOOL: 'produce.catalog.assetKind.TOOL',
  EQUIPMENT: 'produce.catalog.assetKind.EQUIPMENT',
  MACHINERY: 'produce.catalog.assetKind.MACHINERY',
  FUEL_TYPE: 'produce.catalog.assetKind.FUEL_TYPE',
};

/** The Plants kind switch labels (plural). */
export const PLANT_KIND_LABEL: Record<PlantCatalogKind, TranslationKey> = {
  PLANT_TYPE: 'produce.catalog.plantKind.PLANT_TYPE',
  APPLICATION_METHOD: 'produce.catalog.plantKind.APPLICATION_METHOD',
  INPUT_PURPOSE: 'produce.catalog.plantKind.INPUT_PURPOSE',
};

/** One line about an input purpose's code, for the form: what the key says and its params. */
export interface CatalogCodeNote {
  key: TranslationKey;
  params?: Record<string, string>;
}

/**
 * BR-306: an input purpose's code is what the farmer's crop-input log stores, so the form says how it behaves. The
 * server derives it from the name on create (the admin never types it, the POST has no code field) and it never
 * changes (a rename changes only the name farmers see; the PATCH has no code field either). Only INPUT_PURPOSE gets
 * the line, so the species form (the other coded kind) stays exactly as it was.
 */
export function catalogCodeNote(kind: CatalogOptionKind, item: CatalogOptionDto | undefined): CatalogCodeNote | null {
  if (kind !== 'INPUT_PURPOSE') return null;
  if (item === undefined) return { key: 'produce.catalog.form.codeNoteAdd' };
  if (item.code === null) return null;
  return { key: 'produce.catalog.form.codeNoteEdit', params: { code: item.code } };
}

/** The options whose name or Tamil name contains the query (case-insensitive, trimmed), in server order. */
export function filterCatalogOptions(items: readonly CatalogOptionDto[], query: string): CatalogOptionDto[] {
  return items.filter((i) => matchesSearch(query, i.name, i.nameTa));
}

/** "Used by N farm records" wording, by count. */
export function catalogUsageText(count: number): string {
  if (count <= 0) return t('produce.catalog.usage.none');
  if (count === 1) return t('produce.catalog.usage.one');
  return t('produce.catalog.usage.many', { count });
}

/** The four KPI cards of one master list (Plants, a species' breeds, one Assets kind). */
export interface CatalogKpis {
  /** Every option, retired ones included. */
  total: number;
  active: number;
  retired: number;
  /** Options at least one farmer record uses (usageCount > 0), retired ones included: they still carry records. */
  inUse: number;
}

/**
 * Counted on the device from the whole list (not the search result), like cropKpis. Undefined until the list has
 * loaded, so a card draws the dash, never a false zero.
 */
export function catalogKpis(items: readonly CatalogOptionDto[] | undefined): CatalogKpis | undefined {
  if (items === undefined) return undefined;
  const active = items.filter((i) => i.isActive === true).length;
  return { total: items.length, active, retired: items.length - active, inUse: items.filter((i) => i.usageCount > 0).length };
}

/** The Livestock species-level cards. A field is undefined while the list it needs is not loaded. */
export interface LivestockKpis {
  species: number | undefined;
  activeSpecies: number | undefined;
  /** Every breed of every species, retired ones (and those of a retired species) included. */
  breeds: number | undefined;
  /** Retired species plus retired breeds. A breed of a retired species counts only if it is retired itself. */
  retired: number | undefined;
}

/** `species` is the LIVESTOCK_SPECIES list, `breeds` the all-breeds list (GET without parentId). */
export function livestockKpis(
  species: readonly CatalogOptionDto[] | undefined,
  breeds: readonly CatalogOptionDto[] | undefined,
): LivestockKpis {
  const s = catalogKpis(species);
  const b = catalogKpis(breeds);
  return {
    species: s?.total,
    activeSpecies: s?.active,
    breeds: b?.total,
    retired: s === undefined || b === undefined ? undefined : s.retired + b.retired,
  };
}

/**
 * Longest name the server accepts (the catalog-options contract: name 1..120 after trimming). A field length
 * limit, not a business threshold, so it is not read from system_config.
 */
export const CATALOG_NAME_MAX = 120;

/** Highest sort order the server accepts (catalog-options contract: a whole number 0..100000). A field limit too. */
export const CATALOG_SORT_ORDER_MAX = 100_000;

/** The form as typed: every field a string so the inputs stay controlled. */
export interface CatalogFormValues {
  name: string;
  nameTa: string;
  /** Blank = not sent (the server's default on add, the stored value on edit). */
  sortOrder: string;
}

export function catalogFormValues(item: CatalogOptionDto | undefined): CatalogFormValues {
  if (item === undefined) return { name: '', nameTa: '', sortOrder: '' };
  return { name: item.name, nameTa: item.nameTa ?? '', sortOrder: String(item.sortOrder) };
}

const WHOLE_NUMBER = /^\d+$/;

function parsedSortOrder(raw: string): number | undefined {
  const v = raw.trim();
  return v === '' ? undefined : Number(v);
}

/** The first problem with the form, as an i18n key, or null when it can be sent. */
export function validateCatalogForm(values: CatalogFormValues): TranslationKey | null {
  const name = values.name.trim();
  if (name === '') return 'produce.catalog.form.error.nameRequired';
  if (name.length > CATALOG_NAME_MAX) return 'produce.catalog.form.error.nameTooLong';
  if (values.nameTa.trim().length > CATALOG_NAME_MAX) return 'produce.catalog.form.error.nameTaTooLong';
  const sort = values.sortOrder.trim();
  if (sort !== '' && (!WHOLE_NUMBER.test(sort) || Number(sort) > CATALOG_SORT_ORDER_MAX)) return 'produce.catalog.form.error.sortOrder';
  return null;
}

/** POST body for a new option in the scope: trimmed, optional fields only when filled, a breed with its species. */
export function buildCatalogCreateBody(scope: CatalogScope, values: CatalogFormValues): CreateCatalogOptionBody {
  const body: CreateCatalogOptionBody = { kind: scope.kind, name: values.name.trim() };
  if (scope.parent !== undefined) body.parentId = scope.parent.id;
  const nameTa = values.nameTa.trim();
  if (nameTa !== '') body.nameTa = nameTa;
  const sortOrder = parsedSortOrder(values.sortOrder);
  if (sortOrder !== undefined) body.sortOrder = sortOrder;
  return body;
}

/** PATCH body with only what changed. Empty when nothing did (the form then sends nothing). */
export function buildCatalogPatchBody(item: CatalogOptionDto, values: CatalogFormValues): UpdateCatalogOptionBody {
  const body: UpdateCatalogOptionBody = {};
  const name = values.name.trim();
  if (name !== item.name) body.name = name;
  const nameTa = values.nameTa.trim();
  const storedTa = item.nameTa ?? '';
  if (nameTa !== storedTa) body.nameTa = nameTa === '' ? null : nameTa;
  const sortOrder = parsedSortOrder(values.sortOrder);
  if (sortOrder !== undefined && sortOrder !== item.sortOrder) body.sortOrder = sortOrder;
  return body;
}

/** 409 on these endpoints means the name is already in this list; 422 a rejected body; the rest via adminErrorKey. */
export function catalogFormErrorKey(err: unknown): TranslationKey {
  if (err instanceof ApiError) {
    if (err.status === 409) return 'produce.catalog.form.error.duplicate';
    if (err.status === 422) return 'admin.error.VALIDATION_FAILED';
  }
  return adminErrorKey(err);
}
