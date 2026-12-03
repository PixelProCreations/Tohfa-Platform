/**
 * Support tickets, admin view (docs/openapi.yaml /admin/support-tickets, BR-60):
 *   GET   /admin/support-tickets              support.ticket.manage_any  (page/limit list, filters)
 *   PATCH /admin/support-tickets/{id}/status  support.ticket.manage_any  (legal transitions only)
 *
 * Shapes mirror apps/api/src/modules/support-tickets/support-tickets.schema.ts.
 * Tickets are raised by FARMERS: a row carries `farmerId` only, never the
 * farmer's name, phone, hub or any order/batch reference, so a screen cannot
 * show those from this endpoint.
 *
 * Legal status moves (server LEGAL_TRANSITIONS): OPEN -> IN_PROGRESS | CLOSED,
 * IN_PROGRESS -> RESOLVED | CLOSED | OPEN, RESOLVED -> CLOSED | IN_PROGRESS.
 * OPEN -> RESOLVED is NOT legal, so resolving an OPEN ticket is two calls.
 * A bad move is 409 INVALID_STATE_TRANSITION. The PATCH moves no money, so no
 * Idempotency-Key is sent.
 *
 * No UI imports, so any admin area can reuse it.
 */
import type { NumberedPage } from '../../../shell/api/pagination';
import { adminGet, adminPatch } from './http';

export const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

/** docs/openapi.yaml `SupportTicketSummary` (admin view). */
export interface SupportTicketDto {
  id: string;
  ticketNumber: string;
  farmerId: string;
  categoryCode: string;
  subject: string;
  description?: string | undefined;
  attachmentUrl?: string | null | undefined;
  status: TicketStatus;
  priority: TicketPriority;
  assignedToUserId?: string | null | undefined;
  messageCount: number;
  resolvedAt?: string | null | undefined;
  closedAt?: string | null | undefined;
  createdAt: string;
  updatedAt: string;
}

export interface ListSupportTicketsParams {
  status?: TicketStatus | undefined;
  categoryCode?: string | undefined;
  priority?: TicketPriority | undefined;
  /** 1-100. */
  limit?: number | undefined;
}

/** The ticket list is page/limit paged: `{ items, total, page, limit }`. */
export function listSupportTickets(
  page: number,
  params: ListSupportTicketsParams = {},
  signal?: AbortSignal,
): Promise<NumberedPage<SupportTicketDto>> {
  return adminGet<NumberedPage<SupportTicketDto>>(
    '/admin/support-tickets',
    {
      page,
      limit: params.limit,
      status: params.status,
      categoryCode: params.categoryCode,
      priority: params.priority,
    },
    signal,
  );
}

/** Moves one ticket to `status`; the response is the ticket detail (only the status is used here). */
export function transitionSupportTicket(id: string, status: TicketStatus, signal?: AbortSignal): Promise<unknown> {
  return adminPatch<unknown>(`/admin/support-tickets/${encodeURIComponent(id)}/status`, { status }, { signal });
}
