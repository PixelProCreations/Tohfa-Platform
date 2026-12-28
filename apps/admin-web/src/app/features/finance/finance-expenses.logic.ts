/** Expenses and vouchers (BR-62, BR-75): the form, the list filters and the rows, as mobile's finance-expenses screens. */
import { NO_VALUE, dayOnly } from '../audits/audits-dates.logic';
import { moneyString, moneyText, parseRupeesToPaise } from './finance-money.logic';
import { ft } from './finance.strings';
import type { Kpi, Tone } from './finance-reports.logic';
import type { ExpenseCreateDto, ExpenseDto, ExpensePaymentMethod, ExpenseStatus, VoucherWarehouseDto } from './finance.types';

export const EXPENSE_PAYMENT_METHODS: readonly ExpensePaymentMethod[] = ['CASH', 'UPI', 'BANK'];
export const EXPENSE_STATUSES: readonly ExpenseStatus[] = ['RECORDED', 'APPROVED', 'REJECTED'];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/** What the Add Expense form holds, as typed. */
export interface ExpenseForm {
  categoryId: string;
  amount: string;
  expenseDate: string;
  paymentMethod: string;
  vendor: string;
  description: string;
  warehouseId: string;
}

export type ExpenseErrors = Partial<Record<'category' | 'amount' | 'date' | 'paymentMethod' | 'warehouse', string>>;

/** A real calendar day, not just the shape: 2026-02-30 would come back as another day. */
function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

function paymentMethodOf(value: string): ExpensePaymentMethod | undefined {
  return EXPENSE_PAYMENT_METHODS.find((m) => m === value);
}

export function expenseErrors(form: ExpenseForm): ExpenseErrors {
  const paise = parseRupeesToPaise(form.amount);
  return {
    ...(isUuid(form.categoryId) ? {} : { category: ft('finance.addExpense.error.category') }),
    ...(paise !== null && paise > 0 ? {} : { amount: ft('finance.addExpense.error.amount') }),
    ...(isDay(form.expenseDate) ? {} : { date: ft('finance.addExpense.error.date') }),
    ...(paymentMethodOf(form.paymentMethod) === undefined ? { paymentMethod: ft('finance.addExpense.error.paymentMethod') } : {}),
    ...(isUuid(form.warehouseId) ? {} : { warehouse: ft('finance.addExpense.error.warehouse') }),
  };
}

export function hasExpenseErrors(errors: ExpenseErrors): boolean {
  return Object.keys(errors).length > 0;
}

/** The POST /admin/expenses body, or null while the form has an error. */
export function expenseBody(form: ExpenseForm): ExpenseCreateDto | null {
  const paise = parseRupeesToPaise(form.amount);
  const paymentMethod = paymentMethodOf(form.paymentMethod);
  if (hasExpenseErrors(expenseErrors(form)) || paise === null || paymentMethod === undefined) return null;
  const vendor = form.vendor.trim();
  const description = form.description.trim();
  return {
    categoryId: form.categoryId,
    expenseDate: form.expenseDate,
    amount: moneyString(paise),
    paymentMethod,
    ...(vendor === '' ? {} : { vendor }),
    ...(description === '' ? {} : { description }),
    warehouseId: form.warehouseId,
  };
}

export interface ExpenseFilters {
  categoryId?: string;
  paymentMethod?: ExpensePaymentMethod;
  status?: ExpenseStatus;
  warehouseId?: string;
}

/** '' is "All" in each picker; a value the endpoint does not know is not sent. */
export function expenseFilters(picked: Readonly<Record<'categoryId' | 'paymentMethod' | 'status' | 'warehouseId', string>>): ExpenseFilters {
  const paymentMethod = paymentMethodOf(picked.paymentMethod);
  const status = EXPENSE_STATUSES.find((s) => s === picked.status);
  return {
    ...(picked.categoryId === '' ? {} : { categoryId: picked.categoryId }),
    ...(paymentMethod === undefined ? {} : { paymentMethod }),
    ...(status === undefined ? {} : { status }),
    ...(picked.warehouseId === '' ? {} : { warehouseId: picked.warehouseId }),
  };
}

export interface ExpenseRow {
  id: string;
  category: string;
  amount: string;
  date: string;
  status: string;
  tone: Tone;
  vendor: string | null;
  subtitle: string;
}

const STATUS_TONE: Readonly<Record<ExpenseStatus, Tone>> = { RECORDED: 'info', APPROVED: 'ok', REJECTED: 'err' };

export function expenseStatusLabel(status: ExpenseStatus): string {
  return ft(`finance.expense.status.${status}`);
}

export function expenseStatusTone(status: ExpenseStatus): Tone {
  return STATUS_TONE[status] ?? 'info';
}

export function expenseRow(dto: ExpenseDto): ExpenseRow {
  return {
    id: dto.id,
    category: dto.category,
    amount: moneyText(dto.amount),
    date: dayOnly(dto.expenseDate),
    status: expenseStatusLabel(dto.status),
    tone: expenseStatusTone(dto.status),
    vendor: dto.vendor,
    subtitle: dto.vendor ?? dto.description ?? ft('finance.expenses.row.noVendor'),
  };
}

export const VOUCHER_TYPES = ['All', 'Expense', 'Revenue'] as const;
export type VoucherType = (typeof VOUCHER_TYPES)[number];

/** Pending and completed do not exist for a voucher; the total is one only when every page is in. */
export function voucherKpis(count: number, complete: boolean): Kpi[] {
  return [
    { id: 'total', label: ft('finance.vouchers.kpi.total'), value: complete ? String(count) : NO_VALUE },
    { id: 'pending', label: ft('finance.vouchers.kpi.pending'), value: NO_VALUE },
    { id: 'completed', label: ft('finance.vouchers.kpi.completed'), value: NO_VALUE },
  ];
}

/** One voucher per recorded expense. Revenue vouchers do not exist (BR-75), so that filter lists none. */
export function voucherRows(items: readonly ExpenseDto[], type: VoucherType, query: string): ExpenseRow[] {
  if (type === 'Revenue') return [];
  const q = query.trim().toLowerCase();
  return items.map(expenseRow).filter((row) => q === '' || [row.category, row.status, row.vendor ?? ''].some((text) => text.toLowerCase().includes(q)));
}

export function voucherWarehouse(warehouse: VoucherWarehouseDto | null): string {
  return warehouse === null ? ft('finance.voucherDetail.notRecorded') : ft('finance.voucherDetail.warehouseValue', { name: warehouse.name, code: warehouse.code });
}
