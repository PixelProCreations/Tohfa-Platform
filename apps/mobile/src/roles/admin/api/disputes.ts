/**
 * Farmer dispute mediation against docs/openapi.yaml and
 * apps/api/src/modules/disputes/ (all four gated on dispute.farmer.mediate):
 *   GET  /admin/disputes              DisputeList   (status, cursor, limit)
 *   GET  /admin/disputes/{id}         DisputeDetail (incl. internal notes)
 *   POST /admin/disputes/{id}/mediate DisputeDetail (REQUIRES Idempotency-Key;
 *                                     a resolve with an amount credits the
 *                                     farmer wallet in the same transaction)
 *   POST /admin/disputes/{id}/notes   DisputeNote   (201)
 *
 * Field names mirror the API's repo mapping (disputes.repo.ts) and the
 * openapi Dispute / DisputeDetail / DisputeNote schemas. Money arrives and
 * leaves as a decimal string (root CLAUDE.md 2.2).
 *
 * Query keys live here rather than in ./queryKeys.ts so this module never
 * edits a shared file; they follow the same `['admin', module, ...]` shape, so
 * `disputeKeys.module` is a prefix of every disputes key and one invalidation
 * refreshes both the list and the detail.
 *
 * No UI imports.
 */
import type { Money } from '@tohfa/shared-types';
import type { Page } from '../../../shell/api/pagination';
import { bodyFingerprint } from './hookHelpers';
import { adminGet, adminPost } from './http';
import { adminKeys } from './queryKeys';

/** openapi Dispute.status / disputes.schema.ts disputeStatuses. */
export const DISPUTE_STATUSES = ['OPEN', 'UNDER_MEDIATION', 'RESOLVED', 'ESCALATED', 'DISMISSED'] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

/** POST /mediate `action` enum (disputes.schema.ts mediationActions). */
export const MEDIATION_ACTIONS = ['start_mediation', 'resolve', 'escalate', 'dismiss'] as const;
export type MediationAction = (typeof MEDIATION_ACTIONS)[number];

/**
 * API validation limits (disputes.schema.ts mediateDisputeBody /
 * createDisputeNoteBody), not business thresholds: the client checks them only
 * so the admin hears about a too-short summary before a 422.
 */
export const MEDIATION_SUMMARY_MIN = 3;
export const MEDIATION_SUMMARY_MAX = 2000;
export const DISPUTE_NOTE_MAX = 2000;

/** Rows per page requested from GET /admin/disputes (server default 20, max 100). A transport page size. */
export const DISPUTE_PAGE_SIZE = 20;

/** openapi `Dispute`. */
export interface DisputeDto {
  id: string;
  disputeNumber: string;
  farmerId: string;
  farmerName?: string | null | undefined;
  purchaseOrderId?: string | null | undefined;
  orderId?: string | null | undefined;
  subject: string;
  description: string;
  status: DisputeStatus;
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

/** openapi `DisputeDetail`. */
export interface DisputeDetailDto extends DisputeDto {
  notes: DisputeNoteDto[];
}

/** openapi `DisputeList`. */
export type DisputeListPage = Page<DisputeDto>;

export interface ListDisputesParams {
  status?: DisputeStatus | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

/** POST /admin/disputes/{id}/mediate body. `resolutionAmount` is sent only on resolve. */
export interface MediateDisputeBody {
  action: MediationAction;
  resolutionSummary: string;
  resolutionAmount?: Money | undefined;
}

/** POST /admin/disputes/{id}/notes body. */
export interface AddDisputeNoteBody {
  note: string;
  isInternal: boolean;
}

export const DISPUTES_MODULE = 'disputes';

/**
 * Disputes are platform-wide (not warehouse-scoped), so the warehouse slot of
 * the admin key is always 'all'.
 */
export const disputeKeys = {
  module: adminKeys.module(DISPUTES_MODULE),
  list: (status: DisputeStatus | undefined) =>
    adminKeys.scoped(DISPUTES_MODULE, undefined, { resource: 'list', status: status ?? null }),
  detail: (id: string) => adminKeys.scoped(DISPUTES_MODULE, undefined, { resource: 'detail', id }),
};

/**
 * What one Idempotency-Key stands for: the dispute AND the body. The server
 * looks a replayed key up globally (findByMediationIdempotencyKey), so the
 * same body sent for two disputes must never share a key.
 */
export function disputeWriteFingerprint(disputeId: string, body: unknown): string {
  return bodyFingerprint({ disputeId, body });
}

function disputePath(id: string, verb?: string): string {
  const base = `/admin/disputes/${encodeURIComponent(id)}`;
  return verb === undefined ? base : `${base}/${verb}`;
}

export function listAdminDisputes(params: ListDisputesParams = {}, signal?: AbortSignal): Promise<DisputeListPage> {
  return adminGet<DisputeListPage>(
    '/admin/disputes',
    { status: params.status, cursor: params.cursor, limit: params.limit ?? DISPUTE_PAGE_SIZE },
    signal,
  );
}

export function getAdminDispute(id: string, signal?: AbortSignal): Promise<DisputeDetailDto> {
  return adminGet<DisputeDetailDto>(disputePath(id), undefined, signal);
}

/** 422 VALIDATION_FAILED without a key; a replayed key answers the original result. */
export function mediateDispute(id: string, body: MediateDisputeBody, idempotencyKey: string): Promise<DisputeDetailDto> {
  return adminPost<DisputeDetailDto>(disputePath(id, 'mediate'), body, { idempotencyKey });
}

export function addDisputeNote(id: string, body: AddDisputeNoteBody): Promise<DisputeNoteDto> {
  return adminPost<DisputeNoteDto>(disputePath(id, 'notes'), body);
}
