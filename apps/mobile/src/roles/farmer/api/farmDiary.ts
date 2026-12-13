import { api } from '../../../shell/api/client';

// ---------------------------------------------------------------------------
// Plots / active crops (STUB backend responses — see farm-diary.service.ts)
// ---------------------------------------------------------------------------

export interface DiaryPlot {
  id: string;
  name: string;
  areaAcres: number | null;
}

export interface DiaryActiveCrop {
  id: string;
  cropName: string;
  plantedOn: string | null;
}

// ---------------------------------------------------------------------------
// Taxonomy
// ---------------------------------------------------------------------------

export interface DiarySubActivity {
  key: string;
  categoryKey: string;
  name: string;
  nameTa: string | null;
  sortOrder: number;
  isActive: boolean;
  /**
   * crop_master ids this activity is limited to. Empty or missing (older
   * servers) = every crop.
   */
  cropIds?: string[];
}

/**
 * What a diary entry is about. CROP work (land prep, sowing, irrigation, ...)
 * belongs to one growing crop on one field; FARM work (livestock, farm
 * maintenance) has no crop and may name a field or cover the whole farm. The
 * server derives an entry's kind from its category.
 */
export type DiaryAppliesTo = 'CROP' | 'FARM';

export interface DiaryCategory {
  key: string;
  name: string;
  nameTa: string | null;
  iconKey: string | null;
  sortOrder: number;
  isActive: boolean;
  /** Missing on an older server: every category was crop work then, so treat it as CROP. */
  appliesTo?: DiaryAppliesTo;
  subActivities: DiarySubActivity[];
}

export interface DiaryTaxonomy {
  categories: DiaryCategory[];
}

// ---------------------------------------------------------------------------
// Workforce (BR-44)
// ---------------------------------------------------------------------------

export interface DiaryWorkerInput {
  /**
   * The registered worker (Workforce roster of this farm) this row is for.
   * Sent only for a row picked from the roster; a typed row omits the key.
   * A linked row's hours x wage counts in that worker's payroll (BR-273).
   */
  workerId?: string;
  name: string;
  role?: string;
  hoursWorked: number;
  wageRatePaise: number;
  paymentStatus?: 'PENDING' | 'PAID';
}

export interface DiaryWorker {
  id: string;
  /** The linked registered worker, or null for a typed row (BR-273). */
  workerId: string | null;
  name: string;
  role: string | null;
  hoursWorked: number;
  wageRatePaise: number;
  paymentStatus: 'PENDING' | 'PAID';
}

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------

export interface DiaryPhoto {
  id: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface AttachDiaryPhotoInput {
  storageKey: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
}

// ---------------------------------------------------------------------------
// Entries
// ---------------------------------------------------------------------------

/**
 * POST /farmers/me/diary/entries
 *
 * There is deliberately no `farmerId` field: the owner is always the
 * authenticated farmer (BR-40). `plotId`/`farmCropId` are only settable at
 * creation — see UpdateDiaryEntryInput.
 *
 * CROP category: `plotId` and `farmCropId` are both sent, as always.
 * FARM category (livestock, maintenance): `farmCropId` is never sent, and
 * `plotId` is omitted for whole-farm work. The server derives the scope from
 * the category.
 */
export interface CreateDiaryEntryInput {
  plotId?: string;
  farmCropId?: string;
  categoryKey: string;
  subActivityKey: string;
  minutes: number;
  activityFields?: Record<string, unknown>;
  notes?: string;
  activityOn?: string;
  activityTime?: string;
  /** BR-272: upload ID returned by POST /uploads/sign (`DIARY_VOICE_NOTE`). */
  voiceNoteUploadId?: string;
  workers?: DiaryWorkerInput[];
}

/**
 * PATCH /farmers/me/diary/entries/:entryId
 *
 * `plotId`/`farmCropId` are not editable (moving an entry to a different plot
 * or crop cycle is a delete-and-recreate, not an edit). `workers`, when
 * present, replaces the whole workforce set (BR-44c). Nullable fields accept
 * `null` to clear them.
 */
export interface UpdateDiaryEntryInput {
  categoryKey?: string;
  subActivityKey?: string;
  minutes?: number;
  activityFields?: Record<string, unknown>;
  notes?: string | null;
  activityOn?: string;
  activityTime?: string | null;
  /** BR-272: upload ID to attach/replace, or `null` to clear. */
  voiceNoteUploadId?: string | null;
  workers?: DiaryWorkerInput[];
}

/** Fields shared by the list summary and the full entry. */
export interface DiaryEntrySummary {
  id: string;
  /** Null for a whole-farm FARM entry. */
  plotId: string | null;
  /** Null for every FARM entry (livestock, maintenance): it has no crop. */
  farmCropId: string | null;
  /** Server-resolved display names; null when the entry has no plot / no crop. */
  plotName?: string | null;
  cropName?: string | null;
  /** Missing on an older server, where every entry was a CROP entry. */
  appliesTo?: DiaryAppliesTo;
  categoryKey: string;
  subActivityKey: string;
  minutes: number;
  notes: string | null;
  activityOn: string;
  activityTime?: string | null;
  loggedAt: string;
  /**
   * Integer paise, computed at read time as ROUND(SUM(hours_worked *
   * wage_rate_paise)) — never stored (BR-44).
   */
  totalLabourCostPaise: number;
  createdAt: string;
  updatedAt: string | null;
  voiceNoteDurationS?: number | null;
  workerCount: number;
  photoCount: number;
}

export interface DiaryEntry extends DiaryEntrySummary {
  activityFields: Record<string, unknown>;
  voiceNoteUrl: string | null;
  voiceNoteDurationS: number | null;
  workers: DiaryWorker[];
  photos: DiaryPhoto[];
}

/** GET /farmers/me/diary/entries — cursor pagination, same envelope as certifications. */
export interface ListDiaryEntriesQuery {
  date?: string;
  month?: string;
  plotId?: string;
  categoryKey?: string;
  cursor?: string;
  limit?: number;
}

export interface ListDiaryEntriesResult {
  items: DiaryEntrySummary[];
  page: { nextCursor: string | null; hasMore: boolean };
}

export interface DiaryCalendar {
  month: string;
  days: { date: string; entryCount: number }[];
}

// ---------------------------------------------------------------------------
// Plots / active crops
// ---------------------------------------------------------------------------

export async function listDiaryPlots(signal?: AbortSignal): Promise<DiaryPlot[]> {
  const { items } = await api.get<{ items: DiaryPlot[] }>('/farmers/me/diary/plots', signal);
  return items;
}

export async function listActiveCrops(
  plotId: string,
  signal?: AbortSignal,
): Promise<DiaryActiveCrop[]> {
  const { items } = await api.get<{ items: DiaryActiveCrop[] }>(
    `/farmers/me/diary/plots/${plotId}/active-crops`,
    signal,
  );
  return items;
}

// ---------------------------------------------------------------------------
// Taxonomy
// ---------------------------------------------------------------------------

export async function getDiaryTaxonomy(signal?: AbortSignal): Promise<DiaryTaxonomy> {
  return api.get<DiaryTaxonomy>('/farmers/me/diary/taxonomy', signal);
}

// ---------------------------------------------------------------------------
// Entries
// ---------------------------------------------------------------------------

export async function createDiaryEntry(input: CreateDiaryEntryInput): Promise<DiaryEntry> {
  return api.post<DiaryEntry>('/farmers/me/diary/entries', input);
}

export async function listDiaryEntries(
  query: ListDiaryEntriesQuery,
  signal?: AbortSignal,
): Promise<ListDiaryEntriesResult> {
  const params = new URLSearchParams();
  if (query.date !== undefined) params.append('date', query.date);
  if (query.month !== undefined) params.append('month', query.month);
  if (query.plotId !== undefined) params.append('plotId', query.plotId);
  if (query.categoryKey !== undefined) params.append('categoryKey', query.categoryKey);
  if (query.cursor !== undefined) params.append('cursor', query.cursor);
  if (query.limit !== undefined) params.append('limit', query.limit.toString());

  const queryStr = params.toString();
  const path = `/farmers/me/diary/entries${queryStr ? `?${queryStr}` : ''}`;
  return api.get<ListDiaryEntriesResult>(path, signal);
}

export async function getDiaryCalendar(month: string, signal?: AbortSignal): Promise<DiaryCalendar> {
  return api.get<DiaryCalendar>(
    `/farmers/me/diary/entries/calendar?month=${encodeURIComponent(month)}`,
    signal,
  );
}

export async function getDiaryEntry(entryId: string, signal?: AbortSignal): Promise<DiaryEntry> {
  return api.get<DiaryEntry>(`/farmers/me/diary/entries/${entryId}`, signal);
}

export async function updateDiaryEntry(
  entryId: string,
  input: UpdateDiaryEntryInput,
): Promise<DiaryEntry> {
  return api.patch<DiaryEntry>(`/farmers/me/diary/entries/${entryId}`, input);
}

export async function deleteDiaryEntry(entryId: string): Promise<void> {
  await api.delete<void>(`/farmers/me/diary/entries/${entryId}`);
}

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------

export async function attachDiaryPhoto(
  entryId: string,
  input: AttachDiaryPhotoInput,
): Promise<DiaryPhoto> {
  return api.post<DiaryPhoto>(`/farmers/me/diary/entries/${entryId}/photos`, input);
}

export async function deleteDiaryPhoto(entryId: string, photoId: string): Promise<void> {
  await api.delete<void>(`/farmers/me/diary/entries/${entryId}/photos/${photoId}`);
}
