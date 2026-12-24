/**
 * Assigned Tasks inside Notifications (features/notifications/tasks.logic.ts), mirrored from the
 * Super Admin mobile task screens (origin/Dev apps/mobile/src/roles/admin/api/tasks.ts,
 * screens/warehouse/dashboard-home-more/{mappers_tasks,mappers_dashboardHome,
 * TaskActionCenterScreen,TaskDetailScreen}.tsx) and the phone's "Assigned Tasks" row (BR-77, BR-78).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  TASK_STATE_FILTERS,
  TASK_VIEW_PERMISSION,
  createTaskIdempotencyKeys,
  filterTaskRows,
  openTasksText,
  taskDonePath,
  taskKpis,
  taskListQueryParams,
  taskStateParam,
  taskSummaryQueryParams,
  taskTypeLabel,
  toTaskRow,
  warehouseNameOf,
  type TaskItemDto,
} from '../src/app/features/notifications/tasks.logic';

const NOW = new Date('2026-12-24T06:30:00.000Z'); // 24 Dec 2026, 12:00 PM IST

function task(over: Partial<TaskItemDto> = {}): TaskItemDto {
  return {
    itemKey: 'ORDER_PICKUP_OTP:3f2b8c1e-0000-4000-8000-000000000001',
    type: 'ORDER_PICKUP_OTP',
    titleKey: 'task.order_pickup_otp.title',
    refType: 'ORDER',
    refId: '3f2b8c1e-0000-4000-8000-000000000001',
    warehouseId: 'w-1',
    createdAt: '2026-12-15T04:05:00.000Z', // 15 Dec 2026, 09:35 AM IST
    dueOn: null,
    params: { orderNumber: 'TOH-2026-000001', fulfilmentType: 'PICKUP' },
    state: 'OPEN',
    ...over,
  };
}

describe('BR-77: task permission and type labels', () => {
  it('every task route and the Assigned Tasks row hang on task.own.view', () => {
    assert.equal(TASK_VIEW_PERMISSION, 'task.own.view');
  });

  it('labels each server task type as the mobile catalogue does', () => {
    assert.equal(taskTypeLabel('RETURN_INSPECTION'), 'Return inspection');
    assert.equal(taskTypeLabel('RETURN_APPROVAL'), 'Return approval');
    assert.equal(taskTypeLabel('GOODS_RECEIPT_QC'), 'QC pending');
    assert.equal(taskTypeLabel('ORDER_PACK'), 'Pack order');
    assert.equal(taskTypeLabel('ORDER_DISPATCH'), 'Dispatch order');
    assert.equal(taskTypeLabel('ORDER_PICKUP_OTP'), 'Pickup OTP');
  });

  it('an unknown type reads "Task", never the raw code', () => {
    assert.equal(taskTypeLabel('SOMETHING_NEW'), 'Task');
  });
});

describe('BR-77: GET /admin/tasks and /admin/tasks/summary params', () => {
  it('sends only what is set', () => {
    assert.deepEqual(taskListQueryParams({}), {});
    assert.deepEqual(taskListQueryParams({ state: 'open', cursor: 'c1', limit: 20, type: 'ORDER_PACK', warehouseId: 'w-1' }), {
      state: 'open',
      cursor: 'c1',
      limit: '20',
      type: 'ORDER_PACK',
      warehouseId: 'w-1',
    });
    assert.deepEqual(taskSummaryQueryParams({}), {});
    assert.deepEqual(taskSummaryQueryParams({ warehouseId: 'w-2' }), { warehouseId: 'w-2' });
  });

  it('the Open / Done chips map 1:1 to state=open|done', () => {
    assert.deepEqual([...TASK_STATE_FILTERS], ['open', 'done']);
    assert.equal(taskStateParam('open'), 'open');
    assert.equal(taskStateParam('done'), 'done');
  });
});

describe('BR-78: POST /admin/tasks/{itemKey}/done', () => {
  it('encodes the itemKey (it carries a colon)', () => {
    assert.equal(
      taskDonePath('ORDER_PACK:3f2b8c1e-0000-4000-8000-000000000001'),
      '/v1/admin/tasks/ORDER_PACK%3A3f2b8c1e-0000-4000-8000-000000000001/done',
    );
  });

  it('keeps one Idempotency-Key across retries of the same task, a new one per task or after reset', () => {
    let n = 0;
    const keys = createTaskIdempotencyKeys(() => `k${++n}`);
    assert.equal(keys.keyFor('A:1'), 'k1');
    assert.equal(keys.keyFor('A:1'), 'k1');
    assert.equal(keys.keyFor('B:2'), 'k2');
    keys.reset();
    assert.equal(keys.keyFor('B:2'), 'k3');
  });
});

describe('BR-77: task rows', () => {
  it('titles "{type} · {ref}" and dates "15 Dec 2026 · 09:35 AM"', () => {
    const row = toTaskRow(task(), NOW);
    assert.equal(row.title, 'Pickup OTP · TOH-2026-000001');
    assert.equal(row.typeLabel, 'Pickup OTP');
    assert.equal(row.refCode, 'TOH-2026-000001');
    assert.equal(row.createdLabel, '15 Dec 2026 · 09:35 AM');
    assert.equal(row.dueLabel, null);
    assert.equal(row.done, false);
  });

  it('the type alone when params carry no reference code; grn and rma codes count', () => {
    assert.equal(toTaskRow(task({ params: {} }), NOW).title, 'Pickup OTP');
    assert.equal(toTaskRow(task({ params: {} }), NOW).refCode, '');
    assert.equal(
      toTaskRow(task({ type: 'GOODS_RECEIPT_QC', params: { grnNumber: 'GRN-7', grossQtyKg: '120.500' } }), NOW).title,
      'QC pending · GRN-7',
    );
  });

  it('a due date is formatted, never invented; due today flagged in IST', () => {
    const due = toTaskRow(task({ dueOn: '2026-12-24' }), NOW);
    assert.equal(due.dueLabel, 'Due 24 Dec 2026');
    assert.equal(due.dueToday, true);
    assert.equal(toTaskRow(task({ dueOn: '2026-12-26' }), NOW).dueToday, false);
  });

  it('details from params without fabrication (produce · qty, customer)', () => {
    assert.equal(toTaskRow(task(), NOW).details, null);
    assert.equal(
      toTaskRow(task({ type: 'GOODS_RECEIPT_QC', params: { grnNumber: 'GRN-7', grossQtyKg: '120.500' } }), NOW).details,
      '120.5 kg',
    );
    assert.equal(
      toTaskRow(task({ params: { orderNumber: 'O-1', produce: 'Carrot', qtyKg: '2', customerName: 'Asha' } }), NOW).details,
      'Carrot · 2 kg · Customer: Asha',
    );
  });

  it('DONE rows are done', () => {
    assert.equal(toTaskRow(task({ state: 'DONE' }), NOW).done, true);
  });

  it('search matches the title, reference and ids, case-insensitively', () => {
    const rows = [toTaskRow(task(), NOW), toTaskRow(task({ itemKey: 'ORDER_PACK:y', type: 'ORDER_PACK', params: { orderNumber: 'TOH-2026-000009' } }), NOW)];
    assert.equal(filterTaskRows(rows, '').length, 2);
    assert.deepEqual(filterTaskRows(rows, ' toh-2026-000009 ').map((r) => r.itemKey), ['ORDER_PACK:y']);
    assert.deepEqual(filterTaskRows(rows, 'pickup').map((r) => r.itemKey), [rows[0]!.itemKey]);
  });
});

describe('BR-77: counts', () => {
  it('"1 open task" / "{n} open tasks"; nothing until the summary loads', () => {
    assert.equal(openTasksText(1), '1 open task');
    assert.equal(openTasksText(3), '3 open tasks');
    assert.equal(openTasksText(0), '0 open tasks');
    assert.equal(openTasksText(null), null);
  });

  it('KPI tiles from the summary, "—" until loaded (never a fake 0)', () => {
    assert.deepEqual(
      taskKpis(null).map((k) => k.value),
      ['—', '—', '—', '—'],
    );
    const kpis = taskKpis({
      open: 7,
      byType: { ORDER_PACK: 1, ORDER_DISPATCH: 1, ORDER_PICKUP_OTP: 2, GOODS_RECEIPT_QC: 1, RETURN_INSPECTION: 1, RETURN_APPROVAL: 1 },
    });
    assert.deepEqual(
      kpis.map((k) => [k.label, k.value]),
      [
        ['OPEN TASKS', '7'],
        ['QC PENDING', '1'],
        ['ORDERS TO ACTION', '4'],
        ['RETURNS PENDING', '2'],
      ],
    );
  });

  it('a warehouse is named from the real list, else the neutral "Warehouse"', () => {
    const list = [{ id: 'w-1', name: 'Ooty Main' }];
    assert.equal(warehouseNameOf(list, 'w-1'), 'Ooty Main');
    assert.equal(warehouseNameOf(list, 'w-9'), 'Warehouse');
  });
});
