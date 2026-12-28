/**
 * Certification API, wired as the Super Admin mobile module does (Dev: api/certifications.ts):
 *   GET  /admin/certifications               status, farmerId, cursor, limit   certification.view
 *   POST /admin/certifications/{id}/verify   {portalReference?, note?}         certification.mark_verified (Idempotency-Key)
 *   POST /admin/certifications/{id}/unverify {reason 5-500}                    certification.mark_verified (Idempotency-Key)
 *   GET  /admin/certifications/{id}/document                                   certification.view (signed URL, 15 min)
 * `unverify` is in docs/openapi.yaml but not used by mobile; the web "Mark Unverified" action calls it.
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, type Observable } from 'rxjs';
import {
  parseCertificationPage,
  type CertificationCursorPage,
  type CertificationDocumentReadUrl,
  type CertificationDto,
  type CertificationVerificationStatus,
} from './farmer-compliance.logic';

const BASE = '/v1/admin/certifications';

export interface ListCertificationsParams {
  farmerId?: string;
  status?: CertificationVerificationStatus;
  cursor?: string;
  /** 1-100 (API limit). */
  limit?: number;
}

@Injectable({ providedIn: 'root' })
export class FarmerComplianceService {
  private readonly http = inject(HttpClient);

  list(params: ListCertificationsParams = {}): Observable<CertificationCursorPage> {
    let p = new HttpParams();
    if (params.farmerId !== undefined) p = p.set('farmerId', params.farmerId);
    if (params.status !== undefined) p = p.set('status', params.status);
    if (params.cursor !== undefined) p = p.set('cursor', params.cursor);
    if (params.limit !== undefined) p = p.set('limit', String(params.limit));
    return this.http.get<unknown>(BASE, { params: p }).pipe(
      map((body) => {
        const page = parseCertificationPage(body);
        if (page === undefined) throw new Error('Malformed certification list response');
        return page;
      }),
    );
  }

  verify(id: string, body: { portalReference?: string; note?: string } = {}): Observable<CertificationDto> {
    return this.http.post<CertificationDto>(`${BASE}/${encodeURIComponent(id)}/verify`, body, {
      headers: { 'Idempotency-Key': crypto.randomUUID() },
    });
  }

  unverify(id: string, reason: string): Observable<CertificationDto> {
    return this.http.post<CertificationDto>(`${BASE}/${encodeURIComponent(id)}/unverify`, { reason }, {
      headers: { 'Idempotency-Key': crypto.randomUUID() },
    });
  }

  documentUrl(id: string): Observable<CertificationDocumentReadUrl> {
    return this.http.get<CertificationDocumentReadUrl>(`${BASE}/${encodeURIComponent(id)}/document`);
  }
}
