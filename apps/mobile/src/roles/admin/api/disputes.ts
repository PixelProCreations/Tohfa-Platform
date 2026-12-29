/**
 * Farmer disputes, admin side, against docs/openapi.yaml and
 * apps/api/src/modules/disputes/disputes.routes.ts:
 *   GET  /admin/disputes                dispute.farmer.mediate (BR-331: own zone, own disputes left out)
 *   GET  /admin/disputes/{id}           dispute.farmer.mediate (404 out of zone or own)
 *   POST /admin/disputes/{id}/mediate   dispute.farmer.mediate; an amount or an escalated dispute
 *                                       also needs dispute.farmer.settle (BR-331d/e)
 *   POST /admin/disputes/{id}/notes     dispute.farmer.mediate
 *
 * Idempotency: mediate can credit the farmer's wallet, so it always carries
 * an Idempotency-Key (BR-331h). The notes route declares none in the spec and
 * the server does not read one, so none is sent there.
 *
 * Money arrives as a 2-dp decimal string and stays a `Money` string (root
 * CLAUDE.md 2.2); a value that is not well-formed money becomes null so the
 * screen shows the dash instead of a guess. Text the server left blank is
 * null too. Nothing here invents a value.
 *
 * No UI imports, so any admin area can reuse it.
 */
import { isMoney, parseMoney, type Money } from '@tohfa/shared-types';
import type { Page } from '../../../shell/api/pagination';
import { bodyFingerprint } from './hookHelpers';
import { adminGet, adminPost } from './http';

/** disputes.schema.ts / openapi `Dispute.status`. */
export const DISPUTE_STATUSES = ['OPEN', 'UNDER_MEDIATION', 'RESOLVED', 'ESCALATED', 'DISMISSED'] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export function isDisputeStatus(value: unknown): value is DisputeStatus {
  return (DISPUTE_STATUSES as readonly unknown[]).includes(value);
}

/** POST /admin/disputes/{id}/mediate `action`. */
export const MEDIATION_ACTIONS = ['start_mediation', 'resolve', 'escalate', 'dismiss'] as const;
export type MediationAction = (typeof MEDIATION_ACTIONS)[number];

/** openapi `DisputeNote`. */
export interface DisputeNoteDto {
  id: string;
  disputeId: string;
  authorId: string;
  authorName?: string | null | undefined;
  authorRole: string;
  isInternal: boolean;
  note: string;
  createdAt: string;
}

/** openapi `Dispute`. Optional members are optional in the spec. */
export interface DisputeDto {
  id: string;
  disputeNumber: string;
  farmerId: string;
  farmerName?: string | null | undefined;
  purchaseOrderId?: string | null | undefined;
  orderId?: string | null | undefined;
  subject: string;
  description: string;
  status: string;
  claimAmount?: string | null | undefined;
  resolutionAmount?: string | null | undefined;
  resolutionSummary?: string | null | undefined;
  payoutAdjustmentTxnId?: string | null | undefined;
  evidenceUrls: string[];
  mediatedBy?: string | null | undefined;
  mediatedAt?: string | null | undefined;
  createdAt: string;
  updatedAt?: string | null | undefined;
}

/** openapi `DisputeDetail`. */
export interface DisputeDetailDto extends DisputeDto {
  notes: DisputeNoteDto[];
}

/** GET /admin/disputes 200 (openapi `DisputeList`). */
export type DisputePage = Page<DisputeDto>;

/** One dispute as a screen shows it. null = the API did not send it (render the dash). */
export interface DisputeRow {
  id: string;
  number: string | null;
  farmerName: string | null;
  subject: string | null;
  description: string | null;
  /** As the server sent it; an unknown status allows no step (disputesLogic.allowedActions). */
  status: string;
  /** What the farmer claimed; null when they claimed nothing. */
  claim: Money | null;
  /** What was credited when it was resolved. */
  settled: Money | null;
  /** The latest decision's summary. */
  summary: string | null;
  /** File names of the attached evidence (the last path segment of each URL). */
  evidence: string[];
  purchaseOrderId: string | null;
  orderId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  /** When the latest step was taken. */
  mediatedAt: string | null;
  /** A wallet credit was made for it (payoutAdjustmentTxnId set). */
  paid: boolean;
}

export interface DisputeNoteView {
  id: string;
  note: string;
  authorName: string | null;
  authorRole: string;
  internal: boolean;
  createdAt: string | null;
}

export interface DisputeDetailView extends DisputeRow {
  notes: DisputeNoteView[];
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function money(value: unknown): Money | null {
  return typeof value === 'string' && isMoney(value) ? parseMoney(value) : null;
}

function fileName(url: string): string | null {
  const trimmed = url.trim();
  if (trimmed === '') return null;
  const withoutQuery = trimmed.split(/[?#]/)[0] ?? '';
  const last = withoutQuery.split('/').filter((part) => part !== '').pop();
  return last === undefined ? null : last;
}

export function toDisputeRow(dto: DisputeDto): DisputeRow {
  const evidence = Array.isArray(dto.evidenceUrls)
    ? dto.evidenceUrls.map((u) => (typeof u === 'string' ? fileName(u) : null)).filter((n): n is string => n !== null)
    : [];
  return {
    id: dto.id,
    number: text(dto.disputeNumber),
    farmerName: text(dto.farmerName),
    subject: text(dto.subject),
    description: text(dto.description),
    status: typeof dto.status === 'string' ? dto.status : '',
    claim: money(dto.claimAmount),
    settled: money(dto.resolutionAmount),
    summary: text(dto.resolutionSummary),
    evidence,
    purchaseOrderId: text(dto.purchaseOrderId),
    orderId: text(dto.orderId),
    createdAt: text(dto.createdAt),
    updatedAt: text(dto.updatedAt),
    mediatedAt: text(dto.mediatedAt),
    paid: text(dto.payoutAdjustmentTxnId) !== null,
  };
}

function toNoteView(dto: DisputeNoteDto): DisputeNoteView {
  return {
    id: dto.id,
    note: typeof dto.note === 'string' ? dto.note : '',
    authorName: text(dto.authorName),
    authorRole: typeof dto.authorRole === 'string' ? dto.authorRole : '',
    internal: dto.isInternal === true,
    createdAt: text(dto.createdAt),
  };
}

export function toDisputeDetail(dto: DisputeDetailDto): DisputeDetailView {
  return { ...toDisputeRow(dto), notes: Array.isArray(dto.notes) ? dto.notes.map(toNoteView) : [] };
}

export interface ListAdminDisputesParams {
  status?: DisputeStatus | undefined;
  /** YYYY-MM-DD, created on or after (IST). */
  from?: string | undefined;
  /** YYYY-MM-DD, created on or before (IST). */
  to?: string | undefined;
  cursor?: string | undefined;
  /** 1-100, server default 20. */
  limit?: number | undefined;
}

/** POST /admin/disputes/{id}/mediate body. */
export interface MediateDisputeBody {
  action: MediationAction;
  /** 3-2000 characters; required for every action except start_mediation. */
  resolutionSummary?: string | undefined;
  /** Only with resolve, never above the claim; needs dispute.farmer.settle. */
  resolutionAmount?: Money | undefined;
}

/** POST /admin/disputes/{id}/notes body. */
export interface DisputeNoteBody {
  note: string;
  isInternal: boolean;
}

/** API validation limits (openapi minLength / maxLength), not business thresholds. */
export const DISPUTE_SUMMARY_MIN = 3;
export const DISPUTE_SUMMARY_MAX = 2000;
export const DISPUTE_NOTE_MAX = 2000;

/** What one Idempotency-Key stands for: the dispute AND the body. */
export function disputeWriteFingerprint(disputeId: string, body: unknown): string {
  return bodyFingerprint({ disputeId, body });
}

/** Disputes the caller may mediate, newest first, cursor paged. */
export function listAdminDisputes(params: ListAdminDisputesParams = {}, signal?: AbortSignal): Promise<DisputePage> {
  return adminGet<DisputePage>(
    '/admin/disputes',
    { status: params.status, from: params.from, to: params.to, cursor: params.cursor, limit: params.limit },
    signal,
  );
}

/** One dispute with every note, internal ones too. 404 outside the caller's zone, or their own. */
export function getAdminDispute(disputeId: string, signal?: AbortSignal): Promise<DisputeDetailDto> {
  return adminGet<DisputeDetailDto>(`/admin/disputes/${encodeURIComponent(disputeId)}`, undefined, signal);
}

/**
 * One BR-331 step. 403 SELF_APPROVAL_FORBIDDEN (own dispute), 403 FORBIDDEN
 * (amount or escalated without settle), 404, 409 INVALID_STATE_TRANSITION /
 * IDEMPOTENCY_KEY_REUSED, 422 (summary, amount over the claim or no claim).
 */
export function mediateDispute(disputeId: string, body: MediateDisputeBody, idempotencyKey: string): Promise<DisputeDetailDto> {
  return adminPost<DisputeDetailDto>(`/admin/disputes/${encodeURIComponent(disputeId)}/mediate`, body, { idempotencyKey });
}

/** Appends a note (201). 403 own dispute, 404 out of zone. */
export function addDisputeNote(disputeId: string, body: DisputeNoteBody): Promise<DisputeNoteDto> {
  return adminPost<DisputeNoteDto>(`/admin/disputes/${encodeURIComponent(disputeId)}/notes`, body);
}
