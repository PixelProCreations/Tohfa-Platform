/**
 * Audit log API, wired exactly as the Super Admin mobile module does (origin/Dev:
 * apps/mobile/src/roles/admin/api/auditLog.ts and system-settings/useAuditLogData.ts):
 *
 *   GET /admin/audit-log?from=&to=&action=&entityType=&cursor=   auditlog.view   (BR-30, BR-35)
 *
 * Read-only on purpose: the audit log is append-only and has no write route. The CSV export
 * (GET /admin/audit-log/export, auditlog.export) is a file download that mobile leaves to a host
 * callback it is not given, so this console does not call it either. Auth headers and
 * problem+json -> ApiError come from auth.interceptor.
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { auditLogQueryParams, type AppliedAuditFilters, type AuditLogPageDto } from './system-settings.logic';

const BASE = '/v1/admin/audit-log';

@Injectable({ providedIn: 'root' })
export class AuditLogService {
  private readonly http = inject(HttpClient);

  /** One keyset page, newest first. `cursor` is the previous page's `page.nextCursor`. */
  list(filters: AppliedAuditFilters, cursor?: string): Observable<AuditLogPageDto> {
    return this.http.get<AuditLogPageDto>(BASE, {
      params: new HttpParams({ fromObject: auditLogQueryParams(filters, cursor) }),
    });
  }
}
