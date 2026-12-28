/** Invoices & GST Billing (mobile InvoicesGstBillingScreen) and one invoice (InvoiceDetailScreen, BR-325). */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NO_VALUE, orDash } from '../audits/audits-dates.logic';
import { Resource } from '../produce/produce.resource';
import { moneyText } from './finance-money.logic';
import { FIN_PARTS, FIN_STYLES } from './finance-parts.component';
import {
  invoiceAmountRows,
  invoiceGeneratedBy,
  invoiceInfoRows,
  invoicePaymentRows,
  invoiceRow,
  invoiceStatusLabel,
  invoiceTimeline,
  searchRows,
  type InvoiceAction,
} from './finance-records.logic';
import { countText } from './finance-reports.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';
import type { CursorPage, InvoiceDetailDto, InvoiceListItemDto } from './finance.types';

@Component({
  selector: 'tohfa-fin-invoices',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.invoices.title')"></tohfa-fin-header>
    <tohfa-fin-search [placeholder]="t('finance.web.invoices.search')" [counter]="counter()" [(value)]="search"></tohfa-fin-search>
    @if (list.data() === undefined) {
      <tohfa-pr-gate [ready]="false" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    } @else if (rows().length === 0) {
      <tohfa-pr-empty [title]="t(search().trim() ? 'wiringFinance.invoices.noMatch' : 'wiringFinance.invoices.empty')"></tohfa-pr-empty>
    } @else {
      <div class="pc-cards">
        @for (row of rows(); track row.id) {
          <article class="card" data-testid="finance.invoice">
            <div class="row-between">
              <h2 class="name">{{ row.title }}</h2>
              <tohfa-fin-badge [label]="row.status" [tone]="row.tone"></tohfa-fin-badge>
            </div>
            <p class="pc-line">{{ row.subtitle }}</p>
            <div class="btn-row">
              @for (action of row.actions; track action) {
                <button type="button" class="btn btn-sm" [attr.data-testid]="'finance.invoice.' + action" [disabled]="action === 'Download' && store.opening() !== null" (click)="act(action, row.id)">
                  {{ action === 'Download' && store.opening() === row.id ? t('async.loading') : label(action) }}
                </button>
              }
            </div>
          </article>
        }
      </div>
    }
  `,
})
export class FinanceInvoicesComponent {
  private readonly api = inject(FinanceService);
  private readonly nav = inject(FinanceNav);
  readonly store = inject(FinanceStore);
  readonly t = ft;
  readonly search = signal('');
  readonly list = new Resource<CursorPage<InvoiceListItemDto>>();
  private readonly summary = new Resource<{ count: number }>();
  readonly counter = computed(() => ft('wiringFinance.invoices.counter', { count: countText(this.summary.data()?.count), warehouses: NO_VALUE }));
  readonly rows = computed(() => searchRows((this.list.data()?.items ?? []).map(invoiceRow), this.search(), (r) => [r.title, r.subtitle, r.status]));

  constructor() {
    this.list.load('invoices', () => this.api.invoices());
    this.summary.load('summary', () => this.api.invoiceSummary());
  }

  label(action: InvoiceAction): string {
    return ft(`finance.web.invoices.action.${action}`);
  }

  act(action: InvoiceAction, id: string): void {
    if (action === 'Download') void this.store.openInvoice(id);
    else if (action === 'History') this.nav.go({ view: 'history' });
    else this.nav.go({ view: 'invoice', id });
  }
}

@Component({
  selector: 'tohfa-fin-invoice',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('billing.detail.title')" [subtitle]="subtitle()">
      @if (invoice.data(); as i) {
        <button type="button" class="btn" data-testid="finance.invoice.pdf" [disabled]="store.opening() !== null" (click)="store.openInvoice(i.id)">
          {{ store.opening() === null ? t('finance.web.invoices.print') : t('async.loading') }}
        </button>
      }
    </tohfa-fin-header>
    @if (id === undefined) {
      <tohfa-pr-empty [title]="t('billing.detail.notFound', { id: '' })"></tohfa-pr-empty>
    } @else {
      @if (invoice.data(); as i) {
        <section class="card">
          <h2 class="section-title">{{ t('billing.detail.brandName') }}</h2>
          <p class="caption">{{ t('billing.detail.brandTagline') }}</p>
          <p class="name">{{ t('billing.detail.docLabel', { number: i.invoiceNumber }) }}</p>
        </section>
        <div class="grid-2">
          <section class="card">
            <h2 class="section-title">{{ t('billing.detail.section.info') }}</h2>
            <tohfa-fin-rows [rows]="info(i)"></tohfa-fin-rows>
          </section>
          <section class="card">
            <h2 class="section-title">{{ t('billing.detail.section.billTo') }}</h2>
            <p class="name">{{ dash(i.buyerName) }}</p>
            <p class="caption">{{ t('billing.detail.billToDetails', { id: dash(i.adminContext?.customerCode) }) }}</p>
          </section>
        </div>
        <section class="card">
          <h2 class="section-title">{{ t('billing.detail.section.lines') }}</h2>
          @for (line of i.lines; track $index) {
            <div class="kv">
              <span>
                <span class="name">{{ line.description }}</span>
                <span class="pc-line">{{ t('billing.detail.lineQty', { qty: line.qty, price: money(line.unitPrice) }) }}</span>
                @if (line.unit) {
                  <span class="pc-line">{{ t('billing.detail.lineUnit', { unit: line.unit }) }}</span>
                }
                @if (line.hsnCode) {
                  <span class="pc-line">{{ t('billing.detail.hsn', { code: line.hsnCode }) }}</span>
                }
              </span>
              <span class="kv-value">{{ money(line.total) }}</span>
            </div>
          } @empty {
            <p class="caption">{{ t('billing.detail.noLines') }}</p>
          }
        </section>
        <div class="grid-2">
          <section class="card">
            <h2 class="section-title">{{ t('billing.detail.section.amount') }}</h2>
            <tohfa-fin-rows [rows]="amounts(i)"></tohfa-fin-rows>
          </section>
          <section class="card">
            <h2 class="section-title">{{ t('billing.detail.section.payment') }}</h2>
            <tohfa-fin-rows [rows]="payment(i)"></tohfa-fin-rows>
          </section>
          <section class="card">
            <h2 class="section-title">{{ t('billing.detail.section.timeline') }}</h2>
            <ol class="fin-steps">
              @for (step of timeline(i); track step.id) {
                <li><span class="name">{{ step.title }}</span><span class="pc-line">{{ step.time }}</span></li>
              }
            </ol>
          </section>
          <section class="card">
            <h2 class="section-title">{{ t('billing.detail.generatedBy') }}</h2>
            <p class="name">{{ generatedBy(i) }}</p>
          </section>
        </div>
        <p class="ck-note ck-note-info">{{ t('billing.detail.note.farmAnonymous') }}</p>
        <p class="ck-note ck-note-info">{{ t('billing.detail.note.signedLink') }}</p>
      } @else {
        <tohfa-pr-gate [ready]="false" [error]="invoice.error()" (retry)="invoice.reload()"></tohfa-pr-gate>
      }
    }
  `,
})
export class FinanceInvoiceComponent {
  private readonly api = inject(FinanceService);
  readonly store = inject(FinanceStore);
  readonly t = ft;
  readonly money = moneyText;
  readonly dash = orDash;
  readonly info = invoiceInfoRows;
  readonly amounts = (i: InvoiceDetailDto) => invoiceAmountRows(i).map((row) => ({ ...row, total: row.id === 'total' }));
  readonly payment = invoicePaymentRows;
  readonly timeline = invoiceTimeline;
  readonly generatedBy = invoiceGeneratedBy;
  readonly id = inject(FinanceNav).target().id;
  readonly invoice = new Resource<InvoiceDetailDto>();
  readonly subtitle = computed(() => {
    const i = this.invoice.data();
    return i === undefined ? null : ft('billing.detail.subtitle', { number: i.invoiceNumber, status: invoiceStatusLabel(i.status) });
  });

  constructor() {
    const id = this.id;
    if (id !== undefined) this.invoice.load(id, () => this.api.invoice(id));
  }
}
