/**
 * How the inventory screens read warehouses (docs/rbac.json `warehouse.all.view` / `warehouse.own.view`).
 * GET /warehouses answers a Sub Warehouse Admin with 403, so its own warehouse is read by id.
 * Run with `npm run test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { firstValueFrom, of, throwError, type Observable } from 'rxjs';
import { readWarehouses, warehouseReadPlan, warehouseSelection } from '../src/app/features/inventory/readable-warehouses.logic';

const only = (...codes: string[]) => (code: string): boolean => codes.includes(code);
const own = [{ warehouseId: 'w2' }, { warehouseId: null }, {}, { warehouseId: 'w2' }];
type W = { id: string };
const mustNotRun = (): never => assert.fail('this endpoint must not be called');

describe('warehouseReadPlan', () => {
  it('lists every warehouse with warehouse.all.view, even when a role names a warehouse', () => {
    assert.deepEqual(warehouseReadPlan(only('warehouse.all.view', 'warehouse.own.view'), own), { kind: 'list' });
  });
  it('reads the distinct assigned warehouses by id with warehouse.own.view only', () => {
    assert.deepEqual(warehouseReadPlan(only('warehouse.own.view'), own), { kind: 'byId', ids: ['w2'] });
  });
  it('reads nothing without either code, or with no assigned warehouse', () => {
    assert.deepEqual(warehouseReadPlan(only('inventory.batch.view'), own), { kind: 'byId', ids: [] });
    assert.deepEqual(warehouseReadPlan(only('warehouse.own.view'), []), { kind: 'byId', ids: [] });
  });
});

describe('warehouseSelection', () => {
  it('opens on "All warehouses" for an all-warehouse admin', () => {
    assert.deepEqual(warehouseSelection({ kind: 'list' }), { initialId: '', showAll: true });
  });
  it('pre-selects the own warehouse and hides "All warehouses"', () => {
    assert.deepEqual(warehouseSelection({ kind: 'byId', ids: ['w2', 'w3'] }), { initialId: 'w2', showAll: false });
  });
  it('keeps the "All" option when no warehouse is assigned, so the picker is never blank', () => {
    assert.deepEqual(warehouseSelection({ kind: 'byId', ids: [] }), { initialId: '', showAll: true });
  });
});

describe('readWarehouses', () => {
  const getOne = (id: string): Observable<W> => (id === 'gone' ? throwError(() => new Error('404')) : of({ id }));

  it('calls only the list for an all-warehouse admin', async () => {
    const rows = await firstValueFrom(readWarehouses<W>({ kind: 'list' }, () => of([{ id: 'w1' }]), mustNotRun));
    assert.deepEqual(rows, [{ id: 'w1' }]);
  });
  it('never calls the list for an own-warehouse admin, and skips a warehouse that fails', async () => {
    const rows = await firstValueFrom(readWarehouses<W>({ kind: 'byId', ids: ['w2', 'gone', 'w3'] }, mustNotRun, getOne));
    assert.deepEqual(rows, [{ id: 'w2' }, { id: 'w3' }]);
  });
  it('fails when every own read failed, so a screen shows its error and not "no warehouses"', async () => {
    await assert.rejects(firstValueFrom(readWarehouses<W>({ kind: 'byId', ids: ['gone'] }, mustNotRun, getOne)), /404/);
  });
  it('is empty when no warehouse is assigned', async () => {
    assert.deepEqual(await firstValueFrom(readWarehouses<W>({ kind: 'byId', ids: [] }, mustNotRun, getOne)), []);
  });
});
