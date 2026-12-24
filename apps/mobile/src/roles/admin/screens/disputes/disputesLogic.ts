/**
 * Pure rules of the admin Disputes screens. No React import, so plain-Node
 * vitest covers them (../../tests/disputes_logic.test.ts).
 *
 * Allowed actions: the API service (disputes.service.ts mediate) maps each
 * action to a status but does NOT check the current one; any action is
 * accepted from any status. The client therefore offers the transitions the
 * product intends, and never more:
 *   OPEN            -> start_mediation, resolve, escalate, dismiss
 *   UNDER_MEDIATION -> resolve, escalate, dismiss
 *   RESOLVED / ESCALATED / DISMISSED (and anything unknown) -> nothing
 * This is a display decision only; the server stays the authority (and is the
 * place the guard is missing — reported as a spec gap).
 *
 * Validation mirrors disputes.schema.ts: the summary is trimmed and 3..2000
 * characters; the amount matches /^[0-9]{1,10}(\.[0-9]{1,2})?$/ and is turned
 * into a Money string through integer paise, never a float.
 */
import { isMoney, parseMoney, toPaise, type Money } from '@tohfa/shared-types';
import {
  DISPUTE_NOTE_MAX,
  DISPUTE_STATUSES,
  MEDIATION_SUMMARY_MAX,
  MEDIATION_SUMMARY_MIN,
  type DisputeDetailDto,
  type DisputeDto,
  type DisputeStatus,
  type MediateDisputeBody,
  type MediationAction,
} from '../../api/disputes';
import { t, type TranslationKey } from '../../i18n';
import { formatPaise } from '../../money/paise';
import type { Can } from '../../permissions/can';
import { formatAdminDay } from '../../utils/datetime';

/** docs/rbac.json: list, detail, mediate and notes all require it. */
export const DISPUTES_PERMISSION = 'dispute.farmer.mediate';

export function disputesAllowed(can: Can): boolean {
  return can(DISPUTES_PERMISSION);
}

export type DisputeFilter = 'ALL' | DisputeStatus;
export const DISPUTE_FILTERS: readonly DisputeFilter[] = ['ALL', ...DISPUTE_STATUSES];

export function filterToStatus(filter: DisputeFilter): DisputeStatus | undefined {
  return filter === 'ALL' ? undefined : filter;
}

const ACTIONS_BY_STATUS: Readonly<Record<string, readonly MediationAction[]>> = {
  OPEN: ['start_mediation', 'resolve', 'escalate', 'dismiss'],
  UNDER_MEDIATION: ['resolve', 'escalate', 'dismiss'],
};

export function allowedActions(status: string): MediationAction[] {
  return [...(ACTIONS_BY_STATUS[status] ?? [])];
}

function isKnownStatus(status: string): status is DisputeStatus {
  return (DISPUTE_STATUSES as readonly string[]).includes(status);
}

export function statusLabel(status: string): string {
  return isKnownStatus(status) ? t(`disputes.status.${status}` as TranslationKey) : status;
}

export type DisputeTone = 'success' | 'warning' | 'info' | 'danger' | undefined;

/** AdminStatusBadge tone; undefined is the neutral badge. */
export function statusTone(status: string): DisputeTone {
  switch (status) {
    case 'RESOLVED':
      return 'success';
    case 'OPEN':
    case 'UNDER_MEDIATION':
      return 'warning';
    case 'ESCALATED':
      return 'info';
    default:
      return undefined;
  }
}

export function actionLabelKey(action: MediationAction): TranslationKey {
  return `disputes.action.${action}` as TranslationKey;
}

export type FieldCheck<T> = { ok: true; value: T } | { ok: false; error: TranslationKey };

export function validateSummary(raw: string): FieldCheck<string> {
  const value = raw.trim();
  if (value === '') return { ok: false, error: 'disputes.validation.summaryRequired' };
  if (value.length < MEDIATION_SUMMARY_MIN) return { ok: false, error: 'disputes.validation.summaryTooShort' };
  if (value.length > MEDIATION_SUMMARY_MAX) return { ok: false, error: 'disputes.validation.summaryTooLong' };
  return { ok: true, value };
}

/** disputes.schema.ts moneyInput: unsigned, at most 10 integer digits and 2 decimals. */
const AMOUNT_RE = /^[0-9]{1,10}(\.[0-9]{1,2})?$/;

/** Blank is "no amount" (undefined); anything else must be a well-formed amount. */
export function validateAmount(raw: string): FieldCheck<Money | undefined> {
  const value = raw.trim();
  if (value === '') return { ok: true, value: undefined };
  if (!AMOUNT_RE.test(value)) return { ok: false, error: 'disputes.validation.amountInvalid' };
  return { ok: true, value: parseMoney(value) };
}

export function validateNote(raw: string): FieldCheck<string> {
  const value = raw.trim();
  if (value === '') return { ok: false, error: 'disputes.validation.noteRequired' };
  if (value.length > DISPUTE_NOTE_MAX) return { ok: false, error: 'disputes.validation.noteTooLong' };
  return { ok: true, value };
}

export type MediationDraftCheck =
  | { ok: true; body: MediateDisputeBody }
  | { ok: false; summaryError?: TranslationKey | undefined; amountError?: TranslationKey | undefined };

/** The request body for one sheet submit, or the field errors to show. Only resolve carries an amount. */
export function validateMediationDraft(action: MediationAction, summary: string, amount: string): MediationDraftCheck {
  const s = validateSummary(summary);
  const a = action === 'resolve' ? validateAmount(amount) : ({ ok: true, value: undefined } as const);
  if (!s.ok || !a.ok) {
    const out: { ok: false; summaryError?: TranslationKey; amountError?: TranslationKey } = { ok: false };
    if (!s.ok) out.summaryError = s.error;
    if (!a.ok) out.amountError = a.error;
    return out;
  }
  const body: MediateDisputeBody = { action, resolutionSummary: s.value };
  if (a.value !== undefined) body.resolutionAmount = a.value;
  return { ok: true, body };
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** "₹1,250.50" from an API Money string; null for a missing or malformed value (the screen's dash). */
export function moneyDisplay(value: unknown): string | null {
  if (typeof value !== 'string' || !isMoney(value)) return null;
  return formatPaise(toPaise(parseMoney(value)));
}

function dayDisplay(iso: unknown): string | null {
  return typeof iso === 'string' ? text(formatAdminDay(iso)) : null;
}

/** One list card. null = the API did not send it (render the dash). */
export interface DisputeRow {
  id: string;
  reference: string;
  subject: string;
  farmerName: string | null;
  status: string;
  statusLabel: string;
  tone: DisputeTone;
  raisedOn: string | null;
  claim: string | null;
}

export function toDisputeRow(dto: DisputeDto): DisputeRow {
  return {
    id: dto.id,
    reference: text(dto.disputeNumber) ?? dto.id,
    subject: text(dto.subject) ?? '',
    farmerName: text(dto.farmerName),
    status: dto.status,
    statusLabel: statusLabel(dto.status),
    tone: statusTone(dto.status),
    raisedOn: dayDisplay(dto.createdAt),
    claim: moneyDisplay(dto.claimAmount),
  };
}

export type DetailLineId =
  | 'farmer'
  | 'raised'
  | 'claimAmount'
  | 'purchaseOrder'
  | 'order'
  | 'evidence'
  | 'resolutionAmount'
  | 'resolutionSummary'
  | 'mediatedAt';

export interface DetailLine {
  id: DetailLineId;
  label: TranslationKey;
  /** null = the dash. */
  value: string | null;
}

export interface NoteView {
  id: string;
  /** The author's name, else their role code: never an invented name. */
  author: string;
  date: string | null;
  isInternal: boolean;
  text: string;
}

export interface DisputeDetailView {
  row: DisputeRow;
  description: string;
  lines: DetailLine[];
  notes: NoteView[];
  actions: MediationAction[];
}

export function toDisputeDetailView(dto: DisputeDetailDto): DisputeDetailView {
  const lines: DetailLine[] = [
    { id: 'farmer', label: 'disputes.detail.farmer', value: text(dto.farmerName) },
    { id: 'raised', label: 'disputes.detail.raised', value: dayDisplay(dto.createdAt) },
    { id: 'claimAmount', label: 'disputes.detail.claimAmount', value: moneyDisplay(dto.claimAmount) },
  ];
  const po = text(dto.purchaseOrderId);
  if (po !== null) lines.push({ id: 'purchaseOrder', label: 'disputes.detail.purchaseOrder', value: po });
  const order = text(dto.orderId);
  if (order !== null) lines.push({ id: 'order', label: 'disputes.detail.order', value: order });
  const evidence = Array.isArray(dto.evidenceUrls) ? dto.evidenceUrls.length : 0;
  if (evidence > 0) {
    lines.push({ id: 'evidence', label: 'disputes.detail.evidence', value: t('disputes.detail.evidenceCount', { count: evidence }) });
  }
  const resolutionAmount = moneyDisplay(dto.resolutionAmount);
  if (resolutionAmount !== null) {
    lines.push({ id: 'resolutionAmount', label: 'disputes.detail.resolutionAmount', value: resolutionAmount });
  }
  const summary = text(dto.resolutionSummary);
  if (summary !== null) lines.push({ id: 'resolutionSummary', label: 'disputes.detail.resolutionSummary', value: summary });
  const mediatedAt = dayDisplay(dto.mediatedAt);
  if (mediatedAt !== null) lines.push({ id: 'mediatedAt', label: 'disputes.detail.mediatedAt', value: mediatedAt });

  const notes = [...(Array.isArray(dto.notes) ? dto.notes : [])]
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
    .map<NoteView>((n) => ({
      id: n.id,
      author: text(n.authorName) ?? n.authorRole,
      date: dayDisplay(n.createdAt),
      isInternal: n.isInternal,
      text: n.note,
    }));

  return {
    row: toDisputeRow(dto),
    description: text(dto.description) ?? '',
    lines,
    notes,
    actions: allowedActions(dto.status),
  };
}
