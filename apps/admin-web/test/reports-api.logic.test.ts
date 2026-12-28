/** Exact paths, queries and bodies of the Reports requests. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { REPORT_PARTS, alertDismissPath, reportRequest } from '../src/app/features/reports/reports-api.logic';
import { announcementBody, announcementProblem, type AnnouncementForm } from '../src/app/features/reports/reports-announcements.logic';

const W = '3f1b7c2e-2a44-4f0e-9b1a-6b0d2f0f1a01';
const range = { from: '2026-12-01', to: '2026-12-28' };

describe('report queries', () => {
  it('sends from, to and the chosen warehouse to every /admin/reports endpoint', () => {
    for (const [part, path] of [
      ['receiving', 'receiving'],
      ['customers', 'customers'],
      ['cashTopups', 'cash-topups'],
      ['returns', 'returns'],
    ] as const) {
      assert.deepEqual(reportRequest(part, { range, warehouseId: W }), { path: `/v1/admin/reports/${path}`, query: { ...range, warehouseId: W } });
    }
  });

  it('all warehouses sends no warehouseId', () => {
    for (const part of REPORT_PARTS) assert.ok(!('warehouseId' in reportRequest(part, { range, warehouseId: '' }).query), part);
  });

  it('never sends something that is not a uuid as the warehouse', () => {
    assert.deepEqual(reportRequest('sales', { range, warehouseId: 'WH-OOTY' }).query, range);
  });

  it('the channel narrows the sales report only', () => {
    assert.deepEqual(reportRequest('sales', { range, warehouseId: W, channel: 'HORECA' }).query, { ...range, warehouseId: W, channel: 'HORECA' });
    assert.deepEqual(reportRequest('sales', { range, warehouseId: '', channel: '' }).query, range);
    assert.deepEqual(reportRequest('returns', { range, warehouseId: '', channel: 'HORECA' }).query, range);
  });

  it('the inventory report is a snapshot: no dates', () => {
    assert.deepEqual(reportRequest('inventory', { range, warehouseId: W }), { path: '/v1/admin/reports/inventory', query: { warehouseId: W } });
  });

  it('the finance reports take no warehouse: the server scopes them to the caller', () => {
    assert.deepEqual(reportRequest('revenue', { range, warehouseId: W, channel: 'B2B' }), { path: '/v1/admin/finance/reports/revenue', query: range });
    assert.deepEqual(reportRequest('expenses', { range, warehouseId: W }), { path: '/v1/admin/finance/reports/expenses', query: range });
  });
});

describe('dismissing an alert', () => {
  it('passes the item key back verbatim, encoded', () => {
    assert.equal(alertDismissPath(`low_stock:${W}:${W}:grade_1`), `/v1/admin/alerts/low_stock%3A${W}%3A${W}%3Agrade_1/dismiss`);
  });
});

describe('BR-213: creating an announcement', () => {
  const form: AnnouncementForm = { scope: 'system', warehouseId: '', title: ' Fair prices ', message: ' Updated for January ' };

  it('system-wide sends the target, title and message, trimmed, and nothing else', () => {
    assert.equal(announcementProblem(form), null);
    assert.deepEqual(announcementBody(form), { target: 'SYSTEM_WIDE', title: 'Fair prices', body: 'Updated for January' });
  });

  it('system-wide never carries a warehouse chosen before switching the scope back', () => {
    assert.ok(!('warehouseId' in announcementBody({ ...form, warehouseId: W })));
  });

  it('warehouse-specific sends its warehouse', () => {
    assert.deepEqual(announcementBody({ ...form, scope: 'warehouse', warehouseId: W }), {
      target: 'WAREHOUSE',
      warehouseId: W,
      title: 'Fair prices',
      body: 'Updated for January',
    });
  });

  it('needs a title and a message', () => {
    assert.equal(announcementProblem({ ...form, title: '   ' }), 'incomplete');
    assert.equal(announcementProblem({ ...form, message: '' }), 'incomplete');
  });

  it('a warehouse announcement needs a warehouse', () => {
    assert.equal(announcementProblem({ ...form, scope: 'warehouse' }), 'warehouse');
  });

  it('keeps to the lengths of the API: 200 and 5000', () => {
    assert.equal(announcementProblem({ ...form, title: 'x'.repeat(200), message: 'y'.repeat(5000) }), null);
    assert.equal(announcementProblem({ ...form, title: 'x'.repeat(201) }), 'tooLong');
    assert.equal(announcementProblem({ ...form, message: 'y'.repeat(5001) }), 'tooLong');
  });
});
