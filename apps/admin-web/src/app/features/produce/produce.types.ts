/**
 * Wire shapes of Produce & Crop, copied from the Super Admin mobile clients (origin/Dev:
 * apps/mobile/src/roles/admin/api/{produce,w5ProduceRecords,catalogOptions,adminFarmRecords}.ts), which
 * follow docs/openapi.yaml. Field names are the contract's. Types and contract constants only.
 */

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

export interface CatalogCategoryDto {
  id: string;
  name: string;
  slug: string;
  /** The Category schema's display order (the server already sorts by it, then name); optional in the contract. */
  sortOrder?: number | undefined;
}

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

/** openapi CropRecordSummary.status. */
export const PRODUCE_RECORD_STATUSES = ['PLANNED', 'GROWING', 'HARVESTED', 'FAILED'] as const;

export type ProduceRecordStatus = (typeof PRODUCE_RECORD_STATUSES)[number];

/** openapi CropRecordSummary. */
export interface ProduceRecordSummaryDto {
  id: string;
  crop: { id: string; name: string; botanicalName: string | null };
  variety: string | null;
  farmer: { id: string; tohfaFarmerId: string; name: string };
  farm: { id: string; name: string };
  zone: { id: string; code: string; name: string } | null;
  plot: { id: string; name: string; areaAcres: number | null };
  status: ProduceRecordStatus;
  plantedOn: string | null;
  expectedHarvestOn: string | null;
  actualHarvestOn: string | null;
  expectedYieldKg: number | null;
  actualYieldKg: number | null;
  createdAt: string;
  updatedAt: string | null;
}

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

export interface AdminDiaryEntryDetailDto {
  id: string;
  plotId: string | null;
  plotName: string | null;
  farmCropId: string | null;
  cropName: string | null;
  appliesTo: 'CROP' | 'FARM';
  categoryKey: string;
  subActivityKey: string;
  minutes: number;
  notes: string | null;
  activityOn: string;
  activityTime: string | null;
  totalLabourCostPaise: number;
  createdByAdminName: string | null;
  addedOnBehalf: boolean;
  activityFields: Record<string, unknown>;
  voiceNoteDurationS: number | null;
  workers: {
    id: string;
    name: string;
    role: string | null;
    hoursWorked: number;
    wageRatePaise: number;
  }[];
  photos: { id: string }[];
}

/** openapi ProduceRecordsListResponse; `page.total` only when includeTotal=true was sent. */
export interface ProduceRecordListPage {
  items: ProduceRecordSummaryDto[];
  page: ProducePageMeta;
}

export interface ProduceRecordListFilters extends ProduceFilters {
  /** One or more statuses; sent comma-separated, never empty. */
  statuses?: readonly ProduceRecordStatus[] | undefined;
}

/** The fields of an AdminFarmerListItem the farmer pickers read (GET /admin/farmers). */
export interface ProduceFarmerListPage {
  items: { id: string; name: string }[];
}

/** POST /uploads/sign for a crop image (BR-263). */
export interface CropImageSignBody {
  purpose: 'CROP_IMAGE';
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  fileName?: string;
}
