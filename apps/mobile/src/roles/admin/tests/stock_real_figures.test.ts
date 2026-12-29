/**
 * Phone test of 26 Dec 2026, first batch: pages that drew typed-in stock, a
 * channel split that said "updated" without saving (BR-12, BR-166), and top-up
 * balances that were the same for every customer. The figures are decided by
 * tested pure functions; the wiring is pinned by reading the source, because
 * the inventory screens are not rendered in this plain-Node vitest.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AdminWalletTransactionItemDto } from '../api/walletAdmin';
import {
  allocationConfigBody,
  allocationSplitView,
  splitDraftOf,
  splitDraftTotalHundredths,
} from '../screens/warehouse/inventory/mappers';
import { topUpHistoryKpis, toTopUpHistoryRow } from '../screens/warehouse/wallet-cashtopup/mappers';

const ROOT = path.join(__dirname, '..', 'screens');
const code = (file: string) =>
  fs
    .readFileSync(path.join(ROOT, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const CONFIG = {
  effectiveFrom: '2026-01-01',
  channels: [
    { channel: 'ONLINE' as const, percentage: 70 },
    { channel: 'LIVE_MARKET' as const, percentage: 10 },
    { channel: 'RESERVE' as const, percentage: 10 },
    { channel: 'BUFFER' as const, percentage: 10 },
  ],
};

describe('BR-12: the channel split form', () => {
  it('BR-12: opens on the configured split, totalling 100, with no invented HORECA or B2B share', () => {
    const draft = splitDraftOf(allocationSplitView(CONFIG));
    expect(draft).toEqual({ online: '70', liveMarket: '10', reserve: '10', buffer: '10' });
    expect(splitDraftTotalHundredths(draft)).toBe(10_000);
  });

  it('BR-12: is empty, never a sample split, while the configuration is not known', () => {
    const draft = splitDraftOf(allocationSplitView(undefined));
    expect(draft).toEqual({ online: '', liveMarket: '', reserve: '', buffer: '' });
    expect(allocationConfigBody(draft, { effectiveFrom: '2026-12-29' })).toBeNull();
  });

  it('BR-12: builds no request for a split that does not total exactly 100', () => {
    const draft = { online: '70', liveMarket: '10', reserve: '10', buffer: '9' };
    expect(allocationConfigBody(draft, { effectiveFrom: '2026-12-29' })).toBeNull();
    expect(allocationConfigBody({ ...draft, buffer: '11' }, { effectiveFrom: '2026-12-29' })).toBeNull();
    expect(allocationConfigBody({ ...draft, buffer: '1.0.0' }, { effectiveFrom: '2026-12-29' })).toBeNull();
  });

  it('BR-166: sends all four buckets for the chosen warehouse, crop and grade', () => {
    const draft = { online: '62.5', liveMarket: '17.5', reserve: '10', buffer: '10' };
    expect(
      allocationConfigBody(draft, { effectiveFrom: '2026-12-29', warehouseId: 'w1', cropId: 'c1', grade: 'GRADE_1' }),
    ).toEqual({
      effectiveFrom: '2026-12-29',
      warehouseId: 'w1',
      cropId: 'c1',
      grade: 'GRADE_1',
      channels: [
        { channel: 'ONLINE', percentage: 62.5 },
        { channel: 'LIVE_MARKET', percentage: 17.5 },
        { channel: 'RESERVE', percentage: 10 },
        { channel: 'BUFFER', percentage: 10 },
      ],
    });
  });

  it('BR-12: the screen reports success only from the save callback', () => {
    const source = code('warehouse/inventory/StockAllocationDashboardScreen.tsx');
    expect(source).toMatch(/onUpdateSplit/);
    expect(source).not.toMatch(/: '(10|30)'/);
    expect(source).not.toMatch(/updated successfully|Channel split updated/);
  });
});

describe('the stock pages draw the server stock, never typed-in rows', () => {
  it.each(['warehouse/inventory/InventoryDashboardScreen.tsx', 'warehouse/inventory/StockListScreen.tsx'])('%s', (file) => {
    const source = code(file);
    expect(source).not.toMatch(/\d\s?KG\b/);
    expect(source).not.toMatch(/Tomato|Carrot|Beetroot|Spinach|Coonoor/);
    expect(source).toMatch(/queryViewState\(/);
    expect(source).toMatch(/cropId: \w+\.cropId, grade: \w+\.grade/);
  });

  it('the all-warehouses home keeps the design sections, drawn from the live overview', () => {
    const source = code('warehouse/inventory/AllWarehousesDashboard.tsx');
    expect(source).toMatch(/useMainInventoryOverview\(/);
    expect(source).toMatch(/<MainInventoryDashboard/);
    expect(source).not.toMatch(/\d\s?KG\b|WH-|fixtures/);
  });

  it('no admin shell hands the inventory flow a warehouse code in place of a uuid', () => {
    expect(code('dashboard/SuperAdminDashboardScreen.tsx')).not.toMatch(/SUPER_ADMIN_WAREHOUSE_OPTIONS/);
  });

  it('Main: tapping a warehouse opens the stock of that warehouse', () => {
    const source = code('dashboard/MainWarehouseAdminDashboardScreen.tsx');
    expect(source).toMatch(/onOpenWarehouse=\{openWarehouseStock\}/);
  });
});

describe('Super Admin offers no Add Warehouse (BR-23b, owner decision)', () => {
  it('has no form that says a warehouse was created', () => {
    expect(code('dashboard/SuperAdminDashboardScreen.tsx')).not.toMatch(/AddWarehouseProfileScreen|add_profile|onPlusAction/);
  });
});

describe('top-up balances come from the ledger row', () => {
  const ITEM: AdminWalletTransactionItemDto = {
    id: 'a',
    walletId: 'b',
    customerId: 'c',
    customerName: 'Asha',
    txnType: 'TOPUP_CASH',
    txnCode: 'TXN-1',
    amount: '500.00',
    balanceAfter: '1250.50',
    refType: null,
    refId: null,
    fiscalCashTag: 'FT-1',
    warehouseId: null,
    performedBy: null,
    performedAt: '2026-12-26T05:00:00.000Z',
    remarks: null,
    status: 'COMPLETED',
  };

  it('shows the balance after the row, and that balance less the top-up as the previous one', () => {
    const row = toTopUpHistoryRow(ITEM);
    expect(row.newBalance).toMatch(/1,250\.50/);
    expect(row.previousBalance).toMatch(/750\.50/);
  });

  it('leaves the balances out when the server sent an unreadable one', () => {
    const row = toTopUpHistoryRow({ ...ITEM, balanceAfter: 'x' });
    expect(row.newBalance).toBeUndefined();
    expect(row.previousBalance).toBeUndefined();
  });

  it('counts today, this month and this month\'s cash from the rows', () => {
    const rows = [
      { ...ITEM, performedAt: '2026-12-29T05:00:00.000Z' },
      { ...ITEM, performedAt: '2026-12-28T19:00:00.000Z', txnType: 'TOPUP_DIGITAL' as const },
      { ...ITEM, performedAt: '2026-12-02T05:00:00.000Z', amount: '250.25' },
      { ...ITEM, performedAt: '2026-11-20T05:00:00.000Z' },
    ];
    // 28 Dec 19:00 UTC is already 29 Dec in India.
    const kpis = topUpHistoryKpis(rows, true, '2026-12-29', undefined);
    expect(kpis).toMatchObject({ today: '2', thisMonth: '3' });
    expect(kpis.cashCollected).toMatch(/750\.25/);
  });

  it("counts only the admin's own warehouse, as the list does", () => {
    const at = '2026-12-29T05:00:00.000Z';
    const rows = [
      { ...ITEM, performedAt: at, warehouseId: 'w1' },
      { ...ITEM, performedAt: at, warehouseId: 'w2' },
    ];
    const kpis = topUpHistoryKpis(rows, false, '2026-12-29', 'w1');
    expect(kpis).toMatchObject({ today: '1', thisMonth: '1' });
    expect(kpis.cashCollected).toMatch(/500/);
  });

  it('shows the dash when the loaded rows may not be all of them', () => {
    const rows = [{ ...ITEM, performedAt: '2026-12-29T05:00:00.000Z' }];
    expect(topUpHistoryKpis(rows, true, '2026-12-29', undefined)).toEqual({ today: '—', thisMonth: '—', cashCollected: '—' });
    expect(topUpHistoryKpis(undefined, false, '2026-12-29', undefined).today).toBe('—');
  });

  it('no typed-in balance or staff name is left', () => {
    const source = code('warehouse/wallet-cashtopup/TopUpHistoryScreen.tsx');
    expect(source).not.toMatch(/₹\d|sampleProcessedBy|fixtures/);
    expect(source).toMatch(/useWalletWarehouseScopes\(/);
  });
});
