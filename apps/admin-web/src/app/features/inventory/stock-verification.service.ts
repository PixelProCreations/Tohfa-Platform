/**
 * Physical counts (BR-107), wired as the Super Admin mobile module does (Dev:
 * apps/mobile/src/roles/admin/api/stockVerifications.ts):
 *
 *   GET  /admin/stock-verifications                  inventory.stock_verification.perform
 *   GET  /admin/stock-verifications/{id}             inventory.stock_verification.perform
 *   POST /admin/stock-verifications                  inventory.stock_verification.perform  Idempotency-Key
 *   POST /admin/stock-verifications/{id}/adjustment  inventory.stock_adjustment.create     Idempotency-Key
 *   GET  /admin/batches/{id}                         inventory.batch.view
 */
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { OffsetPage } from '../approvals/approvals.logic';
import type { BatchDto } from './stock-tabs.logic';
import { verificationListParams, type CountBody, type VerificationDto, type VerificationListRequest } from './stock-verification.logic';

const BASE = '/v1/admin/stock-verifications';

@Injectable({ providedIn: 'root' })
export class StockVerificationService {
  private readonly http = inject(HttpClient);

  /** Newest first. */
  list(request: VerificationListRequest): Observable<OffsetPage<VerificationDto>> {
    return this.http.get<OffsetPage<VerificationDto>>(BASE, { params: verificationListParams(request) });
  }

  get(id: string): Observable<VerificationDto> {
    return this.http.get<VerificationDto>(`${BASE}/${encodeURIComponent(id)}`);
  }

  getBatch(id: string): Observable<BatchDto> {
    return this.http.get<BatchDto>(`/v1/admin/batches/${encodeURIComponent(id)}`);
  }

  /** The server snapshots the system quantity; nothing is written to the ledger. */
  record(body: CountBody, idempotencyKey: string): Observable<VerificationDto> {
    return this.http.post<VerificationDto>(BASE, body, { headers: this.keyHeader(idempotencyKey) });
  }

  /** Hands a RECORDED count's variance to the adjustment workflow (a PENDING COUNT_CORRECTION). */
  raiseAdjustment(id: string, idempotencyKey: string): Observable<unknown> {
    return this.http.post<unknown>(`${BASE}/${encodeURIComponent(id)}/adjustment`, {}, { headers: this.keyHeader(idempotencyKey) });
  }

  private keyHeader(idempotencyKey: string): Record<string, string> {
    if (idempotencyKey.trim() === '') throw new Error('A stock count write must carry an Idempotency-Key');
    return { 'Idempotency-Key': idempotencyKey };
  }
}
