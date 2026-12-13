import { api } from '../../../shell/api/client';

// ---------------------------------------------------------------------------
// BR-58 farmer calendar, read by the TOHFA Calendar for admin platform events
// (BR-291). Mirrors apps/api/src/modules/calendar/calendar.schema.ts
// `calendarResponse`. Permission farmer.calendar.view_own (FARMER: own); no new
// endpoint or permission.
// ---------------------------------------------------------------------------

export type FarmerCalendarCategory = 'PLATFORM_EVENT' | 'AUDIT' | 'CERTIFICATE_EXPIRY' | 'CROP_HARVEST';

export interface FarmerCalendarItem {
  id: string;
  category: FarmerCalendarCategory;
  /** Server-built or admin-typed text, not translated. */
  title: string;
  description: string | null;
  /** YYYY-MM-DD. */
  date: string;
  /**
   * PLATFORM_EVENT: { eventId, eventType, startTime, endTime, locationName }.
   * Read defensively: other categories carry other keys.
   */
  metadata?: Record<string, unknown> | undefined;
}

export interface FarmerCalendarResponse {
  from: string;
  to: string;
  items: FarmerCalendarItem[];
}

/**
 * GET /farmers/me/calendar?from=&to= (BR-58). Both bounds are inclusive
 * YYYY-MM-DD dates; the server caps the span (system_config
 * calendar_max_range_days), so ask one month at a time.
 */
export async function getFarmerCalendar(from: string, to: string, signal?: AbortSignal): Promise<FarmerCalendarResponse> {
  return api.get<FarmerCalendarResponse>(
    `/farmers/me/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    signal,
  );
}
