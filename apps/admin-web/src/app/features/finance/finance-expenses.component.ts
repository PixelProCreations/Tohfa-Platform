/** Expenses (mobile ExpenseListScreen, BR-62) and the read-only expense categories. */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { PagedList } from '../pricing/pricing.resource';
import { inputValue } from '../produce/produce.resource';
import { EXPENSE_PAYMENT_METHODS, EXPENSE_STATUSES, expenseFilters, expenseRow, expenseStatusLabel } from './finance-expenses.logic';
import { FIN_PARTS, FIN_STYLES, type FinanceRecord } from './finance-parts.component';
import { paymentMethodLabel } from './finance-reports.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';
import type { ExpenseDto } from './finance.types';

type FilterKey = 'categoryId' | 'paymentMethod' | 'status' | 'warehouseId';
interface Picker {
  key: FilterKey;
  label: string;
  all: string;
  options: readonly { id: string; name: string }[];
}

@Component({
  selector: 'tohfa-fin-expenses',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.expenses.title')">
      <button type="button" class="btn" data-testid="finance.vouchers" (click)="nav.go({ view: 'vouchers' })">{{ t('finance.hub.action.vouchers') }}</button>
      <button type="button" class="btn" data-testid="finance.categories" (click)="nav.go({ view: 'expense-categories' })">{{ t('finance.hub.action.categories') }}</button>
      <button type="button" class="btn btn-primary" data-testid="finance.addExpense" (click)="nav.go({ view: 'expense-new' })">{{ t('finance.expenses.add') }}</button>
    </tohfa-fin-header>

    <div class="ck-filter-shell">
      <div class="pc-toolbar pc-flush">
        @for (picker of pickers(); track picker.key) {
          <label class="field">
            <span class="label">{{ picker.label }}</span>
            <select class="select pc-filter-select" [attr.data-testid]="'finance.filter.' + picker.key" (change)="pick(picker.key, $event)">
              <option value="" [selected]="picked()[picker.key] === ''">{{ picker.all }}</option>
              @for (o of picker.options; track o.id) {
                <option [value]="o.id" [selected]="picked()[picker.key] === o.id">{{ o.name }}</option>
              }
            </select>
          </label>
        }
      </div>
    </div>
    @if (store.categories.error()) {
      <p class="ck-note ck-note-error">{{ t('finance.expenses.categoriesError') }}</p>
    }

    @if (!list.loaded()) {
      <tohfa-pr-gate [ready]="false" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    } @else if (rows().length === 0) {
      <tohfa-pr-empty [title]="t('finance.expenses.empty.title')" [body]="t('finance.expenses.empty.subtitle')"></tohfa-pr-empty>
    } @else {
      <tohfa-fin-records [rows]="rows()" (opened)="nav.go({ view: 'expense', id: $event })"></tohfa-fin-records>
      <tohfa-fin-more [list]="list"></tohfa-fin-more>
    }
  `,
})
export class FinanceExpensesComponent {
  private readonly api = inject(FinanceService);
  readonly nav = inject(FinanceNav);
  readonly store = inject(FinanceStore);
  readonly t = ft;
  readonly list = new PagedList<ExpenseDto>();
  readonly picked = signal<Readonly<Record<FilterKey, string>>>({ categoryId: '', paymentMethod: '', status: '', warehouseId: '' });

  readonly pickers = computed<Picker[]>(() => {
    const all = ft('finance.expenses.filter.all');
    const categories = this.store.categories.data()?.items ?? [];
    const warehouses = this.store.warehouses.data() ?? [];
    return [
      ...(categories.length === 0 ? [] : [{ key: 'categoryId' as const, label: ft('finance.expenses.filter.category'), all, options: categories }]),
      { key: 'paymentMethod', label: ft('finance.expenses.filter.paymentMethod'), all, options: EXPENSE_PAYMENT_METHODS.map((id) => ({ id, name: paymentMethodLabel(id) })) },
      { key: 'status', label: ft('finance.expenses.filter.status'), all, options: EXPENSE_STATUSES.map((id) => ({ id, name: expenseStatusLabel(id) })) },
      ...(warehouses.length === 0 ? [] : [{ key: 'warehouseId' as const, label: ft('finance.expenseDetail.field.warehouse'), all: ft('finance.picker.allWarehouses'), options: warehouses }]),
    ];
  });
  readonly rows = computed<FinanceRecord[]>(() =>
    this.list.items().map((dto) => {
      const row = expenseRow(dto);
      return { id: row.id, title: row.category, status: row.status, tone: row.tone, amount: row.amount, lines: [row.subtitle, row.date] };
    }),
  );

  constructor() {
    this.store.loadCategories();
    this.store.loadWarehouses();
    effect(
      () => {
        const filters = expenseFilters(this.picked());
        untracked(() => this.list.load((cursor) => this.api.expenses(filters, cursor)));
      },
      { allowSignalWrites: true },
    );
  }

  pick(key: FilterKey, event: Event): void {
    const value = inputValue(event);
    this.picked.update((all) => ({ ...all, [key]: value }));
  }
}

@Component({
  selector: 'tohfa-fin-expense-categories',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.categories.title')"></tohfa-fin-header>
    <p class="ck-note ck-note-info">{{ t('finance.categories.readOnlyNote') }}</p>
    @if (store.categories.data(); as categories) {
      @if (categories.items.length === 0) {
        <tohfa-pr-empty [title]="t('finance.categories.empty.title')" [body]="t('finance.categories.empty.subtitle')"></tohfa-pr-empty>
      } @else {
        <section class="card">
          @for (c of categories.items; track c.id) {
            <div class="kv" data-testid="finance.category"><span class="name">{{ c.name }}</span></div>
          }
        </section>
      }
    } @else {
      <tohfa-pr-gate [ready]="false" [error]="store.categories.error()" (retry)="store.categories.reload()"></tohfa-pr-gate>
    }
  `,
})
export class FinanceExpenseCategoriesComponent {
  readonly store = inject(FinanceStore);
  readonly t = ft;

  constructor() {
    this.store.loadCategories();
  }
}
