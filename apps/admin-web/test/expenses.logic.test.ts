/**
 * Pure logic behind Expenses (design 69), Add Expense (31) and Expense Detail (70).
 * Run with `pnpm test:unit`. BR-62 §3's field rules are mirrored client-side so the modal never
 * offers a request the server is certain to refuse; the server enforces them independently.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyEdit,
  applyToSummary,
  buildExpense,
  cancelExpense,
  draftFromExpense,
  emptyDraft,
  filterExpenses,
  isCalendarDate,
  isValidDraft,
  istNow,
  nextExpenseId,
  paiseToInput,
  parseRupeesToPaise,
  replaceInSummary,
  sortNewestFirst,
  summaryBucket,
  validateDraft,
  type ExpenseDraft,
  type ExpenseFilter,
} from '../src/app/features/expenses/expenses.logic';
import { MOCK_DEFAULT_RANGE, MOCK_EXPENSES, MOCK_TODAY, STATED_SUMMARY } from '../src/app/features/expenses/expenses.mock';

const TODAY = '2026-12-02';
const VALID: ExpenseDraft = {
  category: 'TRANSPORT',
  date: '2026-09-25',
  amount: '2400',
  description: 'Transport from Coonoor collection point to warehouse',
  paymentMethod: 'CASH',
  vendor: '',
  receiptName: null,
};
const CTX = { id: 'EXP-001246', now: '2026-09-25T11:05', warehouseId: 'wh-coonoor', warehouseName: 'Coonoor Warehouse', warehouseShort: 'Coonoor', createdBy: 'SWA – Suresh' };
const NO_FILTER: ExpenseFilter = { query: '', category: '', status: '', from: '', to: '' };

describe('amount parsing', () => {
  it('BR-62: parses typed rupees straight into integer paise, never through a float', () => {
    assert.equal(parseRupeesToPaise('2400'), 240_000);
    assert.equal(parseRupeesToPaise('₹ 2,400.5'), 240_050);
    assert.equal(parseRupeesToPaise('1.005'), null);
    assert.equal(parseRupeesToPaise('0.10'), 10);
    assert.equal(parseRupeesToPaise('-5'), null);
    assert.equal(parseRupeesToPaise('12abc'), null);
    assert.equal(parseRupeesToPaise('9999999999.99'), 999_999_999_999);
    assert.equal(parseRupeesToPaise('10000000000'), null, 'more than 10 integer digits');
    assert.equal(paiseToInput(240_050), '2400.50');
    assert.equal(paiseToInput(240_000), '2400');
  });

  it('BR-62: the expense date is a real calendar date', () => {
    assert.ok(isCalendarDate('2026-09-25'));
    assert.ok(isCalendarDate('2028-02-29'));
    assert.ok(!isCalendarDate('2026-02-29'));
    assert.ok(!isCalendarDate('2026-13-01'));
    assert.ok(!isCalendarDate('25 Sep 2026'));
  });
});

describe('Add Expense validation', () => {
  it('accepts the drawn form (31) once a category is picked', () => {
    assert.deepEqual(validateDraft(VALID, TODAY), {});
    assert.ok(isValidDraft(VALID, TODAY));
  });

  it('BR-62: requires category, date, amount > 0, description and payment method', () => {
    const errors = validateDraft(emptyDraft(''), TODAY);
    assert.deepEqual(errors, { category: 'REQUIRED', date: 'REQUIRED', amount: 'REQUIRED', description: 'REQUIRED', paymentMethod: 'REQUIRED' });
    assert.equal(validateDraft({ ...VALID, amount: '0' }, TODAY).amount, 'NOT_POSITIVE');
    assert.equal(validateDraft({ ...VALID, amount: '0.00' }, TODAY).amount, 'NOT_POSITIVE');
    assert.equal(validateDraft({ ...VALID, amount: '12.345' }, TODAY).amount, 'INVALID_AMOUNT');
    assert.equal(validateDraft({ ...VALID, date: '2026-02-30' }, TODAY).date, 'INVALID_DATE');
    assert.equal(validateDraft({ ...VALID, date: '2026-12-03' }, TODAY).date, 'FUTURE_DATE');
    assert.equal(validateDraft({ ...VALID, description: '   ' }, TODAY).description, 'REQUIRED');
    assert.equal(validateDraft({ ...VALID, vendor: 'x'.repeat(201) }, TODAY).vendor, 'TOO_LONG');
    assert.equal(validateDraft({ ...VALID, description: 'x'.repeat(1001) }, TODAY).description, 'TOO_LONG');
  });
});

describe('creating, editing and cancelling', () => {
  it('BR-62: a new expense is RECORDED, for the chosen date, with created + recorded events', () => {
    const e = buildExpense({ ...VALID, vendor: '  Coonoor Transport Co. ' }, CTX);
    assert.equal(e.status, 'RECORDED');
    assert.equal(e.amount, 240_000);
    assert.equal(e.at, '2026-09-25T11:05');
    assert.equal(e.vendor, 'Coonoor Transport Co.');
    assert.deepEqual(e.timeline.map((t) => t.kind), ['CREATED', 'RECORDED']);
    assert.throws(() => buildExpense({ ...VALID, category: '' }, CTX));
  });

  it('numbers new expenses after the highest id', () => {
    assert.equal(nextExpenseId(MOCK_EXPENSES.map((e) => e.id)), 'EXP-001246');
    assert.equal(nextExpenseId([]), 'EXP-000001');
  });

  it('an edit keeps id, status and time of day, and is recorded on the timeline', () => {
    const e = buildExpense(VALID, CTX);
    const edited = applyEdit(e, { ...VALID, amount: '2500', date: '2026-09-24' }, '2026-09-25T12:00');
    assert.equal(edited.id, e.id);
    assert.equal(edited.status, 'RECORDED');
    assert.equal(edited.amount, 250_000);
    assert.equal(edited.at, '2026-09-24T11:05');
    assert.equal(edited.timeline.at(-1)?.kind, 'EDITED');
    assert.deepEqual(draftFromExpense(edited).amount, '2500');
  });

  it('cancelling is idempotent', () => {
    const c = cancelExpense(buildExpense(VALID, CTX), '2026-09-25T12:00');
    assert.equal(c.status, 'CANCELLED');
    assert.equal(cancelExpense(c, '2026-09-25T13:00'), c);
  });
});

describe('summary', () => {
  it('maps the seven categories onto the five summary buckets', () => {
    assert.equal(summaryBucket('LOADING_UNLOADING'), 'LOADING');
    assert.equal(summaryBucket('MAINTENANCE'), 'OTHER');
    assert.equal(summaryBucket('UTILITIES'), 'UTILITIES');
  });

  it('a saved expense bumps today, this month and its category in exact paise', () => {
    const e = buildExpense(VALID, CTX);
    const s = applyToSummary(STATED_SUMMARY, e, 1, MOCK_TODAY);
    assert.equal(s.today, 642_000 + 240_000);
    assert.equal(s.month, 14_860_000 + 240_000);
    assert.equal(s.categories.TRANSPORT, 3_250_000 + 240_000);
    assert.equal(s.pending, 8);
    const older = applyToSummary(STATED_SUMMARY, buildExpense({ ...VALID, date: '2026-08-31' }, CTX), 1, MOCK_TODAY);
    assert.deepEqual(older, STATED_SUMMARY);
  });

  it('cancelling or editing replaces the old effect', () => {
    const e = buildExpense(VALID, CTX);
    const s = applyToSummary(STATED_SUMMARY, e, 1, MOCK_TODAY);
    assert.deepEqual(replaceInSummary(s, e, cancelExpense(e, CTX.now), MOCK_TODAY), STATED_SUMMARY);
    const edited = applyEdit(e, { ...VALID, category: 'UTILITIES', amount: '100' }, CTX.now);
    const s2 = replaceInSummary(s, e, edited, MOCK_TODAY);
    assert.equal(s2.categories.TRANSPORT, STATED_SUMMARY.categories.TRANSPORT);
    assert.equal(s2.categories.UTILITIES, STATED_SUMMARY.categories.UTILITIES + 10_000);
    const pending = MOCK_EXPENSES.find((x) => x.status === 'PENDING');
    assert.ok(pending);
    assert.equal(replaceInSummary(STATED_SUMMARY, pending, cancelExpense(pending, CTX.now), MOCK_TODAY).pending, 7);
  });
});

describe('list', () => {
  it('pins the 42 expenses, the drawn first page and the eight pending', () => {
    assert.equal(MOCK_EXPENSES.length, 42);
    const inRange = sortNewestFirst(filterExpenses(MOCK_EXPENSES, { ...NO_FILTER, ...MOCK_DEFAULT_RANGE }));
    assert.equal(inRange.length, 42);
    assert.deepEqual(inRange.slice(0, 10).map((e) => e.id), ['EXP-001245', 'EXP-001244', 'EXP-001243', 'EXP-001242', 'EXP-001241', 'EXP-001240', 'EXP-001239', 'EXP-001238', 'EXP-001237', 'EXP-001236']);
    assert.equal(MOCK_EXPENSES.filter((e) => e.status === 'PENDING').length, 8);
    assert.equal(new Set(MOCK_EXPENSES.map((e) => e.id)).size, 42);
  });

  it('filters by search, category, status and inclusive date range', () => {
    assert.deepEqual(filterExpenses(MOCK_EXPENSES, { ...NO_FILTER, query: 'cold storage' }).map((e) => e.id), ['EXP-001242']);
    assert.ok(filterExpenses(MOCK_EXPENSES, { ...NO_FILTER, query: 'coonoor transport' }).some((e) => e.id === 'EXP-001245'));
    assert.ok(filterExpenses(MOCK_EXPENSES, { ...NO_FILTER, category: 'UTILITIES' }).every((e) => e.category === 'UTILITIES'));
    assert.equal(filterExpenses(MOCK_EXPENSES, { ...NO_FILTER, status: 'PENDING' }).length, 8);
    assert.deepEqual(
      filterExpenses(MOCK_EXPENSES, { ...NO_FILTER, from: '2026-09-25', to: '2026-09-25' }).map((e) => e.id),
      ['EXP-001245', 'EXP-001244'],
    );
    assert.equal(filterExpenses(MOCK_EXPENSES, { ...NO_FILTER, from: '2026-10-01', to: '2026-10-31' }).length, 0);
  });

  it('reads the Asia/Kolkata wall clock', () => {
    assert.equal(istNow(new Date('2026-09-25T20:00:00Z')), '2026-09-26T01:30');
  });
});
