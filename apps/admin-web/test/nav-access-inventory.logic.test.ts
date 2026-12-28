import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { canAny, navPermissions, LEDGER_ACCESS, WAREHOUSE_READ_ACCESS } from '../src/app/core/nav-access.logic';

const only = (...codes: string[]) => (code: string): boolean => codes.includes(code);

describe('inventory ledger access (mobile: view_own OR view_all)', () => {
  it('opens for either ledger code and for nobody else', () => {
    assert.equal(canAny(navPermissions(LEDGER_ACCESS), only('inventory.stock_ledger.view_all')), true);
    assert.equal(canAny(navPermissions(LEDGER_ACCESS), only('inventory.stock_ledger.view_own')), true);
    assert.equal(canAny(navPermissions(LEDGER_ACCESS), only('inventory.batch.view')), false);
  });
});

describe('warehouse capacity access (own-warehouse Sub Warehouse Admin or all-warehouse admin)', () => {
  it('opens for either warehouse read code and for nobody else', () => {
    assert.equal(canAny(navPermissions(WAREHOUSE_READ_ACCESS), only('warehouse.all.view')), true);
    assert.equal(canAny(navPermissions(WAREHOUSE_READ_ACCESS), only('warehouse.own.view')), true);
    assert.equal(canAny(navPermissions(WAREHOUSE_READ_ACCESS), only('inventory.batch.view')), false);
  });
});
