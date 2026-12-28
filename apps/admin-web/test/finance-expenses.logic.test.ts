/** Add Expense and vouchers (BR-62, BR-75), as mobile's WarehouseAddExpenseScreen validates and sends them. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { expenseBody, expenseErrors, expenseFilters, hasExpenseErrors, voucherKpis, voucherRows, voucherWarehouse, type ExpenseForm } from '../src/app/features/finance/finance-expenses.logic';
import type { ExpenseDto } from '../src/app/features/finance/finance.types';

const CATEGORY = '3f2c1a9e-0000-4000-8000-000000000001';
const WAREHOUSE = '3f2c1a9e-0000-4000-8000-000000000002';
const form = (over: Partial<ExpenseForm> = {}): ExpenseForm => ({
  categoryId: CATEGORY,
  amount: '2400.5',
  expenseDate: '2026-12-28',
  paymentMethod: 'CASH',
  vendor: '',
  description: '',
  warehouseId: WAREHOUSE,
  ...over,
});
const expense = (over: Partial<ExpenseDto> = {}): ExpenseDto => ({
  id: 'e1', warehouseId: WAREHOUSE, categoryId: CATEGORY, category: 'Transport', amount: '2400.50', expenseDate: '2026-12-28',
  paymentMethod: 'CASH', vendor: 'Ravi', description: null, status: 'RECORDED', recordedBy: 'u1', createdAt: '2026-12-28T05:00:00Z', ...over,
});

describe('BR-62: add expense', () => {
  it('BR-62: names every missing field and sends nothing', () => {
    const errors = expenseErrors(form({ categoryId: '', amount: '', expenseDate: '28/12/2026', paymentMethod: '', warehouseId: '' }));
    assert.deepEqual(Object.keys(errors).sort(), ['amount', 'category', 'date', 'paymentMethod', 'warehouse']);
    assert.equal(hasExpenseErrors(errors), true);
    assert.equal(expenseBody(form({ amount: '0' })), null);
  });

  it('BR-62: refuses zero, negative, three-decimal and non-numeric amounts, an impossible day and a sample id', () => {
    for (const amount of ['0', '0.00', '-5', '1.005', 'abc', '.5']) assert.ok(expenseErrors(form({ amount })).amount, amount);
    assert.ok(expenseErrors(form({ expenseDate: '2026-02-30' })).date);
    assert.ok(expenseErrors(form({ categoryId: 'transport' })).category);
    assert.equal(hasExpenseErrors(expenseErrors(form())), false);
  });

  it('BR-62: sends the exact decimal string, and vendor / description only when typed', () => {
    assert.deepEqual(expenseBody(form()), { categoryId: CATEGORY, expenseDate: '2026-12-28', amount: '2400.50', paymentMethod: 'CASH', warehouseId: WAREHOUSE });
    assert.deepEqual(expenseBody(form({ amount: '1,250', vendor: ' Ravi ', description: '  ' })), {
      categoryId: CATEGORY, expenseDate: '2026-12-28', amount: '1250.00', paymentMethod: 'CASH', vendor: 'Ravi', warehouseId: WAREHOUSE,
    });
  });
});

describe('expense list filters', () => {
  it('sends the picked filters and drops "all" and unknown values', () => {
    assert.deepEqual(expenseFilters({ categoryId: '', paymentMethod: 'BANK', status: 'PENDING', warehouseId: WAREHOUSE }), { paymentMethod: 'BANK', warehouseId: WAREHOUSE });
  });
});

describe('BR-75: vouchers', () => {
  it('BR-75: shows no voucher number in the list and a total only once every page is in', () => {
    assert.deepEqual(voucherKpis(3, true).map((k) => k.value), ['3', '—', '—']);
    assert.deepEqual(voucherKpis(3, false).map((k) => k.value), ['—', '—', '—']);
  });

  it('BR-75: lists no revenue voucher and searches category, status and vendor', () => {
    const items = [expense(), expense({ id: 'e2', category: 'Utilities', vendor: null })];
    assert.equal(voucherRows(items, 'Revenue', '').length, 0);
    assert.deepEqual(voucherRows(items, 'All', 'ravi').map((r) => r.id), ['e1']);
    assert.deepEqual(voucherRows(items, 'Expense', 'util').map((r) => r.id), ['e2']);
    assert.equal(voucherRows(items, 'All', 'recorded').length, 2);
  });

  it('BR-75: names the warehouse with its code', () => {
    assert.equal(voucherWarehouse({ id: 'w', code: 'WH-1', name: 'Coonoor' }), 'Coonoor (WH-1)');
    assert.equal(voucherWarehouse(null), 'Not recorded');
  });
});
