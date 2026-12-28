/** Vouchers (mobile VoucherListScreen, BR-75): one per recorded expense; the number is shown only once it is opened. */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { PagedList } from '../pricing/pricing.resource';
import { inputValue } from '../produce/produce.resource';
import { VOUCHER_TYPES, voucherKpis, voucherRows, type VoucherType } from './finance-expenses.logic';
import { FIN_PARTS, FIN_STYLES, type FinanceRecord } from './finance-parts.component';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';
import type { ExpenseDto } from './finance.types';

const TYPE_LABEL = { All: 'finance.vouchers.type.all', Expense: 'finance.vouchers.type.expense', Revenue: 'finance.vouchers.type.revenue' } as const;

@Component({
  selector: 'tohfa-fin-vouchers',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.vouchers.title')"></tohfa-fin-header>
    <tohfa-fin-kpis [kpis]="kpis()"></tohfa-fin-kpis>
    <div class="ck-filter-shell">
      <div class="pc-toolbar pc-flush">
        <input class="input" type="search" data-testid="finance.voucher.search" [placeholder]="t('finance.vouchers.searchPlaceholder')" [attr.aria-label]="t('finance.vouchers.searchPlaceholder')" [value]="search()" (input)="search.set(read($event))" />
        <div class="chips" role="group" [attr.aria-label]="t('finance.vouchers.filter.type')">
          @for (kind of types; track kind) {
            <button type="button" class="chip" [class.selected]="type() === kind" [attr.aria-pressed]="type() === kind" (click)="type.set(kind)">{{ typeText(kind) }}</button>
          }
        </div>
        <select class="select pc-filter-select" [attr.aria-label]="t('finance.vouchers.filter.warehouses')" (change)="warehouse.set(read($event))">
          <option value="">{{ t('finance.vouchers.filter.allWarehouses') }}</option>
          @for (w of store.warehouses.data() ?? []; track w.id) {
            <option [value]="w.id" [selected]="warehouse() === w.id">{{ w.name }}</option>
          }
        </select>
      </div>
    </div>
    <p class="ck-note ck-note-info">{{ t('finance.vouchers.note') }}</p>

    @if (!list.loaded()) {
      <tohfa-pr-gate [ready]="false" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    } @else {
      @if (rows().length === 0) {
        <tohfa-pr-empty [title]="t('finance.vouchers.empty.title')" [body]="t('finance.vouchers.empty.subtitle')"></tohfa-pr-empty>
      } @else {
        <tohfa-fin-records [rows]="rows()" (opened)="nav.go({ view: 'voucher', id: $event })"></tohfa-fin-records>
      }
      <tohfa-fin-more [list]="list"></tohfa-fin-more>
    }
  `,
})
export class FinanceVouchersComponent {
  private readonly api = inject(FinanceService);
  readonly nav = inject(FinanceNav);
  readonly store = inject(FinanceStore);
  readonly t = ft;
  readonly read = inputValue;
  readonly types = VOUCHER_TYPES;
  readonly typeText = (type: VoucherType): string => ft(TYPE_LABEL[type]);

  readonly search = signal('');
  readonly type = signal<VoucherType>('All');
  readonly warehouse = signal('');
  readonly list = new PagedList<ExpenseDto>();
  readonly kpis = computed(() => voucherKpis(this.list.items().length, this.list.complete()));
  readonly rows = computed<FinanceRecord[]>(() =>
    voucherRows(this.list.items(), this.type(), this.search()).map((row) => ({
      id: row.id,
      title: row.category,
      status: row.status,
      tone: row.tone,
      amount: row.amount,
      lines: [row.subtitle, row.date],
    })),
  );

  constructor() {
    this.store.loadWarehouses();
    effect(
      () => {
        const warehouseId = this.warehouse();
        untracked(() => this.list.load((cursor) => this.api.expenses(warehouseId === '' ? {} : { warehouseId }, cursor)));
      },
      { allowSignalWrites: true },
    );
  }
}
