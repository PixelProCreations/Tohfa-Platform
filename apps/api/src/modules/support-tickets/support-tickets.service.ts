import path from 'node:path';
import { RoleCode } from '@tohfa/shared-types';
import { changedFields, writeAuditLog } from '../../audit/auditLog.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { defaultBlobStorage } from '../../storage/blobStorage.js';
import { UploadPurpose, uploadPurposeOfStorageKey } from '../uploads/uploads.schema.js';
import {
  supportTicketsRepo,
  type AttachmentRow,
  type CategoryRow,
  type MessageRow,
  type StatusHistoryRow,
  type SupportTicketsRepo,
  type TicketRow,
} from './support-tickets.repo.js';
import {
  SUPPORT_ATTACHMENT_MAX_BYTES,
  type AssignTicketBody,
  type CreateSupportTicketBody,
  type FarmerSupportTicketMessageResponse,
  type FarmerSupportTicketSummaryResponse,
  type ListAdminTicketsQuery,
  type ListMyTicketsQuery,
  type SendTicketMessageBody,
  type SupportTicketAttachmentInput,
  type SupportTicketAttachmentResponse,
  type SupportTicketCategoryResponse,
  type SupportTicketMessageResponse,
  type SupportTicketStatusHistoryResponse,
  type SupportTicketSummaryResponse,
  type TicketStatus,
  type TransitionTicketStatusBody,
} from './support-tickets.schema.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface SupportTicketsServiceDeps {
  repo: SupportTicketsRepo;
  db: Executor;
  runTx: TransactionRunner;
}

/** The admin permission an assignee must hold (docs/rbac.json). */
const ADMIN_TICKET_PERMISSION = 'support.ticket.manage_any';

function mapCategory(row: CategoryRow): SupportTicketCategoryResponse {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    isActive: row.is_active,
  };
}

const ALLOWED_ATTACHMENT_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

/** A read link lives minutes, so it is minted per response from the stored key and never saved. */
const ATTACHMENT_READ_LINK_MINUTES = 15;

async function mapAttachment(row: AttachmentRow): Promise<SupportTicketAttachmentResponse> {
  return {
    id: row.id,
    uploadId: row.upload_id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    fileUrl: await defaultBlobStorage.generateReadUrl(row.storage_key, ATTACHMENT_READ_LINK_MINUTES),
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date(row.created_at).toISOString(),
  };
}

async function groupTicketAttachments(rows: AttachmentRow[]) {
  const byTicket = new Map<string, SupportTicketAttachmentResponse[]>();
  const byMessage = new Map<string, SupportTicketAttachmentResponse[]>();
  for (const row of rows) {
    const mapped = await mapAttachment(row);
    if (row.message_id === null) {
      const list = byTicket.get(row.ticket_id) ?? [];
      list.push(mapped);
      byTicket.set(row.ticket_id, list);
    } else {
      const list = byMessage.get(row.message_id) ?? [];
      list.push(mapped);
      byMessage.set(row.message_id, list);
    }
  }
  return { byTicket, byMessage };
}

// ── Admin mappers: full fields ───────────────────────────────────────────────
function mapTicket(row: TicketRow, attachments: SupportTicketAttachmentResponse[] = []): SupportTicketSummaryResponse {
  return {
    id: row.id,
    ticketNumber: row.ticket_number,
    farmerId: row.farmer_id,
    categoryCode: row.category_code,
    subject: row.subject,
    description: row.description,
    attachmentUrl: row.attachment_url ?? attachments[0]?.fileUrl ?? null,
    attachments,
    status: row.status,
    priority: row.priority,
    assignedToUserId: row.assigned_to_user_id,
    messageCount: Number(row.message_count ?? 0),
    resolvedAt: row.resolved_at,
    closedAt: row.closed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMessage(row: MessageRow, attachments: SupportTicketAttachmentResponse[] = []): SupportTicketMessageResponse {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    senderUserId: row.sender_user_id,
    senderRole: row.sender_role,
    message: row.message,
    attachmentUrl: row.attachment_url ?? attachments[0]?.fileUrl ?? null,
    attachments,
    createdAt: row.created_at,
  };
}

function mapStatusHistory(row: StatusHistoryRow): SupportTicketStatusHistoryResponse {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    changedByUserId: row.changed_by_user_id,
    reason: row.reason,
    createdAt: row.created_at,
  };
}

// ── Farmer mappers: no staff identity ────────────────────────────────────────
function mapFarmerTicket(row: TicketRow, attachments: SupportTicketAttachmentResponse[] = []): FarmerSupportTicketSummaryResponse {
  const { assignedToUserId: _assignedToUserId, ...rest } = mapTicket(row, attachments);
  return rest;
}

function mapFarmerMessage(row: MessageRow, attachments: SupportTicketAttachmentResponse[] = []): FarmerSupportTicketMessageResponse {
  const { senderUserId: _senderUserId, senderRole, ...rest } = mapMessage(row, attachments);
  return { ...rest, senderRole: senderRole === RoleCode.FARMER ? 'FARMER' : 'SUPPORT' };
}

// ── Audit images ─────────────────────────────────────────────────────────────
// Ids, statuses and lengths only. The audit log is read by staff who may not be entitled to a farmer's
// free text, and it is append-only, so text written here could never be removed again.
type TicketAuditImage = {
  id: string;
  ticketNumber: string;
  categoryCode: string;
  status: TicketStatus;
  priority: string;
  assignedToUserId: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  subjectLength: number;
  descriptionLength: number;
  hasAttachment: boolean;
};

/**
 * Uploaded files live in support_ticket_attachments (only their storage key is kept); the legacy
 * attachment_url column is empty for them, so the audit image takes both into account.
 */
function ticketAuditImage(row: TicketRow, hasUploadedAttachment: boolean): TicketAuditImage {
  return {
    id: row.id,
    ticketNumber: row.ticket_number,
    categoryCode: row.category_code,
    status: row.status,
    priority: row.priority,
    assignedToUserId: row.assigned_to_user_id,
    resolvedAt: row.resolved_at,
    closedAt: row.closed_at,
    subjectLength: row.subject.length,
    descriptionLength: row.description.length,
    hasAttachment: row.attachment_url !== null || hasUploadedAttachment,
  };
}

function messageAuditImage(row: MessageRow, hasUploadedAttachment: boolean) {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    senderRole: row.sender_role,
    messageLength: row.message.length,
    hasAttachment: row.attachment_url !== null || hasUploadedAttachment,
  };
}

// Shipped behaviour, NOT an owner decision: it allows OPEN->CLOSED, IN_PROGRESS->OPEN and RESOLVED->IN_PROGRESS,
// which differs from the original brief (OPEN->IN_PROGRESS->RESOLVED->CLOSED); awaiting an owner decision
// (see BR-60). A transition to the ticket's current status is never legal: CLOSED has no outgoing edge and the
// other states do not list themselves.
const LEGAL_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  OPEN: ['IN_PROGRESS', 'CLOSED'],
  IN_PROGRESS: ['RESOLVED', 'CLOSED', 'OPEN'],
  RESOLVED: ['CLOSED', 'IN_PROGRESS'],
  CLOSED: [],
};

function ticketNotFound(): AppError {
  return new AppError('NOT_FOUND', { detail: 'Support ticket not found' });
}

function ticketClosed(): AppError {
  return new AppError('INVALID_STATE_TRANSITION', {
    detail: 'Cannot send messages to a closed support ticket',
  });
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23505';
}

export class SupportTicketsService {
  constructor(private readonly deps: SupportTicketsServiceDeps) {}

  private async resolveUploadAttachments(
    db: Executor,
    userId: string,
    inputs: SupportTicketAttachmentInput[],
  ) {
    if (inputs.length === 0) return [];
    const uniqueIds = [...new Set(inputs.map((i) => i.uploadId))];
    if (uniqueIds.length !== inputs.length) {
      throw new AppError('VALIDATION_FAILED', {
        detail: 'Duplicate attachment uploadId values are not allowed.',
        errors: { 'body.attachments': ['Duplicate attachment uploadIds are not allowed.'] },
      });
    }
    const uploads = await this.deps.repo.findUploadsByIds(db, uniqueIds);
    const byId = new Map(uploads.map((u) => [u.id, u]));

    return inputs.map((item) => {
      const upload = byId.get(item.uploadId);
      if (!upload || upload.uploaded_by !== userId) {
        throw new AppError('VALIDATION_FAILED', {
          detail: 'Attachment must reference an upload you own.',
          errors: { 'body.attachments': ['Must reference an upload you signed yourself.'] },
        });
      }
      if (uploadPurposeOfStorageKey(upload.storage_key) !== UploadPurpose.ISSUE_PHOTO) {
        throw new AppError('VALIDATION_FAILED', {
          detail: 'Attachment upload must be signed with purpose ISSUE_PHOTO.',
          errors: { 'body.attachments': ['Must be an ISSUE_PHOTO upload.'] },
        });
      }
      if (!ALLOWED_ATTACHMENT_MIMES.has(upload.mime_type)) {
        throw new AppError('VALIDATION_FAILED', {
          detail: `Attachment file type "${upload.mime_type}" is not supported. Allowed: JPG, PNG, WebP, PDF.`,
          errors: { 'body.attachments': ['Only JPG, PNG, WebP, or PDF attachments are supported.'] },
        });
      }
      const sizeBytes = Number(upload.size_bytes);
      if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > SUPPORT_ATTACHMENT_MAX_BYTES) {
        throw new AppError('VALIDATION_FAILED', {
          detail: 'Attachment file size must not exceed 10 MB.',
          errors: { 'body.attachments': ['File size must not exceed 10 MB.'] },
        });
      }
      return {
        uploadId: upload.id,
        storageKey: upload.storage_key,
        fileName: item.fileName ?? path.basename(upload.storage_key),
        mimeType: upload.mime_type,
        sizeBytes,
      };
    });
  }

  private async persistAttachments(
    tx: Executor,
    ticketId: string,
    messageId: string | null,
    userId: string,
    resolved: Awaited<ReturnType<SupportTicketsService['resolveUploadAttachments']>>,
  ): Promise<SupportTicketAttachmentResponse[]> {
    if (resolved.length === 0) return [];
    try {
      const inserted = await this.deps.repo.createAttachments(tx, {
        ticketId,
        messageId,
        uploadedBy: userId,
        items: resolved,
      });
      return await Promise.all(inserted.map(mapAttachment));
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new AppError('CONFLICT', {
          detail: 'One or more uploaded files are already attached to another support record.',
        });
      }
      throw err;
    }
  }

  /** A ticket-level upload (not one on a reply) counts as the ticket's attachment in its audit image. */
  private async ticketHasUploadedAttachment(tx: Executor, ticketId: string): Promise<boolean> {
    const rows = await this.deps.repo.findAttachmentsByTicketIds(tx, [ticketId]);
    return rows.some((a) => a.message_id === null);
  }

  // ── Categories ─────────────────────────────────────────────────────────────
  async listCategories() {
    const rows = await this.deps.repo.findActiveCategories(this.deps.db);
    return { items: rows.map(mapCategory) };
  }

  // ── Farmer Methods ─────────────────────────────────────────────────────────
  async listMyTickets(scope: ResolvedScope, query: ListMyTicketsQuery) {
    const farmerId = scope.farmerId;
    if (!farmerId) {
      throw new AppError('FORBIDDEN', { detail: 'Only farmers can view their own support tickets' });
    }

    const { rows, total, counts } = await this.deps.repo.findTicketsByFarmer(this.deps.db, farmerId, query);
    const { byTicket } = await groupTicketAttachments(
      await this.deps.repo.findAttachmentsByTicketIds(this.deps.db, rows.map((r) => r.id)),
    );
    return {
      items: rows.map((r) => mapFarmerTicket(r, byTicket.get(r.id) ?? [])),
      total,
      page: query.page,
      limit: query.limit,
      counts,
    };
  }

  async createTicket(scope: ResolvedScope, body: CreateSupportTicketBody) {
    const farmerId = scope.farmerId;
    if (!farmerId) {
      throw new AppError('FORBIDDEN', { detail: 'Only farmers can create support tickets' });
    }

    const category = await this.deps.repo.findCategoryByCode(this.deps.db, body.categoryCode);
    if (!category || !category.is_active) {
      throw new AppError('VALIDATION_FAILED', {
        detail: `Category "${body.categoryCode}" is invalid or inactive`,
      });
    }

    return this.deps.runTx(async (tx) => {
      const resolved = await this.resolveUploadAttachments(tx, scope.userId, body.attachments ?? []);
      const createPayload: CreateSupportTicketBody = {
        ...body,
        attachmentUrl: body.attachmentUrl ?? null,
      };
      const created = await this.deps.repo.createTicket(tx, farmerId, createPayload);
      const attachments = await this.persistAttachments(tx, created.id, null, scope.userId, resolved);

      await this.deps.repo.addStatusHistory(tx, {
        ticketId: created.id,
        fromStatus: null,
        toStatus: 'OPEN',
        changedByUserId: scope.userId,
        reason: 'Ticket created',
      });

      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'support_ticket.create',
        entityType: 'support_ticket',
        entityId: created.id,
        after: ticketAuditImage(created, attachments.length > 0),
      });

      return {
        ticket: mapFarmerTicket(created, attachments),
        messages: [],
      };
    });
  }

  async getMyTicket(scope: ResolvedScope, id: string) {
    const farmerId = scope.farmerId;
    if (!farmerId) {
      throw new AppError('FORBIDDEN', { detail: 'Only farmers can view their own support tickets' });
    }

    const ticket = await this.deps.repo.findTicketByIdAndFarmer(this.deps.db, id, farmerId);
    if (!ticket) {
      throw ticketNotFound();
    }

    const [messages, attachmentRows] = await Promise.all([
      this.deps.repo.findMessagesByTicket(this.deps.db, id),
      this.deps.repo.findAttachmentsByTicketIds(this.deps.db, [id]),
    ]);
    const { byTicket, byMessage } = await groupTicketAttachments(attachmentRows);
    return {
      ticket: mapFarmerTicket(ticket, byTicket.get(id) ?? []),
      messages: messages.map((m) => mapFarmerMessage(m, byMessage.get(m.id) ?? [])),
    };
  }

  async addMyTicketMessage(scope: ResolvedScope, ticketId: string, body: SendTicketMessageBody) {
    const farmerId = scope.farmerId;
    if (!farmerId) {
      throw new AppError('FORBIDDEN', { detail: 'Only farmers can reply to their own support tickets' });
    }

    return this.deps.runTx(async (tx) => {
      // The row lock serialises this against a concurrent close: whichever transaction takes the lock
      // first wins, and the other re-reads the committed status.
      const ticket = await this.deps.repo.lockTicketForFarmer(tx, ticketId, farmerId);
      if (!ticket) {
        throw ticketNotFound();
      }

      if (ticket.status === 'CLOSED') {
        throw ticketClosed();
      }

      const resolved = await this.resolveUploadAttachments(tx, scope.userId, body.attachments ?? []);
      const msg = await this.deps.repo.addMessage(tx, {
        ticketId,
        senderUserId: scope.userId,
        senderRole: scope.roleCode,
        message: body.message,
        attachmentUrl: body.attachmentUrl ?? null,
      });
      const attachments = await this.persistAttachments(tx, ticketId, msg.id, scope.userId, resolved);
      await this.deps.repo.touchTicket(tx, ticketId);

      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'support_ticket.message_add',
        entityType: 'support_ticket_message',
        entityId: msg.id,
        after: messageAuditImage(msg, attachments.length > 0),
      });

      return mapFarmerMessage(msg, attachments);
    });
  }

  async closeMyTicket(scope: ResolvedScope, id: string) {
    const farmerId = scope.farmerId;
    if (!farmerId) {
      throw new AppError('FORBIDDEN', { detail: 'Only farmers can close their own support tickets' });
    }

    return this.deps.runTx(async (tx) => {
      const ticket = await this.deps.repo.lockTicketForFarmer(tx, id, farmerId);
      if (!ticket) {
        throw ticketNotFound();
      }

      if (ticket.status === 'CLOSED') {
        throw new AppError('INVALID_STATE_TRANSITION', {
          detail: 'Support ticket is already closed',
        });
      }

      const updated = await this.deps.repo.updateTicketStatus(
        tx,
        id,
        'CLOSED',
        ticket.resolved_at,
        new Date().toISOString(),
      );
      if (!updated) {
        throw ticketNotFound();
      }

      await this.deps.repo.addStatusHistory(tx, {
        ticketId: id,
        fromStatus: ticket.status,
        toStatus: 'CLOSED',
        changedByUserId: scope.userId,
        reason: 'Closed by farmer',
      });

      const hasUploaded = await this.ticketHasUploadedAttachment(tx, id);
      const before = ticketAuditImage(ticket, hasUploaded);
      const after = ticketAuditImage(updated, hasUploaded);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'support_ticket.close',
        entityType: 'support_ticket',
        entityId: id,
        before,
        after,
        changedFields: changedFields(before, after),
      });

      const [messages, attachmentRows] = await Promise.all([
        this.deps.repo.findMessagesByTicket(tx, id),
        this.deps.repo.findAttachmentsByTicketIds(tx, [id]),
      ]);
      const { byTicket, byMessage } = await groupTicketAttachments(attachmentRows);
      return {
        ticket: mapFarmerTicket(updated, byTicket.get(id) ?? []),
        messages: messages.map((m) => mapFarmerMessage(m, byMessage.get(m.id) ?? [])),
      };
    });
  }

  // ── Admin Methods ──────────────────────────────────────────────────────────
  async listAllTickets(_scope: ResolvedScope, query: ListAdminTicketsQuery) {
    const { rows, total } = await this.deps.repo.findAllTickets(this.deps.db, query);
    const { byTicket } = await groupTicketAttachments(
      await this.deps.repo.findAttachmentsByTicketIds(this.deps.db, rows.map((r) => r.id)),
    );
    return {
      items: rows.map((r) => mapTicket(r, byTicket.get(r.id) ?? [])),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async getAdminTicket(_scope: ResolvedScope, id: string) {
    const ticket = await this.deps.repo.findTicketById(this.deps.db, id);
    if (!ticket) {
      throw ticketNotFound();
    }

    const [messages, statusHistory, attachmentRows] = await Promise.all([
      this.deps.repo.findMessagesByTicket(this.deps.db, id),
      this.deps.repo.findStatusHistoryByTicket(this.deps.db, id),
      this.deps.repo.findAttachmentsByTicketIds(this.deps.db, [id]),
    ]);
    const { byTicket, byMessage } = await groupTicketAttachments(attachmentRows);

    return {
      ticket: mapTicket(ticket, byTicket.get(id) ?? []),
      messages: messages.map((m) => mapMessage(m, byMessage.get(m.id) ?? [])),
      statusHistory: statusHistory.map(mapStatusHistory),
    };
  }

  async addAdminMessage(scope: ResolvedScope, ticketId: string, body: SendTicketMessageBody) {
    return this.deps.runTx(async (tx) => {
      const ticket = await this.deps.repo.lockTicketById(tx, ticketId);
      if (!ticket) {
        throw ticketNotFound();
      }

      if (ticket.status === 'CLOSED') {
        throw ticketClosed();
      }

      const resolved = await this.resolveUploadAttachments(tx, scope.userId, body.attachments ?? []);
      const msg = await this.deps.repo.addMessage(tx, {
        ticketId,
        senderUserId: scope.userId,
        senderRole: scope.roleCode,
        message: body.message,
        attachmentUrl: body.attachmentUrl ?? null,
      });
      const attachments = await this.persistAttachments(tx, ticketId, msg.id, scope.userId, resolved);
      await this.deps.repo.touchTicket(tx, ticketId);

      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'support_ticket.message_add',
        entityType: 'support_ticket_message',
        entityId: msg.id,
        after: messageAuditImage(msg, attachments.length > 0),
      });

      return mapMessage(msg, attachments);
    });
  }

  async transitionStatus(scope: ResolvedScope, id: string, body: TransitionTicketStatusBody) {
    return this.deps.runTx(async (tx) => {
      const ticket = await this.deps.repo.lockTicketById(tx, id);
      if (!ticket) {
        throw ticketNotFound();
      }

      if (!LEGAL_TRANSITIONS[ticket.status].includes(body.status)) {
        throw new AppError('INVALID_STATE_TRANSITION', {
          detail: `Cannot transition support ticket from "${ticket.status}" to "${body.status}"`,
        });
      }

      // resolved_at describes the ticket's CURRENT resolution: stamped on entering RESOLVED, kept when
      // a resolved ticket is closed, cleared when it is re-opened for work.
      const now = new Date().toISOString();
      let resolvedAt: string | null = null;
      if (body.status === 'RESOLVED') resolvedAt = now;
      else if (body.status === 'CLOSED') resolvedAt = ticket.resolved_at;
      const closedAt = body.status === 'CLOSED' ? now : ticket.closed_at;

      const updated = await this.deps.repo.updateTicketStatus(tx, id, body.status, resolvedAt, closedAt);
      if (!updated) {
        throw ticketNotFound();
      }

      await this.deps.repo.addStatusHistory(tx, {
        ticketId: id,
        fromStatus: ticket.status,
        toStatus: body.status,
        changedByUserId: scope.userId,
        reason: body.reason ?? null,
      });

      const hasUploaded = await this.ticketHasUploadedAttachment(tx, id);
      const before = ticketAuditImage(ticket, hasUploaded);
      const after = ticketAuditImage(updated, hasUploaded);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'support_ticket.status_change',
        entityType: 'support_ticket',
        entityId: id,
        before,
        after,
        changedFields: changedFields(before, after),
      });

      const [messages, statusHistory, attachmentRows] = await Promise.all([
        this.deps.repo.findMessagesByTicket(tx, id),
        this.deps.repo.findStatusHistoryByTicket(tx, id),
        this.deps.repo.findAttachmentsByTicketIds(tx, [id]),
      ]);
      const { byTicket, byMessage } = await groupTicketAttachments(attachmentRows);

      return {
        ticket: mapTicket(updated, byTicket.get(id) ?? []),
        messages: messages.map((m) => mapMessage(m, byMessage.get(m.id) ?? [])),
        statusHistory: statusHistory.map(mapStatusHistory),
      };
    });
  }

  async assignTicket(scope: ResolvedScope, id: string, body: AssignTicketBody) {
    const assigneeId = body.assignedToUserId ?? null;

    return this.deps.runTx(async (tx) => {
      // Lock first so the CLOSED check and the write see the same row (a concurrent close cannot slip in).
      const ticket = await this.deps.repo.lockTicketById(tx, id);
      if (!ticket) {
        throw ticketNotFound();
      }

      if (ticket.status === 'CLOSED') {
        throw new AppError('INVALID_STATE_TRANSITION', {
          detail: 'Cannot change the assignee of a closed support ticket',
        });
      }

      // null un-assigns. A non-null assignee must be a live admin who can actually work the queue;
      // checked here so a bad id is a clear 422 rather than a foreign-key 500.
      if (
        assigneeId !== null &&
        !(await this.deps.repo.userHoldsPermission(tx, assigneeId, ADMIN_TICKET_PERMISSION))
      ) {
        throw new AppError('VALIDATION_FAILED', {
          detail: 'assignedToUserId must be an active admin user who can manage support tickets',
        });
      }

      const updated = await this.deps.repo.updateTicketAssignment(tx, id, assigneeId);
      if (!updated) {
        throw ticketNotFound();
      }

      const hasUploaded = await this.ticketHasUploadedAttachment(tx, id);
      const before = ticketAuditImage(ticket, hasUploaded);
      const after = ticketAuditImage(updated, hasUploaded);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'support_ticket.assign',
        entityType: 'support_ticket',
        entityId: id,
        before,
        after,
        changedFields: changedFields(before, after),
      });

      const [messages, statusHistory, attachmentRows] = await Promise.all([
        this.deps.repo.findMessagesByTicket(tx, id),
        this.deps.repo.findStatusHistoryByTicket(tx, id),
        this.deps.repo.findAttachmentsByTicketIds(tx, [id]),
      ]);
      const { byTicket, byMessage } = await groupTicketAttachments(attachmentRows);

      return {
        ticket: mapTicket(updated, byTicket.get(id) ?? []),
        messages: messages.map((m) => mapMessage(m, byMessage.get(m.id) ?? [])),
        statusHistory: statusHistory.map(mapStatusHistory),
      };
    });
  }
}

export function createSupportTicketsService(deps: SupportTicketsServiceDeps): SupportTicketsService {
  return new SupportTicketsService(deps);
}

export const supportTicketsService = new SupportTicketsService({
  repo: supportTicketsRepo,
  db: pool,
  runTx: withTransaction,
});
