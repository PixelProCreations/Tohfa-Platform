/**
 * HttpClient side of the staff views (mobile api/staff.ts and the sign + upload half of
 * shell/uploads/signedUpload.ts). Paths, params and bodies come from workforce-staff.api.ts (pinned
 * by test/workforce-staff.logic.test.ts); auth headers and problem+json -> `{ problem, status }`
 * come from auth.interceptor. No call sends an Idempotency-Key: none moves money.
 *
 * Reads the other parts already own are NOT repeated here: the roll call and the warehouse list go
 * through WorkforceAttendanceService, the admin directory, zones and the login creates through
 * AdminAccountsService.
 */
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import {
  STAFF_BASE_PATH,
  staffDeactivatePath,
  staffListQueryParams,
  staffPath,
  type CreateStaffBody,
  type ListStaffParams,
  type StaffDetailDto,
  type StaffDto,
  type StaffLimitedDto,
  type StaffPage,
  type StaffReadDto,
  type StaffSignUploadRequest,
  type UpdateStaffBody,
} from './workforce-staff.api';
import type { StaffUploadDeps } from './workforce-staff-uploads.logic';

/** docs/openapi.yaml `SignedUploadTarget`: `uploadUrl` is absolute; `id` is what the create body takes. */
export interface StaffSignedUploadTarget {
  id: string;
  uploadUrl: string;
  method: 'PUT' | 'POST';
  headers?: Record<string, string>;
}

@Injectable({ providedIn: 'root' })
export class WorkforceStaffService {
  private readonly http = inject(HttpClient);

  /** GET /v1/admin/warehouse-staff (admin.staff.list_view). Limited rows without manage (BR-84r). */
  list(params: ListStaffParams = {}): Observable<StaffPage<StaffReadDto>> {
    return this.http.get<StaffPage<StaffReadDto>>(STAFF_BASE_PATH, { params: new HttpParams({ fromObject: staffListQueryParams(params) }) });
  }

  /** GET /v1/admin/warehouse-staff/{id}: the detail with manage, the limited shape without (BR-84r). */
  get(id: string): Observable<StaffDetailDto | StaffLimitedDto> {
    return this.http.get<StaffDetailDto | StaffLimitedDto>(staffPath(id));
  }

  /** POST /v1/admin/warehouse-staff (admin.staff.manage). */
  create(body: CreateStaffBody): Observable<StaffDetailDto> {
    return this.http.post<StaffDetailDto>(STAFF_BASE_PATH, body);
  }

  /** PATCH /v1/admin/warehouse-staff/{id} (admin.staff.manage): only the changed fields. */
  update(id: string, body: UpdateStaffBody): Observable<StaffDetailDto> {
    return this.http.patch<StaffDetailDto>(staffPath(id), body);
  }

  /** POST /v1/admin/warehouse-staff/{id}/deactivate (admin.staff.manage): soft and idempotent. */
  deactivate(id: string): Observable<StaffDto> {
    return this.http.post<StaffDto>(staffDeactivatePath(id), {});
  }

  /** POST /v1/uploads/sign for a STAFF_PHOTO / STAFF_DOCUMENT. */
  signUpload(body: StaffSignUploadRequest): Observable<StaffSignedUploadTarget> {
    return this.http.post<StaffSignedUploadTarget>('/v1/uploads/sign', body);
  }

  /**
   * PUT (or POST) the bytes to the signed target. The URL is absolute, so the auth interceptor (which
   * decorates `/v1` URLs only) adds no token: the signature in the URL is the credential.
   */
  putToSignedTarget(target: StaffSignedUploadTarget, file: Blob): Observable<string> {
    let headers = new HttpHeaders(target.headers ?? {});
    if (!headers.has('Content-Type') && file.type !== '') headers = headers.set('Content-Type', file.type);
    return this.http.request(target.method, target.uploadUrl, { body: file, headers, responseType: 'text' });
  }

  /**
   * The browser deps of pickAndUploadStaffFile for one already-chosen File (the hidden file input
   * stands in for mobile's picker): pick hands it over, readBytes reads it, upload signs and PUTs.
   */
  uploadDepsFor(file: File): StaffUploadDeps {
    return {
      pick: async () => ({ kind: 'picked', file: { uri: file.name, type: file.type, name: file.name, size: file.size } }),
      readBytes: async () => new Uint8Array(await file.arrayBuffer()),
      upload: async (input) => {
        const target = await firstValueFrom(
          this.signUpload({ purpose: input.purpose, contentType: input.contentType, sizeBytes: input.sizeBytes, fileName: input.fileName.slice(0, 200) }),
        );
        await firstValueFrom(this.putToSignedTarget(target, new Blob([input.data], { type: input.contentType })));
        return target.id;
      },
    };
  }
}
