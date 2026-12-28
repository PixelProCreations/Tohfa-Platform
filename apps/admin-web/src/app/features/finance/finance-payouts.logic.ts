/**
 * Payout transactions, purchase dues and payout batches, and what may be decided about one payout. Every status is the
 * server's own; an amount or a reference the API does not send is a dash.
 */
import { NO_VALUE, dayAndTime, dayOnly, orDash } from '../audits/audits-dates.logic';
import { moneyText, paiseText, sumMoney } from './finance-money.logic';
import { countText, type Kpi, type Tone } from './finance-reports.logic';
import { PERM, type Can } from './finance-views.logic';
import { ft } from './finance.strings';
import type { PayoutBatchDto, PayoutBatchMemberDto, PayoutDetailDto, PayoutDueDto, PayoutListItemDto, PayoutListSummary } from './finance.types';

// ── Decisions ────────────────────────────────────────────

/** docs/openapi.yaml limits of the approve note and the reject reason (a contract, not a business threshold). */
export const APPROVE_NOTE_MAX = 500;
export const REJECT_REASON_MIN = 5;
export const REJECT_REASON_MAX = 500;

/** The approve body, or null when the note is too long. */
export function approveBody(note: string): { note?: string } | null {
  const text = note.trim();
  if (text.length > APPROVE_NOTE_MAX) return null;
  return text === '' ? {} : { note: text };
}

export function rejectBody(reason: string): { reason: string } | null {
  const text = reason.trim();
  return text.length < REJECT_REASON_MIN || text.length > REJECT_REASON_MAX ? null : { reason: text };
}

/** Both approvals are in (BR-31). Before that an approval is only recorded and no money is on its way. */
export function isReleased(status: string): boolean {
  return ['APPROVED', 'PROCESSING', 'PAID'].includes(status);
}

/** BR-228: a payout can be refused only while it still waits for approval. */
export function rejectState(status: string, can: Can): boolean {
  return can(PERM.reject) && (status === 'REQUESTED' || status === 'PENDING_APPROVAL');
}

/** BR-229: the farmer is told about a payout only once it is approved. */
export function intimateState(status: string, can: Can): boolean {
  return can(PERM.intimate) && isReleased(status);
}

// ── Payout transactions ──────────────────────────────────

export const TRANSACTION_FILTERS = ['All', 'Completed', 'Awaiting approval', 'Processing', 'Failed'] as const;
export type TransactionFilter = (typeof TRANSACTION_FILTERS)[number];
export type TransactionLabel = Exclude<TransactionFilter, 'All'>;

/** The design has four states: REVERSED and REJECTED read as "Failed" because there is no fifth. */
export function transactionLabel(status: string): TransactionLabel {
  switch (status) {
    case 'PAID':
      return 'Completed';
    case 'REQUESTED':
    case 'PENDING_APPROVAL':
      return 'Awaiting approval';
    case 'APPROVED':
    case 'PROCESSING':
      return 'Processing';
    default:
      return 'Failed';
  }
}

const TRANSACTION_TONE: Readonly<Record<TransactionLabel, Tone>> = { Completed: 'ok', 'Awaiting approval': 'warn', Processing: 'info', Failed: 'err' };

export interface PayoutRow {
  id: string;
  number: string;
  farmer: string;
  amount: string;
  date: string;
  status: TransactionLabel;
  tone: Tone;
}

export function payoutRow(dto: PayoutListItemDto): PayoutRow {
  const status = transactionLabel(dto.status);
  return { id: dto.id, number: dto.payoutNumber, farmer: orDash(dto.farmerName), amount: moneyText(dto.amount), date: dayOnly(dto.requestedAt), status, tone: TRANSACTION_TONE[status] };
}

export function searchPayouts(rows: readonly PayoutRow[], filter: TransactionFilter, query: string): PayoutRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((row) => (filter === 'All' || row.status === filter) && (q === '' || [row.number, row.farmer].some((text) => text.toLowerCase().includes(q))));
}

/** Counts are the server's, over every page. It sends no amount, so the total exists only once every row is in. */
export function payoutKpis(summary: PayoutListSummary | undefined, items: readonly PayoutListItemDto[], complete: boolean): Kpi[] {
  const paid = items.filter((p) => p.status === 'PAID').map((p) => p.amount);
  return [
    { id: 'disbursed', label: ft('finance.web.payouts.kpi.disbursed'), sub: ft('finance.web.payouts.kpi.disbursedSub'), value: summary !== undefined && complete ? paiseText(sumMoney(paid)) : NO_VALUE },
    { id: 'completed', label: ft('finance.web.payouts.status.Completed'), sub: ft('finance.web.payouts.kpi.completedSub'), value: countText(summary?.paid) },
    { id: 'awaiting', label: ft('finance.web.payouts.kpi.awaiting'), sub: ft('finance.web.payouts.kpi.awaitingSub'), value: countText(summary && summary.requested + summary.pendingApproval) },
    { id: 'failed', label: ft('finance.web.payouts.status.Failed'), sub: ft('finance.web.payouts.kpi.failedSub'), value: countText(summary && summary.failed + summary.reversed + (summary.rejected ?? 0)) },
  ];
}

// ── One payout ───────────────────────────────────────────

/** A payout status in words; one the app does not know is shown as sent, never guessed. */
export function payoutStatusLabel(status: string): string {
  switch (status) {
    case 'REQUESTED':
    case 'PENDING_APPROVAL':
    case 'APPROVED':
    case 'PROCESSING':
    case 'PAID':
    case 'FAILED':
    case 'REVERSED':
    case 'REJECTED':
      return ft(`wiringPayouts.payoutStatus.${status}`);
    default:
      return status;
  }
}

export interface DetailRow {
  id: string;
  label: string;
  value: string;
}
export interface DetailSection {
  id: string;
  title: string;
  rows: readonly DetailRow[];
}

/** The five designed sections. The contact and the account are the server's masked values, never reworked. */
export function payoutSections(p: PayoutDetailDto): DetailSection[] {
  const row = (id: string, label: Parameters<typeof ft>[0], value: string | null | undefined): DetailRow => ({ id, label: ft(label), value: orDash(value) });
  return [
    {
      id: 'farmer',
      title: ft('finance.web.payout.section.farmer'),
      rows: [
        row('farmerId', 'finance.web.payout.farmerId', p.farmerCode),
        row('farmerName', 'finance.web.payout.farmerName', p.farmerName),
        row('contact', 'finance.web.payout.contact', p.farmerContact),
        row('account', 'finance.web.payout.account', p.verifiedPayoutAccount),
      ],
    },
    {
      id: 'purchase',
      title: ft('finance.web.payout.section.purchase'),
      rows: [
        row('order', 'finance.web.payout.order', p.purchaseOrderNumber),
        row('purchaseDate', 'finance.web.payout.purchaseDate', null),
        row('receipt', 'finance.web.payout.receipt', p.goodsReceiptNumber),
        row('produce', 'finance.web.payout.produce', p.produce),
        row('quantity', 'finance.web.payout.quantity', p.acceptedQuantity),
        row('grade', 'finance.web.payout.grade', p.acceptedGrade?.replace(/_/g, ' ')),
        row('unitPrice', 'finance.web.payout.unitPrice', moneyText(p.unitPrice)),
        row('purchaseValue', 'finance.web.payout.purchaseValue', moneyText(p.purchaseValue)),
      ],
    },
    {
      id: 'calculation',
      title: ft('finance.web.payout.section.calculation'),
      rows: [
        row('accepted', 'finance.web.payout.accepted', moneyText(p.purchaseValue)),
        row('adjustments', 'finance.web.payout.adjustments', moneyText(p.approvedAdjustments)),
        row('net', 'finance.web.payout.net', moneyText(p.netPayableAmount)),
        row('currency', 'finance.web.payout.currency', ft('finance.web.payout.inr')),
        row('reference', 'finance.web.payout.reference', p.calculationReference),
      ],
    },
    {
      id: 'approval',
      title: ft('finance.web.payout.section.approval'),
      rows: [
        row('requestedBy', 'finance.web.payout.requestedBy', p.requestedBy),
        row('approval', 'finance.web.payout.approval', payoutStatusLabel(p.approvalStatus)),
        row('approver', 'finance.web.payout.approver', p.approver),
        row('rejection', 'finance.web.payout.rejection', p.rejectionReason),
        row('processing', 'finance.web.payout.processing', null),
      ],
    },
    {
      id: 'payment',
      title: ft('finance.web.payout.section.payment'),
      rows: [
        row('method', 'finance.web.payout.method', null),
        row('provider', 'finance.web.payout.provider', null),
        row('initiated', 'finance.web.payout.initiated', dayAndTime(p.requestedAt)),
        row('processed', 'finance.web.payout.processed', null),
        row('failure', 'finance.web.payout.failure', null),
        row('reconciliation', 'finance.web.payout.reconciliation', null),
      ],
    },
  ];
}

// ── Purchase dues & payouts ──────────────────────────────

const STATUS_TONE: Readonly<Record<string, Tone>> = {
  REQUESTED: 'info',
  PENDING_APPROVAL: 'info',
  PAID: 'ok',
  FAILED: 'err',
  REVERSED: 'err',
  REJECTED: 'err',
};

export interface DuesRow {
  id: string;
  title: string;
  status: string;
  tone: Tone;
  line1: string;
  line2: string | null;
}

export function payoutRecordRow(p: PayoutListItemDto): DuesRow {
  return {
    id: p.id,
    title: `${p.payoutNumber} · ${orDash(p.farmerName)}`,
    status: payoutStatusLabel(p.status),
    tone: STATUS_TONE[p.status] ?? 'muted',
    line1: ft('wiringPayouts.purchaseDues.payoutLine', { amount: moneyText(p.amount), date: dayOnly(p.requestedAt) }),
    line2: null,
  };
}

/** The receipt is only a uuid here, so its slot is the dash. */
export function dueRow(d: PayoutDueDto): DuesRow {
  return {
    id: `due:${d.id}`,
    title: ft('wiringPayouts.purchaseDues.dueTitle', { name: orDash(d.farmerName) }),
    status: ft('wiringPayouts.payoutStatus.notYet'),
    tone: 'warn',
    line1: ft('wiringPayouts.purchaseDues.dueLine', { receipt: NO_VALUE, amount: moneyText(d.amountDue) }),
    line2: ft('wiringPayouts.purchaseDues.dueAge', { days: d.ageDays }),
  };
}

/** No period is set on this view, so the "(PERIOD)" tiles have nothing to count over. */
export function duesKpis(payouts: readonly PayoutListItemDto[], complete: boolean): Kpi[] {
  const count = (...statuses: string[]): string => (complete ? String(payouts.filter((p) => statuses.includes(p.status)).length) : NO_VALUE);
  return [
    { id: 'total', label: ft('finance.web.dues.kpi.total'), value: NO_VALUE },
    { id: 'initiation', label: ft('finance.web.dues.kpi.initiation'), value: NO_VALUE },
    { id: 'awaiting', label: ft('finance.web.dues.kpi.awaiting'), value: count('REQUESTED', 'PENDING_APPROVAL') },
    { id: 'paid', label: ft('finance.web.dues.kpi.paid'), value: NO_VALUE },
    { id: 'failed', label: ft('finance.web.dues.kpi.failed'), value: count('FAILED') },
    { id: 'unrequested', label: ft('finance.web.dues.kpi.unrequested'), value: NO_VALUE },
    { id: 'overdue', label: ft('finance.web.dues.kpi.overdue'), value: NO_VALUE },
  ];
}

// ── Batches ──────────────────────────────────────────────

export const BATCH_TABS = ['All', 'Completed', 'Processing', 'Awaiting Approval', 'Failed'] as const;
export type BatchTab = (typeof BATCH_TABS)[number];
export type BatchLabel = Exclude<BatchTab, 'All'>;

function batchLabel(status: string): BatchLabel {
  switch (status) {
    case 'COMPLETED':
      return 'Completed';
    case 'PROCESSING':
      return 'Processing';
    case 'FAILED':
      return 'Failed';
    default:
      return 'Awaiting Approval';
  }
}

const BATCH_TONE: Readonly<Record<BatchLabel, Tone>> = { Completed: 'ok', Processing: 'info', 'Awaiting Approval': 'warn', Failed: 'err' };

export interface BatchRow {
  id: string;
  code: string;
  farmers: string;
  amount: string;
  settlement: string;
  submitted: string;
  createdBy: string;
  status: BatchLabel;
  tone: Tone;
}

export function batchRow(dto: PayoutBatchDto): BatchRow {
  const status = batchLabel(dto.status);
  return {
    id: dto.id,
    code: orDash(dto.batchNumber),
    farmers: String(dto.farmerCount),
    amount: moneyText(dto.totalAmount),
    settlement: dayOnly(dto.date),
    submitted: dayOnly(dto.createdAt),
    createdBy: orDash(dto.createdBy),
    status,
    tone: BATCH_TONE[status],
  };
}

/** Until every batch is in, a count would be a made-up number. */
export function batchCounts(batches: readonly PayoutBatchDto[] | undefined): Record<BatchTab, string> {
  const count = (tab: BatchTab): string => (batches === undefined ? NO_VALUE : String(batches.filter((b) => tab === 'All' || batchLabel(b.status) === tab).length));
  return { All: count('All'), Completed: count('Completed'), Processing: count('Processing'), 'Awaiting Approval': count('Awaiting Approval'), Failed: count('Failed') };
}

export function batchSearch(rows: readonly BatchRow[], tab: BatchTab, query: string): BatchRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((row) => (tab === 'All' || row.status === tab) && (q === '' || [row.code, row.status].some((text) => text.toLowerCase().includes(q))));
}

type MemberLabel = BatchLabel | 'Requested' | 'Approved';
const MEMBER_STATUS: Readonly<Record<string, { label: MemberLabel; tone: Tone }>> = {
  REQUESTED: { label: 'Requested', tone: 'warn' },
  PENDING_APPROVAL: { label: 'Awaiting Approval', tone: 'warn' },
  APPROVED: { label: 'Approved', tone: 'info' },
  PROCESSING: { label: 'Processing', tone: 'info' },
  PAID: { label: 'Completed', tone: 'ok' },
  FAILED: { label: 'Failed', tone: 'err' },
  REVERSED: { label: 'Failed', tone: 'err' },
  REJECTED: { label: 'Failed', tone: 'err' },
};

export interface MemberRow {
  id: string;
  farmer: string;
  number: string;
  amount: string;
  mode: string;
  /** In words; the dash for a status this view does not know. */
  status: string;
  completed: boolean;
  failed: boolean;
  tone: Tone;
  date: string;
}

export function memberRow(dto: PayoutBatchMemberDto): MemberRow {
  const status = MEMBER_STATUS[dto.status];
  return {
    id: dto.id,
    farmer: orDash(dto.farmerName),
    number: orDash(dto.payoutNumber),
    amount: moneyText(dto.amount),
    mode: orDash(dto.mode),
    status: status === undefined ? NO_VALUE : ft(`finance.web.batches.status.${status.label}`),
    completed: status?.label === 'Completed',
    failed: status?.label === 'Failed',
    tone: status?.tone ?? 'muted',
    date: dayOnly(dto.createdAt),
  };
}
