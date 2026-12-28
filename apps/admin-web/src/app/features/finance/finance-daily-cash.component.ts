/**
 * Daily Cash (mobile DailyCashScreen, BR-74): one warehouse's figures of today and the end-of-day close. The figures
 * and the stored difference are the server's; only the preview while typing is computed here. A difference is never
 * refused, and a day is closed once.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { dayAndTime, dayOnly } from '../audits/audits-dates.logic';
import { produceErrorText } from '../produce/produce.logic';
import { Resource, inputValue } from '../produce/produce.resource';
import { writeFingerprint } from './finance-api.logic';
import { cashCloseBody, cashDifference } from './finance-cash.logic';
import { todayInIndia } from './finance-dates.logic';
import { moneyText, paiseOf, signedPaiseText } from './finance-money.logic';
import { FIN_PARTS, FIN_STYLES } from './finance-parts.component';
import { FinanceService } from './finance.service';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';
import type { CashCloseDto, DailyCashDto } from './finance.types';

@Component({
  selector: 'tohfa-fin-daily-cash',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('dailyCash.title')" [subtitle]="day(date)">
      @if (store.warehouses.data(); as warehouses) {
        <select class="select pc-filter-select" data-testid="finance.cash.warehouse" [disabled]="store.cashClose.pending()" [attr.aria-label]="t('finance.expenseDetail.field.warehouse')" (change)="pick($event)">
          <option value="" [selected]="warehouse() === ''">{{ t('finance.web.pickWarehouse') }}</option>
          @for (w of warehouses; track w.id) {
            <option [value]="w.id" [selected]="warehouse() === w.id">{{ w.name }}</option>
          }
        </select>
      }
    </tohfa-fin-header>

    @if (warehouse() === '') {
      @if (store.warehouses.data() === undefined && (store.warehouses.loading() || store.warehouses.error())) {
        <tohfa-pr-gate [ready]="false" [error]="store.warehouses.error()" (retry)="store.warehouses.reload()"></tohfa-pr-gate>
      } @else {
        <tohfa-pr-empty [title]="t('finance.picker.pickWarehouse')"></tohfa-pr-empty>
      }
    } @else {
      @if (daily.data(); as d) {
        <div class="grid-2">
          <section class="card">
            <h2 class="section-title">{{ t('dailyCash.section.opening') }}</h2>
            <tohfa-fin-rows [rows]="figures().opening"></tohfa-fin-rows>
            <p class="caption">{{ d.system.openingFrom ? t('dailyCash.openingFrom', { date: day(d.system.openingFrom) }) : t('dailyCash.openingNone') }}</p>
          </section>
          <section class="card">
            <h2 class="section-title">{{ t('dailyCash.section.cashIn') }}</h2>
            <tohfa-fin-rows [rows]="figures().cashIn"></tohfa-fin-rows>
          </section>
          <section class="card">
            <h2 class="section-title">{{ t('dailyCash.section.cashOut') }}</h2>
            <tohfa-fin-rows [rows]="figures().cashOut"></tohfa-fin-rows>
          </section>
          <section class="card">
            <h2 class="section-title">{{ t('dailyCash.section.closing') }}</h2>
            <tohfa-fin-rows [rows]="figures().closing"></tohfa-fin-rows>
            <p class="caption">{{ t('dailyCash.serverNote') }}</p>
          </section>
        </div>

        <section class="card">
          <div class="row-between">
            <h2 class="section-title">{{ t('dailyCash.section.close') }}</h2>
            <tohfa-fin-badge [label]="t(close() ? 'dailyCash.status.closed' : 'dailyCash.status.open')" [tone]="close() ? 'ok' : 'warn'"></tohfa-fin-badge>
          </div>
          @if (close(); as c) {
            <tohfa-fin-rows [rows]="closeRows(c)"></tohfa-fin-rows>
            <p class="ck-note ck-note-success" data-testid="finance.cash.closed">{{ t('dailyCash.closedNote') }}</p>
          } @else {
            <form (submit)="submit($event)">
              <div class="pc-form-grid">
                <label class="field">
                  <span class="label">{{ t('dailyCash.countLabel') }}</span>
                  <input class="input" inputmode="decimal" data-testid="finance.cash.count" [placeholder]="t('dailyCash.countPlaceholder')" [disabled]="store.cashClose.pending()" [value]="counted()" (input)="count($event)" />
                  @if (invalid()) {
                    <span class="error-text">{{ t('dailyCash.invalidCount') }}</span>
                  }
                </label>
                <label class="field">
                  <span class="label">{{ t('dailyCash.noteLabel') }}</span>
                  <textarea class="input" rows="2" data-testid="finance.cash.note" [placeholder]="t('dailyCash.notePlaceholder')" [disabled]="store.cashClose.pending()" [value]="note()" (input)="note.set(read($event))"></textarea>
                </label>
              </div>
              @if (difference(); as diff) {
                <div class="kv">
                  <span class="kv-label">{{ t('dailyCash.difference') }}</span>
                  <span class="kv-value" data-testid="finance.cash.difference" [class.fin-short]="diff.paise < 0" [class.fin-over]="diff.paise > 0">{{ diff.text }}</span>
                </div>
              }
              <p class="caption">{{ t('dailyCash.differenceHint') }}</p>
              @if (failure(); as message) {
                <p class="ck-note ck-note-error" role="alert" data-testid="finance.cash.error">{{ message }}</p>
              }
              <div class="btn-row">
                <button type="submit" class="btn btn-primary" data-testid="finance.cash.submit" [disabled]="store.cashClose.pending() || counted().trim() === ''">
                  {{ store.cashClose.pending() ? t('dailyCash.submitting') : t('dailyCash.submit') }}
                </button>
              </div>
            </form>
          }
        </section>
      } @else {
        <tohfa-pr-gate [ready]="false" [error]="daily.error()" (retry)="daily.reload()"></tohfa-pr-gate>
      }
    }
  `,
})
export class FinanceDailyCashComponent {
  private readonly api = inject(FinanceService);
  readonly store = inject(FinanceStore);
  readonly t = ft;
  readonly read = inputValue;
  readonly day = dayOnly;
  readonly date = todayInIndia();

  readonly warehouse = signal('');
  readonly counted = signal('');
  readonly note = signal('');
  readonly invalid = signal(false);
  private readonly justClosed = signal<CashCloseDto | null>(null);
  readonly daily = new Resource<DailyCashDto>();

  readonly close = computed(() => this.justClosed() ?? this.daily.data()?.closed ?? null);
  /** An object, so that an exact count (0) is still drawn. */
  readonly difference = computed(() => {
    const paise = cashDifference(this.counted(), this.daily.data()?.system.expectedClosing ?? '');
    return paise === null ? null : { paise, text: signedPaiseText(paise) };
  });
  /** The warehouse the last close was sent for: its failure must not show under another one. */
  private readonly sentFor = signal('');
  readonly failure = computed(() => {
    const err = this.sentFor() === this.warehouse() ? this.store.cashClose.error() : null;
    return err === null ? null : produceErrorText(err);
  });
  readonly figures = computed(() => {
    const s = this.daily.data()?.system;
    const row = (id: string, label: Parameters<typeof ft>[0], value: string | undefined) => ({ id, label: ft(label), value: moneyText(value) });
    return {
      opening: [row('openingCash', 'dailyCash.openingCash', s?.openingCash)],
      cashIn: [row('cashSales', 'dailyCash.cashSales', s?.cashSales), row('cashTopUps', 'dailyCash.cashTopUps', s?.cashTopUps)],
      cashOut: [row('cashExpenses', 'dailyCash.cashExpenses', s?.cashExpenses)],
      closing: [{ ...row('expectedClosing', 'dailyCash.expectedClosing', s?.expectedClosing), total: true }],
    };
  });

  constructor() {
    this.store.loadWarehouses();
    effect(
      () => {
        const id = this.warehouse();
        untracked(() => {
          if (id !== '') this.daily.load(id, () => this.api.dailyCash(this.date, id));
        });
      },
      { allowSignalWrites: true },
    );
  }

  closeRows(c: CashCloseDto): { id: string; label: string; value: string }[] {
    const difference = paiseOf(c.difference);
    return [
      { id: 'closeExpected', label: ft('dailyCash.expectedClosing'), value: moneyText(c.expectedClosing) },
      { id: 'closeCounted', label: ft('dailyCash.counted'), value: moneyText(c.countedCash) },
      { id: 'closeDifference', label: ft('dailyCash.difference'), value: difference === null ? moneyText(null) : signedPaiseText(difference) },
      ...(c.note === null || c.note === '' ? [] : [{ id: 'closeNote', label: ft('dailyCash.note'), value: c.note }]),
      { id: 'closedAt', label: ft('dailyCash.closedAt'), value: dayAndTime(c.createdAt) },
    ];
  }

  /** Another warehouse starts with an empty form. The unsent key is kept: only a success ends the action. */
  pick(event: Event): void {
    this.counted.set('');
    this.note.set('');
    this.invalid.set(false);
    this.justClosed.set(null);
    this.warehouse.set(inputValue(event));
  }

  count(event: Event): void {
    this.counted.set(inputValue(event));
    this.invalid.set(false);
  }

  async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.store.cashClose.pending()) return;
    const body = cashCloseBody({ date: this.date, counted: this.counted(), note: this.note(), warehouseId: this.warehouse() });
    this.invalid.set(body === null);
    if (body === null) return;
    this.sentFor.set(body.warehouseId);
    const sent = await this.store.cashClose.run(writeFingerprint('cash-close', body.warehouseId, body), (key) => this.api.closeCash(body, key));
    if (sent.ok) {
      this.store.cashClose.finish();
      this.justClosed.set(sent.value);
    } else {
      // The day may have been closed elsewhere (409): the stored close must show.
      this.daily.reload();
    }
  }
}
