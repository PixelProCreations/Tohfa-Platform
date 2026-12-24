/**
 * System messages (announcements) visible to the caller, for every role
 * (docs/openapi.yaml `Platform` tag, schema `SystemMessage`):
 *
 *   GET  /system-messages?cursor&limit&status  -> {items, page}
 *   POST /system-messages/{id}/read            -> SystemMessage (idempotent)
 *
 * Both use the own-notification codes (`notification.own.view` /
 * `notification.own.mark_read`), which farmers and customers hold, so their
 * apps can show SYSTEM_WIDE announcements (live check D-15). Farmers and
 * customers never see WAREHOUSE-scoped ones (server-side rule).
 * Lives in shell so farmer and customer use it without a cross-role import.
 */
import { api } from '../api/client';

export type SystemMessageType = 'GENERAL' | 'MAINTENANCE' | 'ALERT' | 'PROMOTION';

export interface SystemMessage {
  id: string;
  scope: 'SYSTEM_WIDE' | 'WAREHOUSE' | 'ROLE';
  type: SystemMessageType;
  title: string;
  body: string;
  locale: 'en' | 'ta';
  startsAt: string;
  endsAt: string | null;
  createdAt: string;
  isRead: boolean;
  readAt: string | null;
}

export interface ListSystemMessagesResponse {
  items: SystemMessage[];
  page: { nextCursor: string | null; hasMore: boolean };
}

export async function listSystemMessages(
  params: { limit?: number; cursor?: string; status?: 'unread' | 'read' | 'all' } = {},
  signal?: AbortSignal,
): Promise<ListSystemMessagesResponse> {
  const query: string[] = [];
  if (params.limit !== undefined) query.push(`limit=${params.limit}`);
  if (params.cursor !== undefined) query.push(`cursor=${encodeURIComponent(params.cursor)}`);
  if (params.status !== undefined) query.push(`status=${params.status}`);
  const path = `/system-messages${query.length > 0 ? `?${query.join('&')}` : ''}`;
  return signal === undefined
    ? api.get<ListSystemMessagesResponse>(path)
    : api.get<ListSystemMessagesResponse>(path, signal);
}

export async function markSystemMessageRead(id: string): Promise<SystemMessage> {
  return api.post<SystemMessage>(`/system-messages/${encodeURIComponent(id)}/read`, {});
}

/** Unread first, then newest `startsAt` first. Pure, for both role screens. */
export function sortSystemMessages(items: readonly SystemMessage[]): SystemMessage[] {
  return [...items].sort((a, b) => {
    if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
    return (Date.parse(b.startsAt) || 0) - (Date.parse(a.startsAt) || 0);
  });
}

/** Optimistically mark one message read in a list. Pure. */
export function markMessageReadInList(
  items: readonly SystemMessage[],
  id: string,
  readAt: string,
): SystemMessage[] {
  return items.map((m) => (m.id === id && !m.isRead ? { ...m, isRead: true, readAt } : m));
}
