/**
 * HttpClient side of the attendance views: each method sends the request workforce-attendance.api.ts
 * builds (paths, params and bodies are pinned by test/workforce-attendance.api.test.ts). Auth headers
 * and problem+json -> `{ problem, status }` come from auth.interceptor. No call sends an
 * Idempotency-Key: the marks are upserts and the spec declares none (BR-84d).
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { concatMap, from, reduce, type Observable } from 'rxjs';
import { WAREHOUSE_LIST_MAX_PAGE_SIZE, listAllWarehouses, type OffsetPage, type WarehouseDto } from '../approvals/approvals.logic';
import {
  attendanceHistoryRequest,
  attendanceSummaryRequest,
  listAttendanceRequest,
  markAttendanceBulkRequest,
  markAttendanceRequest,
  rollCallRequest,
  staffDetailRequest,
  type AttendanceHistoryDto,
  type AttendanceListDto,
  type AttendanceRequest,
  type AttendanceRowDto,
  type AttendanceSummaryDto,
  type AttendanceSummaryParams,
  type BulkAttendanceEntry,
  type BulkAttendanceResultDto,
  type ListAttendanceParams,
  type MarkAttendanceBody,
  type RollCallDto,
  type RollCallParams,
  type StaffReadDto,
} from './workforce-attendance.api';

@Injectable({ providedIn: 'root' })
export class WorkforceAttendanceService {
  private readonly http = inject(HttpClient);

  private send<T>(req: AttendanceRequest): Observable<T> {
    return this.http.request<T>(req.method, req.path, {
      params: new HttpParams({ fromObject: req.query }),
      ...(req.body === undefined ? {} : { body: req.body }),
    });
  }

  rollCall(params: RollCallParams): Observable<RollCallDto> {
    return this.send(rollCallRequest(params));
  }

  summary(params: AttendanceSummaryParams): Observable<AttendanceSummaryDto> {
    return this.send(attendanceSummaryRequest(params));
  }

  list(params: ListAttendanceParams): Observable<AttendanceListDto> {
    return this.send(listAttendanceRequest(params));
  }

  history(staffId: string, date: string): Observable<AttendanceHistoryDto> {
    return this.send(attendanceHistoryRequest(staffId, date));
  }

  mark(staffId: string, date: string, body: MarkAttendanceBody): Observable<AttendanceRowDto> {
    return this.send(markAttendanceRequest(staffId, date, body));
  }

  /**
   * Sends each chunk in turn (each is all-or-nothing on the server, BR-84j); a failed chunk stops the
   * rest. Emits the total `created`, as mobile useBulkAttendanceMutation.
   */
  markBulk(date: string, chunks: readonly BulkAttendanceEntry[][]): Observable<number> {
    return from(chunks).pipe(
      concatMap((entries) => this.send<BulkAttendanceResultDto>(markAttendanceBulkRequest(date, { entries }))),
      reduce((created, result) => created + result.created, 0),
    );
  }

  staff(id: string): Observable<StaffReadDto> {
    return this.send(staffDetailRequest(id));
  }

  /** Every warehouse, for the picker and row names (mobile useStaffWarehouses, warehouse.all.view). */
  warehouses(): Observable<WarehouseDto[]> {
    return listAllWarehouses((page) =>
      this.http.get<OffsetPage<WarehouseDto>>('/v1/warehouses', {
        params: new HttpParams().set('page', String(page)).set('pageSize', String(WAREHOUSE_LIST_MAX_PAGE_SIZE)),
      }),
    );
  }
}
