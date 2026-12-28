/** Add Expense (mobile AddExpenseScreen, BR-62): POST /admin/expenses. A failed save replays its Idempotency-Key. */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { inputValue } from '../produce/produce.resource';
import { produceErrorText } from '../produce/produce.logic';
import { writeFingerprint } from './finance-api.logic';
import { todayInIndia } from './finance-dates.logic';
import { EXPENSE_PAYMENT_METHODS, expenseBody, expenseErrors, type ExpenseForm } from './finance-expenses.logic';
import { FIN_PARTS, FIN_STYLES } from './finance-parts.component';
import { paymentMethodLabel } from './finance-reports.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';

@Component({
  selector: 'tohfa-fin-expense-form',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.addExpense.title')"></tohfa-fin-header>
    @if (store.categories.data() === undefined) {
      <tohfa-pr-gate [ready]="false" [error]="store.categories.error()" (retry)="store.categories.reload()"></tohfa-pr-gate>
    } @else if (categories().length === 0) {
      <tohfa-pr-empty [title]="t('finance.addExpense.category.emptyTitle')" [body]="t('finance.addExpense.category.emptySubtitle')"></tohfa-pr-empty>
    } @else {
      <form class="card" (submit)="save($event)">
        <div class="pc-form-grid">
          <label class="field">
            <span class="label">{{ required('finance.addExpense.section.category') }}</span>
            <select class="select" data-testid="finance.expense.category" (change)="set('categoryId', $event)">
              <option value="" [selected]="form().categoryId === ''"></option>
              @for (c of categories(); track c.id) {
                <option [value]="c.id" [selected]="form().categoryId === c.id">{{ c.name }}</option>
              }
            </select>
            @if (errors().category; as message) { <span class="error-text">{{ message }}</span> }
          </label>
          <label class="field">
            <span class="label">{{ required('finance.expenseDetail.field.warehouse') }}</span>
            <select class="select" data-testid="finance.expense.warehouse" (change)="set('warehouseId', $event)">
              <option value="" [selected]="form().warehouseId === ''"></option>
              @for (w of store.warehouses.data() ?? []; track w.id) {
                <option [value]="w.id" [selected]="form().warehouseId === w.id">{{ w.name }}</option>
              }
            </select>
            @if (errors().warehouse; as message) { <span class="error-text">{{ message }}</span> }
            @if (store.warehouses.error()) { <span class="error-text">{{ t('finance.picker.loadError') }}</span> }
          </label>
          <label class="field">
            <span class="label">{{ required('finance.addExpense.section.amount') }}</span>
            <input class="input" inputmode="decimal" data-testid="finance.expense.amount" [attr.aria-label]="t('finance.addExpense.amount.a11y')" [placeholder]="t('finance.addExpense.amount.placeholder')" [value]="form().amount" (input)="set('amount', $event)" />
            @if (errors().amount; as message) { <span class="error-text">{{ message }}</span> }
          </label>
          <label class="field">
            <span class="label">{{ required('finance.addExpense.section.date') }}</span>
            <input class="input" type="date" data-testid="finance.expense.date" [attr.aria-label]="t('finance.addExpense.date.a11y')" [value]="form().expenseDate" (input)="set('expenseDate', $event)" />
            @if (errors().date; as message) { <span class="error-text">{{ message }}</span> }
          </label>
          <div class="field">
            <span class="label">{{ required('finance.addExpense.section.paymentMethod') }}</span>
            <div class="chips">
              @for (m of methods; track m) {
                <button type="button" class="chip" [attr.data-testid]="'finance.expense.method.' + m" [class.selected]="form().paymentMethod === m" [attr.aria-pressed]="form().paymentMethod === m" (click)="put('paymentMethod', m)">{{ methodText(m) }}</button>
              }
            </div>
            @if (errors().paymentMethod; as message) { <span class="error-text">{{ message }}</span> }
          </div>
          <label class="field">
            <span class="label">{{ optional('finance.addExpense.section.vendor') }}</span>
            <input class="input" data-testid="finance.expense.vendor" [placeholder]="t('finance.addExpense.vendor.placeholder')" [value]="form().vendor" (input)="set('vendor', $event)" />
          </label>
          <label class="field pc-span">
            <span class="label">{{ optional('finance.addExpense.section.description') }}</span>
            <textarea class="input" rows="3" [placeholder]="t('finance.addExpense.description.placeholder')" [value]="form().description" (input)="set('description', $event)"></textarea>
          </label>
        </div>
        <p class="ck-note ck-note-info">{{ t('finance.addExpense.note.recordOnly') }}</p>
        @if (failure(); as message) {
          <p class="ck-note ck-note-error" role="alert" data-testid="finance.expense.error">{{ message }}</p>
        }
        <div class="btn-row">
          <button type="submit" class="btn btn-primary" data-testid="finance.expense.save" [disabled]="store.expenseWrite.pending()">
            {{ store.expenseWrite.pending() ? t('finance.addExpense.saving') : t('finance.addExpense.save') }}
          </button>
        </div>
      </form>
    }
  `,
})
export class FinanceExpenseFormComponent {
  private readonly api = inject(FinanceService);
  private readonly nav = inject(FinanceNav);
  readonly store = inject(FinanceStore);
  readonly t = ft;
  readonly methods = EXPENSE_PAYMENT_METHODS;
  readonly methodText = paymentMethodLabel;

  readonly form = signal<ExpenseForm>({ categoryId: '', amount: '', expenseDate: todayInIndia(), paymentMethod: '', vendor: '', description: '', warehouseId: '' });
  private readonly submitted = signal(false);
  readonly categories = computed(() => this.store.categories.data()?.items ?? []);
  readonly errors = computed(() => (this.submitted() ? expenseErrors(this.form()) : {}));
  readonly failure = computed(() => {
    // A failure of an earlier visit is not this form's.
    const err = this.submitted() ? this.store.expenseWrite.error() : null;
    return err === null ? null : produceErrorText(err);
  });

  constructor() {
    this.store.loadCategories();
    this.store.loadWarehouses();
  }

  required(label: Parameters<typeof ft>[0]): string {
    return `${ft(label)} (${ft('finance.addExpense.required')})`;
  }

  optional(label: Parameters<typeof ft>[0]): string {
    return `${ft(label)} (${ft('finance.addExpense.optional')})`;
  }

  set(field: keyof ExpenseForm, event: Event): void {
    this.put(field, inputValue(event));
  }

  put(field: keyof ExpenseForm, value: string): void {
    this.form.update((form) => ({ ...form, [field]: value }));
  }

  async save(event: Event): Promise<void> {
    event.preventDefault();
    this.submitted.set(true);
    const body = expenseBody(this.form());
    if (body === null || this.store.expenseWrite.pending()) return;
    const sent = await this.store.expenseWrite.run(writeFingerprint('expense', 'new', body), (key) => this.api.createExpense(body, key));
    if (!sent.ok) return;
    this.store.expenseWrite.finish();
    this.nav.replace({ view: 'expense', id: sent.value.id });
  }
}
