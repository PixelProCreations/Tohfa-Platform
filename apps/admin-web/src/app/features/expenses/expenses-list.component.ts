/**
 * Accounts & Finance → Expenses (design 69, SA-M11-S27), with the Add Expense modal (31).
 *
 * Data comes from ExpensesService (MOCK DATA in an in-memory store; its header lists the endpoints,
 * spec gaps and the BR-62 conflict over Edit / Cancel). Search, category, status and the date range
 * apply at once; a saved expense appears at the top of the list and moves the tiles.
 * Filtering here is convenience only: the API scopes rows to the caller's warehouse (BR-63).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, Input, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import { buildCsv, csvMoney, formatDay, formatDayTime, formatInr, pageBounds } from '../finance-reports/finance-reports.logic';
import { FINANCE_STYLES, downloadText } from '../finance-reports/finance.styles';
import { AddExpenseModalComponent } from './add-expense-modal.component';
import {
  CATEGORIES,
  EXPENSE_STATUS_BADGE,
  STATUSES,
  SUMMARY_BUCKETS,
  type Expense,
  type ExpenseCategory,
  type ExpenseFilter,
  type ExpenseStatus,
  type ExpenseSummary,
  type PaymentMethod,
} from './expenses.logic';
import { ExpensesService } from './expenses.service';
import { EXPENSES_STRINGS as S } from './expenses.strings';

const PAGE_SIZE = 10;

@Component({
  selector: 'tohfa-expenses-list',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective, AddExpenseModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    FINANCE_STYLES,
    `
      .wh-chip { position: relative; display: inline-block; margin-top: var(--space-4); }
      .wh-chip select {
        width: auto; min-height: auto; padding: var(--space-4) var(--space-10) var(--space-4) var(--space-28);
        border: none; border-radius: var(--r-sm); background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown); font-size: var(--fs-badge); font-weight: var(--fw-bold);
      }
      .kpi { flex-direction: row; align-items: center; justify-content: space-between; gap: var(--space-12); }
      .kpi .kpi-value { margin-top: var(--space-6); }
      .head-actions { display: inline-flex; gap: var(--space-10); align-items: center; }
      .head-actions a { text-decoration: none; }
      .cats { display: grid; grid-template-columns: repeat(5, 1fr); }
      .cat { padding: var(--space-4) var(--space-18); border-left: var(--border-divider); }
      .cat:first-child { border-left: none; }
      .cat .name { display: block; font-size: var(--fs-dense); color: var(--tohfa-slate); }
      .cat .val { display: block; margin-top: var(--space-6); font-size: var(--fs-page); font-weight: var(--fw-xbold); }
      .filters { display: grid; grid-template-columns: 1.4fr 1fr 1fr 1fr auto; gap: var(--space-10); align-items: center; }
      .filters select { width: 100%; }
      .date-wrap { position: relative; }
      .date-btn {
        display: flex; align-items: center; gap: var(--space-8); width: 100%;
        min-height: var(--tohfa-min-touch-target); padding: 0 var(--space-12);
        border: var(--border-card); border-radius: var(--tohfa-radius-input); background: var(--tohfa-surface);
        color: var(--tohfa-ink); font-family: var(--font); font-size: var(--fs-dense); font-weight: var(--fw-semi); cursor: pointer;
      }
      .date-btn:focus-visible { outline: none; box-shadow: var(--tohfa-focus-ring); }
      .date-btn .icon { font-size: var(--icon-row-action); color: var(--tohfa-slate); }
      .date-panel {
        position: absolute; top: calc(100% + var(--space-6)); left: 0; z-index: 5;
        display: flex; flex-direction: column; gap: var(--space-8); padding: var(--space-12);
        background: var(--tohfa-surface); border: var(--border-card); border-radius: var(--r-card); box-shadow: var(--shadow-dialog);
      }
      .date-panel label { display: flex; flex-direction: column; gap: var(--space-4); font-size: var(--fs-badge); font-weight: var(--fw-bold); color: var(--tohfa-slate); }
      .date-actions { display: flex; justify-content: space-between; gap: var(--space-8); }
      .eid { font-weight: var(--fw-xbold); color: var(--tohfa-ink); text-decoration: none; }
      .eid:hover { color: var(--tohfa-brown); }
      .cat-cell { font-weight: var(--fw-semi); color: var(--tohfa-brown-deep); }
      .note { margin: 0; font-size: var(--fs-cap); color: var(--tohfa-muted); }
      @media (max-width: 1100px) {
        .filters { grid-template-columns: 1fr 1fr; }
        .cats { grid-template-columns: repeat(3, 1fr); row-gap: var(--space-12); }
      }
    `,
  ],
  template: `
    <header class="page-head">
      <div class="head-left">
        <span class="tohfa-kpi-chip head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">account_balance_wallet</span></span>
        <div>
          <h1 class="page-title">{{ S.LIST_TITLE }}</h1>
          <label class="wh-chip select-wrap">
            <span class="visually-hidden">{{ S.WAREHOUSE_LABEL }}</span>
            <span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>
            <select class="tohfa-input" [ngModel]="warehouseId()" (ngModelChange)="setWarehouse($event)">
              <option *ngFor="let w of warehouses" [value]="w.id">{{ w.name }}</option>
            </select>
          </label>
        </div>
      </div>
      <span class="head-actions">
        <a class="tohfa-btn tohfa-btn-secondary" style="text-decoration: none;" [routerLink]="fromDashboard() ? '/dashboard' : '/payouts'">
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ fromDashboard() ? 'Back to Dashboard' : 'Back to Accounts & Finance' }}
        </a>
        <a class="tohfa-btn tohfa-btn-outline-amber" style="text-decoration: none;" routerLink="/finance/revenue">
          <span class="material-symbols-outlined icon" aria-hidden="true">trending_up</span>{{ S.VIEW_REVENUE }}
        </a>
        <button *ngIf="canLog" type="button" class="tohfa-btn tohfa-btn-primary" (click)="openAdd()">
          <span class="material-symbols-outlined icon" aria-hidden="true">add</span>{{ S.ADD_EXPENSE }}
        </button>
      </span>
    </header>

    <p class="tohfa-banner tohfa-banner-success banner-row" *ngIf="notice() as n" role="status">
      <span>{{ n }}</span>
      <button type="button" class="banner-close" [attr.aria-label]="S.DISMISS" (click)="notice.set(null)"><span class="material-symbols-outlined icon" aria-hidden="true">close</span></button>
    </p>
    <p class="tohfa-banner tohfa-banner-danger" *ngIf="error() as e" role="alert">{{ e }}</p>

    <ul class="kpis kpis-4" [attr.aria-label]="S.KPI_REGION" *ngIf="summary() as s">
      <li class="tohfa-kpi-card kpi">
        <span><span class="kpi-label">{{ S.KPI_TODAY }}</span><span class="kpi-value big">{{ money(s.today) }}</span></span>
        <span class="round-chip tone-amber" aria-hidden="true"><span class="material-symbols-outlined icon">receipt_long</span></span>
      </li>
      <li class="tohfa-kpi-card kpi">
        <span><span class="kpi-label">{{ S.KPI_MONTH }}</span><span class="kpi-value big">{{ money(s.month) }}</span></span>
        <span class="round-chip tone-ok" aria-hidden="true"><span class="material-symbols-outlined icon">calendar_month</span></span>
      </li>
      <li class="tohfa-kpi-card kpi">
        <span><span class="kpi-label">{{ S.KPI_PENDING }}</span><span class="kpi-value big">{{ s.pending }}</span></span>
        <span class="round-chip tone-warn" aria-hidden="true"><span class="material-symbols-outlined icon">hourglass_top</span></span>
      </li>
      <li class="tohfa-kpi-card kpi">
        <span><span class="kpi-label">{{ S.KPI_APPROVED }}</span><span class="kpi-value big">{{ s.approved }}</span></span>
        <span class="round-chip tone-ok" aria-hidden="true"><span class="material-symbols-outlined icon">check_circle</span></span>
      </li>
    </ul>

    <section class="tohfa-card card" *ngIf="summary() as s">
      <h2 class="card-title"><span class="material-symbols-outlined icon" aria-hidden="true">account_balance</span>{{ S.CATEGORIES_TITLE }}</h2>
      <div class="cats">
        <div class="cat" *ngFor="let b of buckets"><span class="name">{{ S.BUCKET[b] }}</span><span class="val">{{ money(s.categories[b]) }}</span></div>
      </div>
    </section>

    <section class="filters" [attr.aria-label]="S.SEARCH">
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="exp-search">{{ S.SEARCH }}</label>
        <input id="exp-search" type="search" class="tohfa-input ctl" [placeholder]="S.SEARCH_PLACEHOLDER" [ngModel]="filter().query" (ngModelChange)="patch({ query: $event })" />
      </div>
      <label>
        <span class="visually-hidden">{{ S.COL_CATEGORY }}</span>
        <select class="tohfa-input ctl" [ngModel]="filter().category" (ngModelChange)="patch({ category: $event })">
          <option value="">{{ S.ALL_CATEGORIES }}</option>
          <option *ngFor="let c of categories" [value]="c">{{ S.CATEGORY[c] }}</option>
        </select>
      </label>
      <label>
        <span class="visually-hidden">{{ S.COL_STATUS }}</span>
        <select class="tohfa-input ctl" [ngModel]="filter().status" (ngModelChange)="patch({ status: $event })">
          <option value="">{{ S.ALL_STATUS }}</option>
          <option *ngFor="let st of statuses" [value]="st">{{ S.STATUS[st] }}</option>
        </select>
      </label>
      <div class="date-wrap">
        <button type="button" class="date-btn" [attr.aria-label]="S.DATE_RANGE" [attr.aria-expanded]="dateOpen()" (click)="toggleDates($event)">
          <span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>{{ rangeLabel() }}
        </button>
        <div class="date-panel" *ngIf="dateOpen()" (click)="$event.stopPropagation()">
          <label>{{ S.DATE_FROM }}<input type="date" class="tohfa-input" [ngModel]="filter().from" (ngModelChange)="patch({ from: $event ?? '' })" /></label>
          <label>{{ S.DATE_TO }}<input type="date" class="tohfa-input" [ngModel]="filter().to" (ngModelChange)="patch({ to: $event ?? '' })" /></label>
          <div class="date-actions">
            <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="patch({ from: '', to: '' })">{{ S.CLEAR_DATES }}</button>
            <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="dateOpen.set(false)">{{ S.DONE }}</button>
          </div>
        </div>
      </div>
      <button *ngIf="canExport" type="button" class="tohfa-btn tohfa-btn-outline-amber" (click)="exportCsv()">
        <span class="material-symbols-outlined icon" aria-hidden="true">download</span>{{ S.EXPORT }}
      </button>
    </section>

    <tohfa-data-table
      [columns]="columns"
      [headerTint]="true"
      [alwaysShowPager]="true"
      [pageWindowSize]="5"
      [rows]="rows()"
      [total]="total()"
      [page]="page()"
      [pageSize]="pageSize"
      [footerLabel]="footer()"
      [prevLabel]="S.PREVIOUS"
      [nextLabel]="S.NEXT"
      [emptyMessage]="S.EMPTY"
      (pageChange)="goToPage($event)"
    >
      <ng-template tohfaCell="id" let-row><a class="eid" [routerLink]="['/finance/expenses', row.id]">{{ row.id }}</a></ng-template>
      <ng-template tohfaCell="at" let-row><span class="muted">{{ dateTime(row.at) }}</span></ng-template>
      <ng-template tohfaCell="category" let-row><span class="cat-cell">{{ categoryLabel(row.category) }}</span></ng-template>
      <ng-template tohfaCell="title" let-row><span class="strong">{{ row.title }}</span></ng-template>
      <ng-template tohfaCell="warehouseName" let-row><span class="cat-cell">{{ row.warehouseName }}</span></ng-template>
      <ng-template tohfaCell="amount" let-row><span class="strong">{{ money(row.amount) }}</span></ng-template>
      <ng-template tohfaCell="status" let-row><span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(row.status)">{{ statusLabel(row.status) }}</span></ng-template>
      <ng-template tohfaCell="action" let-row>
        <span class="actions">
          <a class="eye" [routerLink]="['/finance/expenses', row.id]" [attr.aria-label]="S.viewExpense(text(row.id))"><span class="material-symbols-outlined icon" aria-hidden="true">visibility</span></a>
          <button type="button" class="kebab" [attr.aria-label]="S.moreActions(text(row.id))" [attr.aria-expanded]="menuFor() === row.id" (click)="toggleMenu(text(row.id), $event)">
            <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
          </button>
          <span class="menu" role="menu" *ngIf="menuFor() === row.id" (click)="$event.stopPropagation()">
            <a role="menuitem" [routerLink]="['/finance/expenses', row.id]">{{ S.MENU_VIEW }}</a>
            <ng-container *ngIf="canLog && row.status !== 'CANCELLED'">
              <button type="button" role="menuitem" (click)="openEdit(row)">{{ S.MENU_EDIT }}</button>
              <button type="button" role="menuitem" class="danger" (click)="cancel(text(row.id))">{{ S.MENU_CANCEL }}</button>
            </ng-container>
          </span>
        </span>
      </ng-template>
    </tohfa-data-table>
    <p class="note" *ngIf="canLog">{{ S.MOCK_NOTE }}</p>

    <tohfa-add-expense-modal *ngIf="modalOpen()" [expense]="editing()" (saved)="onSaved($event)" (closed)="closeModal()" />
  `,
})
export class ExpensesListComponent implements OnInit {
  private readonly service = inject(ExpensesService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly pageSize = PAGE_SIZE;
  readonly categories = CATEGORIES;
  readonly statuses = STATUSES;
  readonly buckets = SUMMARY_BUCKETS;
  readonly warehouses = this.service.warehouses();

  // UI gating only; POST /admin/expenses re-checks `finance.expense.log` (BR-62).
  @Input() openAddModal = false;

  readonly canLog = this.rbac.canMutate('finance.expense.log');
  readonly fromDashboard = signal(false);
  // GET /admin/exports/expenses re-checks `report.export.file` (BR-76).
  readonly canExport = this.rbac.can('report.export.file');

  readonly filter = signal<ExpenseFilter>({ query: '', category: '', status: '', ...this.service.defaultRange() });
  readonly warehouseId = signal(this.service.currentWarehouse());
  readonly page = signal(1);
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly summary = signal<ExpenseSummary | null>(null);
  readonly dateOpen = signal(false);
  readonly menuFor = signal<string | null>(null);
  readonly modalOpen = signal(false);
  readonly editing = signal<Expense | null>(null);
  readonly notice = signal<string | null>(null);
  readonly error = signal<string | null>(null);

  readonly columns: readonly Column[] = [
    { key: 'no', header: S.COL_NO },
    { key: 'id', header: S.COL_ID },
    { key: 'at', header: S.COL_DATE },
    { key: 'category', header: S.COL_CATEGORY },
    { key: 'title', header: S.COL_DESCRIPTION },
    { key: 'warehouseName', header: S.COL_WAREHOUSE },
    { key: 'paymentMethod', header: S.COL_METHOD, format: (v) => S.METHOD[v as PaymentMethod] ?? String(v) },
    { key: 'amount', header: S.COL_AMOUNT },
    { key: 'status', header: S.COL_STATUS },
    { key: 'action', header: S.COL_ACTION },
  ];

  readonly rangeLabel = computed(() => {
    const f = this.filter();
    if (f.from === '' && f.to === '') return S.ALL_DATES;
    return `${f.from === '' ? '…' : formatDay(f.from)} – ${f.to === '' ? '…' : formatDay(f.to)}`;
  });

  readonly footer = computed(() => {
    const b = pageBounds(this.page(), PAGE_SIZE, this.total());
    return S.showing(b.first, b.last, this.total());
  });

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        this.fromDashboard.set(params.get('from') === 'dashboard');
        if ((this.openAddModal || params.get('add') === '1') && this.canLog) {
          this.editing.set(null);
          this.modalOpen.set(true);
        }
      });
    // Success notice handed over by the Add Expense screen via router state.
    const savedId = (history.state as { expenseSaved?: string } | null)?.expenseSaved;
    if (savedId) this.notice.set(S.saved(savedId));
    this.load();
  }

  @HostListener('document:click')
  closePopovers(): void {
    this.dateOpen.set(false);
    this.menuFor.set(null);
  }

  setWarehouse(id: string): void {
    this.service.setWarehouse(id);
    this.warehouseId.set(id);
    this.page.set(1);
    this.load();
  }

  patch(p: Partial<ExpenseFilter>): void {
    this.filter.update((f) => ({ ...f, ...p }));
    this.page.set(1);
    this.load();
  }

  goToPage(p: number): void {
    this.page.set(p);
    this.load();
  }

  toggleDates(e: Event): void {
    e.stopPropagation();
    this.menuFor.set(null);
    this.dateOpen.update((o) => !o);
  }

  toggleMenu(id: string, e: Event): void {
    e.stopPropagation();
    this.dateOpen.set(false);
    this.menuFor.update((c) => (c === id ? null : id));
  }

  openAdd(): void {
    this.editing.set(null);
    this.modalOpen.set(true);
  }

  openEdit(row: Row): void {
    this.menuFor.set(null);
    this.editing.set(row as Expense);
    this.modalOpen.set(true);
  }

  closeModal(): void {
    this.modalOpen.set(false);
    this.editing.set(null);
  }

  onSaved(e: Expense): void {
    const wasEdit = this.editing() !== null;
    this.closeModal();
    this.error.set(null);
    this.notice.set(wasEdit ? S.updated(e.id) : S.saved(e.id));
    // Make sure the saved row is visible: clear filters it would fall outside of, go to page 1.
    const f = this.filter();
    const day = e.at.slice(0, 10);
    const outside = (f.from !== '' && day < f.from) || (f.to !== '' && day > f.to) || (f.category !== '' && f.category !== e.category) || (f.status !== '' && f.status !== e.status);
    if (outside || f.query !== '') this.filter.set({ query: '', category: '', status: '', from: '', to: '' });
    this.page.set(1);
    this.load();
  }

  cancel(id: string): void {
    this.menuFor.set(null);
    if (!window.confirm(S.confirmCancel(id))) return;
    this.service
      .cancel(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.notice.set(S.cancelled(id));
          this.load();
        },
        error: () => this.error.set(S.SAVE_FAILED),
      });
  }

  exportCsv(): void {
    this.service
      .exportRows(this.filter())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => {
        // BR-76 §4: the expenses export omits vendor, description and recorder.
        const csv = buildCsv(
          [S.COL_ID, S.COL_DATE, S.COL_CATEGORY, S.COL_WAREHOUSE, S.COL_METHOD, S.COL_AMOUNT, S.COL_STATUS],
          rows.map((e) => [e.id, e.at.replace('T', ' '), S.CATEGORY[e.category], e.warehouseName, S.METHOD[e.paymentMethod], csvMoney(e.amount), S.STATUS[e.status]]),
        );
        downloadText(S.CSV_FILE, csv);
      });
  }

  text(v: unknown): string {
    return typeof v === 'string' ? v : '';
  }

  money(v: unknown): string {
    return typeof v === 'number' ? formatInr(v) : S.NOT_AVAILABLE;
  }

  dateTime(v: unknown): string {
    return formatDayTime(this.text(v));
  }

  categoryLabel(c: unknown): string {
    return S.CATEGORY[c as ExpenseCategory] ?? this.text(c);
  }

  statusLabel(s: unknown): string {
    return S.STATUS[s as ExpenseStatus] ?? this.text(s);
  }

  badge(s: unknown): string {
    return EXPENSE_STATUS_BADGE[s as ExpenseStatus] ?? 'tohfa-badge-neutral';
  }

  private load(): void {
    this.service
      .list({ ...this.filter(), page: this.page(), pageSize: PAGE_SIZE })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        const offset = (res.page - 1) * PAGE_SIZE;
        this.rows.set(res.items.map((e, i) => ({ ...e, no: offset + i + 1 })));
        this.total.set(res.total);
        this.page.set(res.page);
      });
    this.service
      .summary()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((s) => this.summary.set(s));
  }
}
