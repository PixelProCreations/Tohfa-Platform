import { api } from '../../../shell/api/client';

/**
 * Tip of the Day: GET /farmers/me/daily-tips. Only active tips, at most 10, in the admin's order.
 * `imageUrl` is a signed URL for the tip's picture, or null when it has none. The Tamil
 * fields are null when the admin gave no translation.
 */
export interface DailyTip {
  id: string;
  title: string;
  body: string;
  titleTa: string | null;
  bodyTa: string | null;
  imageUrl: string | null;
}

export interface DailyTipsResponse {
  items: DailyTip[];
}

export function listDailyTips(signal?: AbortSignal): Promise<DailyTipsResponse> {
  return api.get<DailyTipsResponse>('/farmers/me/daily-tips', signal);
}
