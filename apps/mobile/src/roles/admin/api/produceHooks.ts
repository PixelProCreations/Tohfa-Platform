/**
 * Live data for the produce screens (screens/produce). Thin wrappers over
 * ./hooks.ts; requests and keys live in ./produce.ts, decisions in
 * screens/produce/produceLogic.ts (tested), since hooks cannot be rendered in
 * this app's plain-Node vitest.
 *
 * Every hook takes `{ enabled }` so a screen skips a request its `can()` denies.
 * The server still decides (root CLAUDE.md 2.1).
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CROP_TAXONOMY_MODULE,
  DIARY_TAXONOMY_MODULE,
  PLATFORM_EVENTS_MODULE,
  countProduceRecords,
  createCropMaster,
  createDiaryActivities,
  createDiarySubActivity,
  createPlatformEvent,
  deletePlatformEvent,
  getCropAttributeOptions,
  getCropReferenceValues,
  getProduceCalendar,
  getProduceFilterOptions,
  listCatalogCategories,
  listCropGrowthPatterns,
  listCropMaster,
  listDiaryCategories,
  listPlatformEvents,
  listProduceCalendarEvents,
  produceKeys,
  putCropReferenceValues,
  toProduceCalendarEvent,
  updateCropMaster,
  updateDiaryCategory,
  updateDiarySubActivity,
  updatePlatformEvent,
  type CreateCropMasterBody,
  type CreateDiaryActivitiesBody,
  type CreateDiarySubActivityBody,
  type CreatePlatformEventBody,
  type PutCropReferenceValuesBody,
  type ProduceCalendarEventDto,
  type ProduceCalendarEventPage,
  type ProduceFilters,
  type UpdateCropMasterBody,
  type UpdateDiaryCategoryBody,
  type UpdateDiarySubActivityBody,
  type UpdatePlatformEventBody,
} from './produce';
import {
  listProduceRecords,
  produceRecordListKey,
  type ProduceRecordListFilters,
  type ProduceRecordListPage,
  type ProduceRecordSummaryDto,
} from './w5ProduceRecords';
import { useAdminMutation, useAdminQuery, useCursorList, type CursorList } from './hooks';
import { adminKeys } from './queryKeys';

export interface ProduceHookOptions {
  enabled?: boolean | undefined;
}

export function useProduceRecordCount(filters: ProduceFilters, options: ProduceHookOptions = {}) {
  return useAdminQuery(produceKeys.recordCount(filters), (signal) => countProduceRecords(filters, signal), options);
}

function keepRecord(dto: ProduceRecordSummaryDto): ProduceRecordSummaryDto {
  return dto;
}

/**
 * The crop records themselves (GET /admin/produce/records), cursor paged. The
 * server's count of every match is `firstPage.page.total` (includeTotal=true);
 * `items.length` is only what has been loaded so far.
 */
export function useProduceRecordList(
  filters: ProduceRecordListFilters,
  options: ProduceHookOptions = {},
): CursorList<ProduceRecordSummaryDto, ProduceRecordListPage> {
  return useCursorList<ProduceRecordSummaryDto, ProduceRecordSummaryDto, ProduceRecordListPage>(
    produceRecordListKey(filters),
    (cursor, signal) => listProduceRecords(filters, cursor, signal),
    keepRecord,
    options,
  );
}

export function useProduceCalendar(month: string, filters: ProduceFilters, options: ProduceHookOptions = {}) {
  return useAdminQuery(produceKeys.calendar(month, filters), (signal) => getProduceCalendar(month, filters, signal), options);
}

export function useProduceCalendarEvents(
  date: string,
  filters: ProduceFilters,
  options: ProduceHookOptions = {},
): CursorList<ProduceCalendarEventDto, ProduceCalendarEventPage> {
  return useCursorList<ProduceCalendarEventDto, ProduceCalendarEventDto, ProduceCalendarEventPage>(
    produceKeys.events(date, filters),
    (cursor, signal) => listProduceCalendarEvents(date, filters, cursor, signal),
    toProduceCalendarEvent,
    options,
  );
}

export function useProduceFilterOptions(options: ProduceHookOptions = {}) {
  return useAdminQuery(produceKeys.filterOptions(), (signal) => getProduceFilterOptions(signal), options);
}

export function useCropMasterList(options: ProduceHookOptions = {}) {
  return useAdminQuery(produceKeys.cropMaster(), (signal) => listCropMaster(signal), options);
}

/** BR-264: the growth patterns the Add / Edit Crop Type form fills its stage list from (admin.crop_taxonomy.manage). */
export function useCropGrowthPatterns(options: ProduceHookOptions = {}) {
  return useAdminQuery(produceKeys.growthPatterns(), (signal) => listCropGrowthPatterns(signal), options);
}

/**
 * The Add / Edit Crop Type form's scientific name / family / classification / variety options (admin.crop_taxonomy.manage).
 * Keyed under the crop taxonomy module, so saving a crop refetches it and a value typed with "+ Add" is offered next time.
 */
export function useCropAttributeOptions(options: ProduceHookOptions = {}) {
  return useAdminQuery(produceKeys.attributeOptions(), (signal) => getCropAttributeOptions(signal), options);
}

export function useCatalogCategories(options: ProduceHookOptions = {}) {
  return useAdminQuery(produceKeys.categories(), (signal) => listCatalogCategories(signal), options);
}

/** Every diary category with its sub-activities, inactive included (admin.diary_taxonomy.manage, BR-256). */
export function useDiaryCategoryList(options: ProduceHookOptions = {}) {
  return useAdminQuery(produceKeys.diaryCategories(), (signal) => listDiaryCategories(signal), options);
}

export function usePlatformEventList(options: ProduceHookOptions = {}) {
  return useAdminQuery(produceKeys.platformEvents(), (signal) => listPlatformEvents(signal), options);
}

const CROP_INVALIDATES = [adminKeys.module(CROP_TAXONOMY_MODULE)] as const;

/** BR-307: one crop's reference values (admin.crop_taxonomy.manage). */
export function useCropReferenceValues(cropId: string, options: ProduceHookOptions = {}) {
  return useAdminQuery(produceKeys.cropReferenceValues(cropId), (signal) => getCropReferenceValues(cropId, signal), options);
}

/** BR-307: PUT the whole reference set of one crop. */
export function usePutCropReferenceValues() {
  return useAdminMutation({
    mutationFn: (vars: { cropId: string; body: PutCropReferenceValuesBody }) => putCropReferenceValues(vars.cropId, vars.body),
    invalidates: CROP_INVALIDATES,
  });
}
const EVENT_INVALIDATES = [adminKeys.module(PLATFORM_EVENTS_MODULE)] as const;

export function useCreateCropMaster() {
  return useAdminMutation({
    mutationFn: (body: CreateCropMasterBody) => createCropMaster(body),
    invalidates: CROP_INVALIDATES,
  });
}

export function useUpdateCropMaster() {
  return useAdminMutation({
    mutationFn: (vars: { id: string; body: UpdateCropMasterBody }) => updateCropMaster(vars.id, vars.body),
    invalidates: CROP_INVALIDATES,
  });
}

export function useCreatePlatformEvent() {
  return useAdminMutation({
    mutationFn: (body: CreatePlatformEventBody) => createPlatformEvent(body),
    invalidates: EVENT_INVALIDATES,
  });
}

export function useUpdatePlatformEvent() {
  return useAdminMutation({
    mutationFn: (vars: { id: string; body: UpdatePlatformEventBody }) => updatePlatformEvent(vars.id, vars.body),
    invalidates: EVENT_INVALIDATES,
  });
}

const DIARY_INVALIDATES = [adminKeys.module(DIARY_TAXONOMY_MODULE)] as const;

/**
 * POST /admin/diary/activities. Unlike useAdminMutation this refetches the
 * diary taxonomy on error too: a request that timed out after the server
 * committed, or a 409 because another admin added the name meanwhile, must not
 * leave Farm Data showing a list the server no longer has.
 */
export function useCreateDiaryActivities() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateDiaryActivitiesBody) => createDiaryActivities(body),
    onSettled: () => {
      for (const queryKey of DIARY_INVALIDATES) void queryClient.invalidateQueries({ queryKey });
    },
  });
}

/** Same refetch-on-settle rule as useCreateDiaryActivities: an edit that failed midway must not leave a stale list. */
function useDiaryTaxonomyMutation<V, R>(mutationFn: (vars: V) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => {
      for (const queryKey of DIARY_INVALIDATES) void queryClient.invalidateQueries({ queryKey });
    },
  });
}

/** PATCH /admin/diary/categories/{key}: name / nameTa / isActive. */
export function useUpdateDiaryCategory() {
  return useDiaryTaxonomyMutation((vars: { key: string; body: UpdateDiaryCategoryBody }) => updateDiaryCategory(vars.key, vars.body));
}

/** PATCH /admin/diary/sub-activities/{key}: name / nameTa / isActive / cropIds (replaces the set). */
export function useUpdateDiarySubActivity() {
  return useDiaryTaxonomyMutation((vars: { key: string; body: UpdateDiarySubActivityBody }) => updateDiarySubActivity(vars.key, vars.body));
}

/** POST /admin/diary/categories/{categoryKey}/sub-activities. */
export function useCreateDiarySubActivity() {
  return useDiaryTaxonomyMutation((vars: { categoryKey: string; body: CreateDiarySubActivityBody }) =>
    createDiarySubActivity(vars.categoryKey, vars.body),
  );
}

export function useDeletePlatformEvent() {
  return useAdminMutation({
    mutationFn: (id: string) => deletePlatformEvent(id),
    invalidates: EVENT_INVALIDATES,
  });
}
