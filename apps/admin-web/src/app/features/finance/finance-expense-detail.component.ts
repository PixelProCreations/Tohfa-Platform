/** One expense (BR-62) and its voucher (BR-75), both read-only. */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { dayAndTime, dayOnly } from '../audits/audits-dates.logic';
import { Resource } from '../produce/produce.resource';
import { expenseStatusLabel, expenseStatusTone, voucherWarehouse } from './finance-expenses.logic';
import { moneyText } from './finance-money.logic';
import { FIN_PARTS, FIN_STYLES } from './finance-parts.component';
import { paymentMethodLabel } from './finance-reports.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';
import type { ExpenseDto, ExpenseVoucherDto } from './finance.types';

const orNotRecorded = (value: string | null): string => value ?? ft('finance.expenseDetail.notRecorded');

@Component({
  selector: 'tohfa-fin-expense',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.expenseDetail.title')"></tohfa-fin-header>
    @if (id === undefined) {
      <tohfa-pr-empty [title]="t('finance.expenseDetail.notFound.title')" [body]="t('finance.expenseDetail.notFound.subtitle')"></tohfa-pr-empty>
    } @else {
      @if (expense.data(); as e) {
        <div class="grid-2">
          <section class="card">
            <div class="row-between">
              <h2 class="section-title">{{ t('finance.expenseDetail.section.details') }}</h2>
              <tohfa-fin-badge [label]="status(e)" [tone]="tone(e)"></tohfa-fin-badge>
            </div>
            <tohfa-fin-rows [rows]="rows()"></tohfa-fin-rows>
          </section>
          <section class="card">
            <h2 class="section-title">{{ t('finance.expenseDetail.section.voucher') }}</h2>
            <p class="caption">{{ t('finance.expenseDetail.voucherNote') }}</p>
            <div class="btn-row">
              <button type="button" class="btn" data-testid="finance.viewVoucher" (click)="nav.go({ view: 'voucher', id: e.id, from: 'expense' })">{{ t('finance.expenseDetail.viewVoucher') }}</button>
            </div>
          </section>
        </div>
      } @else {
        <tohfa-pr-gate [ready]="false" [error]="expense.error()" (retry)="expense.reload()"></tohfa-pr-gate>
      }
    }
  `,
})
export class FinanceExpenseDetailComponent {
  private readonly api = inject(FinanceService);
  private readonly store = inject(FinanceStore);
  readonly nav = inject(FinanceNav);
  readonly t = ft;
  readonly id = this.nav.target().id;
  readonly expense = new Resource<ExpenseDto>();
  readonly status = (e: ExpenseDto): string => expenseStatusLabel(e.status);
  readonly tone = (e: ExpenseDto): ReturnType<typeof expenseStatusTone> => expenseStatusTone(e.status);

  readonly rows = computed(() => {
    const e = this.expense.data();
    if (e === undefined) return [];
    return [
      { id: 'category', label: ft('finance.expenseDetail.field.category'), value: e.category },
      { id: 'amount', label: ft('finance.expenseDetail.field.amount'), value: moneyText(e.amount), total: true },
      { id: 'date', label: ft('finance.expenseDetail.field.date'), value: dayOnly(e.expenseDate) },
      { id: 'paymentMethod', label: ft('finance.expenseDetail.field.paymentMethod'), value: paymentMethodLabel(e.paymentMethod) },
      { id: 'vendor', label: ft('finance.expenseDetail.field.vendor'), value: orNotRecorded(e.vendor) },
      { id: 'description', label: ft('finance.expenseDetail.field.description'), value: orNotRecorded(e.description) },
      { id: 'warehouse', label: ft('finance.expenseDetail.field.warehouse'), value: this.store.warehouseName(e.warehouseId) },
      { id: 'recordedAt', label: ft('finance.expenseDetail.field.recordedAt'), value: dayAndTime(e.createdAt) },
    ];
  });

  constructor() {
    this.store.loadWarehouses();
    const id = this.id;
    if (id !== undefined) this.expense.load(id, () => this.api.expense(id));
  }
}

@Component({
  selector: 'tohfa-fin-voucher',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.voucherDetail.title')"></tohfa-fin-header>
    @if (id === undefined) {
      <tohfa-pr-empty [title]="t('finance.voucherDetail.notFound.title')" [body]="t('finance.voucherDetail.notFound.subtitle')"></tohfa-pr-empty>
    } @else if (voucher.data() === undefined) {
      <tohfa-pr-gate [ready]="false" [error]="voucher.error()" (retry)="voucher.reload()"></tohfa-pr-gate>
    } @else {
      <section class="card"><tohfa-fin-rows [rows]="rows()"></tohfa-fin-rows></section>
    }
  `,
})
export class FinanceVoucherComponent {
  private readonly api = inject(FinanceService);
  readonly t = ft;
  /** A voucher is addressed by its expense. */
  readonly id = inject(FinanceNav).target().id;
  readonly voucher = new Resource<ExpenseVoucherDto>();

  readonly rows = computed(() => {
    const v = this.voucher.data();
    if (v === undefined) return [];
    return [
      { id: 'voucherNumber', label: ft('finance.voucherDetail.field.voucherNumber'), value: v.voucherNumber },
      { id: 'warehouse', label: ft('finance.voucherDetail.field.warehouse'), value: voucherWarehouse(v.warehouse) },
      { id: 'category', label: ft('finance.voucherDetail.field.category'), value: v.category },
      { id: 'amount', label: ft('finance.voucherDetail.field.amount'), value: moneyText(v.amount), total: true },
      { id: 'date', label: ft('finance.voucherDetail.field.date'), value: dayOnly(v.expenseDate) },
      { id: 'paymentMethod', label: ft('finance.voucherDetail.field.paymentMethod'), value: paymentMethodLabel(v.paymentMethod) },
      { id: 'vendor', label: ft('finance.voucherDetail.field.vendor'), value: orNotRecorded(v.vendor) },
      { id: 'description', label: ft('finance.voucherDetail.field.description'), value: orNotRecorded(v.description) },
      { id: 'status', label: ft('finance.voucherDetail.field.status'), value: expenseStatusLabel(v.status) },
      { id: 'recordedBy', label: ft('finance.voucherDetail.field.recordedBy'), value: v.recordedBy.name },
    ];
  });

  constructor() {
    const id = this.id;
    if (id !== undefined) this.voucher.load(id, () => this.api.voucher(id));
  }
}
