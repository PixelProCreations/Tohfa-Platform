/**
 * Phase 4, admin disputes: the pure decisions behind the screens
 * (screens/disputes/disputesLogic.ts). Plain Node, no React.
 *
 * BR-331 as the app applies it before the server checks again: which steps a
 * status allows, who may decide an escalated dispute, and the settlement
 * amount (holders of dispute.farmer.settle only, never above the claim, never
 * when there is no claim, Money from integer paise, never a float).
 */
import { describe, expect, it } from 'vitest';
import type { Money } from '@tohfa/shared-types';
import { ApiError, NetworkError } from '../../../shell/api/client';
import { makeCan } from '../permissions/can';
import type { DisputeDetailView, DisputeRow } from '../api/disputes';
import {
  DISPUTE_CODES,
  allowedActions,
  canAddNote,
  disputeAccess,
  disputeErrorKind,
  disputeErrorNeedsRefresh,
  disputeTimeline,
  EMPTY_FILTERS,
  filterQuery,
  activeFilterCount,
  openDisputeSummary,
  showsAmountField,
  validateDecision,
  validateFilterDraft,
  validateNote,
} from '../screens/disputes/disputesLogic';

const MEDIATE = makeCan([DISPUTE_CODES.mediate]);
const SETTLE = makeCan([DISPUTE_CODES.mediate, DISPUTE_CODES.settle]);
const NONE = makeCan([]);
const m = (s: string) => s as Money;

function row(over: Partial<DisputeRow> = {}): DisputeRow {
  return {
    id: 'd1',
    number: 'DSP-0001',
    farmerName: 'Meena',
    subject: 'Short payment',
    description: 'Paid less than the PO',
    status: 'OPEN',
    claim: m('500.00'),
    settled: null,
    summary: null,
    evidence: [],
    purchaseOrderId: null,
    orderId: null,
    createdAt: '2026-12-20T04:00:00.000Z',
    updatedAt: null,
    mediatedAt: null,
    paid: false,
    ...over,
  };
}

type ProblemCode = ConstructorParameters<typeof ApiError>[0]['code'];
const problem = (status: number, code: ProblemCode) => new ApiError({ type: 'about:blank', title: 'x', status, code });

describe('access is by permission code, never role name', () => {
  it('maps dispute.farmer.mediate and dispute.farmer.settle; a missing can denies', () => {
    expect(disputeAccess(MEDIATE)).toEqual({ mediate: true, settle: false });
    expect(disputeAccess(SETTLE)).toEqual({ mediate: true, settle: true });
    expect(disputeAccess(NONE)).toEqual({ mediate: false, settle: false });
    expect(disputeAccess(undefined)).toEqual({ mediate: false, settle: false });
  });

  it('settle alone does not open anything: every route needs mediate first', () => {
    const access = disputeAccess(makeCan([DISPUTE_CODES.settle]));
    expect(allowedActions('UNDER_MEDIATION', access)).toEqual([]);
    expect(canAddNote(access)).toBe(false);
  });
});

describe('BR-331c: only the steps the current status allows', () => {
  it.each([
    ['OPEN', ['start_mediation', 'escalate', 'dismiss']],
    ['UNDER_MEDIATION', ['resolve', 'escalate', 'dismiss']],
    ['ESCALATED', ['resolve', 'dismiss']],
    ['RESOLVED', []],
    ['DISMISSED', []],
    ['SOMETHING_NEW', []],
  ])('%s (with settle) -> %j', (status, actions) => {
    expect(allowedActions(status, disputeAccess(SETTLE))).toEqual(actions);
  });

  it('BR-331d: an escalated dispute is decided only with dispute.farmer.settle', () => {
    expect(allowedActions('ESCALATED', disputeAccess(MEDIATE))).toEqual([]);
    expect(allowedActions('ESCALATED', disputeAccess(SETTLE))).toEqual(['resolve', 'dismiss']);
  });

  it('a mediator without settle still gets every non-escalated step', () => {
    expect(allowedActions('OPEN', disputeAccess(MEDIATE))).toEqual(['start_mediation', 'escalate', 'dismiss']);
    expect(allowedActions('UNDER_MEDIATION', disputeAccess(MEDIATE))).toEqual(['resolve', 'escalate', 'dismiss']);
  });

  it('without mediate there is no step and no note', () => {
    expect(allowedActions('OPEN', disputeAccess(NONE))).toEqual([]);
    expect(canAddNote(disputeAccess(NONE))).toBe(false);
    expect(canAddNote(disputeAccess(MEDIATE))).toBe(true);
  });
});

describe('BR-331e/f: the settlement amount', () => {
  it('is shown only to a settle holder, and only when there is a positive claim', () => {
    expect(showsAmountField(disputeAccess(SETTLE), m('500.00'))).toBe(true);
    expect(showsAmountField(disputeAccess(MEDIATE), m('500.00'))).toBe(false);
    expect(showsAmountField(disputeAccess(SETTLE), null)).toBe(false);
    expect(showsAmountField(disputeAccess(SETTLE), m('0.00'))).toBe(false);
  });

  const settle = { claim: m('500.00'), access: disputeAccess(SETTLE) };

  it('an amount equal to the claim is sent as a Money string from paise', () => {
    expect(validateDecision('resolve', { summary: 'Agreed', amount: '500' }, settle)).toEqual({
      ok: true,
      body: { action: 'resolve', resolutionSummary: 'Agreed', resolutionAmount: '500.00' },
    });
  });

  it('paise survive without float drift (0.1 + 0.2 style inputs)', () => {
    const check = validateDecision('resolve', { summary: 'Agreed', amount: '0.30' }, settle);
    expect(check).toEqual({ ok: true, body: { action: 'resolve', resolutionSummary: 'Agreed', resolutionAmount: '0.30' } });
  });

  it('over the claim is refused before sending', () => {
    expect(validateDecision('resolve', { summary: 'Agreed', amount: '500.01' }, settle)).toEqual({
      ok: false,
      errors: { amount: 'overClaim' },
    });
  });

  it('a malformed, zero or negative amount is refused', () => {
    for (const amount of ['abc', '0', '0.00', '-5', '1.234']) {
      expect(validateDecision('resolve', { summary: 'Agreed', amount }, settle), amount).toEqual({ ok: false, errors: { amount: 'invalid' } });
    }
  });

  it('an empty amount resolves without a payment', () => {
    expect(validateDecision('resolve', { summary: 'Agreed', amount: '  ' }, settle)).toEqual({
      ok: true,
      body: { action: 'resolve', resolutionSummary: 'Agreed' },
    });
  });

  it('no amount ever leaves for a mediator without settle, or a dispute without a claim, or another action', () => {
    const mediator = { claim: m('500.00'), access: disputeAccess(MEDIATE) };
    expect(validateDecision('resolve', { summary: 'Agreed', amount: '100' }, mediator)).toEqual({
      ok: true,
      body: { action: 'resolve', resolutionSummary: 'Agreed' },
    });
    expect(validateDecision('resolve', { summary: 'Agreed', amount: '100' }, { ...settle, claim: null })).toEqual({
      ok: true,
      body: { action: 'resolve', resolutionSummary: 'Agreed' },
    });
    expect(validateDecision('escalate', { summary: 'To TOHFA', amount: '100' }, settle)).toEqual({
      ok: true,
      body: { action: 'escalate', resolutionSummary: 'To TOHFA' },
    });
  });
});

describe('BR-331l: the summary', () => {
  const ctx = { claim: null, access: disputeAccess(MEDIATE) };

  it('start_mediation sends no summary', () => {
    expect(validateDecision('start_mediation', { summary: '', amount: '' }, ctx)).toEqual({ ok: true, body: { action: 'start_mediation' } });
  });

  it.each(['resolve', 'escalate', 'dismiss'] as const)('%s needs 3 to 2000 characters, trimmed', (action) => {
    expect(validateDecision(action, { summary: ' ab ', amount: '' }, ctx)).toEqual({ ok: false, errors: { summary: true } });
    expect(validateDecision(action, { summary: 'x'.repeat(2001), amount: '' }, ctx)).toEqual({ ok: false, errors: { summary: true } });
    expect(validateDecision(action, { summary: '  abc  ', amount: '' }, ctx)).toEqual({ ok: true, body: { action, resolutionSummary: 'abc' } });
  });
});

describe('notes', () => {
  it('needs 1 to 2000 characters and carries the visibility', () => {
    expect(validateNote({ text: '   ', internal: true })).toEqual({ ok: false });
    expect(validateNote({ text: 'x'.repeat(2001), internal: true })).toEqual({ ok: false });
    expect(validateNote({ text: ' Called the farmer ', internal: false })).toEqual({ ok: true, body: { note: 'Called the farmer', isInternal: false } });
  });
});

describe('the filter offers only what GET /admin/disputes can filter by', () => {
  it('status and a created-date range become query params; nothing else', () => {
    expect(filterQuery(EMPTY_FILTERS)).toEqual({});
    expect(filterQuery({ status: 'ESCALATED', from: '2026-12-01', to: '2026-12-31' })).toEqual({
      status: 'ESCALATED',
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(activeFilterCount({ status: 'OPEN', from: null, to: '2026-12-31' })).toBe(2);
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0);
  });

  it('dates must be real YYYY-MM-DD days, with from no later than to', () => {
    expect(validateFilterDraft({ status: null, from: '', to: '' })).toEqual({ ok: true, filters: EMPTY_FILTERS });
    expect(validateFilterDraft({ status: 'OPEN', from: '2026-12-01', to: '' })).toEqual({
      ok: true,
      filters: { status: 'OPEN', from: '2026-12-01', to: null },
    });
    expect(validateFilterDraft({ status: null, from: '2026-02-30', to: '' })).toEqual({ ok: false, errors: { from: true } });
    expect(validateFilterDraft({ status: null, from: '', to: '12/31/2026' })).toEqual({ ok: false, errors: { to: true } });
    expect(validateFilterDraft({ status: null, from: '2026-12-31', to: '2026-12-01' })).toEqual({ ok: false, errors: { range: true } });
  });
});

describe('timeline: created date, notes and the latest decision only', () => {
  const detail = (over: Partial<DisputeDetailView> = {}): DisputeDetailView => ({
    ...row(),
    notes: [
      { id: 'n2', note: 'Second', authorName: 'Ravi', authorRole: 'TOHFA_ADMIN', internal: false, createdAt: '2026-12-22T05:00:00.000Z' },
      { id: 'n1', note: 'First', authorName: null, authorRole: 'FARMER_ADMIN', internal: true, createdAt: '2026-12-21T05:00:00.000Z' },
    ],
    ...over,
  });

  it('an open dispute: created, then its notes oldest first, and no decision', () => {
    expect(disputeTimeline(detail()).map((e) => e.kind === 'note' ? `note:${e.id}` : e.kind)).toEqual(['created', 'note:n1', 'note:n2']);
  });

  it('a decided dispute adds one entry for the latest decision, at mediatedAt, with its summary and amount', () => {
    const entries = disputeTimeline(
      detail({ status: 'RESOLVED', mediatedAt: '2026-12-21T09:00:00.000Z', summary: 'Paid in full', settled: m('500.00'), paid: true }),
    );
    expect(entries.map((e) => e.kind === 'note' ? `note:${e.id}` : e.kind)).toEqual(['created', 'note:n1', 'decision', 'note:n2']);
    expect(entries.find((e) => e.kind === 'decision')).toEqual({
      kind: 'decision',
      at: '2026-12-21T09:00:00.000Z',
      status: 'RESOLVED',
      summary: 'Paid in full',
      amount: '500.00',
    });
  });

  it('never invents a date: an entry without one goes last', () => {
    const entries = disputeTimeline(detail({ status: 'ESCALATED', mediatedAt: null, createdAt: null }));
    expect(entries[entries.length - 1]).toMatchObject({ kind: 'decision', at: null });
    expect(entries.find((e) => e.kind === 'created')).toEqual({ kind: 'created', at: null });
  });
});

describe('errors: what each refusal means', () => {
  it.each([
    [problem(403, 'SELF_APPROVAL_FORBIDDEN'), 'ownDispute', true],
    [problem(403, 'FORBIDDEN'), 'forbidden', true],
    [problem(404, 'NOT_FOUND'), 'notFound', true],
    [problem(409, 'INVALID_STATE_TRANSITION'), 'invalidStep', true],
    [problem(409, 'IDEMPOTENCY_KEY_REUSED'), 'keyReused', true],
    [problem(422, 'VALIDATION_FAILED'), 'validation', false],
    [new NetworkError(new Error('offline')), 'network', false],
    [new Error('boom'), 'other', false],
  ])('%s -> %s (refresh %s)', (err, kind, refresh) => {
    expect(disputeErrorKind(err)).toBe(kind);
    expect(disputeErrorNeedsRefresh(err)).toBe(refresh);
  });

  it('no error is no kind', () => {
    expect(disputeErrorKind(null)).toBeNull();
    expect(disputeErrorKind(undefined)).toBeNull();
    expect(disputeErrorNeedsRefresh(null)).toBe(false);
  });
});

describe('Home: open disputes (OPEN, UNDER_MEDIATION, ESCALATED), exact or the dash', () => {
  const list = (items: DisputeRow[], over: Partial<{ hasMore: boolean; isLoading: boolean; error: unknown }> = {}) => ({
    items,
    hasMore: false,
    isLoading: false,
    error: null as unknown,
    ...over,
  });

  it('sums the three lists when each is complete, and names the newest by created date', () => {
    const s = openDisputeSummary([
      list([row({ id: 'a', createdAt: '2026-12-01T00:00:00.000Z' })]),
      list([row({ id: 'b', status: 'UNDER_MEDIATION', createdAt: '2026-12-10T00:00:00.000Z' })]),
      list([]),
    ]);
    expect(s.count).toBe(2);
    expect(s.newest?.id).toBe('b');
    expect(s.state).toBe('ok');
  });

  it('a list with more pages makes the count a dash, but the newest loaded still shows', () => {
    const s = openDisputeSummary([list([row({ id: 'a' })], { hasMore: true }), list([]), list([])]);
    expect(s.count).toBeNull();
    expect(s.newest?.id).toBe('a');
  });

  it('loading, error and empty are said; never an invented figure', () => {
    expect(openDisputeSummary([list([], { isLoading: true }), list([]), list([])])).toMatchObject({ count: null, state: 'loading' });
    expect(openDisputeSummary([list([]), list([], { error: new Error('x') }), list([])])).toMatchObject({ count: null, state: 'error' });
    expect(openDisputeSummary([list([]), list([]), list([])])).toEqual({ count: 0, newest: undefined, state: 'empty' });
    expect(openDisputeSummary([list([], { hasMore: true }), list([]), list([])])).toMatchObject({ count: null, state: 'more' });
  });
});
