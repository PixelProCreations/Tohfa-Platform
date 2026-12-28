/**
 * Every HTTP call of Produce & Crop, one method per call of the Super Admin mobile clients (origin/Dev:
 * roles/admin/api/{produce,w5ProduceRecords,catalogOptions}.ts). Queries and bodies are built by produce-api.logic.ts.
 *
 * Like mobile, no call here sends an Idempotency-Key: none of these endpoints moves money or asks for one.
 */
import { HttpClient, HttpEventType, HttpHeaders, HttpParams, type HttpEvent } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { filter, map, type Observable } from 'rxjs';
import { uploadProgressPct } from '../community/community-uploads.logic';
import type { SignedUploadTarget } from '../community/community.types';
import {
  calendarEventsQuery,
  calendarQuery,
  catalogOptionsQuery,
  createCatalogOptionPayload,
  createCropPayload,
  farmersQuery,
  platformEventsQuery,
  recordCountQuery,
  recordListQuery,
  referenceValuesPayload,
} from './produce-api.logic';
import type {
  AdminDiaryEntryDetailDto,
  CatalogCategoryDto,
  CatalogOptionDto,
  CatalogOptionListDto,
  CatalogOptionListParams,
  CreateCatalogOptionBody,
  CreateCropMasterBody,
  CreateDiaryActivitiesBody,
  CreateDiaryActivitiesResultDto,
  CreateDiarySubActivityBody,
  CreatePlatformEventBody,
  CropAttributeOptionsDto,
  CropGrowthPatternListDto,
  CropImageSignBody,
  CropMasterDto,
  CropMasterListDto,
  CropReferenceValuesDto,
  DiaryCategoryListDto,
  PlatformEventDto,
  PlatformEventListDto,
  ProduceCalendarDto,
  ProduceCalendarEventPage,
  ProduceFarmerListPage,
  ProduceFilterOptionsDto,
  ProduceFilters,
  ProduceRecordDetailDto,
  ProduceRecordListFilters,
  ProduceRecordListPage,
  PutCropReferenceValuesBody,
  UpdateCatalogOptionBody,
  UpdateCropMasterBody,
  UpdateDiaryCategoryBody,
  UpdateDiarySubActivityBody,
  UpdatePlatformEventBody,
} from './produce.types';

const PRODUCE = '/v1/admin/produce';
const CROPS = '/v1/admin/crop-master';
const CATALOG = '/v1/admin/catalog-options';
const DIARY = '/v1/admin/diary';
const EVENTS = '/v1/admin/platform-events';
const FARMERS = '/v1/admin/farmers';

const seg = (id: string): string => encodeURIComponent(id);
const params = (fromObject: Record<string, string>): HttpParams => new HttpParams({ fromObject });

export type UploadStep = { kind: 'progress'; pct: number } | { kind: 'done' };

@Injectable({ providedIn: 'root' })
export class ProduceService {
  private readonly http = inject(HttpClient);

  // ── Calendar and crop records (produce.calendar.view_consolidated) ──────

  calendar(month: string, filters: ProduceFilters): Observable<ProduceCalendarDto> {
    return this.http.get<ProduceCalendarDto>(`${PRODUCE}/calendar`, { params: params(calendarQuery(month, filters)) });
  }

  calendarEvents(date: string, filters: ProduceFilters, cursor?: string): Observable<ProduceCalendarEventPage> {
    return this.http.get<ProduceCalendarEventPage>(`${PRODUCE}/calendar/events`, { params: params(calendarEventsQuery(date, filters, cursor)) });
  }

  records(filters: ProduceRecordListFilters, cursor?: string): Observable<ProduceRecordListPage> {
    return this.http.get<ProduceRecordListPage>(`${PRODUCE}/records`, { params: params(recordListQuery(filters, cursor)) });
  }

  /** The number of matching records; undefined when the server sends no total. */
  recordCount(filters: ProduceFilters): Observable<number | undefined> {
    return this.http
      .get<ProduceRecordListPage>(`${PRODUCE}/records`, { params: params(recordCountQuery(filters)) })
      .pipe(map((page) => page.page.total));
  }

  record(id: string): Observable<ProduceRecordDetailDto> {
    return this.http.get<ProduceRecordDetailDto>(`${PRODUCE}/records/${seg(id)}`);
  }

  filterOptions(): Observable<ProduceFilterOptionsDto> {
    return this.http.get<ProduceFilterOptionsDto>(`${PRODUCE}/filter-options`);
  }

  /** farmer.profile.view_all. */
  farmers(search: string): Observable<ProduceFarmerListPage> {
    return this.http.get<ProduceFarmerListPage>(FARMERS, { params: params(farmersQuery(search)) });
  }

  /** farmer.profile.view_all: the extra rows of a farm activity in the day popup. */
  diaryEntry(farmerId: string, entryId: string): Observable<AdminDiaryEntryDetailDto> {
    return this.http.get<AdminDiaryEntryDetailDto>(`${FARMERS}/${seg(farmerId)}/diary/entries/${seg(entryId)}`);
  }

  // ── Crop types (admin.crop_taxonomy.manage) ─────────────────────────────

  crops(): Observable<CropMasterListDto> {
    return this.http.get<CropMasterListDto>(CROPS);
  }

  createCrop(body: CreateCropMasterBody): Observable<CropMasterDto> {
    return this.http.post<CropMasterDto>(CROPS, createCropPayload(body));
  }

  updateCrop(id: string, body: UpdateCropMasterBody): Observable<CropMasterDto> {
    return this.http.patch<CropMasterDto>(`${CROPS}/${seg(id)}`, body);
  }

  referenceValues(cropId: string): Observable<CropReferenceValuesDto> {
    return this.http.get<CropReferenceValuesDto>(`${CROPS}/${seg(cropId)}/reference-values`);
  }

  putReferenceValues(cropId: string, body: PutCropReferenceValuesBody): Observable<CropReferenceValuesDto> {
    return this.http.put<CropReferenceValuesDto>(`${CROPS}/${seg(cropId)}/reference-values`, referenceValuesPayload(body));
  }

  growthPatterns(): Observable<CropGrowthPatternListDto> {
    return this.http.get<CropGrowthPatternListDto>('/v1/admin/crop-growth-patterns');
  }

  attributeOptions(): Observable<CropAttributeOptionsDto> {
    return this.http.get<CropAttributeOptionsDto>('/v1/admin/crop-attribute-options');
  }

  categories(): Observable<{ items: CatalogCategoryDto[] }> {
    return this.http.get<{ items: CatalogCategoryDto[] }>('/v1/catalog/categories');
  }

  // ── Crop image upload (BR-263) ──────────────────────────────────────────

  signCropImage(body: CropImageSignBody): Observable<SignedUploadTarget> {
    return this.http.post<SignedUploadTarget>('/v1/uploads/sign', body);
  }

  /**
   * Sends the bytes to the signed target, emitting progress then `done`. The target URL is absolute, so the auth
   * interceptor (which decorates only `/v1` URLs) never hands the session token to storage: the signature is the
   * credential. Same approach as CommunityService.putToSignedTarget.
   */
  putToSignedTarget(target: SignedUploadTarget, file: File): Observable<UploadStep> {
    let headers = new HttpHeaders(target.headers ?? {});
    if (!headers.has('Content-Type') && file.type !== '') headers = headers.set('Content-Type', file.type);
    return this.http
      .request(target.method, target.uploadUrl, { body: file, headers, reportProgress: true, observe: 'events', responseType: 'text' })
      .pipe(
        filter((e: HttpEvent<string>) => e.type === HttpEventType.UploadProgress || e.type === HttpEventType.Response),
        map((e: HttpEvent<string>): UploadStep =>
          e.type === HttpEventType.UploadProgress ? { kind: 'progress', pct: uploadProgressPct(e.loaded, e.total ?? file.size) } : { kind: 'done' },
        ),
      );
  }

  // ── Plants / livestock / assets lists (admin.catalog_options.manage) ────

  catalogOptions(list: CatalogOptionListParams): Observable<CatalogOptionListDto> {
    return this.http.get<CatalogOptionListDto>(CATALOG, { params: params(catalogOptionsQuery(list)) });
  }

  createCatalogOption(body: CreateCatalogOptionBody): Observable<CatalogOptionDto> {
    return this.http.post<CatalogOptionDto>(CATALOG, createCatalogOptionPayload(body));
  }

  updateCatalogOption(id: string, body: UpdateCatalogOptionBody): Observable<CatalogOptionDto> {
    return this.http.patch<CatalogOptionDto>(`${CATALOG}/${seg(id)}`, body);
  }

  // ── Diary taxonomy (admin.diary_taxonomy.manage) ────────────────────────

  diaryCategories(): Observable<DiaryCategoryListDto> {
    return this.http.get<DiaryCategoryListDto>(`${DIARY}/categories`);
  }

  createDiaryActivities(body: CreateDiaryActivitiesBody): Observable<CreateDiaryActivitiesResultDto> {
    return this.http.post<CreateDiaryActivitiesResultDto>(`${DIARY}/activities`, body);
  }

  updateDiaryCategory(key: string, body: UpdateDiaryCategoryBody): Observable<unknown> {
    return this.http.patch(`${DIARY}/categories/${seg(key)}`, body);
  }

  createDiarySubActivity(categoryKey: string, body: CreateDiarySubActivityBody): Observable<unknown> {
    return this.http.post(`${DIARY}/categories/${seg(categoryKey)}/sub-activities`, body);
  }

  updateDiarySubActivity(key: string, body: UpdateDiarySubActivityBody): Observable<unknown> {
    return this.http.patch(`${DIARY}/sub-activities/${seg(key)}`, body);
  }

  // ── Platform events (platform.event.manage) ─────────────────────────────

  events(): Observable<PlatformEventListDto> {
    return this.http.get<PlatformEventListDto>(EVENTS, { params: params(platformEventsQuery()) });
  }

  createEvent(body: CreatePlatformEventBody): Observable<PlatformEventDto> {
    return this.http.post<PlatformEventDto>(EVENTS, body);
  }

  updateEvent(id: string, body: UpdatePlatformEventBody): Observable<PlatformEventDto> {
    return this.http.patch<PlatformEventDto>(`${EVENTS}/${seg(id)}`, body);
  }

  deleteEvent(id: string): Observable<unknown> {
    return this.http.delete(`${EVENTS}/${seg(id)}`);
  }
}
