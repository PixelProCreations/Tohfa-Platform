/**
 * Screen-level pure helpers for the Purchase & Sales Orders views (no Angular, so plain-Node tests
 * cover them: test/purchase-sales-view.logic.test.ts). The API mapping is in purchase-sales.logic.ts.
 */
import {
  DASH,
  salesStatusView,
  type GoodsReceiptView,
  type OrderListStatus,
  type PurchaseOrderDetail,
  type PurchaseOrderStatus,
  type SalesChannel,
  type StatusTone,
} from './purchase-sales.logic';

export type OrdersTab = 'Purchase' | 'Sales';
export type ChannelChip = 'ALL' | SalesChannel;

/** Mobile's chips, in its order. DIRECT has no chip there: those orders appear under All. */
export const SALES_CHANNEL_CHIPS: readonly ChannelChip[] = ['ALL', 'ONLINE', 'MARKET', 'B2B', 'HORECA'];

export const PURCHASE_STATUS_OPTIONS: readonly PurchaseOrderStatus[] = [
  'ISSUED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
];

export const SALES_STATUS_OPTIONS: readonly OrderListStatus[] = [
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PACKED',
  'READY_FOR_PICKUP',
  'DISPATCHED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'PICKED_UP',
  'CANCELLED',
  'RETURNED',
];

/**
 * `?tab=`: Sales only for a caller who may list sales orders; anything else (old `All` links) is
 * Purchase, except for a caller who may see only sales orders.
 */
export function tabFromParam(tab: unknown, canViewSales: boolean, canViewPurchases = true): OrdersTab {
  return canViewSales && (tab === 'Sales' || !canViewPurchases) ? 'Sales' : 'Purchase';
}

/** The API answers 422 when `from` is later than `to` (BR-122). Blank bounds are open. */
export function isDateRangeValid(from: string, to: string): boolean {
  return from === '' || to === '' || from <= to;
}

/** The module's status pill class for a mapped tone. */
export function toneClass(tone: StatusTone): string {
  switch (tone) {
    case 'amber':
      return 'status-pending-packing';
    case 'blue':
      return 'status-ready';
    case 'green':
      return 'status-completed';
    case 'red':
      return 'status-cancelled';
    case 'muted':
      return 'status-new';
  }
}

/** Orders carry only the warehouse id; an id the warehouse list does not name shows the dash. */
export function warehouseName(id: string | null, names: ReadonlyMap<string, string>): string {
  return id === null ? DASH : (names.get(id) ?? DASH);
}

/** Mobile offers "View Payout" only on a fully received order. */
export function hasPayoutView(status: string): boolean {
  return status === 'RECEIVED' || status === 'FULLY_RECEIVED';
}

// ─── GET /admin/orders/summary ──────────────────────────────────────────────

export interface OrderSummaryCounts {
  total: number;
  byStatus: Readonly<Record<string, number>>;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function parseOrderSummary(body: unknown): OrderSummaryCounts | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const { total, byStatus } = body as { total?: unknown; byStatus?: unknown };
  if (!isCount(total) || typeof byStatus !== 'object' || byStatus === null) return undefined;
  const counts: Record<string, number> = {};
  for (const [status, n] of Object.entries(byStatus)) if (isCount(n)) counts[status] = n;
  return { total, byStatus: counts };
}

export const SALES_KPI_STATUSES = ['CONFIRMED', 'READY_FOR_PICKUP', 'DELIVERED'] as const;

export interface SalesKpi {
  /** null is every order. */
  status: OrderListStatus | null;
  label: string;
  value: string;
}

/** A status the summary omits has no orders; a summary that did not load is the dash, never zero. */
export function salesKpis(counts: OrderSummaryCounts | null, allLabel: string): SalesKpi[] {
  const show = (n: number): string => (counts === null ? DASH : String(n));
  return [
    { status: null, label: allLabel, value: show(counts?.total ?? 0) },
    ...SALES_KPI_STATUSES.map((status) => ({
      status,
      label: salesStatusView(status).label,
      value: show(counts?.byStatus[status] ?? 0),
    })),
  ];
}

// ─── Purchase order detail ──────────────────────────────────────────────────

export interface ActivityEntry {
  day: string;
  kind: 'issued' | 'receipt' | 'shortClosed';
  ref: string;
}

/** Only events the API dates; mobile's fixed "09:00 - System" stamp is not real data and is left out. */
export function purchaseActivity(po: PurchaseOrderDetail): ActivityEntry[] {
  const entries: ActivityEntry[] = [{ day: po.dateLabel, kind: 'issued', ref: po.poNumber }];
  for (const r of po.receipts) entries.push({ day: r.receivedDay, kind: 'receipt', ref: r.grnNumber });
  if (po.shortClosedDay !== null) entries.push({ day: po.shortClosedDay, kind: 'shortClosed', ref: po.poNumber });
  return entries;
}

/** The chosen receipt, else the first (mobile shows only the first), else null. */
export function pickReceipt(receipts: readonly GoodsReceiptView[], id: string | null): GoodsReceiptView | null {
  return receipts.find((r) => r.id === id) ?? receipts[0] ?? null;
}
