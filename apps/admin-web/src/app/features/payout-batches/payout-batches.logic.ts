/**
 * Pure logic behind Accounts & Finance → Purchase Dues & Payouts (design 57), the Create Payout
 * Batch wizard (designs 39–43), Payout Batch Details (58), the Payout list (59) and Transactions
 * (60). No Angular here, so `test/payout-batches.logic.test.ts` runs it under plain node.
 *
 * Money is `Money` from @tohfa/shared-types (a string backed by integer paise); every total is
 * summed in paise and only formatted at the edge (root CLAUDE.md §2.2). Filtering is convenience
 * only — what a role may see is decided server-side.
 */
import { compare, format, toPaise, type Money } from '@tohfa/shared-types';

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

/** How a payout will be released: BR-31 decides it server-side from the amount. */
export type PayoutRoute = 'READY_FOR_PAYMENT' | 'SA_APPROVAL_REQUIRED';

/** Design 57 "Approval / Payment Status". */
export type DueStatus = 'READY_FOR_PAYMENT' | 'SA_APPROVAL_REQUIRED' | 'INDIVIDUAL_PAYMENT' | 'BULK_PROCESSING' | 'FAILED';

export type BankVerification = 'BANK_VERIFIED' | 'COMPLETED' | 'PENDING';

export type DueRow = {
  /** Payout number (PY-0038 / BPY-0023); also the id the payout request screens take. */
  id: string;
  kind: 'SINGLE' | 'BULK';
  farmerName: string | null;
  /** FMR code, or the draft batch number for a bulk row (as design 57 draws it). */
  farmerCode: string;
  purchaseOrder: string;
  amount: Money;
  bankVerification: BankVerification | null;
  status: DueStatus;
  /** False for a due that has no payout request yet ("Not yet a payout"). */
  requested: boolean;
  /** Bulk rows: the batch the chevron opens. */
  batchId: string | null;
};

export type EligiblePayout = {
  id: string;
  farmerName: string;
  farmerCode: string;
  purchaseOrder: string;
  bankAccountMask: string;
  amount: Money;
  route: PayoutRoute;
  /** False when the bank account is not verified; counted on the KPI tile, never offered. */
  eligible: boolean;
  /** True for rows copied verbatim from a design (they keep the route the design draws). */
  fromDesign?: boolean;
};

export type BatchStatus = 'PROCESSING' | 'COMPLETED' | 'SETTLED' | 'AWAITING_APPROVAL' | 'FAILED';
export type BatchTab = 'ALL' | 'COMPLETED' | 'PROCESSING' | 'AWAITING_APPROVAL' | 'FAILED';
export type PaymentMethod = 'BANK_TRANSFER' | 'BANK_TRANSFER_API';

export type BatchRow = {
  id: string;
  /** BATCH = a bulk payout batch; SINGLE = a single-farmer payout listed alongside (design 59 row 3). */
  kind: 'BATCH' | 'SINGLE';
  batchNumber: string | null;
  farmerName: string | null;
  farmerCode: string | null;
  /** SINGLE rows: the payout the eye icon opens. */
  payoutId: string | null;
  totalFarmers: number | null;
  amount: Money;
  settlementAt: string;
  createdBy: string | null;
  method: PaymentMethod;
  status: BatchStatus;
};

export type FarmerPayoutStatus = 'PENDING' | 'COMPLETED' | 'FAILED' | 'PROCESSING';

export type BatchFarmer = {
  payoutId: string;
  farmerName: string;
  farmerCode: string;
  purchaseOrder: string;
  amount: Money;
  route: PayoutRoute;
  status: FarmerPayoutStatus;
};

export type BatchDetail = {
  id: string;
  batchNumber: string;
  submittedAt: string;
  status: BatchStatus;
  farmers: BatchFarmer[];
};

export type TxnStatus = 'SETTLED' | 'PROCESSING' | 'AWAITING_APPROVAL' | 'FAILED';
export type TxnTab = 'ALL' | TxnStatus;

export type TxnRow = {
  id: string;
  payoutId: string;
  farmerName: string;
  farmerCode: string;
  purchaseOrder: string;
  txnNumber: string;
  settlementRef: string;
  method: PaymentMethod;
  amount: Money;
  status: TxnStatus;
  settledAt: string | null;
};

export type BatchSummary = {
  selectedFarmers: number;
  totalPaise: number;
  requiresSa: number;
  direct: number;
};

export type Route = readonly string[];

// ---------------------------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------------------------

/** "₹1,54,300" — Indian grouping; paise shown only when non-zero, or when `withPaise` is set. */
export function formatRupees(money: Money, withPaise = false): string {
  const text = format(money);
  return !withPaise && text.endsWith('.00') ? text.slice(0, -3) : text;
}

export function formatPaise(paise: number, withPaise = false): string {
  return formatRupees(paiseToMoney(paise), withPaise);
}

function paiseToMoney(paise: number): Money {
  const negative = paise < 0;
  const abs = Math.abs(paise);
  return `${negative ? '-' : ''}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}` as Money;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const IST_OFFSET_MINUTES = 330;
const NO_VALUE = '–';

/** The IST calendar parts of an instant, independent of the browser's time zone. */
function istParts(iso: string): { y: number; mo: number; d: number; h: number; mi: number } | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const ist = new Date(ms + IST_OFFSET_MINUTES * 60_000);
  return { y: ist.getUTCFullYear(), mo: ist.getUTCMonth(), d: ist.getUTCDate(), h: ist.getUTCHours(), mi: ist.getUTCMinutes() };
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** "18 Nov 2026, 03:52 PM" (or without the comma, as design 60 draws it). */
export function formatDateTime(iso: string | null, comma = true): string {
  if (iso === null) return NO_VALUE;
  const p = istParts(iso);
  if (p === null) return NO_VALUE;
  const hour12 = p.h % 12 === 0 ? 12 : p.h % 12;
  const ampm = p.h < 12 ? 'AM' : 'PM';
  return `${pad2(p.d)} ${MONTHS[p.mo]} ${p.y}${comma ? ',' : ''} ${pad2(hour12)}:${pad2(p.mi)} ${ampm}`;
}

/** The IST date "YYYY-MM-DD" of an instant, for comparing against `<input type="date">` values. */
export function istDate(iso: string): string {
  const p = istParts(iso);
  return p === null ? '' : `${p.y}-${pad2(p.mo + 1)}-${pad2(p.d)}`;
}

/** "12 Nov – 18 Nov 2026" style label for a picked range; empty when no range. */
export function formatDateRange(from: string, to: string): string {
  const label = (d: string): string => {
    const [y = 0, m = 1, day = 1] = d.split('-').map(Number);
    return `${pad2(day)} ${MONTHS[m - 1] ?? ''} ${y}`;
  };
  if (from && to) return `${label(from)} – ${label(to)}`;
  if (from) return `${label(from)} –`;
  if (to) return `– ${label(to)}`;
  return '';
}

// ---------------------------------------------------------------------------------------------
// BR-31 mirror
// ---------------------------------------------------------------------------------------------

/**
 * BR-31: above the dual-approval threshold (`system_config`, Rs 10,000 today) a payout needs a
 * Super Admin's approval; at or below it the payout is released directly. The server decides; this
 * mirror only keeps generated mock data honest.
 */
export function requiresSaApproval(amount: Money, threshold: Money): boolean {
  return compare(amount, threshold) === 1;
}

// ---------------------------------------------------------------------------------------------
// Dues (design 57)
// ---------------------------------------------------------------------------------------------

export type DueFilter = {
  query: string;
  status: DueStatus | '';
  unrequestedOnly: boolean;
};

export const EMPTY_DUE_FILTER: DueFilter = { query: '', status: '', unrequestedOnly: false };

const matches = (query: string, ...fields: (string | null)[]): boolean => {
  const q = query.trim().toLowerCase();
  return q === '' || fields.some((f) => f !== null && f.toLowerCase().includes(q));
};

export function filterDues(rows: readonly DueRow[], f: DueFilter): DueRow[] {
  return rows.filter(
    (r) =>
      matches(f.query, r.id, r.farmerName, r.farmerCode, r.purchaseOrder) &&
      (f.status === '' || r.status === f.status) &&
      (!f.unrequestedOnly || !r.requested),
  );
}

/** "8 payouts · 3 unrequested dues". */
export function duesMeta(rows: readonly DueRow[]): { payouts: number; unrequested: number } {
  const unrequested = rows.filter((r) => !r.requested).length;
  return { payouts: rows.length - unrequested, unrequested };
}

const REQUEST = '/payouts/request';

/** The chevron's destination, per the Accounts & Finance route contract. */
export function dueRoute(row: DueRow): Route {
  if (row.kind === 'BULK' && row.batchId !== null) return ['/payouts/batches', row.batchId];
  switch (row.status) {
    case 'SA_APPROVAL_REQUIRED':
      return [REQUEST, row.id, 'review'];
    case 'INDIVIDUAL_PAYMENT':
      return [REQUEST, row.id, 'settled'];
    case 'FAILED':
      return [REQUEST, row.id, 'failure'];
    default:
      return [REQUEST, row.id];
  }
}

// ---------------------------------------------------------------------------------------------
// Batch wizard (designs 39–43)
// ---------------------------------------------------------------------------------------------

export function toggleSelection(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

/** Header checkbox: select every visible row, or clear them when all are already selected. */
export function toggleAll(ids: readonly string[], visible: readonly string[]): string[] {
  const allSelected = visible.length > 0 && visible.every((v) => ids.includes(v));
  if (allSelected) return ids.filter((x) => !visible.includes(x));
  return [...ids, ...visible.filter((v) => !ids.includes(v))];
}

/** Selected rows in selection order; ids that no longer resolve to an eligible row are dropped. */
export function selectedRows(rows: readonly EligiblePayout[], ids: readonly string[]): EligiblePayout[] {
  const byId = new Map(rows.filter((r) => r.eligible).map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row === undefined ? [] : [row];
  });
}

function summarise(rows: readonly { amount: Money; route: PayoutRoute }[]): BatchSummary {
  const requiresSa = rows.filter((r) => r.route === 'SA_APPROVAL_REQUIRED').length;
  return {
    selectedFarmers: rows.length,
    totalPaise: rows.reduce((sum, r) => sum + toPaise(r.amount), 0),
    requiresSa,
    direct: rows.length - requiresSa,
  };
}

export function batchSummary(rows: readonly EligiblePayout[], ids: readonly string[]): BatchSummary {
  return summarise(selectedRows(rows, ids));
}

export function filterEligible(rows: readonly EligiblePayout[], query: string, route: PayoutRoute | ''): EligiblePayout[] {
  return rows.filter(
    (r) => r.eligible && matches(query, r.id, r.farmerName, r.farmerCode, r.purchaseOrder) && (route === '' || r.route === route),
  );
}

export function eligibleKpis(rows: readonly EligiblePayout[]): {
  eligibleFarmers: number;
  totalPayablePaise: number;
  needsSa: number;
  notEligible: number;
} {
  const ok = rows.filter((r) => r.eligible);
  const s = summarise(ok);
  return { eligibleFarmers: ok.length, totalPayablePaise: s.totalPaise, needsSa: s.requiresSa, notEligible: rows.length - ok.length };
}

/** Batch Summary of a batch detail (design 58 adds Completed / Failed). */
export function detailSummary(detail: BatchDetail): BatchSummary & { completed: number; failed: number } {
  return {
    ...summarise(detail.farmers),
    completed: detail.farmers.filter((f) => f.status === 'COMPLETED').length,
    failed: detail.farmers.filter((f) => f.status === 'FAILED').length,
  };
}

export function filterFarmers(farmers: readonly BatchFarmer[], query: string): BatchFarmer[] {
  return farmers.filter((f) => matches(query, f.payoutId, f.farmerName, f.farmerCode, f.purchaseOrder));
}

export function farmerRoute(f: BatchFarmer): Route {
  switch (f.status) {
    case 'COMPLETED':
      return [REQUEST, f.payoutId, 'settled'];
    case 'FAILED':
      return [REQUEST, f.payoutId, 'failure'];
    case 'PROCESSING':
      return [REQUEST, f.payoutId, 'processing'];
    default:
      return f.route === 'SA_APPROVAL_REQUIRED' ? [REQUEST, f.payoutId, 'review'] : [REQUEST, f.payoutId];
  }
}

// ---------------------------------------------------------------------------------------------
// Payout list (design 59)
// ---------------------------------------------------------------------------------------------

export type BatchFilter = {
  tab: BatchTab;
  query: string;
  dateFrom: string;
  dateTo: string;
  method: PaymentMethod | '';
};

export const EMPTY_BATCH_FILTER: BatchFilter = { tab: 'ALL', query: '', dateFrom: '', dateTo: '', method: '' };

function inTab(r: BatchRow, tab: BatchTab): boolean {
  if (tab === 'ALL') return true;
  // Status tabs count and list batches; single-farmer payouts appear under All only.
  if (r.kind !== 'BATCH') return false;
  if (tab === 'COMPLETED') return r.status === 'COMPLETED' || r.status === 'SETTLED';
  return r.status === tab;
}

function inRange(iso: string | null, from: string, to: string): boolean {
  if (from === '' && to === '') return true;
  if (iso === null) return false;
  const d = istDate(iso);
  return (from === '' || d >= from) && (to === '' || d <= to);
}

export function filterBatches(rows: readonly BatchRow[], f: BatchFilter): BatchRow[] {
  return rows.filter(
    (r) =>
      inTab(r, f.tab) &&
      matches(f.query, r.batchNumber, r.farmerName, r.farmerCode, r.payoutId) &&
      inRange(r.settlementAt, f.dateFrom, f.dateTo) &&
      (f.method === '' || r.method === f.method),
  );
}

export function batchCounts(rows: readonly BatchRow[]): Record<BatchTab, number> {
  const batches = rows.filter((r) => r.kind === 'BATCH');
  return {
    ALL: batches.length,
    COMPLETED: batches.filter((r) => inTab(r, 'COMPLETED')).length,
    PROCESSING: batches.filter((r) => r.status === 'PROCESSING').length,
    AWAITING_APPROVAL: batches.filter((r) => r.status === 'AWAITING_APPROVAL').length,
    FAILED: batches.filter((r) => r.status === 'FAILED').length,
  };
}

// ---------------------------------------------------------------------------------------------
// Transactions (design 60)
// ---------------------------------------------------------------------------------------------

export type TxnFilter = {
  tab: TxnTab;
  query: string;
  dateFrom: string;
  dateTo: string;
  method: PaymentMethod | '';
};

export const EMPTY_TXN_FILTER: TxnFilter = { tab: 'ALL', query: '', dateFrom: '', dateTo: '', method: '' };

export function filterTxns(rows: readonly TxnRow[], f: TxnFilter): TxnRow[] {
  return rows.filter(
    (r) =>
      (f.tab === 'ALL' || r.status === f.tab) &&
      matches(f.query, r.txnNumber, r.settlementRef, r.farmerName, r.farmerCode, r.purchaseOrder, r.payoutId) &&
      inRange(r.settledAt, f.dateFrom, f.dateTo) &&
      (f.method === '' || r.method === f.method),
  );
}

export function txnCounts(rows: readonly TxnRow[]): Record<TxnTab, number> {
  const count = (s: TxnStatus): number => rows.filter((r) => r.status === s).length;
  return {
    ALL: rows.length,
    SETTLED: count('SETTLED'),
    PROCESSING: count('PROCESSING'),
    AWAITING_APPROVAL: count('AWAITING_APPROVAL'),
    FAILED: count('FAILED'),
  };
}

/** KPI tiles. "Total Payout" is everything not failed. */
export function txnTotals(rows: readonly TxnRow[]): {
  totalPaise: number;
  settledPaise: number;
  processingPaise: number;
  awaitingPaise: number;
} {
  const sum = (s: TxnStatus): number => rows.filter((r) => r.status === s).reduce((t, r) => t + toPaise(r.amount), 0);
  const settledPaise = sum('SETTLED');
  const processingPaise = sum('PROCESSING');
  const awaitingPaise = sum('AWAITING_APPROVAL');
  return { totalPaise: settledPaise + processingPaise + awaitingPaise, settledPaise, processingPaise, awaitingPaise };
}

export function txnRoute(t: TxnRow): Route {
  switch (t.status) {
    case 'SETTLED':
      return [REQUEST, t.payoutId, 'settled'];
    case 'FAILED':
      return [REQUEST, t.payoutId, 'failure'];
    case 'AWAITING_APPROVAL':
      return [REQUEST, t.payoutId, 'review'];
    default:
      return [REQUEST, t.payoutId, 'processing'];
  }
}

// ---------------------------------------------------------------------------------------------
// Paging and export
// ---------------------------------------------------------------------------------------------

export function pageRows<T>(rows: readonly T[], page: number, pageSize: number): T[] {
  const start = (Math.max(1, page) - 1) * pageSize;
  return rows.slice(start, start + pageSize);
}

export function pageRange(page: number, pageSize: number, total: number): { first: number; last: number; lastPage: number } {
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return { first: 0, last: 0, lastPage };
  return { first: (page - 1) * pageSize + 1, last: Math.min(page * pageSize, total), lastPage };
}

/** RFC 4180 CSV text (quotes every cell) for the client-side report downloads. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\r\n');
}
