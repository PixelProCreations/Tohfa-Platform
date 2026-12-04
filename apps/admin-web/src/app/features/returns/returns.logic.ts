/**
 * Pure logic behind Accounts & Finance → Returns, RMA & Refunds (design 35) and Return Detail
 * (design 34).
 *
 * No Angular imports, so it is unit-tested directly (apps/admin-web/test/returns.logic.test.ts).
 * Refund amounts are integer paise (root CLAUDE.md §2.2). The decision rules mirror BR-61 so the
 * screen never offers a transition the API would refuse; the API enforces them independently.
 */

/**
 * The design's statuses. API mapping (spec gap, see returns.service.ts): PENDING_REVIEW ≈ PENDING /
 * INSPECTED, PROCESSING ≈ REFUND_PENDING_BANK, APPROVED_REFUNDED / REFUNDED ≈ REFUNDED.
 */
export type ReturnStatus = 'PENDING_REVIEW' | 'APPROVED' | 'APPROVED_REFUNDED' | 'REFUNDED' | 'PROCESSING' | 'REJECTED';
export type ReturnChannel = 'B2B' | 'HORECA' | 'ONLINE' | 'MARKET_SALE' | 'DIRECT_SALE';
export type ReturnDecision = 'approve' | 'reject';

export type ReturnRow = {
  /** RMA reference, e.g. `RMA-0002`. */
  id: string;
  saleId: string;
  customerName: string;
  channel: ReturnChannel;
  product: string;
  /** Whole kilograms, as drawn. */
  qtyKg: number;
  refundPaise: number;
  /** `YYYY-MM-DD`. */
  requestDate: string;
  status: ReturnStatus;
  warehouseId: string;
};

export type ReturnFilter = {
  query: string;
  status: ReturnStatus | '';
  /** `YYYY-MM`, or '' for every month. */
  month: string;
  channel: ReturnChannel | '';
  warehouseId: string;
};

export const EMPTY_RETURN_FILTER: ReturnFilter = { query: '', status: '', month: '', channel: '', warehouseId: '' };

export type ReturnKpis = {
  total: number;
  pendingReview: number;
  /** Approved, whether or not the refund has been paid yet. */
  approved: number;
  /** Money actually refunded (refunded statuses only). */
  refundedPaise: number;
  rejected: number;
};

export type TimelineStep = { kind: TimelineKind; at: string };
export type TimelineKind = 'ISSUE_REPORTED' | 'RMA_CREATED' | 'ASSIGNED' | 'INSPECTION_PENDING' | 'APPROVED' | 'REJECTED';

export type IssueCategory = 'DAMAGED' | 'SPOILED' | 'WRONG_ITEM' | 'SHORT_QUANTITY';
export type Resolution = 'REFUND' | 'REPLACEMENT' | 'WALLET_CREDIT';

/** Everything design 34 shows. */
export type ReturnDetail = {
  rmaId: string;
  status: ReturnStatus;
  customerName: string;
  customerId: string;
  maskedMobile: string;
  orderId: string;
  orderDate: string;
  warehouseName: string;
  channel: ReturnChannel;
  paymentPaid: boolean;
  product: string;
  grade: string;
  purchasedKg: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  issueCategory: IssueCategory;
  reportedDate: string;
  description: string;
  evidenceCount: number;
  ticketId: string;
  returnQtyKg: number;
  resolution: Resolution;
  timeline: readonly TimelineStep[];
};

export const RETURN_STATUSES: readonly ReturnStatus[] = ['PENDING_REVIEW', 'APPROVED', 'APPROVED_REFUNDED', 'REFUNDED', 'PROCESSING', 'REJECTED'];
export const RETURN_CHANNELS: readonly ReturnChannel[] = ['B2B', 'HORECA', 'ONLINE', 'MARKET_SALE', 'DIRECT_SALE'];

export const RETURN_STATUS_BADGE: Readonly<Record<ReturnStatus, string>> = {
  PENDING_REVIEW: 'tohfa-badge-warning',
  APPROVED: 'tohfa-badge-success',
  APPROVED_REFUNDED: 'tohfa-badge-success',
  REFUNDED: 'tohfa-badge-success',
  PROCESSING: 'tohfa-badge-info',
  REJECTED: 'tohfa-badge-danger',
};

export const RETURN_STATUS_ICON: Readonly<Record<ReturnStatus, string>> = {
  PENDING_REVIEW: 'schedule',
  APPROVED: 'check_circle',
  APPROVED_REFUNDED: 'check_circle',
  REFUNDED: 'check_circle',
  PROCESSING: 'autorenew',
  REJECTED: 'cancel',
};

const APPROVED_GROUP: ReadonlySet<ReturnStatus> = new Set(['APPROVED', 'APPROVED_REFUNDED', 'REFUNDED']);
const REFUNDED_GROUP: ReadonlySet<ReturnStatus> = new Set(['APPROVED_REFUNDED', 'REFUNDED']);

export function returnKpis(rows: readonly ReturnRow[]): ReturnKpis {
  const k: ReturnKpis = { total: rows.length, pendingReview: 0, approved: 0, refundedPaise: 0, rejected: 0 };
  for (const r of rows) {
    if (r.status === 'PENDING_REVIEW') k.pendingReview += 1;
    if (r.status === 'REJECTED') k.rejected += 1;
    if (APPROVED_GROUP.has(r.status)) k.approved += 1;
    if (REFUNDED_GROUP.has(r.status)) k.refundedPaise += r.refundPaise;
  }
  return k;
}

export function filterReturns(rows: readonly ReturnRow[], f: ReturnFilter): ReturnRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (q === '' ||
        r.id.toLowerCase().includes(q) ||
        r.saleId.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.product.toLowerCase().includes(q)) &&
      (f.status === '' || r.status === f.status) &&
      (f.month === '' || r.requestDate.startsWith(f.month)) &&
      (f.channel === '' || r.channel === f.channel) &&
      (f.warehouseId === '' || r.warehouseId === f.warehouseId),
  );
}

/** Only a return still under review can be decided (BR-61: no path back once decided). */
export function canDecide(status: ReturnStatus): boolean {
  return status === 'PENDING_REVIEW';
}

export function decideReturn(status: ReturnStatus, decision: ReturnDecision): ReturnStatus {
  if (!canDecide(status)) throw new Error('INVALID_STATE_TRANSITION');
  return decision === 'approve' ? 'APPROVED' : 'REJECTED';
}

/** Distinct `YYYY-MM` request months, newest first. */
export function returnMonths(rows: readonly ReturnRow[]): string[] {
  return [...new Set(rows.map((r) => r.requestDate.slice(0, 7)))].sort().reverse();
}

function minusDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** The four intake steps every return goes through, stamped on its reported date. */
export function intakeTimeline(reportedDate: string): TimelineStep[] {
  return [
    { kind: 'ISSUE_REPORTED', at: `${reportedDate}T10:30` },
    { kind: 'RMA_CREATED', at: `${reportedDate}T10:30` },
    { kind: 'ASSIGNED', at: `${reportedDate}T10:35` },
    { kind: 'INSPECTION_PENDING', at: `${reportedDate}T10:40` },
  ];
}

/** Per-row facts the list does not carry; the mock (later the detail endpoint) supplies them. */
export type RowExtras = {
  customerId: string;
  maskedMobile: string;
  warehouseName: string;
  grade: string;
  unitPricePaise: number;
  purchasedKg: number;
  description: string;
};

/** Design 34's layout for a list row. The order was placed the day before the return was requested. */
export function detailFromRow(row: ReturnRow, extras: RowExtras): ReturnDetail {
  return {
    rmaId: row.id,
    status: row.status,
    customerName: row.customerName,
    customerId: extras.customerId,
    maskedMobile: extras.maskedMobile,
    orderId: row.saleId,
    orderDate: minusDays(row.requestDate, 1),
    warehouseName: extras.warehouseName,
    channel: row.channel,
    paymentPaid: true,
    product: row.product,
    grade: extras.grade,
    purchasedKg: extras.purchasedKg,
    unitPricePaise: extras.unitPricePaise,
    lineTotalPaise: extras.unitPricePaise * extras.purchasedKg,
    issueCategory: 'DAMAGED',
    reportedDate: row.requestDate,
    description: extras.description,
    evidenceCount: 2,
    ticketId: row.id.replace('RMA-', 'TKT-'),
    returnQtyKg: row.qtyKg,
    resolution: 'REFUND',
    timeline: [...intakeTimeline(row.requestDate), ...decisionStep(row.status, row.requestDate)],
  };
}

/** A decided return shows its decision as a fifth step. */
function decisionStep(status: ReturnStatus, date: string): TimelineStep[] {
  if (status === 'PENDING_REVIEW') return [];
  return [{ kind: status === 'REJECTED' ? 'REJECTED' : 'APPROVED', at: `${date}T15:00` }];
}

/** Apply a decision to a detail, appending the step. */
export function decideDetail(detail: ReturnDetail, decision: ReturnDecision, at: string): ReturnDetail {
  const status = decideReturn(detail.status, decision);
  return {
    ...detail,
    status,
    timeline: [...detail.timeline, { kind: status === 'REJECTED' ? 'REJECTED' : 'APPROVED', at }],
  };
}
