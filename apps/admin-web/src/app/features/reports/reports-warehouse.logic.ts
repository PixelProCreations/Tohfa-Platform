/** Warehouse Operations (mobile WarehouseOpsReportScreen): capacity, transfers and stock are live, the rest dashes. */
import { NO_VALUE } from '../audits/audits-dates.logic';
import { formatKg, parseKgToGrams } from '../inventory/inventory-dashboard.logic';
import type { Kpi } from './reports-data.logic';
import { rt } from './reports.strings';
import type { WarehouseCapacityDto } from './reports.types';

export interface PendingTransfers {
  pendingApproval: number;
  inTransit: number;
}

export interface StockCounts {
  crops: number;
  batches: number;
}

const GRAMS_PER_TENTH_TONNE = 100_000;

/** Tonnes to one decimal, rounded half up from integer grams. */
function tonnes(grams: number | null): string {
  if (grams === null) return NO_VALUE;
  const tenths = Math.round(grams / GRAMS_PER_TENTH_TONNE);
  return rt('reports.web.ops.tonnes', { value: `${Math.trunc(tenths / 10)}.${tenths % 10}` });
}

export function capacityText(capacityKg: string | null | undefined): string {
  return tonnes(parseKgToGrams(capacityKg));
}

/** A dash when a warehouse has no capacity set: the sum of the others would read as the whole. */
export function totalCapacity(warehouses: readonly { capacityKg?: string | null }[]): string {
  let total = 0;
  for (const warehouse of warehouses) {
    const grams = parseKgToGrams(warehouse.capacityKg);
    if (grams === null) return NO_VALUE;
    total += grams;
  }
  return warehouses.length === 0 ? NO_VALUE : tonnes(total);
}

export function opsKpis(transfers: PendingTransfers | undefined, batches: number | undefined): Kpi[] {
  return [
    { id: 'turnover', label: rt('reports.web.ops.kpi.turnover'), value: NO_VALUE },
    { id: 'receiving', label: rt('reports.web.ops.kpi.receiving'), value: NO_VALUE },
    { id: 'rejection', label: rt('reports.web.ops.kpi.rejection'), value: NO_VALUE },
    {
      id: 'transfers',
      label: rt('reports.web.ops.kpi.transfers'),
      value: transfers === undefined ? NO_VALUE : String(transfers.pendingApproval + transfers.inTransit),
      sub: rt('reports.web.ops.activeBatches', { count: batches ?? NO_VALUE }),
    },
  ];
}

/** The card of one selected warehouse. */
export function telemetryRows(capacity: WarehouseCapacityDto | undefined, stock: StockCounts | undefined): { id: string; label: string; value: string }[] {
  const used = parseKgToGrams(capacity?.usedKg);
  const share = capacity?.utilizationPercent ?? null;
  return [
    {
      id: 'stock',
      label: rt('reports.web.ops.currentStock'),
      value: used === null ? NO_VALUE : rt('reports.web.ops.stock', { qty: formatKg(used), share: share === null ? NO_VALUE : `${share}%` }),
    },
    { id: 'storage', label: rt('reports.web.ops.storage'), value: NO_VALUE },
    { id: 'lots', label: rt('reports.web.ops.gradedLots'), value: stock === undefined ? NO_VALUE : rt('reports.web.ops.lots', { ...stock }) },
    { id: 'dispatch', label: rt('reports.web.ops.dispatch'), value: NO_VALUE },
  ];
}
