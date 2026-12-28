/**
 * Exact query params and write bodies of the Produce & Crop calls, as the Super Admin mobile clients send them
 * (origin/Dev: roles/admin/api/{produce,w5ProduceRecords,catalogOptions,farmers}.ts, screens/produce/cropImageUpload.ts).
 * Write bodies are allow-lists, so a stray form field never reaches a strict server schema.
 */
import { checkImageFile, problemFieldNames } from '../community/community-uploads.logic';
import { problemOf } from './produce.logic';
import {
  PLATFORM_EVENTS_PAGE_LIMIT,
  type CatalogOptionListParams,
  type CreateCatalogOptionBody,
  type CreateCropMasterBody,
  type CropImageSignBody,
  type ProduceFilters,
  type ProduceRecordListFilters,
  type PutCropReferenceValuesBody,
} from './produce.types';

export type QueryParams = Record<string, string>;

/** Drops absent and blank values: the server rejects an empty `q` or id. */
function compact(values: Readonly<Record<string, string | undefined>>): QueryParams {
  const out: QueryParams = {};
  for (const [key, value] of Object.entries(values)) {
    const text = value?.trim();
    if (text !== undefined && text !== '') out[key] = text;
  }
  return out;
}

const filterParams = (f: ProduceFilters) => ({ farmerId: f.farmerId, zoneId: f.zoneId, cropId: f.cropId, q: f.q });

export function recordListQuery(filters: ProduceRecordListFilters, cursor?: string): QueryParams {
  return compact({ ...filterParams(filters), status: filters.statuses?.join(','), includeTotal: 'true', cursor });
}

/** One record and the count of every match: only `page.total` is used. */
export function recordCountQuery(filters: ProduceFilters): QueryParams {
  return compact({ ...filterParams(filters), limit: '1', includeTotal: 'true' });
}

/** `month` is YYYY-MM. */
export function calendarQuery(month: string, filters: ProduceFilters): QueryParams {
  return compact({ ...filterParams(filters), month });
}

/** `date` is YYYY-MM-DD. */
export function calendarEventsQuery(date: string, filters: ProduceFilters, cursor?: string): QueryParams {
  return compact({ ...filterParams(filters), date, cursor });
}

/** Retired options are always asked for: the admin list shows both. */
export function catalogOptionsQuery(params: CatalogOptionListParams): QueryParams {
  return compact({ kind: params.kind, parentId: params.parentId, includeInactive: 'true' });
}

export function platformEventsQuery(): QueryParams {
  return { page: '1', limit: String(PLATFORM_EVENTS_PAGE_LIMIT) };
}

export function farmersQuery(search: string): QueryParams {
  return compact({ q: search });
}

const CROP_TEXT_FIELDS = ['slug', 'nameTa', 'imageUploadId', 'growthPatternKey', 'botanicalName', 'durationDays', 'description', 'family', 'classification', 'variety', 'notes'] as const;
const CROP_LIST_FIELDS = ['seasonMonths', 'supportedGrades', 'suitableZones', 'suitableSoils', 'growthStages'] as const;

export function createCropPayload(body: CreateCropMasterBody): CreateCropMasterBody {
  const allowed: CreateCropMasterBody = { name: body.name, categoryId: body.categoryId };
  for (const key of CROP_TEXT_FIELDS) {
    const value = body[key];
    if (value !== undefined && value !== '') allowed[key] = value;
  }
  for (const key of CROP_LIST_FIELDS) {
    const value = body[key];
    if (value !== undefined && value.length > 0) Object.assign(allowed, { [key]: value });
  }
  return allowed;
}

/** BR-307: exactly the six keys, always all of them (null clears). */
export function referenceValuesPayload(body: PutCropReferenceValuesBody): PutCropReferenceValuesBody {
  return {
    soilPhMin: body.soilPhMin,
    soilPhMax: body.soilPhMax,
    nKgPerHa: body.nKgPerHa,
    pKgPerHa: body.pKgPerHa,
    kKgPerHa: body.kKgPerHa,
    note: body.note,
  };
}

export function createCatalogOptionPayload(body: CreateCatalogOptionBody): CreateCatalogOptionBody {
  const allowed: CreateCatalogOptionBody = { kind: body.kind, name: body.name };
  if (body.parentId !== undefined && body.parentId !== '') allowed.parentId = body.parentId;
  if (body.nameTa !== undefined && body.nameTa !== '') allowed.nameTa = body.nameTa;
  if (body.sortOrder !== undefined) allowed.sortOrder = body.sortOrder;
  return allowed;
}

/** BR-263: the POST /uploads/sign body of a crop image, or null for a file the server would refuse (type or size). */
export function cropImageSignBody(file: Pick<File, 'name' | 'type' | 'size'>): CropImageSignBody | null {
  const check = checkImageFile(file);
  if (!check.ok) return null;
  return { purpose: 'CROP_IMAGE', contentType: check.contentType, sizeBytes: file.size, ...(file.name === '' ? {} : { fileName: file.name.slice(0, 200) }) };
}

/** The crop write refused the `imageUploadId` itself (unknown, already used, not a CROP_IMAGE): upload it again. */
export function isCropImageUploadIdRejected(err: unknown): boolean {
  return problemOf(err).code === 'VALIDATION_FAILED' && problemFieldNames(err).includes('imageUploadId');
}
