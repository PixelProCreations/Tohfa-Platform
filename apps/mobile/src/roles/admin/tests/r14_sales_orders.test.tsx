/**
 * Review 23 Dec 2026, C3 and C7: the Purchase & Sales Orders list filters on
 * real values, and a sales order shows its own payment, dates and history.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';

vi.mock('react-native', async () => (await import('./r14_mocks')).rnMock());
vi.mock('react-native-svg', async () => (await import('./r14_mocks')).svgMock());
vi.mock('@tohfa/mobile-ui', async () => (await import('./r14_mocks')).uiMock());
const http = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../../shell/api/client', async (orig) => ({ ...(await orig<object>()), request: http.request }));

import { makeCan } from '../permissions/can';
import { PurchaseSalesOrdersScreen } from '../screens/sales/PurchaseSalesOrdersScreen';
import { hardwareBack, pressId, pressText } from './r14_mocks';
import { allText, mount } from './w1_harness';

const W1 = '77777777-7777-4777-8777-777777777771';
const W2 = '77777777-7777-4777-8777-777777777772';
const SO = '88888888-8888-4888-8888-888888888888';
const po = (id: string, over: object) => ({
  id, poNumber: `PO-${id}`, farmerId: 'f', warehouseId: W1, grade: 'GRADE_1', quantityKg: '10.000', pricePerKg: '40.00', totalAmount: '400.00',
  status: 'ISSUED', issuedAt: '2026-12-10T05:00:00Z', farmerName: 'Selvi R', cropName: 'Carrot', ...over,
});
const PAGE = { nextCursor: null, hasMore: false };
const POS = [po('1', {}), po('2', { status: 'CANCELLED', farmerName: 'Murugan', cropName: 'Beetroot' })];
const order = {
  id: SO, orderNumber: 'ORD-55', status: 'CONFIRMED', channel: 'ONLINE', fulfillmentType: 'HOME_DELIVERY', warehouseId: W1, itemCount: 1,
  totalAmount: '250.00', paymentStatus: 'PENDING', deliveryDate: '2026-12-29', placedAt: '2026-12-21T05:15:00Z', customerName: 'Priya',
};
let paymentStatus = 'PENDING';
const detail = () => ({
  id: SO, orderNumber: 'ORD-55', channel: 'ONLINE', status: 'CONFIRMED', fulfilmentType: 'DELIVERY', paymentMethod: 'CASH', paymentStatus,
  warehouse: { id: W1, name: 'Coonoor Hub' },
  buyer: { kind: 'CUSTOMER', customerId: 'c', customerCode: 'CUS-9', name: 'Priya', mobileMasked: '******1234' },
  items: [{ productId: 'p', name: 'Carrot', grade: 'GRADE_1', qtyKg: '5.000', unitPrice: '50.00', gstRate: '0.00', gstAmount: '0.00', lineTotal: '250.00' }],
  totals: { subtotal: '250.00', deliveryFee: '0.00', discount: '0.00', gst: '0.00', total: '250.00' },
  invoice: null,
  fulfilment: { deliveryDate: '2026-12-29', deliverySlot: null, otpRequired: false, otpVerifiedAt: null },
  timeline: [{ fromStatus: null, toStatus: 'CONFIRMED', at: '2026-12-21T05:16:00Z' }],
  placedAt: '2026-12-21T05:15:00Z', packedAt: null, completedAt: null, cancelledAt: null,
});
const paths = () => http.request.mock.calls.map((c) => String(c[0]));
const can = makeCan(['purchase.order.view', 'order.list.view_all', 'warehouse.all.view']);
const open = () => mount(<PurchaseSalesOrdersScreen can={can} onBack={() => undefined} />);

beforeEach(() => {
  paymentStatus = 'PENDING';
  http.request.mockReset();
  http.request.mockImplementation(async (path: string) => {
    if (path.startsWith(`/admin/orders/${SO}`)) return detail();
    if (path.startsWith('/admin/orders')) return { items: [order], page: PAGE };
    if (path.startsWith('/admin/purchase-orders')) return { items: POS, page: PAGE };
    if (path.includes('warehouses')) return { items: [{ id: W1, code: 'A', name: 'Coonoor Hub' }, { id: W2, code: 'B', name: 'Ooty Store' }], page: PAGE, total: 2 };
    throw new Error(`unexpected ${path}`);
  });
});

describe('C3: sales order detail', () => {
  async function openSale() {
    const tree = await open();
    await pressText(tree, 'Sales');
    await pressText(tree, 'View Order');
    return tree;
  }
  it('an unpaid order is not shown as paid, and its dates are its own', async () => {
    const text = allText(await openSale());
    expect(paths().some((p) => p.startsWith(`/admin/orders/${SO}`))).toBe(true);
    for (const s of ['Pending', 'Cash', 'CUS-9', 'Coonoor Hub', '21 Dec 2026']) expect(text, s).toContain(s);
    for (const s of ['₹0.00', 'Payment updated: Paid', '11:00', '10:10', '10:00', 'Recorded method', '2026-12-29,']) expect(text, s).not.toContain(s);
    const lines = text.split('\n');
    expect(lines[lines.indexOf('Amount paid') + 1]).toBe('—');
    expect(lines[lines.indexOf('Amount pending') + 1]).toBe('—');
    expect(lines[lines.indexOf('Order date and time') + 1]).toContain('21 Dec');
  });
  it('a paid order shows its total as paid and nothing pending', async () => {
    paymentStatus = 'PAID';
    const lines = allText(await openSale()).split('\n');
    expect(lines[lines.indexOf('Amount paid') + 1]).toBe('₹250');
    expect(lines[lines.indexOf('Amount pending') + 1]).toBe('₹0');
  });
  it('Android back returns to the list', async () => {
    const tree = await openSale();
    expect(await hardwareBack()).toBe(true);
    expect(allText(tree)).toContain('View Order');
  });
});

describe('C7: purchase order list and filters', () => {
  it('a cancelled order says cancelled, not open', async () => {
    const lines = allText(await open()).split('\n');
    expect(lines[lines.indexOf('PO-2') + 1]).toBe('Cancelled');
  });
  it('offers the farmers, products and warehouses that exist, and narrows the list', async () => {
    const tree = await open();
    await pressId(tree, 'poFilter.open');
    await pressId(tree, 'poFilter.farmer');
    expect(allText(tree)).not.toMatch(/Option 5|HORECA/);
    await pressId(tree, 'poFilter.option.Murugan');
    await pressId(tree, 'poFilter.product');
    expect(allText(tree)).toContain('Beetroot');
    expect(allText(tree)).not.toMatch(/Cabbage|Tomato/);
    await pressId(tree, 'poFilter.product');
    await pressId(tree, 'poFilter.warehouse');
    expect(allText(tree)).toContain('Ooty Store');
    expect(allText(tree)).not.toContain('Kotagiri');
    await pressId(tree, 'poFilter.warehouse');
    await pressId(tree, 'poFilter.apply');
    expect(allText(tree)).toContain('PO-2');
    expect(allText(tree)).not.toContain('PO-1');
  });
  it('warehouse, status and "date on or after" reach the server', async () => {
    const tree = await open();
    await pressId(tree, 'poFilter.open');
    await pressId(tree, 'poFilter.warehouse');
    await pressId(tree, `poFilter.option.${W2}`);
    await pressId(tree, 'poFilter.status');
    await pressId(tree, 'poFilter.option.CANCELLED');
    await pressId(tree, 'poFilter.date');
    const now = new Date(Date.now() + 330 * 60000);
    const month = now.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' });
    expect(allText(tree)).toContain(`${month} ${now.getUTCFullYear()}`.split(' ')[0]);
    expect(allText(tree)).not.toContain('24 Sep 2026');
    await pressId(tree, 'poFilter.day.1');
    await pressId(tree, 'poFilter.date.apply');
    await pressId(tree, 'poFilter.apply');
    const last = paths().filter((p) => p.startsWith('/admin/purchase-orders')).pop()!;
    expect(last).toContain(`warehouseId=${W2}`);
    expect(last).toContain('status=CANCELLED');
    expect(last).toContain(`from=${now.toISOString().slice(0, 7)}-01`);
  });
});
