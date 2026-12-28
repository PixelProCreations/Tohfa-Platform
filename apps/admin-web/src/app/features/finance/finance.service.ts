/**
 * Every Accounts & Finance request, one method each (docs/openapi.yaml). Scope is the server's: a record outside it is
 * absent from a list and 404 on a read. A write that moves money takes its Idempotency-Key as a required argument.
 */
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { HISTORY_PAGE, LIST_PAGE, PAGE_LIMIT, financeQuery, moneyHeaders } from './finance-api.logic';
import type { ExpenseFilters } from './finance-expenses.logic';
import type { ReportRange } from './finance-dates.logic';
import type {
  CashCloseCreateDto,
  CashCloseDto,
  CursorPage,
  DailyCashDto,
  ExpenseCategoryDto,
  ExpenseCreateDto,
  ExpenseDto,
  ExpenseVoucherDto,
  FinanceReportDto,
  FinanceSummaryDto,
  FlaggedWalletDto,
  InvoiceDetailDto,
  InvoiceListItemDto,
  LookupCustomerDto,
  PayoutBatchDetailDto,
  PayoutBatchDto,
  PayoutDetailDto,
  PayoutDto,
  PayoutDuesDto,
  PayoutIntimateDto,
  PayoutListDto,
  ReturnDetailDto,
  ReturnHistoryDto,
  ReturnOrderDto,
  ReturnSummaryDto,
  RevenueDetailDto,
  RevenueListDto,
  WalletTxnDto,
  WarehouseRef,
} from './finance.types';

const ADMIN = '/v1/admin';
const id = encodeURIComponent;

@Injectable({ providedIn: 'root' })
export class FinanceService {
  private readonly http = inject(HttpClient);

  private get<T>(path: string, query: Parameters<typeof financeQuery>[0] = {}): Observable<T> {
    return this.http.get<T>(path, { params: financeQuery(query) });
  }

  // ── Reports ────────────────────────────────────────────

  /** finance.sales_income.view */
  revenueReport(range: ReportRange): Observable<FinanceReportDto> {
    return this.get(`${ADMIN}/finance/reports/revenue`, { from: range.from, to: range.to });
  }

  /** finance.expense.log */
  expenseReport(range: ReportRange): Observable<FinanceReportDto> {
    return this.get(`${ADMIN}/finance/reports/expenses`, { from: range.from, to: range.to });
  }

  /** finance.dashboard.view */
  summary(range: ReportRange): Observable<FinanceSummaryDto> {
    return this.get(`${ADMIN}/finance/summary`, { from: range.from, to: range.to });
  }

  /** finance.sales_income.view: completed paid orders (BR-63). */
  revenue(params: { from?: string; to?: string; limit?: number; cursor?: string | undefined } = {}): Observable<RevenueListDto> {
    return this.get(`${ADMIN}/finance/revenue`, { limit: LIST_PAGE, ...params });
  }

  /** finance.sales_income.view */
  sale(orderId: string): Observable<RevenueDetailDto> {
    return this.get(`${ADMIN}/finance/revenue/${id(orderId)}`);
  }

  // ── Expenses (finance.expense.log, BR-62) ──────────────

  expenseCategories(): Observable<{ items: ExpenseCategoryDto[] }> {
    return this.get(`${ADMIN}/expense-categories`);
  }

  expenses(filters: ExpenseFilters, cursor?: string, limit = LIST_PAGE): Observable<CursorPage<ExpenseDto>> {
    return this.get(`${ADMIN}/expenses`, { ...filters, cursor, limit });
  }

  expense(expenseId: string): Observable<ExpenseDto> {
    return this.get(`${ADMIN}/expenses/${id(expenseId)}`);
  }

  /** BR-75: the server issues the voucher number. */
  voucher(expenseId: string): Observable<ExpenseVoucherDto> {
    return this.get(`${ADMIN}/expenses/${id(expenseId)}/voucher`);
  }

  createExpense(body: ExpenseCreateDto, idempotencyKey: string): Observable<ExpenseDto> {
    return this.http.post<ExpenseDto>(`${ADMIN}/expenses`, body, { headers: moneyHeaders(idempotencyKey) });
  }

  // ── Daily cash (finance.cash_close.manage, BR-74) ──────

  dailyCash(date: string, warehouseId: string): Observable<DailyCashDto> {
    return this.get(`${ADMIN}/finance/daily-summary`, { date, warehouseId });
  }

  closeCash(body: CashCloseCreateDto, idempotencyKey: string): Observable<CashCloseDto> {
    return this.http.post<CashCloseDto>(`${ADMIN}/finance/cash-close`, body, { headers: moneyHeaders(idempotencyKey) });
  }

  // ── Payouts ────────────────────────────────────────────

  /** payout.dues.view */
  payoutDues(limit = PAGE_LIMIT): Observable<PayoutDuesDto> {
    return this.get(`${ADMIN}/payout-dues`, { limit });
  }

  /** payout.view */
  payouts(params: { status?: string; cursor?: string | undefined; limit?: number } = {}): Observable<PayoutListDto> {
    return this.get(`${ADMIN}/payouts`, params);
  }

  /** payout.view: the mobile and the account arrive masked. */
  payout(payoutId: string): Observable<PayoutDetailDto> {
    return this.get(`${ADMIN}/payouts/${id(payoutId)}`);
  }

  /** payout.approve_above_10k (BR-31) */
  approvePayout(payoutId: string, body: { note?: string }, idempotencyKey: string): Observable<PayoutDto> {
    return this.http.post<PayoutDto>(`${ADMIN}/payouts/${id(payoutId)}/approve`, body, { headers: moneyHeaders(idempotencyKey) });
  }

  /** payout.reject (BR-228) */
  rejectPayout(payoutId: string, body: { reason: string }, idempotencyKey: string): Observable<PayoutDto> {
    return this.http.post<PayoutDto>(`${ADMIN}/payouts/${id(payoutId)}/reject`, body, { headers: moneyHeaders(idempotencyKey) });
  }

  /** payout.farmer.initiate (BR-229): a notification. It moves no money, so it takes no key. */
  intimatePayout(payoutId: string): Observable<PayoutIntimateDto> {
    return this.http.post<PayoutIntimateDto>(`${ADMIN}/payouts/${id(payoutId)}/intimate`, {});
  }

  /** payout.view */
  batches(cursor?: string): Observable<CursorPage<PayoutBatchDto>> {
    return this.get(`${ADMIN}/payout-batches`, { limit: PAGE_LIMIT, cursor });
  }

  /** payout.view */
  batch(batchId: string): Observable<PayoutBatchDetailDto> {
    return this.get(`${ADMIN}/payout-batches/${id(batchId)}`);
  }

  // ── Invoices (invoice.view_own) ────────────────────────

  invoices(limit = LIST_PAGE): Observable<CursorPage<InvoiceListItemDto>> {
    return this.get('/v1/invoices', { limit });
  }

  invoiceSummary(): Observable<{ count: number }> {
    return this.get('/v1/invoices/summary');
  }

  invoice(invoiceId: string): Observable<InvoiceDetailDto> {
    return this.get(`/v1/invoices/${id(invoiceId)}`);
  }

  /** The PDF itself. Mobile asks for a signed link because its viewer needs a URL; a browser can hold the file. */
  invoicePdf(invoiceId: string): Observable<Blob> {
    return this.http.get(`/v1/invoices/${id(invoiceId)}/download`, { responseType: 'blob' });
  }

  // ── Returns (rma.request.process), read-only here ──────

  returns(cursor?: string): Observable<CursorPage<ReturnSummaryDto>> {
    return this.get(`${ADMIN}/returns`, { cursor });
  }

  returnRequest(returnId: string): Observable<ReturnDetailDto> {
    return this.get(`${ADMIN}/returns/${id(returnId)}`);
  }

  returnHistory(returnId: string): Observable<ReturnHistoryDto> {
    return this.get(`${ADMIN}/returns/${id(returnId)}/history`);
  }

  /** order.list.view_all */
  order(orderId: string): Observable<ReturnOrderDto> {
    return this.get(`${ADMIN}/orders/${id(orderId)}`);
  }

  // ── Wallets (wallet.cash_topup.process) ────────────────

  lookupCustomers(query: { mobile: string } | { code: string }): Observable<{ items: LookupCustomerDto[] }> {
    return this.get(`${ADMIN}/wallets/cash-topup/customers/lookup`, query);
  }

  topUps(cursor?: string): Observable<CursorPage<WalletTxnDto>> {
    return this.get(`${ADMIN}/wallets/transactions`, { type: 'top-up', limit: PAGE_LIMIT, cursor });
  }

  flaggedWallets(): Observable<CursorPage<FlaggedWalletDto>> {
    return this.get(`${ADMIN}/wallets/flagged`, { limit: PAGE_LIMIT });
  }

  /** warehouse.all.view, offset paged. */
  warehouses(page: number): Observable<{ items: WarehouseRef[]; total: number }> {
    return this.get('/v1/warehouses', { page, pageSize: PAGE_LIMIT });
  }

  /** The three pages the transaction history merges. */
  historyExpenses(): Observable<CursorPage<ExpenseDto>> {
    return this.expenses({}, undefined, HISTORY_PAGE);
  }
}
