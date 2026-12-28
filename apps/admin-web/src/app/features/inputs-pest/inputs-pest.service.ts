/**
 * Every HTTP call of Inputs & Pest Management, as the Super Admin mobile clients send it (origin/Dev:
 * roles/admin/api/{inputs,pestLibrary,inputsPestSummary}.ts). The two single-row GETs let an edit link be reloaded.
 *
 * Like mobile, no write sends an Idempotency-Key (none moves money), and DELETE /admin/inputs/{id} is not used.
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { inputsListParams, listParams } from './inputs-pest-api.logic';
import type {
  ApprovedInputDto,
  CreateApprovedInputBody,
  CreatePestDto,
  CreateTreatmentGuideDto,
  CreateWeatherRiskNoteDto,
  CropOption,
  CursorPage,
  InputsSummaryDto,
  ListAdminInputsQuery,
  ListPestLibraryQuery,
  ListTreatmentGuidesQuery,
  PestLibraryItem,
  PestLibrarySummaryDto,
  TreatmentGuideView,
  UpdateApprovedInputBody,
  UpdatePestDto,
  UpdateTreatmentGuideDto,
  UpdateWeatherRiskNoteDto,
  WeatherRiskNoteView,
} from './inputs-pest.types';

const INPUTS = '/v1/admin/inputs';
const PESTS = '/v1/admin/pest-library';
const GUIDES = '/v1/admin/treatment-guides';
const NOTES = '/v1/admin/weather-risk-notes';

const row = (base: string, id: string): string => `${base}/${encodeURIComponent(id)}`;
const params = (fromObject: Record<string, string>): HttpParams => new HttpParams({ fromObject });

@Injectable({ providedIn: 'root' })
export class InputsPestService {
  private readonly http = inject(HttpClient);

  // ── Approved inputs (inputs.catalog.view / inputs.catalog.manage) ───────

  inputsSummary(): Observable<InputsSummaryDto> {
    return this.http.get<InputsSummaryDto>(`${INPUTS}/summary`);
  }

  inputs(query: Omit<ListAdminInputsQuery, 'cursor'>, cursor?: string): Observable<CursorPage<ApprovedInputDto>> {
    return this.http.get<CursorPage<ApprovedInputDto>>(INPUTS, { params: params(inputsListParams(query, cursor)) });
  }

  input(id: string): Observable<ApprovedInputDto> {
    return this.http.get<ApprovedInputDto>(row(INPUTS, id));
  }

  createInput(body: CreateApprovedInputBody): Observable<ApprovedInputDto> {
    return this.http.post<ApprovedInputDto>(INPUTS, body);
  }

  /** Edits, and the approve / reject of a farmer request (BR-305). */
  updateInput(id: string, body: UpdateApprovedInputBody): Observable<ApprovedInputDto> {
    return this.http.patch<ApprovedInputDto>(row(INPUTS, id), body);
  }

  // ── Pest library and guides (pest.library.view / pest.library.manage) ───

  pestSummary(): Observable<PestLibrarySummaryDto> {
    return this.http.get<PestLibrarySummaryDto>(`${PESTS}/summary`);
  }

  pests(query: ListPestLibraryQuery): Observable<CursorPage<PestLibraryItem>> {
    return this.http.get<CursorPage<PestLibraryItem>>(PESTS, { params: params(listParams(query)) });
  }

  pest(id: string): Observable<PestLibraryItem> {
    return this.http.get<PestLibraryItem>(row(PESTS, id));
  }

  createPest(body: CreatePestDto): Observable<PestLibraryItem> {
    return this.http.post<PestLibraryItem>(PESTS, body);
  }

  updatePest(id: string, body: UpdatePestDto): Observable<PestLibraryItem> {
    return this.http.patch<PestLibraryItem>(row(PESTS, id), body);
  }

  guides(query: ListTreatmentGuidesQuery): Observable<CursorPage<TreatmentGuideView>> {
    return this.http.get<CursorPage<TreatmentGuideView>>(GUIDES, { params: params(listParams(query)) });
  }

  createGuide(body: CreateTreatmentGuideDto): Observable<TreatmentGuideView> {
    return this.http.post<TreatmentGuideView>(GUIDES, body);
  }

  updateGuide(id: string, body: UpdateTreatmentGuideDto): Observable<TreatmentGuideView> {
    return this.http.patch<TreatmentGuideView>(row(GUIDES, id), body);
  }

  // ── Weather risk notes (pest.library.manage, also to read) ──────────────

  weatherNotes(): Observable<{ items: WeatherRiskNoteView[] }> {
    return this.http.get<{ items: WeatherRiskNoteView[] }>(NOTES);
  }

  createWeatherNote(body: CreateWeatherRiskNoteDto): Observable<WeatherRiskNoteView> {
    return this.http.post<WeatherRiskNoteView>(NOTES, body);
  }

  updateWeatherNote(id: string, body: UpdateWeatherRiskNoteDto): Observable<WeatherRiskNoteView> {
    return this.http.patch<WeatherRiskNoteView>(row(NOTES, id), body);
  }

  /** admin.crop_taxonomy.manage. */
  crops(): Observable<{ items: CropOption[] }> {
    return this.http.get<{ items: CropOption[] }>('/v1/admin/crop-master');
  }
}
