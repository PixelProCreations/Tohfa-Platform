/**
 * Design samples still in use:
 *  - WALLET_WAREHOUSES / warehouseNameOf: sales-direct, staff-attendance,
 *    storage-ops, receiving-qc, reports and finance-expenses fixtures, and
 *    the wallet screens' warehouse picker default.
 *  - sampleProcessedBy: the "processed by" label Top-Up History puts on a
 *    row opened as a record (the ledger row carries no staff name).
 * Top-Up History and Wallet Needs Attention read the server now
 * (GET /admin/wallets/transactions and /flagged); their former sample rows
 * are gone. The live wallet flow (hub, wizard, customer wallet, transaction
 * detail) imports nothing from here (tests/cash_topup_wiring.test.ts pins
 * that). The ids are seed codes, not uuids, so none of this can ever reach
 * the API.
 *
 * The BR-19 cash top-up cap is NOT here: it lives in config/businessThresholds
 * (mirroring system_config.cash_topup_cap).
 */
import type { WarehouseScope } from './types';

/** The four warehouses (seed 001). Main's wallet grants cover all of them. */
export const WALLET_WAREHOUSES: readonly WarehouseScope[] = [
  { warehouseId: 'WH-OOTY', warehouseName: 'Ooty Warehouse' },
  { warehouseId: 'WH-COON', warehouseName: 'Coonoor Warehouse' },
  { warehouseId: 'WH-KOTA', warehouseName: 'Kotagiri Warehouse' },
  { warehouseId: 'WH-GUDA', warehouseName: 'Gudalur Market Warehouse' },
];

/** Display name of a warehouse id (falls back to the id). */
export function warehouseNameOf(warehouseId: string | undefined): string {
  if (warehouseId === undefined) return '';
  return WALLET_WAREHOUSES.find((w) => w.warehouseId === warehouseId)?.warehouseName ?? warehouseId;
}

/** Who processed a demo top-up: the Sub twin said SWA, the Main twin MWA. */
export function sampleProcessedBy(scope: WarehouseScope): string {
  return scope.warehouseId === undefined ? 'MWA – Suresh' : 'SWA – Suresh';
}
