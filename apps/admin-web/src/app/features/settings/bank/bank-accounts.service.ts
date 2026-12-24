/**
 * TOHFA platform bank accounts (BR-331), wired as the Super Admin mobile api/platformAccounts.ts.
 * All three routes are `system.config.manage`. None moves money, so none carries an
 * Idempotency-Key. Auth headers and problem+json -> ApiError come from auth.interceptor.
 */
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  CreatePlatformAccountBody,
  PlatformBankAccountDto,
  PlatformBankAccountListDto,
  UpdatePlatformAccountBody,
} from './bank-accounts.logic';

@Injectable({ providedIn: 'root' })
export class BankAccountsService {
  private readonly http = inject(HttpClient);

  list(): Observable<PlatformBankAccountListDto> {
    return this.http.get<PlatformBankAccountListDto>('/v1/admin/platform-accounts');
  }

  /** The full account number is sent here once; the response carries only `****<last4>`. */
  create(body: CreatePlatformAccountBody): Observable<PlatformBankAccountDto> {
    return this.http.post<PlatformBankAccountDto>('/v1/admin/platform-accounts', body);
  }

  update(id: string, body: UpdatePlatformAccountBody): Observable<PlatformBankAccountDto> {
    return this.http.patch<PlatformBankAccountDto>(`/v1/admin/platform-accounts/${encodeURIComponent(id)}`, body);
  }
}
