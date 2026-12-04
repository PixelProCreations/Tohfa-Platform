/**
 * Warehouse expenses — currently served from MOCK DATA (expenses.mock.ts), held in an in-memory
 * store so a saved expense appears in the list and survives navigation within the session.
 * No HttpClient call is made.
 *
 * The method shapes are those an HTTP client of docs/openapi.yaml would have, so reconnecting is a
 * change to this one file:
 * - `list` / `summary` → `GET /admin/expenses` (listExpenses, `finance.expense.log`; `summary` there
 *   is a `FinanceTotal` of the filtered set) and `GET /admin/finance/reports/expenses`
 *   (getFinanceExpenseReport) for the per-category totals.
 * - `get` → `GET /admin/expenses/{id}` (getExpense); a receipt download maps to
 *   `GET /admin/expenses/{id}/voucher` (BR-75).
 * - `create` → `POST /admin/expenses` (createExpense, `finance.expense.log`, `Idempotency-Key`
 *   required, BR-62); `categories` → `GET /admin/expense-categories`.
 * - `exportRows` → `GET /admin/exports/expenses` (`report.export.file`, BR-76).
 *
 * SPEC GAPS / CONFLICTS between the designs (31, 69, 70) and the rules — the mock fills them:
 * 1. Edit and Cancel (70, and the row menu) have NO endpoint: BR-62 §5 states there is no edit,
 *    cancel or approval workflow (owner decision 2026-10-11), and no permission code exists for one.
 *    `update` / `cancel` below are mock-only, gated in the UI by `finance.expense.log` mutation.
 * 2. Statuses Pending / Approved / Cancelled are drawn; the API only produces RECORDED (APPROVED is a
 *    legacy value; PENDING and CANCELLED do not exist).
 * 3. Supporting document: `ExpenseCreate` has no attachment field and no upload endpoint exists; the
 *    mock keeps the file name only (nothing is uploaded, so no EXIF can leak, BR-16).
 * 4. KPI tiles "Today's expenses / This month / Pending / Approved" and the five-bucket category card
 *    have no summary endpoint; categories are UUID rows server-side, the mock uses fixed codes.
 * 5. The list's "Voucher" search term: vouchers are derived per expense (BR-75), there is no search.
 */
import { Injectable } from '@angular/core';
import { of, throwError, type Observable } from 'rxjs';
import { clampPage, paginate } from '../finance-reports/finance-reports.logic';
import {
  applyEdit,
  applyToSummary,
  buildExpense,
  cancelExpense,
  filterExpenses,
  isValidDraft,
  istNow,
  nextExpenseId,
  replaceInSummary,
  sortNewestFirst,
  type Expense,
  type ExpenseDraft,
  type ExpenseFilter,
  type ExpenseSummary,
} from './expenses.logic';
import { MOCK_ACTOR, MOCK_DEFAULT_RANGE, MOCK_EXPENSES, MOCK_TODAY, MOCK_WAREHOUSE, MOCK_WAREHOUSES, STATED_SUMMARY } from './expenses.mock';

export type ExpensePage = { items: Expense[]; total: number; page: number };
export type WarehouseChoice = { id: string; name: string };

@Injectable({ providedIn: 'root' })
export class ExpensesService {
  private rows: Expense[] = [...MOCK_EXPENSES];
  private totals: ExpenseSummary = STATED_SUMMARY;
  /** Idempotency-Key → created expense, so a replayed create returns the original (BR-62 §2). */
  private readonly replays = new Map<string, Expense>();
  private warehouseId: string = MOCK_WAREHOUSE.id;

  list(filter: ExpenseFilter & { page: number; pageSize: number }): Observable<ExpensePage> {
    const matching = this.matching(filter);
    const page = clampPage(filter.page, matching.length, filter.pageSize);
    return of({ items: paginate(matching, page, filter.pageSize), total: matching.length, page });
  }

  /** Every row of the filtered set, for Export. */
  exportRows(filter: ExpenseFilter): Observable<Expense[]> {
    return of(this.matching(filter));
  }

  /** The tiles and category card: the drawn figures, moved by this session's saves / edits / cancels. */
  summary(): Observable<ExpenseSummary> {
    if (this.warehouseId === MOCK_WAREHOUSE.id) return of(this.totals);
    // The other warehouses have no drawn figures: their tiles are computed from their own rows.
    const zero: ExpenseSummary = { today: 0, month: 0, pending: 0, approved: 0, categories: { TRANSPORT: 0, LOADING: 0, UNLOADING: 0, UTILITIES: 0, OTHER: 0 } };
    return of(this.rows.filter((e) => e.warehouseId === this.warehouseId).reduce((s, e) => applyToSummary(s, e, 1, MOCK_TODAY), zero));
  }

  /** A known id returns that expense; any other id returns design 70's EXP-001245. */
  get(id: string): Observable<Expense> {
    const found = this.rows.find((e) => e.id === id) ?? this.rows.find((e) => e.id === 'EXP-001245');
    return found ? of(found) : throwError(() => new Error('NOT_FOUND'));
  }

  create(draft: ExpenseDraft, idempotencyKey: string): Observable<Expense> {
    const replay = this.replays.get(idempotencyKey);
    if (replay) return of(replay);
    const now = istNow(new Date());
    // The server's BR-62 §3 checks, repeated so the mock refuses what the API would.
    if (!isValidDraft(draft, now.slice(0, 10))) return throwError(() => new Error('VALIDATION_FAILED'));
    const wh = MOCK_WAREHOUSES.find((w) => w.id === this.warehouseId) ?? MOCK_WAREHOUSE;
    const created = buildExpense(draft, {
      id: nextExpenseId(this.rows.map((e) => e.id)),
      now,
      warehouseId: wh.id,
      warehouseName: wh.name,
      warehouseShort: wh.short,
      createdBy: MOCK_ACTOR,
    });
    this.rows = [created, ...this.rows];
    if (created.warehouseId === MOCK_WAREHOUSE.id) this.totals = applyToSummary(this.totals, created, 1, MOCK_TODAY);
    this.replays.set(idempotencyKey, created);
    return of(created);
  }

  /** Mock-only (spec gap 1). */
  update(id: string, draft: ExpenseDraft): Observable<Expense> {
    const found = this.rows.find((e) => e.id === id);
    const now = istNow(new Date());
    if (!found || found.status === 'CANCELLED' || !isValidDraft(draft, now.slice(0, 10))) return throwError(() => new Error('INVALID_STATE_TRANSITION'));
    const edited = applyEdit(found, draft, now);
    this.replace(found, edited);
    return of(edited);
  }

  /** Mock-only (spec gap 1). */
  cancel(id: string): Observable<Expense> {
    const found = this.rows.find((e) => e.id === id);
    if (!found || found.status === 'CANCELLED') return throwError(() => new Error('INVALID_STATE_TRANSITION'));
    const cancelled = cancelExpense(found, istNow(new Date()));
    this.replace(found, cancelled);
    return of(cancelled);
  }

  warehouses(): readonly WarehouseChoice[] {
    return MOCK_WAREHOUSES;
  }

  /** The header chip's warehouse; new expenses are recorded for it. */
  currentWarehouse(): string {
    return this.warehouseId;
  }

  setWarehouse(id: string): void {
    this.warehouseId = id;
  }

  defaultRange(): { from: string; to: string } {
    return { ...MOCK_DEFAULT_RANGE };
  }

  /** The modal's default date (31 opens on 25 Sep 2026, the mock's today). */
  defaultDate(): string {
    return MOCK_TODAY;
  }

  private matching(filter: ExpenseFilter): Expense[] {
    return sortNewestFirst(filterExpenses(this.rows.filter((e) => e.warehouseId === this.warehouseId), filter));
  }

  private replace(before: Expense, after: Expense): void {
    this.rows = this.rows.map((e) => (e.id === before.id ? after : e));
    if (before.warehouseId === MOCK_WAREHOUSE.id) this.totals = replaceInSummary(this.totals, before, after, MOCK_TODAY);
  }
}
