/**
 * BR-320 in the admin app: the order stock check (M5S05) and the Main
 * dashboard's "Stock Shortage" card read the server's figures and statuses.
 *
 * The screen never decides a shortage itself: the server applies the rule
 * (set aside for this order + free shelf, against ordered) and the app shows
 * its kg figures as integer grams. Hooks and JSX cannot render in this
 * plain-Node vitest, so the wiring is pinned by reading the sources, as
 * availability_entrypoints.test.ts does.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as ClientModule from '../../../shell/api/client';

vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof ClientModule>();
  return { ...actual, request: vi.fn(async () => ({})) };
});

import { request } from '../../../shell/api/client';
import { getOrderStockCheck, type StockCheckDto } from '../api/orders';
import { hasKey, t } from '../i18n';
import { makeCan } from '../permissions/can';
import { DEMO_ROLE_PERMISSIONS } from '../permissions/demoGrants';
import { STOCK_CHECK_AREA_CODE, isAreaAvailable, ordersRouteArea } from '../screens/warehouse/availability';
import { stockShortageHint, stockShortageTitle, toStockCheckView } from '../screens/warehouse/orders/stockCheckMappers';

const SRC = path.join(__dirname, '..', '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8').replace(/\r\n/g, '\n');
const ORDERS = 'roles/admin/screens/warehouse/orders';

const ORDER = '22222222-2222-4222-8222-222222222222';
const ITEM_A = '44444444-4444-4444-8444-444444444444';
const ITEM_B = '55555555-5555-4555-8555-555555555555';
const CROP = '66666666-6666-4666-8666-666666666666';

beforeEach(() => {
  vi.clearAllMocks();
});

function dto(overrides: Partial<StockCheckDto> = {}): StockCheckDto {
  return {
    orderId: ORDER,
    orderNumber: 'TOH-2026-000001',
    status: 'INSUFFICIENT',
    lines: [
      {
        orderItemId: ITEM_A,
        cropId: CROP,
        cropName: 'Carrot',
        grade: 'GRADE_1',
        orderedKg: '5.000',
        availableStockKg: '0.000',
        reservedKg: '5.000',
        availableKg: '5.000',
        shortageKg: '0.000',
        status: 'IN_STOCK',
      },
      {
        orderItemId: ITEM_B,
        cropId: CROP,
        cropName: 'Beans',
        grade: 'GRADE_2',
        orderedKg: '2.500',
        availableStockKg: '1.200',
        reservedKg: '0.300',
        availableKg: '1.500',
        shortageKg: '1.000',
        status: 'SHORTAGE',
      },
    ],
    ...overrides,
  };
}

describe('BR-320: getOrderStockCheck', () => {
  it('BR-320: GETs /admin/orders/{id}/stock-check with the order id encoded', async () => {
    await getOrderStockCheck(ORDER);
    const call = vi.mocked(request).mock.calls.at(-1);
    expect(call?.[0]).toBe(`/admin/orders/${ORDER}/stock-check`);
    expect((call?.[1] as { method: string }).method).toBe('GET');
  });
});

describe('BR-320: toStockCheckView (the server decides; the app shows)', () => {
  it('BR-320: shows each figure the server sent, in kg from integer grams', () => {
    const view = toStockCheckView(dto());
    expect(view.status).toBe('INSUFFICIENT');
    expect(view.lines[0]).toMatchObject({
      key: ITEM_A,
      ordered: t('unit.kg', { value: '5' }),
      available: t('unit.kg', { value: '5' }),
      reserved: t('unit.kg', { value: '5' }),
      freeShelf: t('unit.kg', { value: '0' }),
      short: false,
    });
    expect(view.lines[1]).toMatchObject({
      key: ITEM_B,
      cropName: 'Beans',
      ordered: t('unit.kg', { value: '2.5' }),
      available: t('unit.kg', { value: '1.5' }),
      shortage: t('unit.kg', { value: '1' }),
      reserved: t('unit.kg', { value: '0.3' }),
      freeShelf: t('unit.kg', { value: '1.2' }),
      short: true,
    });
    expect(view.shortLines.map((l) => l.key)).toEqual([ITEM_B]);
  });

  it('BR-320: an AVAILABLE order with every line IN_STOCK is all in stock', () => {
    const first = dto().lines[0]!;
    const view = toStockCheckView(dto({ status: 'AVAILABLE', lines: [first] }));
    expect(view.status).toBe('AVAILABLE');
    expect(view.shortLines).toEqual([]);
  });

  it('BR-320: never reads all-in-stock when a line says SHORTAGE (belt and braces)', () => {
    expect(toStockCheckView(dto({ status: 'AVAILABLE' })).status).toBe('INSUFFICIENT');
  });

  it('a figure that does not parse is no value, never 0', () => {
    const bad = { ...dto().lines[1]!, availableKg: 'abc' };
    expect(toStockCheckView(dto({ lines: [bad] })).lines[0]!.available).toBe(t('orders.noValue'));
  });
});

describe('BR-320: the dashboard Stock Shortage card', () => {
  it('BR-320: no value only while loading; 0 reads "no stock shortages"; singular and plural wording', () => {
    expect(stockShortageTitle(undefined)).toBe(t('ordersLive.dashboard.stockShortage', { count: t('orders.noValue') }));
    expect(stockShortageTitle(0)).toBe(t('ordersLive.dashboard.stockShortageNone'));
    expect(stockShortageTitle(1)).toBe(t('ordersLive.dashboard.stockShortageOne'));
    expect(stockShortageTitle(3)).toBe(t('ordersLive.dashboard.stockShortage', { count: '3' }));
    expect(stockShortageHint(0)).toBe(t('ordersLive.dashboard.stockShortageNoneHint'));
    expect(stockShortageHint(2)).toBe(t('ordersLive.dashboard.stockShortageHint'));
    for (const key of [
      'ordersLive.dashboard.stockShortage',
      'ordersLive.dashboard.stockShortageOne',
      'ordersLive.dashboard.stockShortageNone',
      'ordersLive.dashboard.stockShortageNoneHint',
    ]) {
      expect({ key, defined: hasKey(key) }).toEqual({ key, defined: true });
    }
  });

  it('BR-320: the Main dashboard reads stockShortageOrders from GET /admin/orders/summary (no hard-coded no-value)', () => {
    const data = read(`${ORDERS}/useOrdersData.ts`);
    expect(data).toMatch(/stockShortageOrders: summary\.data\?\.stockShortageOrders/);
    const flow = read(`${ORDERS}/OrdersFlow.tsx`);
    expect(flow).toMatch(/stockShortageOrders=\{totals\.stockShortageOrders\}/);
    const screen = read(`${ORDERS}/OrdersDashboardScreen.tsx`);
    expect(screen).toMatch(/stockShortageTitle\(stockShortageOrders\)/);
    expect(screen).not.toMatch(/stockShortage', \{ count: ADMIN_NO_VALUE \}/);
  });
});

describe('BR-320: the Stock Check route is live', () => {
  it('BR-320: M5S05 is gated on order.list.view_all, the permission its API enforces (Sub own, Main all)', () => {
    expect(STOCK_CHECK_AREA_CODE).toBe('order.list.view_all');
    expect(ordersRouteArea('M5S05')).toBe('orderStockCheck');
    expect(isAreaAvailable('orderStockCheck', makeCan(DEMO_ROLE_PERMISSIONS.SUB_WH_ADMIN))).toBe(true);
    expect(isAreaAvailable('orderStockCheck', makeCan(DEMO_ROLE_PERMISSIONS.MAIN_WH_ADMIN))).toBe(true);
    expect(isAreaAvailable('orderStockCheck', (code) => code !== STOCK_CHECK_AREA_CODE)).toBe(false);
    expect(isAreaAvailable('orderStockCheck', makeCan(null))).toBe(false);
  });

  it('BR-320: the route loads the stock check with the order and hands the view to the screen', () => {
    const flow = read(`${ORDERS}/OrdersFlow.tsx`);
    expect(flow).toMatch(/const stock = useOrderStockCheck\(warehouseId, orderId\);/);
    expect(flow).toMatch(/stock=\{stock\.stock\}/);
    const data = read(`${ORDERS}/useOrdersData.ts`);
    expect(data).toMatch(/getOrderStockCheck\(orderId \?\? '', signal\)/);
    expect(data).toMatch(/toStockCheckView\(query\.data\)/);
  });

  it('BR-320: the screen draws the server statuses and figures, not ADMIN_NO_VALUE placeholders', () => {
    const screen = read(`${ORDERS}/StockCheckScreen.tsx`);
    expect(screen).toMatch(/BR-320/);
    expect(screen).toMatch(/stock\.status === 'INSUFFICIENT'/);
    expect(screen).not.toMatch(/available: null/);
    expect(screen).not.toMatch(/shortage\.short', \{ qty: ADMIN_NO_VALUE \}/);
  });
});
