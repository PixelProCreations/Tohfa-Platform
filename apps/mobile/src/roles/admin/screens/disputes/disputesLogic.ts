/**
 * Pure decisions behind the admin disputes screens (no react-native import, so
 * plain-Node vitest covers them: tests/disputes_logic.test.ts).
 *
 * BR-331 as the app applies it. The server checks all of it again (root
 * CLAUDE.md 2.1); this only decides what is worth drawing, so an admin is not
 * offered a step the server will refuse.
 *   - Access is by rbac.json code only, never a role name; a missing `can`
 *     denies everything.
 *   - Steps: OPEN -> start mediation, escalate, dismiss; UNDER_MEDIATION ->
 *     resolve, escalate, dismiss; ESCALATED -> resolve, dismiss and only with
 *     dispute.farmer.settle; RESOLVED and DISMISSED are final.
 *   - Money: a settlement amount only with resolve, only for a settle holder,
 *     only when there is a positive claim, never above it. A typed amount goes
 *     through parseRupeesToPaise -> fromPaise, never a float (root CLAUDE.md 2.2).
 */
import { fromPaise, toPaise, type Money } from '@tohfa/shared-types';
import { ApiError, NetworkError } from '../../../../shell/api/client';
import {
  DISPUTE_NOTE_MAX,
  DISPUTE_SUMMARY_MAX,
  DISPUTE_SUMMARY_MIN,
  isDisputeStatus,
  type DisputeDetailView,
  type DisputeNoteBody,
  type DisputeRow,
  type DisputeStatus,
  type ListAdminDisputesParams,
  type MediateDisputeBody,
  type MediationAction,
} from '../../api/disputes';
import { parseRupeesToPaise } from '../../money/paise';
import type { Can } from '../../permissions/can';

export const DISPUTE_CODES = {
  /** List, read, add a note and take the steps (BR-331). */
  mediate: 'dispute.farmer.mediate',
  /** Pay a settlement, and decide an escalated dispute (BR-331d/e). */
  settle: 'dispute.farmer.settle',
} as const;

export interface DisputeAccess {
  mediate: boolean;
  settle: boolean;
}

export function disputeAccess(can: Can | undefined): DisputeAccess {
  const has = (code: string) => typeof can === 'function' && can(code);
  return { mediate: has(DISPUTE_CODES.mediate), settle: has(DISPUTE_CODES.settle) };
}

/** BR-331 rule 3: the steps each status allows (the server's ALLOWED_ACTIONS). */
export const DISPUTE_STEPS: Readonly<Record<DisputeStatus, readonly MediationAction[]>> = {
  OPEN: ['start_mediation', 'escalate', 'dismiss'],
  UNDER_MEDIATION: ['resolve', 'escalate', 'dismiss'],
  ESCALATED: ['resolve', 'dismiss'],
  RESOLVED: [],
  DISMISSED: [],
};

/** The statuses still waiting for a decision: what Home counts as an open dispute. */
export const OPEN_STATUSES: readonly DisputeStatus[] = ['OPEN', 'UNDER_MEDIATION', 'ESCALATED'];

/** The steps to offer: none without mediate, none on an escalated dispute without settle, none on an unknown status. */
export function allowedActions(status: string, access: DisputeAccess): MediationAction[] {
  if (!access.mediate || !isDisputeStatus(status)) return [];
  if (status === 'ESCALATED' && !access.settle) return [];
  return [...DISPUTE_STEPS[status]];
}

/** True when the dispute is escalated and the caller cannot decide it (the detail says who can). */
export function escalatedNeedsSettle(status: string, access: DisputeAccess): boolean {
  return access.mediate && !access.settle && status === 'ESCALATED';
}

/** The server takes a note on a dispute in any status. */
export function canAddNote(access: DisputeAccess): boolean {
  return access.mediate;
}

/** BR-331e/f: the amount field exists only for a settle holder, on a dispute with a positive claim. */
export function showsAmountField(access: DisputeAccess, claim: Money | null): boolean {
  return access.settle && claim !== null && toPaise(claim) > 0;
}

export interface DecisionDraft {
  summary: string;
  amount: string;
}

export interface DecisionContext {
  claim: Money | null;
  access: DisputeAccess;
}

export type DecisionCheck =
  | { ok: true; body: MediateDisputeBody }
  | { ok: false; errors: { summary?: true; amount?: 'invalid' | 'overClaim' } };

/**
 * The mediate body for one step, or what is wrong with the draft. An amount is
 * read only where the field is shown (resolve + showsAmountField): anything
 * typed elsewhere is never sent. An empty amount resolves without a payment.
 */
export function validateDecision(action: MediationAction, draft: DecisionDraft, ctx: DecisionContext): DecisionCheck {
  if (action === 'start_mediation') return { ok: true, body: { action } };

  const errors: { summary?: true; amount?: 'invalid' | 'overClaim' } = {};
  const summary = draft.summary.trim();
  if (summary.length < DISPUTE_SUMMARY_MIN || summary.length > DISPUTE_SUMMARY_MAX) errors.summary = true;

  let amount: Money | undefined;
  const typed = draft.amount.trim();
  if (action === 'resolve' && showsAmountField(ctx.access, ctx.claim) && typed !== '' && ctx.claim !== null) {
    const paise = parseRupeesToPaise(typed);
    if (paise === null || paise <= 0) errors.amount = 'invalid';
    else if (paise > toPaise(ctx.claim)) errors.amount = 'overClaim';
    else amount = fromPaise(paise);
  }

  if (errors.summary || errors.amount) return { ok: false, errors };
  const body: MediateDisputeBody = { action, resolutionSummary: summary };
  if (amount !== undefined) body.resolutionAmount = amount;
  return { ok: true, body };
}

export interface NoteDraft {
  text: string;
  internal: boolean;
}

export type NoteCheck = { ok: true; body: DisputeNoteBody } | { ok: false };

export function validateNote(draft: NoteDraft): NoteCheck {
  const note = draft.text.trim();
  if (note.length < 1 || note.length > DISPUTE_NOTE_MAX) return { ok: false };
  return { ok: true, body: { note, isInternal: draft.internal } };
}

// ─── Filter: only what GET /admin/disputes can filter by ─────────────────────

/** Status and a created-date range. (farmerId is also a filter, but needs a farmer picker the design has not got.) */
export interface DisputeFilters {
  status: DisputeStatus | null;
  /** YYYY-MM-DD. */
  from: string | null;
  /** YYYY-MM-DD. */
  to: string | null;
}

export const EMPTY_FILTERS: DisputeFilters = { status: null, from: null, to: null };

export interface FilterDraft {
  status: DisputeStatus | null;
  from: string;
  to: string;
}

export type FilterCheck = { ok: true; filters: DisputeFilters } | { ok: false; errors: { from?: true; to?: true; range?: true } };

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real day of the calendar written YYYY-MM-DD (the API's `format: date`). */
export function isCalendarDay(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (m === null) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

export function validateFilterDraft(draft: FilterDraft): FilterCheck {
  const from = draft.from.trim();
  const to = draft.to.trim();
  const errors: { from?: true; to?: true; range?: true } = {};
  if (from !== '' && !isCalendarDay(from)) errors.from = true;
  if (to !== '' && !isCalendarDay(to)) errors.to = true;
  if (!errors.from && !errors.to && from !== '' && to !== '' && from > to) errors.range = true;
  if (errors.from || errors.to || errors.range) return { ok: false, errors };
  return { ok: true, filters: { status: draft.status, from: from === '' ? null : from, to: to === '' ? null : to } };
}

export function activeFilterCount(filters: DisputeFilters): number {
  return [filters.status, filters.from, filters.to].filter((v) => v !== null).length;
}

/** The list request's filter params; unset ones are left out. */
export function filterQuery(filters: DisputeFilters): Pick<ListAdminDisputesParams, 'status' | 'from' | 'to'> {
  const q: Pick<ListAdminDisputesParams, 'status' | 'from' | 'to'> = {};
  if (filters.status !== null) q.status = filters.status;
  if (filters.from !== null) q.from = filters.from;
  if (filters.to !== null) q.to = filters.to;
  return q;
}

// ─── Timeline: what the API holds, nothing more ─────────────────────────────

/**
 * The API has no status history (a later phase adds a table), so the timeline
 * is the created date, every note, and the latest decision only.
 */
export type TimelineEntry =
  | { kind: 'created'; at: string | null }
  | { kind: 'note'; at: string | null; id: string; note: string; authorName: string | null; authorRole: string; internal: boolean }
  | { kind: 'decision'; at: string | null; status: string; summary: string | null; amount: Money | null };

function instant(at: string | null): number {
  if (at === null) return Number.POSITIVE_INFINITY;
  const ms = Date.parse(at);
  return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
}

export function disputeTimeline(detail: DisputeDetailView): TimelineEntry[] {
  const entries: TimelineEntry[] = [{ kind: 'created', at: detail.createdAt }];
  for (const n of detail.notes) {
    entries.push({ kind: 'note', at: n.createdAt, id: n.id, note: n.note, authorName: n.authorName, authorRole: n.authorRole, internal: n.internal });
  }
  if (detail.status !== 'OPEN' || detail.mediatedAt !== null) {
    entries.push({ kind: 'decision', at: detail.mediatedAt, status: detail.status, summary: detail.summary, amount: detail.settled });
  }
  // Stable sort: equal or missing times keep the order above (an undated entry goes last).
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => instant(a.entry.at) - instant(b.entry.at) || a.index - b.index)
    .map(({ entry }) => entry);
}

// ─── Errors ─────────────────────────────────────────────────────────────────

export type DisputeErrorKind = 'ownDispute' | 'forbidden' | 'notFound' | 'invalidStep' | 'keyReused' | 'validation' | 'network' | 'other';

export function disputeErrorKind(err: unknown): DisputeErrorKind | null {
  if (err === null || err === undefined) return null;
  if (err instanceof ApiError) {
    switch (err.problem.code) {
      case 'SELF_APPROVAL_FORBIDDEN':
        return 'ownDispute';
      case 'FORBIDDEN':
        return 'forbidden';
      case 'NOT_FOUND':
        return 'notFound';
      case 'INVALID_STATE_TRANSITION':
        return 'invalidStep';
      case 'IDEMPOTENCY_KEY_REUSED':
        return 'keyReused';
      default:
        if (err.status === 422) return 'validation';
        if (err.status === 403) return 'forbidden';
        if (err.status === 404) return 'notFound';
        if (err.status === 409) return 'invalidStep';
        return 'other';
    }
  }
  if (err instanceof NetworkError) return 'network';
  return 'other';
}

/** 403, 404 and 409 mean the dispute (or the caller's view of it) changed: re-read it. */
export function disputeErrorNeedsRefresh(err: unknown): boolean {
  const kind = disputeErrorKind(err);
  return kind === 'ownDispute' || kind === 'forbidden' || kind === 'notFound' || kind === 'invalidStep' || kind === 'keyReused';
}

// ─── Home: open disputes ────────────────────────────────────────────────────

export interface ListState {
  items: readonly DisputeRow[];
  hasMore: boolean;
  isLoading: boolean;
  error: unknown;
}

export interface OpenDisputeSummary {
  /** Exact, or null (the dash) while loading, after a failure, or with pages not loaded. */
  count: number | null;
  /** The newest open dispute loaded (by created date). */
  newest: DisputeRow | undefined;
  state: 'loading' | 'error' | 'more' | 'empty' | 'ok';
}

/** One list per open status (OPEN_STATUSES). The API has no total, so a count is exact only when every list is whole. */
export function openDisputeSummary(lists: readonly ListState[]): OpenDisputeSummary {
  const items = lists.flatMap((l) => l.items);
  // An undated row ranks below every dated one; on a tie the first loaded wins.
  const createdMs = (row: DisputeRow) => {
    const ms = instant(row.createdAt);
    return ms === Number.POSITIVE_INFINITY ? Number.NEGATIVE_INFINITY : ms;
  };
  let newest: DisputeRow | undefined;
  for (const row of items) {
    if (newest === undefined || createdMs(row) > createdMs(newest)) newest = row;
  }
  const loading = lists.some((l) => l.isLoading);
  const failed = lists.some((l) => l.error !== null && l.error !== undefined);
  const more = lists.some((l) => l.hasMore);
  const count = loading || failed || more ? null : items.length;
  const state: OpenDisputeSummary['state'] = loading
    ? 'loading'
    : failed
      ? 'error'
      : newest !== undefined
        ? 'ok'
        : more
          ? 'more'
          : 'empty';
  return { count, newest, state };
}
