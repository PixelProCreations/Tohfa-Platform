/**
 * Tip of the Day, as an admin manages it (permission `daily_tips.manage`,
 * granted to SUPER_ADMIN and TOHFA_ADMIN):
 *
 *   GET    /admin/daily-tips        {items: DailyTipAdmin[]}
 *   POST   /admin/daily-tips        201 DailyTipAdmin
 *   PATCH  /admin/daily-tips/{id}   partial; imageUploadId:null removes the picture
 *   DELETE /admin/daily-tips/{id}   204
 *
 * The picture is uploaded first (purpose DAILY_TIP_IMAGE) and only its upload
 * id travels here. No write moves money, so none takes an Idempotency-Key.
 * Wire types are duplicated from the spec rather than shared with roles/farmer
 * (cross-role import boundary, apps/mobile/CLAUDE.md). No UI imports.
 */
import { adminDelete, adminGet, adminPatch, adminPost } from './http';

export { DAILY_TIPS_MODULE, dailyTipKeys } from './queryKeys';

const PATH = '/admin/daily-tips';

export interface DailyTipAdminDto {
  id: string;
  title: string;
  body: string;
  titleTa: string | null;
  bodyTa: string | null;
  imageUrl: string | null;
  imageUploadId: string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface DailyTipsList {
  items: DailyTipAdminDto[];
}

export interface CreateDailyTipBody {
  title: string;
  body: string;
  titleTa?: string;
  bodyTa?: string;
  imageUploadId?: string;
  isActive?: boolean;
  sortOrder?: number;
}

/** Partial; `imageUploadId: null` removes the picture, omitted leaves it. */
export interface UpdateDailyTipBody {
  title?: string;
  body?: string;
  titleTa?: string | null;
  bodyTa?: string | null;
  imageUploadId?: string | null;
  isActive?: boolean;
  sortOrder?: number;
}

export function listDailyTips(signal?: AbortSignal): Promise<DailyTipsList> {
  return adminGet<DailyTipsList>(PATH, undefined, signal);
}

export function createDailyTip(body: CreateDailyTipBody, signal?: AbortSignal): Promise<DailyTipAdminDto> {
  return adminPost<DailyTipAdminDto>(PATH, body, { signal });
}

export function updateDailyTip(id: string, body: UpdateDailyTipBody, signal?: AbortSignal): Promise<DailyTipAdminDto> {
  return adminPatch<DailyTipAdminDto>(`${PATH}/${encodeURIComponent(id)}`, body, { signal });
}

export function deleteDailyTip(id: string, signal?: AbortSignal): Promise<void> {
  return adminDelete(`${PATH}/${encodeURIComponent(id)}`, { signal });
}
