/**
 * Every Audit Management request, one method each (docs/openapi.yaml tag Audits). No audit write moves money, so none
 * takes an Idempotency-Key. Scope is the server's: an audit outside it is absent from a list and 404 on a read.
 */
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { CursorPage } from '../pricing/pricing.types';
import { AUDITS_PATH, auditPath, listAuditsQuery, reasonBody } from './audits-api.logic';
import type {
  AuditComplianceSummaryDto,
  AuditCreateBody,
  AuditDetailDto,
  AuditFarmerDto,
  AuditPage,
  AuditUpdateBody,
  CertificationDto,
  FarmerDocumentDto,
  FarmerListItemDto,
  ListAuditsParams,
  TierThresholdsDto,
} from './audits.types';

const farmerPath = (id: string): string => `/v1/admin/farmers/${encodeURIComponent(id)}`;

@Injectable({ providedIn: 'root' })
export class AuditsService {
  private readonly http = inject(HttpClient);

  /** audit.view */
  list(params: ListAuditsParams): Observable<AuditPage> {
    return this.http.get<AuditPage>(AUDITS_PATH, { params: listAuditsQuery(params) });
  }

  /** audit.view: the counts of the current fiscal year. */
  compliance(): Observable<AuditComplianceSummaryDto> {
    return this.http.get<AuditComplianceSummaryDto>(`${AUDITS_PATH}/compliance`);
  }

  /** audit.view */
  get(id: string): Observable<AuditDetailDto> {
    return this.http.get<AuditDetailDto>(auditPath(id));
  }

  /** audit.schedule (BR-03) */
  create(body: AuditCreateBody): Observable<AuditDetailDto> {
    return this.http.post<AuditDetailDto>(AUDITS_PATH, body);
  }

  /** audit.schedule: SCHEDULED audits only. */
  update(id: string, body: AuditUpdateBody): Observable<AuditDetailDto> {
    return this.http.patch<AuditDetailDto>(auditPath(id), body);
  }

  /** audit.schedule */
  cancel(id: string, reason: string): Observable<AuditDetailDto> {
    return this.http.post<AuditDetailDto>(auditPath(id, 'cancel'), reasonBody(reason));
  }

  /** audit.conduct: SCHEDULED to IN_PROGRESS. */
  start(id: string): Observable<AuditDetailDto> {
    return this.http.post<AuditDetailDto>(auditPath(id, 'start'), {});
  }

  /** audit.conduct: 422 AUDIT_INCOMPLETE until every category has a score (BR-06). */
  complete(id: string): Observable<AuditDetailDto> {
    return this.http.post<AuditDetailDto>(auditPath(id, 'complete'), {});
  }

  /** audit.red_flag.manage (BR-05) */
  raiseRedFlag(id: string, reason: string): Observable<AuditDetailDto> {
    return this.http.post<AuditDetailDto>(auditPath(id, 'red-flag'), reasonBody(reason));
  }

  /** audit.red_flag.manage (BR-05) */
  clearRedFlag(id: string): Observable<AuditDetailDto> {
    return this.http.post<AuditDetailDto>(auditPath(id, 'clear-red-flag'), {});
  }

  /** audit.report.generate: the PDF itself, because a plain link would not carry the bearer token. */
  report(id: string): Observable<Blob> {
    return this.http.get(auditPath(id, 'report'), { params: { variant: 'generated' }, responseType: 'blob' });
  }

  /** audit.tier.configure_thresholds: a 403 without it, so it is not asked for then. */
  tierThresholds(): Observable<TierThresholdsDto> {
    return this.http.get<TierThresholdsDto>('/v1/admin/audit-tier-thresholds');
  }

  /** farmer.profile.view_all */
  farmers(cursor: string | undefined): Observable<CursorPage<FarmerListItemDto>> {
    return this.http.get<CursorPage<FarmerListItemDto>>('/v1/admin/farmers', { params: cursor === undefined ? {} : { cursor } });
  }

  /** farmer.profile.view_all */
  farmer(id: string): Observable<AuditFarmerDto> {
    return this.http.get<AuditFarmerDto>(farmerPath(id));
  }

  /** farmer.document.view: the read URLs live 15 minutes (BR-54c). */
  farmerDocuments(id: string): Observable<{ items: FarmerDocumentDto[] }> {
    return this.http.get<{ items: FarmerDocumentDto[] }>(`${farmerPath(id)}/documents`);
  }

  /** certification.view */
  certifications(farmerId: string): Observable<CursorPage<CertificationDto>> {
    return this.http.get<CursorPage<CertificationDto>>('/v1/admin/certifications', { params: { farmerId } });
  }
}
