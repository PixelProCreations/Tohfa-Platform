/** Analytics, farmer performance, warehouse operations, alerts, announcements and the report builder. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { alertCounts, alertsOf, toAlertRow } from '../src/app/features/reports/reports-alerts.logic';
import { barHeights, customerAnalytics, farmerAnalytics, salesAnalytics, warehouseAnalytics } from '../src/app/features/reports/reports-analytics.logic';
import { toAnnouncementCard } from '../src/app/features/reports/reports-announcements.logic';
import { DEFAULT_FIELDS, REPORT_FIELDS, filterFields } from '../src/app/features/reports/reports-builder.logic';
import { farmerRows, farmersKpis } from '../src/app/features/reports/reports-farmers.logic';
import { capacityText, opsKpis, telemetryRows, totalCapacity } from '../src/app/features/reports/reports-warehouse.logic';

const range = { from: '2026-11-28', to: '2026-12-28' };
const byId = (rows: readonly { id: string; value: string }[]) => Object.fromEntries(rows.map((r) => [r.id, r.value]));

describe('analytics', () => {
  it('farmers: the two live figures, dashes for the rest, no invented chart', () => {
    const v = farmerAnalytics({ pendingApplications: 3, activeFarmers: 19 });
    assert.deepEqual(byId(v.kpis), { applications: '3', rating: '—', yield: '—', active: '19' });
    assert.ok(v.charts.every((c) => c.bars.length === 0));
  });

  it('customers: buyers, new customers and the last four days', () => {
    const byDay = [1, 2, 3, 4, 5].map((n) => ({ date: `2026-12-0${n}`, count: n }));
    const v = customerAnalytics({ ...range, warehouseId: null, customersWithOrders: 9, newCustomers: 2, byDay }, range);
    assert.deepEqual(byId(v.kpis), { buyers: '9', retention: '—', basket: '—', new: '2' });
    assert.deepEqual(v.charts[0]?.bars.map((b) => [b.label, b.text]), [['12-02', '2'], ['12-03', '3'], ['12-04', '4'], ['12-05', '5']]);
  });

  it('sales: exact money in the figures, the chart and the ledger', () => {
    const v = salesAnalytics(
      { ...range, warehouseId: null, count: 2, total: '1500.55', averageOrderValue: '750.28', byChannel: [], byStatus: [], byDay: [{ date: '2026-12-27', count: 2, total: '1500.55' }] },
      range,
      'Last Month',
    );
    assert.deepEqual(byId(v.kpis), { gmv: '₹1,500.55', orders: '2', average: '₹750.28', uplift: '—' });
    assert.deepEqual(v.charts[0]?.bars, [{ label: '12-27', text: '₹1,500.55', size: 150055 }]);
    const ledger = v.boxes.find((b) => b.id === 'ledger');
    assert.deepEqual(ledger?.rows.map((r) => r.value), ['₹1,500.55', '—', '—', '—', '—']);
  });

  it('warehouses: crops and batches in stock', () => {
    const v = warehouseAnalytics({ from: null, to: null, warehouseId: null, items: [{ cropId: 'a', name: 'A', totalQty: '1.000', batchCount: 2 }, { cropId: 'b', name: 'B', totalQty: '1.000', batchCount: 3 }] });
    assert.deepEqual(byId(v.kpis), { crops: '2', load: '—', turnaround: '—', batches: '5' });
  });

  it('bar heights are a share of the largest, zero stays zero', () => {
    const bar = (size: number) => ({ label: '', text: '', size });
    assert.deepEqual(barHeights([bar(0), bar(50), bar(200)]), [0, 25, 100]);
    assert.deepEqual(barHeights([bar(0)]), [0]);
  });
});

describe('farmer performance', () => {
  const farmer = (id: string, zone: string | null, over = {}) => ({ id, tohfaFarmerId: `TOHFA-F-${id}`, fullName: `Farmer ${id}`, accountStatus: 'ACTIVE', overallRating: null, zone: zone === null ? null : { id: 'z', name: zone }, ...over });
  const list = [farmer('1', 'Ooty'), farmer('2', 'Kotagiri North', { overallRating: 82, accountStatus: 'DISABLED' }), farmer('3', null, { accountStatus: 'ODD' })];

  it('filters by cluster through the zone name', () => {
    assert.equal(farmerRows(list, 'all').length, 3);
    assert.deepEqual(farmerRows(list, 'ootyCentral').map((r) => r.id), ['1']);
    assert.deepEqual(farmerRows(list, 'kotagiri').map((r) => r.id), ['2']);
    assert.deepEqual(farmerRows(list, 'gudalur'), []);
  });

  it('shows the rating out of 100 (BR-06), and dashes for what the list does not send', () => {
    const rows = farmerRows(list, 'all');
    assert.deepEqual(rows.map((r) => [r.rating, r.status, r.tone]), [['—', 'Active', 'ok'], ['82/100', 'Disabled', 'muted'], ['—', 'Unknown', 'muted']]);
    assert.equal(rows[2]?.zone, '—');
    assert.equal(rows[0]?.code, 'TOHFA-F-1');
  });

  it('has two live figures of six', () => {
    assert.deepEqual(farmersKpis({ pendingApplications: 0, activeFarmers: 19 }).map((k) => k.value), ['0', '—', '—', '19', '—', '—']);
    assert.ok(farmersKpis(undefined).every((k) => k.value === '—'));
  });
});

describe('warehouse operations', () => {
  it('writes capacity in tonnes from integer grams', () => {
    assert.equal(capacityText('30000.000'), '30.0 MT');
    assert.equal(capacityText('12549.999'), '12.5 MT');
    assert.equal(capacityText('12550.000'), '12.6 MT');
    assert.equal(capacityText(null), '—');
  });

  it('adds the capacity of all warehouses, or a dash when one has none', () => {
    assert.equal(totalCapacity([{ capacityKg: '10000.100' }, { capacityKg: '5000.000' }]), '15.0 MT');
    assert.equal(totalCapacity([{ capacityKg: '10000.000' }, { capacityKg: null }]), '—');
    assert.equal(totalCapacity([]), '—');
  });

  it('pending transfers are those awaiting approval or on the way', () => {
    assert.deepEqual(byId(opsKpis({ pendingApproval: 2, inTransit: 3 }, 7)), { turnover: '—', receiving: '—', rejection: '—', transfers: '5' });
    assert.equal(opsKpis({ pendingApproval: 2, inTransit: 3 }, 7)[3]?.sub, 'Active batches: 7');
    assert.equal(byId(opsKpis(undefined, undefined))['transfers'], '—');
  });

  it('one warehouse: stock with its share, crops and batches', () => {
    const capacity = { warehouseId: 'w', capacityKg: '30000.000', usedKg: '12500.250', availableKg: '17499.750', utilizationPercent: 41.67 };
    assert.deepEqual(byId(telemetryRows(capacity, { crops: 2, batches: 5 })), { stock: '12,500.25 kg (41.67%)', storage: '—', lots: '2 Crops / 5 Batches', dispatch: '—' });
    assert.equal(byId(telemetryRows({ ...capacity, utilizationPercent: null }, undefined))['stock'], '12,500.25 kg (—)');
    assert.equal(byId(telemetryRows(undefined, undefined))['lots'], '—');
  });
});

describe('system alerts', () => {
  const alert = (type: string, key: string) => ({ itemKey: key, type, warehouseId: 'w1' });
  const rows = [alert('LOW_STOCK', 'a'), alert('BATCH_NEAR_EXPIRY', 'b'), alert('CAPACITY_NEAR_FULL', 'c'), alert('LOW_STOCK', 'd')].map((a) => toAlertRow(a, () => 'Ooty'));

  it('low stock is critical, near expiry a warning, capacity information', () => {
    assert.deepEqual(rows.map((r) => r.level), ['critical', 'warning', 'info', 'critical']);
    assert.equal(rows[0]?.title, 'Low stock threshold reached');
    assert.equal(rows[0]?.text, 'Warehouse Hub: Ooty');
  });

  it('counts and filters without the dismissed ones', () => {
    assert.deepEqual(alertCounts(rows, new Set(['a'])), { critical: 1, warning: 1, info: 1 });
    assert.deepEqual(alertsOf(rows, 'critical', new Set(['a'])).map((r) => r.key), ['d']);
    assert.equal(alertsOf(rows, 'all', new Set()).length, 4);
  });
});

describe('announcement cards', () => {
  const dto = { id: '1', target: 'WAREHOUSE', warehouseId: 'w1', title: 'T', body: 'B', createdAt: '2026-12-27T19:00:00.000Z' };

  it('names the audience of every stored target, and the Indian day', () => {
    const card = toAnnouncementCard(dto, () => 'Ooty');
    assert.equal(card.tag, 'Warehouse · Ooty');
    assert.equal(card.footer, 'Sent by — · 2026-12-28 · Warehouse staff');
    assert.equal(toAnnouncementCard({ ...dto, target: 'SYSTEM_WIDE', warehouseId: null }, () => '').tag, 'System-wide');
    assert.equal(toAnnouncementCard({ ...dto, target: 'ZONE', warehouseId: null }, () => '').tag, 'Zone');
  });
});

describe('report builder', () => {
  it('starts with the two mobile fields, both in the catalogue', () => {
    assert.deepEqual(DEFAULT_FIELDS, ['Sales by Channel', 'Farmer Payout Dues']);
    for (const name of DEFAULT_FIELDS) assert.ok(REPORT_FIELDS.some((f) => f.name === name));
    assert.equal(REPORT_FIELDS.length, 17);
  });

  it('filters by category and by name, description or category text', () => {
    assert.equal(filterFields('All', '').length, 17);
    assert.equal(filterFields('Warehouse', '').length, 4);
    assert.deepEqual(filterFields('All', ' gst ').map((f) => f.name), ['GST Input Tax Credit']);
    assert.deepEqual(filterFields('Sales', 'freight'), []);
  });
});
