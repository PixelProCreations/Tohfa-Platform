/**
 * Produce configuration and the consolidated Produce Calendar (docs/openapi.yaml):
 *
 *   GET    /admin/produce/records              produce.calendar.view_consolidated (BR-142)
 *   GET    /admin/produce/calendar             produce.calendar.view_consolidated
 *   GET    /admin/produce/calendar/events      produce.calendar.view_consolidated
 *   GET    /admin/produce/filter-options       produce.calendar.view_consolidated
 *   GET    /admin/crop-master                  admin.crop_taxonomy.manage
 *   POST   /admin/crop-master                  admin.crop_taxonomy.manage
 *   PATCH  /admin/crop-master/{id}             admin.crop_taxonomy.manage (isActive=false deactivates)
 *   GET    /admin/crop-growth-patterns         admin.crop_taxonomy.manage (BR-264)
 *   GET    /admin/crop-attribute-options       admin.crop_taxonomy.manage: botanical name / family / classification / variety lists
 *   GET    /admin/crop-master/{id}/reference-values   admin.crop_taxonomy.manage (BR-307): soil pH range, N / P / K kg per hectare, note
 *   PUT    /admin/crop-master/{id}/reference-values   admin.crop_taxonomy.manage (BR-307): replaces the whole set (every key, null clears)
 *   GET    /admin/diary/categories             admin.diary_taxonomy.manage (BR-256): every category with its sub-activities, inactive included
 *   PATCH  /admin/diary/categories/{key}       admin.diary_taxonomy.manage (BR-45): name / nameTa / isActive (Diary card Edit)
 *   PATCH  /admin/diary/sub-activities/{key}   admin.diary_taxonomy.manage (BR-45): name / isActive / cropIds (replaces the set)
 *   POST   /admin/diary/categories/{key}/sub-activities   admin.diary_taxonomy.manage (BR-45)
 *   (POST /admin/diary/categories has no wrapper: the app never creates a bare category.)
 *   GET    /admin/platform-events              platform.event.manage
 *   POST   /admin/platform-events              platform.event.manage
 *   PATCH  /admin/platform-events/{id}         platform.event.manage
 *   DELETE /admin/platform-events/{id}         platform.event.manage
 *   GET    /catalog/categories                 public: maps crop_master.categoryId to a name
 *
 * The calendar's `harvest` count is RECORDED harvests only; an expected harvest
 * is a forecast and the server never returns it on the calendar (BR-142 rule 7).
 *
 * None of these writes moves money, so none sends an Idempotency-Key.
 * No UI imports, so any admin area can reuse this module.
 */
import { adminDelete, adminGet, adminPatch, adminPost, adminPut } from './http';
import { adminKeys } from './queryKeys';

export const PRODUCE_MODULE = 'produce';
export const CROP_TAXONOMY_MODULE = 'cropTaxonomy';
export const PLATFORM_EVENTS_MODULE = 'platformEvents';
export const DIARY_TAXONOMY_MODULE = 'diaryTaxonomy';

// ---------------------------------------------------------------------------
// Produce Calendar
// ---------------------------------------------------------------------------

export interface ProduceFilters {
  farmerId?: string | undefined;
  zoneId?: string | undefined;
  cropId?: string | undefined;
  q?: string | undefined;
}

export interface ProduceCalendarDayDto {
  date: string;
  planting: number;
  growthStage: number;
  harvest: number;
  /** Farm diary activities on this day. Optional: a server older than the ACTIVITY event type omits it. */
  activity?: number | undefined;
}

export interface ProduceCalendarDto {
  month: string;
  days: ProduceCalendarDayDto[];
}

/**
 * ACTIVITY is a farm diary entry (category + sub-activity, the taxonomy Crop
 * Data manages). Screens must still survive a type not listed here: a newer
 * server may send one this build has never seen (see produceEventTitle).
 */
export type ProduceEventType = 'PLANTING' | 'GROWTH_STAGE' | 'HARVEST' | 'ACTIVITY';

/** The diary category and sub-activity of an ACTIVITY event; null for every other type. */
export interface ProduceEventActivityDto {
  id: string;
  categoryKey: string;
  categoryName: string;
  categoryNameTa: string | null;
  subActivityKey: string;
  subActivityName: string;
  subActivityNameTa: string | null;
}

export interface ProduceCalendarEventDto {
  eventType: ProduceEventType;
  date: string;
  stage: { code: string; name: string } | null;
  record: {
    id: string;
    /** Null for a FARM diary entry (livestock / farm maintenance): it grows no crop. */
    crop: { id: string; name: string } | null;
    farmer: { id: string; name: string };
    zone: { id: string; name: string } | null;
    /** Null for a FARM diary entry that covers the whole farm rather than one field. */
    plot: { id: string; name: string } | null;
  };
  /** Optional on the wire (older servers omit it); toProduceCalendarEvent turns a missing one into null. */
  activity?: ProduceEventActivityDto | null | undefined;
}

/** One events item as the screens use it: `activity` always present, null when absent. */
export function toProduceCalendarEvent(dto: ProduceCalendarEventDto): ProduceCalendarEventDto {
  return { ...dto, activity: dto.activity ?? null };
}

export interface ProducePageMeta {
  nextCursor: string | null;
  hasMore: boolean;
  total?: number | undefined;
}

export interface ProduceCalendarEventPage {
  items: ProduceCalendarEventDto[];
  page: ProducePageMeta;
}

export interface ProduceRecordPage {
  items: unknown[];
  page: ProducePageMeta;
}

export interface ProduceFilterOptionsDto {
  zones: { id: string; code: string; name: string }[];
  crops: { id: string; name: string; botanicalName: string | null }[];
}

function filterQuery(filters: ProduceFilters) {
  return { farmerId: filters.farmerId, zoneId: filters.zoneId, cropId: filters.cropId, q: filters.q };
}

/** One record and the count of every record in scope (`page.total`); only the count is used. */
export function countProduceRecords(filters: ProduceFilters, signal?: AbortSignal): Promise<ProduceRecordPage> {
  return adminGet<ProduceRecordPage>(
    '/admin/produce/records',
    { ...filterQuery(filters), limit: 1, includeTotal: 'true' },
    signal,
  );
}

/** `month` is YYYY-MM. */
export function getProduceCalendar(month: string, filters: ProduceFilters, signal?: AbortSignal): Promise<ProduceCalendarDto> {
  return adminGet<ProduceCalendarDto>('/admin/produce/calendar', { ...filterQuery(filters), month }, signal);
}

/** `date` is YYYY-MM-DD. */
export function listProduceCalendarEvents(
  date: string,
  filters: ProduceFilters,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<ProduceCalendarEventPage> {
  return adminGet<ProduceCalendarEventPage>(
    '/admin/produce/calendar/events',
    { ...filterQuery(filters), date, cursor },
    signal,
  );
}

export function getProduceFilterOptions(signal?: AbortSignal): Promise<ProduceFilterOptionsDto> {
  return adminGet<ProduceFilterOptionsDto>('/admin/produce/filter-options', undefined, signal);
}

/** Detail returned by GET /admin/produce/records/:id. */
export interface ProduceRecordDetailDto {
  id: string;
  crop: { id: string; name: string; botanicalName: string | null };
  variety: string | null;
  farmer: { id: string; tohfaFarmerId: string; name: string };
  farm: { id: string; name: string };
  zone: { id: string; code: string; name: string } | null;
  plot: {
    id: string;
    name: string;
    areaAcres: number | null;
    soilType: string | null;
    irrigationType: string | null;
    sunExposure: string | null;
  };
  status: 'PLANNED' | 'GROWING' | 'HARVESTED' | 'FAILED';
  plantedOn: string | null;
  expectedHarvestOn: string | null;
  actualHarvestOn: string | null;
  expectedYieldKg: number | null;
  actualYieldKg: number | null;
  related: {
    diaryEntryCount: number;
    inputLogCount: number;
  };
}

export function getProduceRecordDetail(id: string, signal?: AbortSignal): Promise<ProduceRecordDetailDto> {
  return adminGet<ProduceRecordDetailDto>(`/admin/produce/records/${encodeURIComponent(id)}`, undefined, signal);
}

// ---------------------------------------------------------------------------
// Crop taxonomy (crop_master)
// ---------------------------------------------------------------------------

/**
 * The grades a crop can be marked as supporting, in canonical order. REJECT is a QA outcome, never a grade a crop is
 * sold in, so the contract does not allow it here.
 */
export const CROP_SUPPORTED_GRADES = ['GRADE_1', 'GRADE_2', 'GRADE_3'] as const;
export type CropSupportedGrade = (typeof CROP_SUPPORTED_GRADES)[number];

export interface CropMasterDto {
  id: string;
  /** crop_master.code (CRP-001 style), the code the Farm Data crop card shows. Optional: older fixtures omit it. */
  code?: string | undefined;
  slug: string;
  name: string;
  nameTa: string | null;
  categoryId: string;
  botanicalName: string | null;
  defaultUnit: string;
  seasonMonths: number[] | null;
  shelfLifeDays: number | null;
  iconKey: string | null;
  isActive: boolean;
  /**
   * Everything below is optional on purpose: the Add / Edit Crop Type form reads
   * it defensively, so a server that has not shipped a field yet never crashes it.
   * gradeSystem .. description are in docs/openapi.yaml CropMaster; family ..
   * growthStages come from the admin crop-master endpoints only.
   */
  /** DEPRECATED free text, superseded by supportedGrades. Read-only here (older rows); the form never sends it. */
  gradeSystem?: string | null | undefined;
  /** The grades this crop is sold in, canonical order (GRADE_1, GRADE_2, GRADE_3); [] when none. Never REJECT. */
  supportedGrades?: CropSupportedGrade[] | null | undefined;
  durationDays?: string | null | undefined;
  storageTemp?: string | null | undefined;
  description?: string | null | undefined;
  family?: string | null | undefined;
  classification?: string | null | undefined;
  variety?: string | null | undefined;
  suitableZones?: string[] | null | undefined;
  suitableSoils?: string[] | null | undefined;
  notes?: string | null | undefined;
  /** The crop's own growth stages, in order, days per stage; [] when it has none (the universal template applies). */
  growthStages?: CropGrowthStageDto[] | null | undefined;
  /** BR-264: the growth pattern the admin last picked for this crop; display / prefill only. */
  growthPatternKey?: string | null | undefined;
  /** Audit fields of crops.schema.ts cropMasterResponse, read by the Farm Data crop card. */
  deactivationReason?: string | null | undefined;
  /** The creator's display name; present on the admin endpoints only. */
  createdByName?: string | null | undefined;
  createdAt?: string | undefined;
  /** NULL until the first edit. There is no separate deactivated-at field: deactivation stamps this. */
  updatedAt?: string | null | undefined;
  /**
   * BR-263: a short-lived signed URL of the crop's image (expires in minutes, so never
   * cache or store it), or null when the crop has none. Never a storage key.
   */
  imageUrl?: string | null | undefined;
}

/**
 * The seven standard growth stages, in order. Since BR-264 a crop's stages are its own editable list, so these are
 * only the legacy codes a stored stage may still carry (CropGrowthStageDto.stageCode).
 */
export const CROP_GROWTH_STAGE_CODES = [
  'seeding',
  'germination',
  'vegetative',
  'flowering',
  'fruit_setting',
  'ripening',
  'harvest',
] as const;
export type CropGrowthStageCode = (typeof CROP_GROWTH_STAGE_CODES)[number];

/** One stage of a crop's own milestone template, as the admin crop-master endpoints return it (BR-264). */
export interface CropGrowthStageDto {
  /** The legacy code when the stage is one of the seven standard ones, else null. */
  stageCode: CropGrowthStageCode | null;
  name: string;
  nameTa: string | null;
  /** Days spent IN this stage, integer > 0. */
  days: number;
}

/**
 * One stage as POST / PATCH /admin/crop-master take it: the custom shape, which the app always sends now (the server
 * still accepts the legacy {stageCode, days} from old clients). Contract limits: name 1..80 after trimming, unique
 * case-insensitively; nameTa 1..80 or absent / null; days an integer 0..3650 (0 drops the stage); at most 20 entries.
 */
export interface CropGrowthStageInput {
  name: string;
  nameTa?: string | null | undefined;
  days: number;
}

/** A growth pattern stage: a name only; the admin types the days (BR-264). */
export interface CropGrowthPatternStageDto {
  name: string;
  nameTa: string | null;
  sortOrder: number;
}

/** GET /admin/crop-growth-patterns item: active patterns by sortOrder, stages by sortOrder (BR-264). */
export interface CropGrowthPatternDto {
  key: string;
  name: string;
  nameTa: string | null;
  sortOrder: number;
  stages: CropGrowthPatternStageDto[];
}

export interface CropGrowthPatternListDto {
  items: CropGrowthPatternDto[];
}

export interface CropMasterListDto {
  items: CropMasterDto[];
}

/**
 * GET /admin/crop-attribute-options: the values the Botanical & classification dropdowns offer, each list sorted and
 * de-duplicated by the server, including every value already saved on a crop (so a "+ Add" value shows up next time).
 */
export interface CropAttributeOptionsDto {
  botanicalNames: string[];
  families: string[];
  classifications: string[];
  varieties: string[];
}

/** Fields the Add / Edit Crop Type form sends beyond name / category; see the CropMasterCreateRequest contract. */
export interface CropMasterDetailFields {
  botanicalName?: string | undefined;
  seasonMonths?: number[] | undefined;
  durationDays?: string | undefined;
  /** The grades supported, canonical order; omitted when none. (The deprecated gradeSystem text is never sent.) */
  supportedGrades?: CropSupportedGrade[] | undefined;
  description?: string | undefined;
  family?: string | undefined;
  classification?: string | undefined;
  variety?: string | undefined;
  suitableZones?: string[] | undefined;
  suitableSoils?: string[] | undefined;
  notes?: string | undefined;
  growthStages?: CropGrowthStageInput[] | undefined;
  /** BR-264: an existing growth pattern key (unknown = 422). */
  growthPatternKey?: string | undefined;
}

export interface CreateCropMasterBody extends CropMasterDetailFields {
  /** Optional (BR-257k): absent, the server derives it from `name`. The admin form never sends it. */
  slug?: string | undefined;
  name: string;
  nameTa?: string | undefined;
  categoryId: string;
  /** BR-263: the `uploads` id of a CROP_IMAGE signed and PUT before saving. Absent: no image. */
  imageUploadId?: string | undefined;
}

export interface UpdateCropMasterBody {
  name?: string | undefined;
  nameTa?: string | null | undefined;
  categoryId?: string | undefined;
  isActive?: boolean | undefined;
  botanicalName?: string | null | undefined;
  seasonMonths?: number[] | null | undefined;
  durationDays?: string | null | undefined;
  /** Present replaces the whole set ([] clears it); absent leaves it. The deprecated gradeSystem text is never sent. */
  supportedGrades?: CropSupportedGrade[] | undefined;
  description?: string | null | undefined;
  family?: string | null | undefined;
  classification?: string | null | undefined;
  variety?: string | null | undefined;
  suitableZones?: string[] | null | undefined;
  suitableSoils?: string[] | null | undefined;
  notes?: string | null | undefined;
  /** Present replaces the crop's own milestone template; [] removes it; absent / null leaves it. */
  growthStages?: CropGrowthStageInput[] | null | undefined;
  /** BR-264: a pattern key sets it, null clears it, absent leaves it. */
  growthPatternKey?: string | null | undefined;
  /** BR-263: a CROP_IMAGE upload id sets / replaces the image; null removes it; absent leaves it. */
  imageUploadId?: string | null | undefined;
}

/** Contract format of crop_master.slug (crops.schema.ts), not a business rule. */
export const CROP_SLUG_RE = /^[a-z0-9-]{1,80}$/;

export function listCropMaster(signal?: AbortSignal): Promise<CropMasterListDto> {
  return adminGet<CropMasterListDto>('/admin/crop-master', undefined, signal);
}

/** BR-264: the growth patterns the Add / Edit Crop Type form offers (admin.crop_taxonomy.manage). */
export function listCropGrowthPatterns(signal?: AbortSignal): Promise<CropGrowthPatternListDto> {
  return adminGet<CropGrowthPatternListDto>('/admin/crop-growth-patterns', undefined, signal);
}

/** The Botanical & classification dropdown values (admin.crop_taxonomy.manage). */
export function getCropAttributeOptions(signal?: AbortSignal): Promise<CropAttributeOptionsDto> {
  return adminGet<CropAttributeOptionsDto>('/admin/crop-attribute-options', undefined, signal);
}

export function createCropMaster(body: CreateCropMasterBody): Promise<CropMasterDto> {
  // An allow-list, so a stray form field never reaches the strict server schema. Empty values are left out.
  const allowed: CreateCropMasterBody = { name: body.name, categoryId: body.categoryId };
  if (body.slug !== undefined && body.slug !== '') allowed.slug = body.slug;
  if (body.nameTa !== undefined && body.nameTa !== '') allowed.nameTa = body.nameTa;
  if (body.imageUploadId !== undefined && body.imageUploadId !== '') allowed.imageUploadId = body.imageUploadId;
  if (body.growthPatternKey !== undefined && body.growthPatternKey !== '') allowed.growthPatternKey = body.growthPatternKey;
  const text = ['botanicalName', 'durationDays', 'description', 'family', 'classification', 'variety', 'notes'] as const;
  for (const key of text) {
    const value = body[key];
    if (value !== undefined && value !== '') allowed[key] = value;
  }
  const lists = ['seasonMonths', 'supportedGrades', 'suitableZones', 'suitableSoils', 'growthStages'] as const;
  for (const key of lists) {
    const value = body[key];
    if (value !== undefined && value.length > 0) Object.assign(allowed, { [key]: value });
  }
  return adminPost<CropMasterDto>('/admin/crop-master', allowed);
}

export function updateCropMaster(id: string, body: UpdateCropMasterBody): Promise<CropMasterDto> {
  return adminPatch<CropMasterDto>(`/admin/crop-master/${encodeURIComponent(id)}`, body);
}

/**
 * BR-307: a crop's static reference values. N, P and K are kg of nutrient PER HECTARE for one crop cycle (not the
 * whole-planting kg of the farmer's NPK contribution; the server never converts). Every value is null when nothing
 * was saved. updatedBy is the saving admin's user id.
 */
export interface CropReferenceValuesDto {
  cropId: string;
  soilPhMin: number | null;
  soilPhMax: number | null;
  nKgPerHa: number | null;
  pKgPerHa: number | null;
  kKgPerHa: number | null;
  note: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
}

/** PUT body: every key REQUIRED (null clears), so a forgotten field can never keep a stale value. Strict server-side. */
export interface PutCropReferenceValuesBody {
  soilPhMin: number | null;
  soilPhMax: number | null;
  nKgPerHa: number | null;
  pKgPerHa: number | null;
  kKgPerHa: number | null;
  note: string | null;
}

export function getCropReferenceValues(cropId: string, signal?: AbortSignal): Promise<CropReferenceValuesDto> {
  return adminGet<CropReferenceValuesDto>(`/admin/crop-master/${encodeURIComponent(cropId)}/reference-values`, undefined, signal);
}

export function putCropReferenceValues(cropId: string, body: PutCropReferenceValuesBody): Promise<CropReferenceValuesDto> {
  // An allow-list of exactly the six keys, so a stray field never reaches the strict server schema.
  const allowed: PutCropReferenceValuesBody = {
    soilPhMin: body.soilPhMin,
    soilPhMax: body.soilPhMax,
    nKgPerHa: body.nKgPerHa,
    pKgPerHa: body.pKgPerHa,
    kKgPerHa: body.kKgPerHa,
    note: body.note,
  };
  return adminPut<CropReferenceValuesDto>(`/admin/crop-master/${encodeURIComponent(cropId)}/reference-values`, allowed);
}

export interface CatalogCategoryDto {
  id: string;
  name: string;
  slug: string;
  /** The Category schema's display order (the server already sorts by it, then name); optional in the contract. */
  sortOrder?: number | undefined;
}

export function listCatalogCategories(signal?: AbortSignal): Promise<{ items: CatalogCategoryDto[] }> {
  return adminGet<{ items: CatalogCategoryDto[] }>('/catalog/categories', undefined, signal);
}

// ---------------------------------------------------------------------------
// Farm diary taxonomy (admin)
// ---------------------------------------------------------------------------

/** CROP: logged against one field and one growing crop. FARM: livestock / farm maintenance, no crop. */
export type DiaryAppliesTo = 'CROP' | 'FARM';

export interface DiaryCategoryDto {
  key: string;
  name: string;
  nameTa: string | null;
  iconKey: string | null;
  sortOrder: number;
  isActive: boolean;
  /** Optional: a server older than FARM diary entries omits it (treat as CROP). */
  appliesTo?: DiaryAppliesTo | undefined;
}

export interface DiarySubActivityDto {
  key: string;
  categoryKey: string;
  name: string;
  nameTa: string | null;
  sortOrder: number;
  isActive: boolean;
  /** The crop types this sub-activity is offered for; [] means every crop. Optional: an older server omits it. */
  cropIds?: string[] | undefined;
}

/**
 * A category as GET /admin/diary/categories returns it. Every field a screen
 * does not strictly need is optional: the server half was built in parallel and
 * a screen must survive a field it leaves out (see diaryRows in produceLogic).
 */
export interface DiaryCategoryWithSubsDto extends Omit<DiaryCategoryDto, 'nameTa' | 'iconKey' | 'sortOrder' | 'isActive'> {
  nameTa?: string | null | undefined;
  iconKey?: string | null | undefined;
  sortOrder?: number | undefined;
  isActive?: boolean | undefined;
  subActivities?: Partial<DiarySubActivityDto>[] | undefined;
}

export interface DiaryCategoryListDto {
  categories?: DiaryCategoryWithSubsDto[] | undefined;
}

/** Every diary category with its sub-activities, inactive ones too (BR-256), ordered by sortOrder then name. */
export function listDiaryCategories(signal?: AbortSignal): Promise<DiaryCategoryListDto> {
  return adminGet<DiaryCategoryListDto>('/admin/diary/categories', undefined, signal);
}

/**
 * POST /admin/diary/activities: define sub-activities under a category in one
 * request. The server reuses a category whose name matches and creates it
 * otherwise; each activity becomes an option in the farmer's diary dropdown.
 * No cropIds means the activities are offered for every crop.
 */
export interface CreateDiaryActivitiesBody {
  category: { name: string; nameTa?: string; key?: string };
  activities: Array<{ name: string; nameTa?: string }>;
  cropIds?: string[];
}

export interface CreateDiaryActivitiesResultDto {
  category?: (Partial<DiaryCategoryDto> & { created?: boolean | undefined }) | undefined;
  activities?: Partial<DiarySubActivityDto>[] | undefined;
}

export function createDiaryActivities(body: CreateDiaryActivitiesBody): Promise<CreateDiaryActivitiesResultDto> {
  return adminPost<CreateDiaryActivitiesResultDto>('/admin/diary/activities', body);
}

/**
 * The diary taxonomy edit calls behind Farm Data > Diary > Edit (admin.diary_taxonomy.manage, BR-45). Keys are
 * immutable, so no body carries one. cropIds REPLACES the sub-activity's crop set; [] means every crop.
 */
export interface UpdateDiaryCategoryBody {
  name?: string;
  nameTa?: string | null;
  isActive?: boolean;
}

export interface UpdateDiarySubActivityBody {
  name?: string;
  nameTa?: string | null;
  isActive?: boolean;
  cropIds?: string[];
}

export interface CreateDiarySubActivityBody {
  /** Required by the server: `<categoryKey>.<name slug>` (see diarySubKeyFrom in produceLogic). */
  key: string;
  name: string;
  nameTa?: string;
  /** Required by the server (int 0..32767): the new activity's position, after the category's existing ones. */
  sortOrder: number;
  cropIds?: string[];
}

export function updateDiaryCategory(key: string, body: UpdateDiaryCategoryBody): Promise<DiaryCategoryDto> {
  return adminPatch<DiaryCategoryDto>(`/admin/diary/categories/${encodeURIComponent(key)}`, body);
}

export function updateDiarySubActivity(key: string, body: UpdateDiarySubActivityBody): Promise<DiarySubActivityDto> {
  return adminPatch<DiarySubActivityDto>(`/admin/diary/sub-activities/${encodeURIComponent(key)}`, body);
}

export function createDiarySubActivity(categoryKey: string, body: CreateDiarySubActivityBody): Promise<DiarySubActivityDto> {
  return adminPost<DiarySubActivityDto>(`/admin/diary/categories/${encodeURIComponent(categoryKey)}/sub-activities`, body);
}

// ---------------------------------------------------------------------------
// Platform events
// ---------------------------------------------------------------------------

export const PLATFORM_EVENT_TYPES = ['WORKSHOP', 'TRAINING', 'COMMUNITY_MEET', 'MARKET_DAY', 'OTHER'] as const;
export type PlatformEventType = (typeof PLATFORM_EVENT_TYPES)[number];

export const PLATFORM_EVENT_AUDIENCES = ['ALL', 'FARMER', 'CUSTOMER'] as const;
export type PlatformEventAudience = (typeof PLATFORM_EVENT_AUDIENCES)[number];

export interface PlatformEventDto {
  id: string;
  title: string;
  description: string | null;
  eventType: PlatformEventType;
  eventDate: string;
  startTime: string | null;
  endTime: string | null;
  locationName: string | null;
  targetAudience: PlatformEventAudience;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string | null;
}

export interface PlatformEventListDto {
  items: PlatformEventDto[];
  total: number;
  page: number;
  limit: number;
}

export interface CreatePlatformEventBody {
  title: string;
  description?: string | undefined;
  eventType: PlatformEventType;
  eventDate: string;
  startTime?: string | undefined;
  endTime?: string | undefined;
  locationName?: string | undefined;
  targetAudience: PlatformEventAudience;
  isPublished: boolean;
}

/** Partial update: only the fields sent change; null clears an optional field. */
export interface UpdatePlatformEventBody {
  title?: string | undefined;
  description?: string | null | undefined;
  eventType?: PlatformEventType | undefined;
  eventDate?: string | undefined;
  startTime?: string | null | undefined;
  endTime?: string | null | undefined;
  locationName?: string | null | undefined;
  targetAudience?: PlatformEventAudience | undefined;
  isPublished?: boolean | undefined;
}

/** The server's page-size ceiling for this list (calendar.schema.ts). */
export const PLATFORM_EVENTS_PAGE_LIMIT = 100;

export function listPlatformEvents(signal?: AbortSignal): Promise<PlatformEventListDto> {
  return adminGet<PlatformEventListDto>('/admin/platform-events', { page: 1, limit: PLATFORM_EVENTS_PAGE_LIMIT }, signal);
}

export function createPlatformEvent(body: CreatePlatformEventBody): Promise<PlatformEventDto> {
  return adminPost<PlatformEventDto>('/admin/platform-events', body);
}

export function updatePlatformEvent(id: string, body: UpdatePlatformEventBody): Promise<PlatformEventDto> {
  return adminPatch<PlatformEventDto>(`/admin/platform-events/${encodeURIComponent(id)}`, body);
}

export function deletePlatformEvent(id: string): Promise<void> {
  return adminDelete(`/admin/platform-events/${encodeURIComponent(id)}`);
}

// ---------------------------------------------------------------------------
// Query keys
// ---------------------------------------------------------------------------

export const produceKeys = {
  recordCount: (filters: ProduceFilters) =>
    adminKeys.scoped(PRODUCE_MODULE, undefined, { resource: 'recordCount', ...filterKey(filters) }),
  calendar: (month: string, filters: ProduceFilters) =>
    adminKeys.scoped(PRODUCE_MODULE, undefined, { resource: 'calendar', month, ...filterKey(filters) }),
  events: (date: string, filters: ProduceFilters) =>
    adminKeys.scoped(PRODUCE_MODULE, undefined, { resource: 'events', date, ...filterKey(filters) }),
  filterOptions: () => adminKeys.scoped(PRODUCE_MODULE, undefined, { resource: 'filterOptions' }),
  cropMaster: () => adminKeys.scoped(CROP_TAXONOMY_MODULE, undefined, { resource: 'list' }),
  growthPatterns: () => adminKeys.scoped(CROP_TAXONOMY_MODULE, undefined, { resource: 'growthPatterns' }),
  // Under the crop taxonomy module, so a crop create / update (CROP_INVALIDATES) refetches it with the new value.
  attributeOptions: () => adminKeys.scoped(CROP_TAXONOMY_MODULE, undefined, { resource: 'attributeOptions' }),
  categories: () => adminKeys.scoped(CROP_TAXONOMY_MODULE, undefined, { resource: 'categories' }),
  // Under the crop taxonomy module too, so a PUT refetches it (and a crop save does no harm).
  cropReferenceValues: (cropId: string) => adminKeys.scoped(CROP_TAXONOMY_MODULE, undefined, { resource: 'referenceValues', cropId }),
  platformEvents: () => adminKeys.scoped(PLATFORM_EVENTS_MODULE, undefined, { resource: 'list' }),
  diaryCategories: () => adminKeys.scoped(DIARY_TAXONOMY_MODULE, undefined, { resource: 'categories' }),
};

function filterKey(filters: ProduceFilters) {
  return { farmerId: filters.farmerId ?? null, zoneId: filters.zoneId ?? null, cropId: filters.cropId ?? null, q: filters.q ?? null };
}
