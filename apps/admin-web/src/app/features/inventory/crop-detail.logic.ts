/**
 * Pure logic behind Inventory → crop detail. No Angular imports, so it is unit-tested directly
 * (apps/admin-web/test/crop-detail.logic.test.ts).
 *
 * Quantities are summed as integer grams (see inventory-dashboard.logic), never as floats.
 */
import {
  classifyStock,
  formatKg,
  parseKgToGrams,
  type BatchLike,
  type StockStatus,
  type StockThresholds,
} from './inventory-dashboard.logic';

export interface WarehouseStock {
  warehouseId: string;
  warehouseName: string;
  stockGrams: number;
  /** Share of the crop's total, 2 decimals — a bar width only, never a quantity. */
  sharePercent: number;
  status: StockStatus;
}

const SEVERITY: Readonly<Record<StockStatus, number>> = {
  LOW_STOCK: 0,
  REORDER_SOON: 1,
  IN_STOCK: 2,
  NOT_CONFIGURED: 3,
};

/** ACTIVE batches summed per warehouse (all grades the caller passed), largest first. */
export function stockByWarehouse(
  batches: readonly BatchLike[],
  warehouseNames: ReadonlyMap<string, string>,
  thresholds: StockThresholds,
): WarehouseStock[] {
  const grams = new Map<string, number>();
  for (const b of batches) {
    if (b.status !== 'ACTIVE') continue;
    const g = parseKgToGrams(b.qtyAvailableKg ?? b.qtyAvailable) ?? 0;
    grams.set(b.warehouseId, (grams.get(b.warehouseId) ?? 0) + g);
  }
  const total = [...grams.values()].reduce((a, g) => a + g, 0);
  return [...grams]
    .map(([warehouseId, g]) => ({
      warehouseId,
      warehouseName: warehouseNames.get(warehouseId) ?? warehouseId,
      stockGrams: g,
      sharePercent: total > 0 ? Math.round((g * 10_000) / total) / 100 : 0,
      status: classifyStock(g, thresholds),
    }))
    .sort((a, b) => b.stockGrams - a.stockGrams || a.warehouseName.localeCompare(b.warehouseName));
}

/**
 * The crop's headline status: the most severe warehouse status (one low warehouse is worth an
 * alert). With no stock at all it is the classification of zero.
 */
export function overallStatus(rows: readonly WarehouseStock[], thresholds: StockThresholds): StockStatus {
  if (rows.length === 0) return classifyStock(0, thresholds);
  // NOT_CONFIGURED is the least severe, so it is the neutral starting point.
  return rows.reduce<StockStatus>(
    (worst, r) => (SEVERITY[r.status] < SEVERITY[worst] ? r.status : worst),
    'NOT_CONFIGURED',
  );
}

/** Latest `receivedOn` (YYYY-MM-DD) of the ACTIVE batches; null when there are none. */
export function latestReceivedOn(batches: readonly BatchLike[]): string | null {
  let latest: string | null = null;
  for (const b of batches) {
    if (b.status === 'ACTIVE' && (latest === null || b.receivedOn > latest)) latest = b.receivedOn;
  }
  return latest;
}

/**
 * The batches whose ledger is read for the history, most recently received first. The ledger has
 * no crop filter (spec gap), so the page reads one batch at a time and caps how many.
 */
export function historyBatches<T extends BatchLike>(batches: readonly T[], max: number): T[] {
  return [...batches].sort((a, b) => b.receivedOn.localeCompare(a.receivedOn)).slice(0, max);
}

/** A ledger row in either the spec shape (`txnType`, `qtyDeltaKg`, `performedAt`) or the legacy one. */
export interface LedgerLike {
  id: string;
  batchId: string;
  warehouseId: string;
  txnType?: string | undefined;
  movementType?: string | undefined;
  qtyDeltaKg?: string | undefined;
  qtyDelta?: string | undefined;
  performedAt?: string | undefined;
  createdAt?: string | undefined;
  refType?: string | null | undefined;
  refId?: string | null | undefined;
  createdByName?: string | null | undefined;
}

export interface Movement {
  id: string;
  /** ISO date-time. */
  at: string;
  type: string;
  warehouseId: string;
  warehouseName: string;
  deltaGrams: number | null;
  refType: string | null;
  refId: string | null;
  by: string | null;
}

/** Normalizes ledger rows, drops duplicate ids, newest first. */
export function normalizeMovements(
  entries: readonly LedgerLike[],
  warehouseNames: ReadonlyMap<string, string>,
): Movement[] {
  const byId = new Map<string, Movement>();
  for (const e of entries) {
    if (byId.has(e.id)) continue;
    byId.set(e.id, {
      id: e.id,
      at: e.performedAt ?? e.createdAt ?? '',
      type: e.txnType ?? e.movementType ?? '',
      warehouseId: e.warehouseId,
      warehouseName: warehouseNames.get(e.warehouseId) ?? e.warehouseId,
      deltaGrams: parseKgToGrams(e.qtyDeltaKg ?? e.qtyDelta),
      refType: e.refType ?? null,
      refId: e.refId ?? null,
      by: e.createdByName ?? null,
    });
  }
  return [...byId.values()].sort((a, b) => b.at.localeCompare(a.at));
}

/** Grams → signed kg text: `+50`, `-20`, `0`; null when the quantity was unreadable. */
export function signedKg(grams: number | null): string | null {
  if (grams === null) return null;
  return grams > 0 ? `+${formatKg(grams)}` : formatKg(grams);
}

export type MovementTone = 'success' | 'warning' | 'info' | 'danger' | 'neutral' | 'purple';

/** `StockTxnType` (docs/openapi.yaml) → badge tone. Colour means status: inflows vs outflows. */
const MOVEMENT_TONE: Readonly<Record<string, MovementTone>> = {
  ADJUSTMENT: 'success',
  RECEIPT: 'warning',
  TRANSFER_IN: 'info',
  RETURN_IN: 'info',
  TRANSFER_OUT: 'purple',
  SALE: 'danger',
  WASTAGE: 'danger',
  RESERVATION: 'neutral',
  RELEASE: 'neutral',
};

export function movementTone(type: string): MovementTone {
  return MOVEMENT_TONE[type] ?? 'neutral';
}

/**
 * A short reference for the Reference column. `StockLedgerEntry` carries only `refType` + the
 * referenced row's uuid (no human-readable number — spec gap), so the label is a type prefix plus
 * the first eight characters of that id. Unknown types use the `REF` prefix.
 */
export function referenceLabel(
  refType: string | null,
  refId: string | null,
  prefixes: Readonly<Record<string, string>>,
): string | null {
  if (refId === null || refId === '') return null;
  const prefix = (refType !== null ? prefixes[refType] : undefined) ?? 'REF';
  return `${prefix}-${refId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

export type Period = 'ALL' | '7D' | '30D' | '90D';

const PERIOD_DAYS: Readonly<Record<Exclude<Period, 'ALL'>, number>> = { '7D': 7, '30D': 30, '90D': 90 };
const DAY_MS = 86_400_000;

/** The ledger `from` bound (ISO date-time) for a period; null for All Time. */
export function periodStart(period: Period, now: Date): string | null {
  if (period === 'ALL') return null;
  return new Date(now.getTime() - PERIOD_DAYS[period] * DAY_MS).toISOString();
}
