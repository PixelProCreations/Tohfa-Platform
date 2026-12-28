/** Which request each report makes. Pure, so the exact paths and queries are tested. */
import type { ReportRange } from './reports-periods.logic';

/** The reports, in the order the hub shows their figures. */
export const REPORT_PARTS = ['sales', 'inventory', 'receiving', 'customers', 'cashTopups', 'revenue', 'expenses', 'returns'] as const;
export type ReportPart = (typeof REPORT_PARTS)[number];

/** The values GET /admin/reports/sales accepts. */
export const SALES_CHANNELS = ['ONLINE', 'MARKET', 'HORECA', 'B2B'] as const;
/** '' is every channel. */
export type SalesChannel = (typeof SALES_CHANNELS)[number] | '';

const ADMIN = '/v1/admin';
const PATH: Readonly<Record<ReportPart, string>> = {
  sales: `${ADMIN}/reports/sales`,
  inventory: `${ADMIN}/reports/inventory`,
  receiving: `${ADMIN}/reports/receiving`,
  customers: `${ADMIN}/reports/customers`,
  cashTopups: `${ADMIN}/reports/cash-topups`,
  returns: `${ADMIN}/reports/returns`,
  revenue: `${ADMIN}/finance/reports/revenue`,
  expenses: `${ADMIN}/finance/reports/expenses`,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ReportFilters {
  range: ReportRange;
  /** '' is every warehouse the caller may see; the server confines it again (BR-64). */
  warehouseId: string;
  channel?: SalesChannel;
}

export interface ReportRequest {
  path: string;
  query: Record<string, string>;
}

/**
 * The inventory report is a snapshot, so it takes no dates. Mobile sends the finance reports no warehouse, and their
 * views say "every warehouse you can access".
 */
export function reportRequest(part: ReportPart, { range, warehouseId, channel }: ReportFilters): ReportRequest {
  const dates = { from: range.from, to: range.to };
  const warehouse: Record<string, string> = UUID.test(warehouseId) ? { warehouseId } : {};
  const path = PATH[part];
  switch (part) {
    case 'revenue':
    case 'expenses':
      return { path, query: dates };
    case 'inventory':
      return { path, query: warehouse };
    case 'sales':
      return { path, query: { ...dates, ...warehouse, ...(channel ? { channel } : {}) } };
    default:
      return { path, query: { ...dates, ...warehouse } };
  }
}

export function alertDismissPath(itemKey: string): string {
  return `${ADMIN}/alerts/${encodeURIComponent(itemKey)}/dismiss`;
}
