import { api } from '../../../shell/api/client';
import { listDiaryPlots, type DiaryPlot } from './farmDiary';

// ---------------------------------------------------------------------------
// Enums — mirror apps/api/src/modules/crops/crops.schema.ts exactly.
// ---------------------------------------------------------------------------

export type FarmCropStatus = 'PLANNED' | 'GROWING' | 'HARVESTED' | 'FAILED';
export type SeedQuantityUnit = 'grams' | 'kg' | 'packets' | 'units';
export type ExpectedGrade = 'GRADE_A' | 'GRADE_B' | 'GRADE_C';

// ---------------------------------------------------------------------------
// farm_crops — create / update
// ---------------------------------------------------------------------------

/**
 * POST /farmers/me/plots/:plotId/crops
 *
 * There is deliberately no `farmerId`/`plotId`/`status` field: ownership is
 * derived server-side, `plotId` travels in the URL, and a new planting always
 * starts `PLANNED` (BR-46's test contract) — the server rejects any attempt
 * to set status at creation via `.strict()`.
 */
export interface CreateFarmCropBody {
  cropMasterId: string;
  plantedOn?: string;
  expectedHarvestOn?: string;
  expectedYieldKg?: number;
  seedVariety?: string;
  seedCompany?: string;
  seedQuantity?: number;
  seedQuantityUnit?: SeedQuantityUnit;
  seedCostPaise?: number;
  expectedGrade?: ExpectedGrade;
  notes?: string;
}

/**
 * PATCH /farmers/me/crops/:farmCropId
 *
 * `plotId`/`cropMasterId` are not editable — see crops.schema.ts's
 * updateFarmCropBody docblock. `status` drives BR-46 (moving into `GROWING`
 * is re-checked against the plot's other live crops server-side);
 * `actualHarvestOn`/`actualYieldKg` record a real harvest. Nullable fields
 * accept `null` to clear them.
 */
export interface UpdateFarmCropBody {
  status?: FarmCropStatus;
  plantedOn?: string | null;
  expectedHarvestOn?: string | null;
  actualHarvestOn?: string | null;
  expectedYieldKg?: number | null;
  actualYieldKg?: number | null;
  seedVariety?: string | null;
  seedCompany?: string | null;
  seedQuantity?: number | null;
  seedQuantityUnit?: SeedQuantityUnit | null;
  seedCostPaise?: number | null;
  expectedGrade?: ExpectedGrade | null;
  notes?: string | null;
}

/** GET /farmers/me/plots/:plotId/crops — cursor pagination, same envelope as farm-diary. */
export interface ListFarmCropsQuery {
  status?: FarmCropStatus;
  cursor?: string;
  limit?: number;
}

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

/**
 * A farm_crops row plus the crop_master fields the mobile crop screens render
 * for display (cropName/cropNameTa/cropIconKey/cropImageUrl) — never
 * crop_master's hsnCode or its internal categoryId (allow-list, same doctrine
 * as BR-16).
 */
export interface FarmCropResponse {
  id: string;
  plotId: string;
  cropMasterId: string;
  cropName: string;
  cropNameTa: string | null;
  cropIconKey: string | null;
  /**
   * BR-263: the crop type's picture, a 15-minute signed URL, or null when it has
   * none. Optional so an older server (or a fixture) without it reads as "no
   * picture". It can expire on an open screen: render it through CropThumb,
   * which falls back to the screen's icon when it fails to load.
   */
  cropImageUrl?: string | null;
  /**
   * BR-263 item 10: the crop type's category (`categories.slug` / `.name`, e.g.
   * `vegetables` / `Vegetables`). Optional so an older server (or a fixture)
   * without it reads as "no category". Label it with cropCategoryLabel().
   */
  categorySlug?: string | null;
  categoryName?: string | null;
  status: FarmCropStatus;
  plantedOn: string | null;
  expectedHarvestOn: string | null;
  actualHarvestOn: string | null;
  expectedYieldKg: number | null;
  actualYieldKg: number | null;
  seedVariety: string | null;
  seedCompany: string | null;
  seedQuantity: number | null;
  seedQuantityUnit: SeedQuantityUnit | null;
  /** Integer paise (root CLAUDE.md §2.2) — use fromPaise()/format() to render, never raw division. */
  seedCostPaise: number | null;
  expectedGrade: ExpectedGrade | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface ListFarmCropsResult {
  items: FarmCropResponse[];
  page: { nextCursor: string | null; hasMore: boolean };
}

export interface CropMasterResponse {
  id: string;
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
  /** BR-263: the crop type's picture (15-minute signed URL), or null. Optional as for FarmCropResponse. */
  imageUrl?: string | null;
  /** BR-263 item 10: the crop type's category. Optional as for FarmCropResponse. */
  categorySlug?: string | null;
  categoryName?: string | null;
  /**
   * BR-290: days to harvest as the admin typed it (free text, e.g. "70 days" or
   * "90 - 120 days"). Read it with parseDurationDays (screens/dashboard/
   * tohfaCalendarLogic.ts), never with parseInt. Optional: older fixtures omit it.
   */
  durationDays?: string | null;
  /**
   * BR-290 item 1: the crop is a perennial (tree) crop, so its seasonMonths are
   * its harvest season. Optional until the server ships it; missing reads as false.
   */
  isPerennial?: boolean;
}

/**
 * GET /farmers/me/plots/:plotId/crop-rotation — most-recent-first, for
 * CropRotationScreen.tsx's zone rotation timeline ("Now" / "Next" / "Then").
 */
export interface PlotRotationHistoryEntry {
  farmCropId: string;
  cropName: string;
  cropIconKey: string | null;
  plantedOn: string | null;
  actualHarvestOn: string | null;
  status: FarmCropStatus;
}

export interface PlotRotationHistoryResponse {
  plotId: string;
  history: PlotRotationHistoryEntry[];
}

// ---------------------------------------------------------------------------
// farm_crops
// ---------------------------------------------------------------------------

export async function listFarmCrops(
  plotId: string,
  query: ListFarmCropsQuery = {},
  signal?: AbortSignal,
): Promise<ListFarmCropsResult> {
  const params = new URLSearchParams();
  if (query.status !== undefined) params.append('status', query.status);
  if (query.cursor !== undefined) params.append('cursor', query.cursor);
  if (query.limit !== undefined) params.append('limit', query.limit.toString());

  const queryStr = params.toString();
  const path = `/farmers/me/plots/${plotId}/crops${queryStr ? `?${queryStr}` : ''}`;
  return api.get<ListFarmCropsResult>(path, signal);
}

export async function getFarmCrop(
  farmCropId: string,
  signal?: AbortSignal,
): Promise<FarmCropResponse> {
  return api.get<FarmCropResponse>(`/farmers/me/crops/${farmCropId}`, signal);
}

export async function createFarmCrop(
  plotId: string,
  input: CreateFarmCropBody,
): Promise<FarmCropResponse> {
  return api.post<FarmCropResponse>(`/farmers/me/plots/${plotId}/crops`, input);
}

export async function updateFarmCrop(
  farmCropId: string,
  input: UpdateFarmCropBody,
): Promise<FarmCropResponse> {
  return api.patch<FarmCropResponse>(`/farmers/me/crops/${farmCropId}`, input);
}

// ---------------------------------------------------------------------------
// Taxonomy
// ---------------------------------------------------------------------------

export async function listCropMaster(signal?: AbortSignal): Promise<CropMasterResponse[]> {
  const { items } = await api.get<{ items: CropMasterResponse[] }>(
    '/farmers/me/crop-master',
    signal,
  );
  return items;
}

// ---------------------------------------------------------------------------
// Rotation history
// ---------------------------------------------------------------------------

export async function getPlotRotationHistory(
  plotId: string,
  signal?: AbortSignal,
): Promise<PlotRotationHistoryResponse> {
  return api.get<PlotRotationHistoryResponse>(`/farmers/me/plots/${plotId}/crop-rotation`, signal);
}

// ---------------------------------------------------------------------------
// Farm-wide active crops
// ---------------------------------------------------------------------------

/** The statuses that make a planting "active": in the ground, or planned for a plot. */
export const ACTIVE_FARM_CROP_STATUSES: readonly FarmCropStatus[] = ['GROWING', 'PLANNED'];

/**
 * A guard against a server bug looping the cursor, not a business limit:
 * BR-46 allows one GROWING crop per plot, so a real plot has a handful of
 * active rows. If it is ever hit, the result says so (`complete: false`).
 */
const MAX_CROP_PAGES = 20;
const CROP_PAGE_SIZE = 100; // LimitParam maximum in docs/openapi.yaml

export interface PlotFarmCrop {
  plot: DiaryPlot;
  crop: FarmCropResponse;
}

export interface ActiveFarmCropsResult {
  plots: DiaryPlot[];
  /** Every active crop across every plot, once each. */
  items: PlotFarmCrop[];
  /** False only when a plot's cursor had to be abandoned at MAX_CROP_PAGES. */
  complete: boolean;
}

async function listAllFarmCropsWithStatus(
  plotId: string,
  status: FarmCropStatus,
  signal?: AbortSignal,
): Promise<{ items: FarmCropResponse[]; complete: boolean }> {
  const items: FarmCropResponse[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_CROP_PAGES; i += 1) {
    const page = await listFarmCrops(
      plotId,
      { status, limit: CROP_PAGE_SIZE, ...(cursor === undefined ? {} : { cursor }) },
      signal,
    );
    items.push(...page.items);
    if (!page.page.hasMore || page.page.nextCursor === null) return { items, complete: true };
    cursor = page.page.nextCursor;
  }
  return { items, complete: false };
}

/**
 * The farmer's active crops across the whole farm. The crops endpoint is
 * per-plot and takes a single `status`, so this asks each plot once per
 * active status (never an unfiltered list that would page through years of
 * HARVESTED history) and walks each cursor to the end.
 */
export async function listAllActiveFarmCrops(signal?: AbortSignal): Promise<ActiveFarmCropsResult> {
  const plots = await listDiaryPlots(signal);
  const perQuery = await Promise.all(
    plots.flatMap((plot) =>
      ACTIVE_FARM_CROP_STATUSES.map(async (status) => ({
        plot,
        ...(await listAllFarmCropsWithStatus(plot.id, status, signal)),
      })),
    ),
  );

  // A crop whose status changes between the two status queries could come
  // back from both; it is shown once.
  const seen = new Set<string>();
  const items: PlotFarmCrop[] = [];
  let complete = true;
  for (const result of perQuery) {
    if (!result.complete) complete = false;
    for (const crop of result.items) {
      if (seen.has(crop.id)) continue;
      seen.add(crop.id);
      items.push({ plot: result.plot, crop });
    }
  }
  return { plots, items, complete };
}

/** Same envelope as the active list: every plot, each harvested crop once. */
export type HarvestedFarmCropsResult = ActiveFarmCropsResult;

/**
 * The farmer's HARVESTED crops across the whole farm, for the Harvested Crops
 * screen. Like listAllActiveFarmCrops it asks each plot with a status filter
 * (here only `HARVESTED`, so PLANNED/GROWING/FAILED never come back) and walks
 * each cursor to the end.
 */
export async function listAllHarvestedFarmCrops(signal?: AbortSignal): Promise<HarvestedFarmCropsResult> {
  const plots = await listDiaryPlots(signal);
  const perPlot = await Promise.all(
    plots.map(async (plot) => ({
      plot,
      ...(await listAllFarmCropsWithStatus(plot.id, 'HARVESTED', signal)),
    })),
  );

  const seen = new Set<string>();
  const items: PlotFarmCrop[] = [];
  let complete = true;
  for (const result of perPlot) {
    if (!result.complete) complete = false;
    for (const crop of result.items) {
      if (seen.has(crop.id)) continue;
      seen.add(crop.id);
      items.push({ plot: result.plot, crop });
    }
  }
  return { plots, items, complete };
}

// ---------------------------------------------------------------------------
// Crop Inputs & NPK Contribution (BR-56)
// ---------------------------------------------------------------------------

/**
 * FERTIGATION is its own type (BR-56j). Rows written before it existed carry a
 * fertigation as OTHER; readers treat OTHER as a nutrient application, so those
 * legacy rows still display as fertigation.
 */
export type CropInputType = 'FERTILIZER' | 'MANURE' | 'BIO_INPUT' | 'PESTICIDE' | 'FERTIGATION' | 'OTHER';
export type CropInputUnit = 'KG' | 'LITRE' | 'GRAM' | 'ML' | 'BAG' | 'TONNE' | 'OTHER';

export interface CropInputResponse {
  id: string;
  farmerId: string;
  farmCropId: string;
  inputType: CropInputType;
  inputName: string;
  appliedOn: string;
  quantity: number;
  unit: CropInputUnit;
  nitrogenPct: number | null;
  phosphorusPct: number | null;
  potassiumPct: number | null;
  applicationMethod: string | null;
  costInr: string | null;
  notes: string | null;
  /**
   * BR-56k. Purpose and target pest are what the client sent: the Add Input form
   * sends a stable code (see screens/farm/crops/inputDetails.ts), but any string
   * may be stored, so display falls back to the raw value. `appliedBy` is free text.
   */
  purpose: string | null;
  targetPest: string | null;
  appliedBy: string | null;
  /**
   * When the farmer plans to apply this input again (YYYY-MM-DD), or null. Only what the
   * farmer picked; never derived. Optional so a response from an older server still types.
   */
  nextApplicationDate?: string | null | undefined;
  createdAt: string;
  updatedAt: string | null;
}

export interface ListCropInputsQuery {
  cursor?: string;
  limit?: number;
}

export interface ListCropInputsResult {
  items: CropInputResponse[];
  page: { nextCursor: string | null; hasMore: boolean };
}

/**
 * BR-307: the admin-set reference values of a crop (docs/openapi.yaml
 * CropReferenceBlock). N, P and K are kg of nutrient PER HECTARE per crop
 * cycle; the server never converts them and neither does the app. Static
 * numbers only: nothing is computed from them (BR-38).
 */
export interface CropReferenceValues {
  soilPhMin: number | null;
  soilPhMax: number | null;
  nKgPerHa: number | null;
  pKgPerHa: number | null;
  kKgPerHa: number | null;
  note: string | null;
}

export interface CropPlantingReferenceResponse {
  farmCropId: string;
  cropId: string;
  /** Null when the crop has no saved reference values. */
  reference: CropReferenceValues | null;
}

/**
 * GET /farmers/me/crops/:farmCropId/reference-values (BR-307)
 * The reference values of the crop of one of the farmer's own plantings.
 */
export async function getCropReferenceValues(
  farmCropId: string,
  signal?: AbortSignal,
): Promise<CropPlantingReferenceResponse> {
  return api.get<CropPlantingReferenceResponse>(`/farmers/me/crops/${farmCropId}/reference-values`, signal);
}

export interface CropNpkContributionResponse {
  farmCropId: string;
  totalInputsCount: number;
  /** Totals are kg for the whole planting (not per hectare). */
  totalQuantityKg: number;
  totalNitrogenKg: number;
  totalPhosphorusKg: number;
  totalPotassiumKg: number;
  totalCostInr: string;
  /** BR-307: the crop's reference values (kg per hectare), or null. Optional for older servers. */
  reference?: CropReferenceValues | null | undefined;
  /** The plot's area in acres, or null when not recorded. */
  plotAreaAcres?: number | null | undefined;
}

/**
 * GET /farmers/me/crops/:farmCropId/npk-contribution (BR-56f)
 * Calculates cumulative nitrogen, phosphorus, and potassium nutrient mass (kg)
 * across all active input applications for a crop.
 */
export async function getNpkContribution(
  farmCropId: string,
  signal?: AbortSignal,
): Promise<CropNpkContributionResponse> {
  return api.get<CropNpkContributionResponse>(
    `/farmers/me/crops/${farmCropId}/npk-contribution`,
    signal,
  );
}

/**
 * GET /farmers/me/crops/:farmCropId/inputs (BR-56)
 * Returns paginated input applications for the specified crop.
 */
export async function listCropInputs(
  farmCropId: string,
  query: ListCropInputsQuery = {},
  signal?: AbortSignal,
): Promise<ListCropInputsResult> {
  const params = new URLSearchParams();
  if (query.cursor !== undefined) params.append('cursor', query.cursor);
  if (query.limit !== undefined) params.append('limit', query.limit.toString());

  const queryStr = params.toString();
  const path = `/farmers/me/crops/${farmCropId}/inputs${queryStr ? `?${queryStr}` : ''}`;
  return api.get<ListCropInputsResult>(path, signal);
}

/** One row of the farm-wide list: a crop input plus the crop and plot (zone) it was applied to. */
export interface FarmCropInputResponse extends CropInputResponse {
  cropName: string;
  plotName: string;
}

export interface ListFarmCropInputsQuery {
  cursor?: string | undefined;
  limit?: number | undefined;
  inputType?: CropInputType | undefined;
  /** Inclusive YYYY-MM-DD bounds on appliedOn. */
  from?: string | undefined;
  to?: string | undefined;
  /**
   * 'pending': only rows with a next application date that a later application of the same
   * input on the same crop has not superseded, nextApplicationDate ascending (overdue included).
   */
  nextDue?: 'pending' | undefined;
}

export interface ListFarmCropInputsResult {
  items: FarmCropInputResponse[];
  page: { nextCursor: string | null; hasMore: boolean };
}

/**
 * GET /farmers/me/crop-inputs (BR-56h)
 * The farmer's own inputs across every own crop, including harvested ones,
 * newest appliedOn first, cursor-paginated.
 */
export async function listFarmCropInputs(
  query: ListFarmCropInputsQuery = {},
  signal?: AbortSignal,
): Promise<ListFarmCropInputsResult> {
  const params = new URLSearchParams();
  if (query.cursor !== undefined) params.append('cursor', query.cursor);
  if (query.limit !== undefined) params.append('limit', query.limit.toString());
  if (query.inputType !== undefined) params.append('inputType', query.inputType);
  if (query.from !== undefined) params.append('from', query.from);
  if (query.to !== undefined) params.append('to', query.to);
  if (query.nextDue !== undefined) params.append('nextDue', query.nextDue);

  const queryStr = params.toString();
  return api.get<ListFarmCropInputsResult>(`/farmers/me/crop-inputs${queryStr ? `?${queryStr}` : ''}`, signal);
}

export interface CreateCropInputRequest {
  inputType: CropInputType;
  inputName: string;
  appliedOn: string;
  quantity: number;
  unit: CropInputUnit;
  nitrogenPct?: number | undefined;
  phosphorusPct?: number | undefined;
  potassiumPct?: number | undefined;
  applicationMethod?: string | undefined;
  costInr?: string | undefined;
  notes?: string | undefined;
  /** Max 100 chars (BR-56k). */
  purpose?: string | undefined;
  /** Max 200 chars (BR-56k). */
  targetPest?: string | undefined;
  /** Free text, max 200 chars (BR-56k). */
  appliedBy?: string | undefined;
  /** YYYY-MM-DD, on or after appliedOn (else 422). Sent only when the farmer picked one. */
  nextApplicationDate?: string | undefined;
}

export interface UpdateCropInputRequest {
  inputType?: CropInputType | undefined;
  inputName?: string | undefined;
  appliedOn?: string | undefined;
  quantity?: number | undefined;
  unit?: CropInputUnit | undefined;
  nitrogenPct?: number | null | undefined;
  phosphorusPct?: number | null | undefined;
  potassiumPct?: number | null | undefined;
  applicationMethod?: string | null | undefined;
  costInr?: string | null | undefined;
  notes?: string | null | undefined;
  purpose?: string | null | undefined;
  targetPest?: string | null | undefined;
  appliedBy?: string | null | undefined;
  /** YYYY-MM-DD on or after appliedOn; null clears it. */
  nextApplicationDate?: string | null | undefined;
}

/**
 * POST /farmers/me/crops/:farmCropId/inputs (BR-56, BR-56i)
 * Logs a fertilizer, manure, pesticide, bio-input or fertigation application for
 * an own crop. The optional Idempotency-Key makes a retried POST create one row.
 */
export async function createCropInput(
  farmCropId: string,
  body: CreateCropInputRequest,
  idempotencyKey?: string,
): Promise<CropInputResponse> {
  return api.post<CropInputResponse>(
    `/farmers/me/crops/${farmCropId}/inputs`,
    body,
    idempotencyKey,
  );
}

/**
 * GET /farmers/me/crops/:farmCropId/inputs/:id (BR-56)
 * Retrieves a single crop input application.
 */
export async function getCropInput(
  farmCropId: string,
  id: string,
  signal?: AbortSignal,
): Promise<CropInputResponse> {
  return api.get<CropInputResponse>(`/farmers/me/crops/${farmCropId}/inputs/${id}`, signal);
}

/**
 * PATCH /farmers/me/crops/:farmCropId/inputs/:id (BR-56)
 * Updates an existing crop input application.
 */
export async function updateCropInput(
  farmCropId: string,
  id: string,
  body: UpdateCropInputRequest,
): Promise<CropInputResponse> {
  return api.patch<CropInputResponse>(`/farmers/me/crops/${farmCropId}/inputs/${id}`, body);
}

/**
 * DELETE /farmers/me/crops/:farmCropId/inputs/:id (BR-56)
 * Soft-deletes a crop input application.
 */
export async function deleteCropInput(
  farmCropId: string,
  id: string,
): Promise<void> {
  return api.delete<void>(`/farmers/me/crops/${farmCropId}/inputs/${id}`);
}

export { ApiError } from '../../../shell/api/client';

// ─────────────────────────────────────────────
// Crop Milestones (BR-57)
// ─────────────────────────────────────────────

export type MilestoneStatus = 'PENDING' | 'COMPLETED' | 'SKIPPED';

export interface CropMilestoneResponse {
  id: string;
  farmerId: string;
  farmCropId: string;
  templateId: string | null;
  stageCode: string;
  stageName: string;
  /** The Tamil stage name, when the crop's template has one (BR-264). Optional: an older server omits it. */
  stageNameTa?: string | null | undefined;
  sequenceOrder: number;
  status: MilestoneStatus;
  targetDate: string | null;
  completedOn: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface CropMilestonesListResponse {
  items: CropMilestoneResponse[];
  totalCount: number;
  completedCount: number;
  progressPct: number;
  /**
   * The crop's status at read time (BR-254). Optional: a server older than
   * BR-254 omits it, and callers must then fall back to what they knew.
   */
  cropStatus?: FarmCropStatus | undefined;
}

/**
 * PATCH .../milestones/:id response: the milestone plus the crop's status AFTER
 * the change (BR-254: ticking the first milestone starts a PLANNED crop, the
 * last one harvests a GROWING crop, reverting undoes either). Optional, as above.
 */
export interface UpdateCropMilestoneResponse extends CropMilestoneResponse {
  cropStatus?: FarmCropStatus | undefined;
}

export interface UpdateCropMilestoneRequest {
  status?: MilestoneStatus | undefined;
  completedOn?: string | null | undefined;
  targetDate?: string | null | undefined;
  notes?: string | null | undefined;
}

export interface CropMilestoneTemplateResponse {
  id: string;
  cropMasterId: string | null;
  stageCode: string;
  stageName: string;
  /** The Tamil stage name (BR-264), when the template has one. Optional: an older server omits it. */
  stageNameTa?: string | null;
  description: string | null;
  sequenceOrder: number;
  expectedDaysAfterPlanting: number | null;
}

/**
 * GET /farmers/me/crops/:farmCropId/milestones (BR-57b)
 * Returns ordered growth milestones and completion progress for a crop.
 * Auto-initializes from templates if uninitialized.
 */
export async function listCropMilestones(
  farmCropId: string,
  signal?: AbortSignal,
): Promise<CropMilestonesListResponse> {
  return api.get<CropMilestonesListResponse>(
    `/farmers/me/crops/${farmCropId}/milestones`,
    signal,
  );
}

/**
 * PATCH /farmers/me/crops/:farmCropId/milestones/:id (BR-57c, BR-254)
 * Marks a milestone as COMPLETED or SKIPPED, recording completion date and notes.
 * May move the crop's status (BR-254); a 409 CROP_PLOT_ALREADY_GROWING means the
 * crop could not start because its plot already has a GROWING crop.
 */
export async function updateCropMilestone(
  farmCropId: string,
  milestoneId: string,
  body: UpdateCropMilestoneRequest,
): Promise<UpdateCropMilestoneResponse> {
  return api.patch<UpdateCropMilestoneResponse>(
    `/farmers/me/crops/${farmCropId}/milestones/${milestoneId}`,
    body,
  );
}

/**
 * POST /farmers/me/crops/:farmCropId/milestones/initialize (BR-57b, BR-57e)
 * Explicitly populates growth milestones a crop is missing from reference templates.
 */
export async function initializeCropMilestones(
  farmCropId: string,
  idempotencyKey?: string,
): Promise<CropMilestonesListResponse> {
  return api.post<CropMilestonesListResponse>(
    `/farmers/me/crops/${farmCropId}/milestones/initialize`,
    {},
    idempotencyKey,
  );
}


/**
 * GET /farmers/me/crop-milestone-templates (BR-57b)
 * Returns reference growth milestone templates.
 */
export async function listCropMilestoneTemplates(
  cropMasterId?: string,
  signal?: AbortSignal,
): Promise<CropMilestoneTemplateResponse[]> {
  const path = cropMasterId
    ? `/farmers/me/crop-milestone-templates?cropMasterId=${encodeURIComponent(cropMasterId)}`
    : '/farmers/me/crop-milestone-templates';
  return api.get<CropMilestoneTemplateResponse[]>(path, signal);
}

