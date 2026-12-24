/**
 * The signed-in admin's own notifications and system messages, wired as the Super Admin mobile
 * api/notifications.ts wires them. Paths and permission codes: see the header of
 * notifications.logic.ts. Nothing here sends a user or warehouse id (the server reads the owner
 * from the token) and no write carries an Idempotency-Key (marking read moves no money and is a
 * server no-op on replay). Auth headers and problem+json -> error come from auth.interceptor.
 */
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { WAREHOUSE_LIST_MAX_PAGE_SIZE, listAllWarehouses, type OffsetPage, type WarehouseDto } from '../approvals/approvals.logic';
import {
  taskDonePath,
  taskListQueryParams,
  taskSummaryQueryParams,
  type ListTasksParams,
  type TaskAlertStateDto,
  type TaskListDto,
  type TaskSummaryDto,
} from './tasks.logic';
import {
  listQueryParams,
  systemMessageQueryParams,
  unreadCountQueryParams,
  type ListNotificationsParams,
  type MarkAllReadResult,
  type NotificationDto,
  type NotificationListDto,
  type SystemMessageDto,
  type SystemMessagePageDto,
  type SystemMessageStatus,
} from './notifications.logic';

@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly http = inject(HttpClient);

  list(params: ListNotificationsParams): Observable<NotificationListDto> {
    return this.http.get<NotificationListDto>('/v1/notifications', { params: new HttpParams({ fromObject: listQueryParams(params) }) });
  }

  /** The bell: GET /notifications?limit=1&unreadOnly=true, only `unreadCount` is read. */
  unreadCount(): Observable<NotificationListDto> {
    return this.http.get<NotificationListDto>('/v1/notifications', { params: new HttpParams({ fromObject: unreadCountQueryParams() }) });
  }

  /** One own notification (web only: the detail opened from a reloaded URL). */
  get(id: string): Observable<NotificationDto> {
    return this.http.get<NotificationDto>(`/v1/notifications/${encodeURIComponent(id)}`);
  }

  /** Marks one own notification read: only this id. */
  markRead(id: string): Observable<NotificationDto> {
    return this.http.post<NotificationDto>(`/v1/notifications/${encodeURIComponent(id)}/read`, {});
  }

  /** Marks every own unread notification read; the server picks the rows, no ids are sent. */
  markAllRead(): Observable<MarkAllReadResult> {
    return this.http.post<MarkAllReadResult>('/v1/notifications/read-all', {});
  }

  systemMessages(params: { cursor?: string | undefined; limit?: number | undefined; status?: SystemMessageStatus | undefined }): Observable<SystemMessagePageDto> {
    return this.http.get<SystemMessagePageDto>('/v1/system-messages', { params: new HttpParams({ fromObject: systemMessageQueryParams(params) }) });
  }

  /** Records that the caller read one visible system message (per user; first readAt kept). */
  markSystemMessageRead(id: string): Observable<SystemMessageDto> {
    return this.http.post<SystemMessageDto>(`/v1/system-messages/${encodeURIComponent(id)}/read`, {});
  }

  // ─── Assigned Tasks (tasks.logic.ts; task.own.view, BR-77/BR-78) ──────────
  // No warehouseId is sent: the Super Admin sees its whole scope, as mobile's all-warehouse scope.

  tasks(params: ListTasksParams): Observable<TaskListDto> {
    return this.http.get<TaskListDto>('/v1/admin/tasks', { params: new HttpParams({ fromObject: taskListQueryParams(params) }) });
  }

  taskSummary(params: { warehouseId?: string | undefined } = {}): Observable<TaskSummaryDto> {
    return this.http.get<TaskSummaryDto>('/v1/admin/tasks/summary', { params: new HttpParams({ fromObject: taskSummaryQueryParams(params) }) });
  }

  /** Hides the task from this caller's open list only (BR-78); no body, the mobile Idempotency-Key. */
  markTaskDone(itemKey: string, idempotencyKey: string): Observable<TaskAlertStateDto> {
    return this.http.post<TaskAlertStateDto>(taskDonePath(itemKey), null, {
      headers: new HttpHeaders({ 'Idempotency-Key': idempotencyKey }),
    });
  }

  /** Every warehouse, to name a task's warehouse (mobile useWarehouseOptions on warehouse.all.view). */
  warehouses(): Observable<WarehouseDto[]> {
    return listAllWarehouses((page) =>
      this.http.get<OffsetPage<WarehouseDto>>('/v1/warehouses', {
        params: new HttpParams().set('page', String(page)).set('pageSize', String(WAREHOUSE_LIST_MAX_PAGE_SIZE)),
      }),
    );
  }
}
