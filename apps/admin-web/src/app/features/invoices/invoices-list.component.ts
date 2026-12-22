/**
 * Accounts & Finance → Invoices & GST Billing (design 33.png).
 *
 * Data comes from InvoicesService, which serves MOCK DATA today (see its header for the real
 * endpoints and spec gaps). Filters apply as soon as they change (the design has no Apply button).
 * Filtering here is convenience only: what a role may see is decided server-side (BR-30, BR-36).
 *
 * The "View Details" drawer, the "History" timeline modal and the cancel dialog have NO design
 * image; they reuse this screen's card, badge and button styling.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  computed,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
  type Row,
} from '../../shared/data-table/data-table.component';
import { FINANCE_LIST_STYLES } from './finance-list.styles';
import {
  CHANNEL_BADGE,
  CUSTOMER_TYPES,
  EMPTY_INVOICE_FILTER,
  INVOICE_CHANNELS,
  INVOICE_STATUSES,
  INVOICE_STATUS_BADGE,
  INVOICE_STATUS_ICON,
  formatDate,
  formatDateTime,
  formatMonth,
  formatRupees,
  taxSplit,
  type InvoiceFilter,
  type InvoiceKpis,
  type InvoiceRow,
  type TaxSplit,
} from './invoices.logic';
import { InvoicesService } from './invoices.service';
import { INVOICES_STRINGS as S } from './invoices.strings';

/** Rows per page and pager buttons (the design shows ten rows and pages 1–3). */
const PAGE_SIZE = 10;
const PAGE_WINDOW = 3;
/** How long a toast stays up, in milliseconds (UI timing, not a business threshold). */
const TOAST_MS = 4000;

/** A column width as a multiple of the 32-px spacing token (fixed table layout). */
function colWidth(units: number): string {
  return `calc(var(--space-32) * ${units})`;
}

interface Kpi {
  icon: string;
  label: string;
  value: string;
  tone: 'ok' | 'amber' | 'err' | 'purple';
}

interface DetailLine {
  label: string;
  value: string;
}

@Component({
  selector: 'tohfa-invoices-list',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    FINANCE_LIST_STYLES,
    `
      .so-draft {
        color: var(--info);
        font-weight: var(--fw-semi);
      }
      /* Cells clip rather than push their column (the table uses a fixed layout). */
      .cell-text {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      /*
       * Actions use three fixed slots — Download | View Details | kebab — so the Draft row's
       * View Details sits exactly under the Issued rows' one, and the Cancelled row's reason fills
       * the Download slot (wrapping to two lines) with History in the View Details slot.
       */
      .inv-actions {
        display: grid;
        grid-template-columns: var(--slot-download) var(--slot-view) var(--slot-kebab);
        align-items: center;
        gap: var(--space-6);
        --slot-download: calc(var(--space-32) * 3.25);
        --slot-view: calc(var(--space-32) * 3.25);
        --slot-kebab: var(--space-24);
      }
      .inv-actions .act-btn {
        justify-content: center;
        width: 100%;
        box-sizing: border-box;
        white-space: nowrap;
      }
      .slot-download {
        grid-column: 1;
      }
      .slot-view {
        grid-column: 2;
      }
      .slot-kebab {
        grid-column: 3;
        justify-self: center;
      }
      .reason {
        grid-column: 1;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        white-space: normal;
        line-height: 1.3;
        font-size: var(--fs-badge-s);
        color: var(--tohfa-slate);
      }
      .drawer-scrim {
        justify-content: flex-end;
        align-items: stretch;
      }
      .drawer {
        display: flex;
        flex-direction: column;
        gap: var(--space-16);
        width: min(100%, calc(var(--space-32) * 15));
        height: 100%;
        overflow-y: auto;
        padding: var(--space-24);
        background: var(--tohfa-page);
        box-shadow: var(--shadow-dialog);
      }
      .panel {
        padding: 0;
        overflow: hidden;
      }
      .panel-head {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        margin: 0;
        padding: var(--space-10) var(--space-16);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
      }
      .panel-head .icon {
        font-size: var(--icon-row-action);
      }
      .rows {
        margin: 0;
        padding: var(--space-4) var(--space-16);
      }
      .rows div {
        display: flex;
        justify-content: space-between;
        gap: var(--space-16);
        padding: var(--space-8) 0;
        border-bottom: var(--border-divider);
      }
      .rows div:last-child {
        border-bottom: none;
      }
      .rows dt {
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }
      .rows dd {
        margin: 0;
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        text-align: right;
      }
      .rows .grand dt,
      .rows .grand dd {
        font-size: var(--fs-body);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-ink);
      }
      .reason-input {
        width: 100%;
        min-height: calc(var(--space-32) * 2);
        border-radius: var(--tohfa-radius-input);
        font-family: var(--font);
      }
      .reason-label {
        display: block;
        margin-bottom: var(--space-6);
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold);
      }
    `,
  ],
  template: `
    <header class="page-head">
      <span class="tohfa-kpi-chip head-chip" aria-hidden="true">
        <span class="material-symbols-outlined icon">description</span>
      </span>
      <div>
        <h1 class="page-title">{{ S.TITLE }}</h1>
        <p class="page-subtitle">{{ S.SUBTITLE }}</p>
      </div>
      <a class="tohfa-btn tohfa-btn-secondary" style="margin-left: auto; text-decoration: none;" routerLink="/payouts">
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>Back to Accounts &amp; Finance
      </a>
    </header>

    <ul class="kpis" [attr.aria-label]="S.KPI_REGION">
      <li class="tohfa-kpi-card kpi" *ngFor="let k of kpis()">
        <span class="tohfa-kpi-chip" [ngClass]="'tone-' + k.tone" aria-hidden="true">
          <span class="material-symbols-outlined icon">{{ k.icon }}</span>
        </span>
        <span>
          <span class="kpi-value">{{ k.value }}</span>
          <span class="kpi-label">{{ k.label }}</span>
        </span>
      </li>
    </ul>

    <section class="filters" [attr.aria-label]="S.FILTERS_REGION">
      <div class="field">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="inv-search">{{ S.SEARCH_LABEL }}</label>
        <input id="inv-search" type="search" class="tohfa-input" [placeholder]="S.SEARCH_PLACEHOLDER" [ngModel]="filter().query" (ngModelChange)="patch({ query: $event })" />
      </div>
      <div class="field">
        <span class="material-symbols-outlined icon" aria-hidden="true">tune</span>
        <label class="visually-hidden" for="inv-status">{{ S.FILTER_STATUS }}</label>
        <select id="inv-status" class="tohfa-input" [ngModel]="filter().status" (ngModelChange)="patch({ status: $event })">
          <option value="">{{ S.ALL_STATUSES }}</option>
          <option *ngFor="let s of statuses" [value]="s">{{ S.STATUS[s] }}</option>
        </select>
      </div>
      <div class="field">
        <span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>
        <label class="visually-hidden" for="inv-date">{{ S.FILTER_DATE }}</label>
        <select id="inv-date" class="tohfa-input" [ngModel]="filter().month" (ngModelChange)="patch({ month: $event })">
          <option value="">{{ S.ALL_DATES }}</option>
          <option *ngFor="let m of months()" [value]="m">{{ month(m) }}</option>
        </select>
      </div>
      <div class="field">
        <span class="material-symbols-outlined icon" aria-hidden="true">filter_alt</span>
        <label class="visually-hidden" for="inv-channel">{{ S.FILTER_CHANNEL }}</label>
        <select id="inv-channel" class="tohfa-input" [ngModel]="filter().channel" (ngModelChange)="patch({ channel: $event })">
          <option value="">{{ S.ALL_CHANNELS }}</option>
          <option *ngFor="let c of channels" [value]="c">{{ S.CHANNEL[c] }}</option>
        </select>
      </div>
      <div class="field">
        <span class="material-symbols-outlined icon" aria-hidden="true">groups</span>
        <label class="visually-hidden" for="inv-type">{{ S.FILTER_CUSTOMER_TYPE }}</label>
        <select id="inv-type" class="tohfa-input" [ngModel]="filter().customerType" (ngModelChange)="patch({ customerType: $event })">
          <option value="">{{ S.ALL_TYPES }}</option>
          <option *ngFor="let t of customerTypes" [value]="t">{{ S.CUSTOMER_TYPE[t] }}</option>
        </select>
      </div>
    </section>

    <tohfa-data-table
      [columns]="columns"
      [headerTint]="true"
      [iconPager]="true"
      [alwaysShowPager]="true"
      [pageWindowSize]="pageWindow"
      [rows]="rows()"
      [total]="total()"
      [page]="page()"
      [pageSize]="pageSize"
      [footerLabel]="footer()"
      [prevLabel]="S.PREV_PAGE"
      [nextLabel]="S.NEXT_PAGE"
      [emptyMessage]="S.EMPTY"
      [fixedLayout]="true"
      (pageChange)="goToPage($event)"
    >
      <ng-template tohfaCell="invoiceNumber" let-row>
        <span class="strong cell-text">{{ inv(row).invoiceNumber ?? S.NOT_AVAILABLE }}</span>
      </ng-template>
      <ng-template tohfaCell="salesOrder" let-row>
        <span class="cell-text" [class.so-draft]="inv(row).status === 'DRAFT'">{{ inv(row).salesOrder }}</span>
      </ng-template>
      <ng-template tohfaCell="customerName" let-row>
        <span class="strong cell-text" [title]="inv(row).customerName">{{ inv(row).customerName }}</span>
        <span class="sub cell-text">{{ S.gstinLine(inv(row).gstin) }}</span>
      </ng-template>
      <ng-template tohfaCell="channel" let-row>
        <span class="tohfa-badge tohfa-badge-sm pill" [ngClass]="channelBadge(inv(row))">{{ S.CHANNEL[inv(row).channel] }}</span>
      </ng-template>
      <ng-template tohfaCell="invoiceDate" let-row><span class="muted">{{ date(inv(row).invoiceDate) }}</span></ng-template>
      <ng-template tohfaCell="taxablePaise" let-row><span class="strong">{{ money(inv(row).taxablePaise) }}</span></ng-template>
      <ng-template tohfaCell="gstPaise" let-row>{{ money(inv(row).gstPaise) }}</ng-template>
      <ng-template tohfaCell="totalPaise" let-row><span class="strong">{{ money(inv(row).totalPaise) }}</span></ng-template>
      <ng-template tohfaCell="status" let-row>
        <span class="tohfa-badge tohfa-badge-sm status-badge" [ngClass]="statusBadge(inv(row))">
          <span class="material-symbols-outlined icon" aria-hidden="true">{{ statusIcon(inv(row)) }}</span>{{ S.STATUS[inv(row).status] }}
        </span>
      </ng-template>
      <ng-template tohfaCell="id" let-row>
        <span class="actions inv-actions" *ngIf="inv(row) as r">
          <ng-container [ngSwitch]="r.status">
            <ng-container *ngSwitchCase="'CANCELLED'">
              <span class="reason" [title]="S.reason(r.cancelReason ?? S.NOT_AVAILABLE)">{{ S.reason(r.cancelReason ?? S.NOT_AVAILABLE) }}</span>
              <button type="button" class="tohfa-btn tohfa-btn-outline-amber act-btn slot-view" (click)="openHistory(r)">
                <span class="material-symbols-outlined icon" aria-hidden="true">history</span>{{ S.HISTORY }}
              </button>
            </ng-container>
            <ng-container *ngSwitchCase="'DRAFT'">
              <button type="button" class="tohfa-btn tohfa-btn-outline-amber act-btn slot-view" [attr.aria-label]="S.viewInvoice(r.salesOrder)" (click)="openDetail(r)">
                <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>{{ S.VIEW_DETAILS }}
              </button>
            </ng-container>
            <ng-container *ngSwitchDefault>
              <button type="button" class="tohfa-btn tohfa-btn-outline-amber act-btn slot-download" [attr.aria-label]="S.downloadInvoice(label(r))" (click)="download(r)">
                <span class="material-symbols-outlined icon" aria-hidden="true">download</span>{{ S.DOWNLOAD }}
              </button>
              <button type="button" class="tohfa-btn tohfa-btn-outline-amber act-btn slot-view" [attr.aria-label]="S.viewInvoice(label(r))" (click)="openDetail(r)">
                <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>{{ S.VIEW_DETAILS }}
              </button>
              <button type="button" class="kebab slot-kebab" [attr.aria-label]="S.moreActions(label(r))" [attr.aria-expanded]="menuFor() === r.id" (click)="toggleMenu(r.id, $event)">
                <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
              </button>
            </ng-container>
          </ng-container>
          <span class="menu" role="menu" *ngIf="menuFor() === r.id" (click)="$event.stopPropagation()">
            <button type="button" role="menuitem" (click)="openDetail(r)">{{ S.VIEW_DETAILS }}</button>
            <button type="button" role="menuitem" (click)="download(r)">{{ S.DOWNLOAD }}</button>
            <button type="button" role="menuitem" (click)="openHistory(r)">{{ S.HISTORY }}</button>
            <button *ngIf="canManage && r.status === 'ISSUED'" type="button" role="menuitem" class="danger" (click)="askCancel(r)">{{ S.MENU_CANCEL }}</button>
          </span>
        </span>
      </ng-template>
    </tohfa-data-table>

    <!-- View Details drawer: no design image; built from this screen's cards and badges. -->
    <div class="tohfa-dialog-scrim drawer-scrim" *ngIf="detail() as d" (click)="detail.set(null)">
      <aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="inv-drawer-title" (click)="$event.stopPropagation()">
        <div class="dialog-head">
          <div>
            <h2 class="dialog-title" id="inv-drawer-title">{{ d.invoiceNumber ?? S.DRAFT_TITLE }}</h2>
            <span class="tohfa-badge tohfa-badge-sm status-badge" [ngClass]="statusBadge(d)">
              <span class="material-symbols-outlined icon" aria-hidden="true">{{ statusIcon(d) }}</span>{{ S.STATUS[d.status] }}
            </span>
          </div>
          <button type="button" class="close-btn" [attr.aria-label]="S.CLOSE" (click)="detail.set(null)">
            <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
          </button>
        </div>

        <section class="tohfa-card panel">
          <h3 class="panel-head"><span class="material-symbols-outlined icon" aria-hidden="true">description</span>{{ S.SEC_HEADER }}</h3>
          <dl class="rows">
            <div *ngFor="let l of headerLines()"><dt>{{ l.label }}</dt><dd>{{ l.value }}</dd></div>
          </dl>
        </section>

        <section class="tohfa-card panel">
          <h3 class="panel-head"><span class="material-symbols-outlined icon" aria-hidden="true">list_alt</span>{{ S.SEC_LINES }}</h3>
          <dl class="rows">
            <div><dt>{{ S.lineItem(d.salesOrder) }}</dt><dd>{{ money(d.taxablePaise) }}</dd></div>
          </dl>
        </section>

        <section class="tohfa-card panel">
          <h3 class="panel-head"><span class="material-symbols-outlined icon" aria-hidden="true">percent</span>{{ S.SEC_TAX }}</h3>
          <dl class="rows">
            <div *ngFor="let l of taxLines()"><dt>{{ l.label }}</dt><dd>{{ l.value }}</dd></div>
            <div class="grand"><dt>{{ S.ROW_TOTAL }}</dt><dd>{{ money(d.totalPaise) }}</dd></div>
          </dl>
        </section>

        <div class="dialog-actions">
          <button *ngIf="d.status !== 'DRAFT'" type="button" class="btn btn-outline" (click)="download(d)">{{ S.DOWNLOAD }}</button>
          <button *ngIf="canManage && d.status === 'DRAFT'" type="button" class="btn btn-approve" (click)="issue(d)">{{ S.MENU_ISSUE }}</button>
          <button *ngIf="canManage && d.status === 'ISSUED'" type="button" class="btn btn-reject" (click)="askCancel(d)">{{ S.MENU_CANCEL }}</button>
        </div>
      </aside>
    </div>

    <!-- History modal: no design image. -->
    <div class="tohfa-dialog-scrim" *ngIf="history() as h" (click)="history.set(null)">
      <div class="tohfa-dialog" role="dialog" aria-modal="true" aria-labelledby="inv-history-title" (click)="$event.stopPropagation()">
        <div class="dialog-head">
          <h2 class="dialog-title" id="inv-history-title">{{ S.historyTitle(label(h)) }}</h2>
          <button type="button" class="close-btn" [attr.aria-label]="S.CLOSE" (click)="history.set(null)">
            <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
          </button>
        </div>
        <ol class="timeline">
          <li class="step" *ngFor="let e of h.history">
            <span class="dot" [class.err]="e.kind === 'CANCELLED'" aria-hidden="true">
              <span class="material-symbols-outlined icon">{{ e.kind === 'CANCELLED' ? 'close' : 'check' }}</span>
            </span>
            <span>
              <span class="step-title">{{ S.EVENT[e.kind] }}</span>
              <span class="step-meta">{{ dateTime(e.at) }}<ng-container *ngIf="e.note"> · {{ e.note }}</ng-container></span>
            </span>
          </li>
        </ol>
      </div>
    </div>

    <!-- Cancel dialog: no design image. -->
    <div class="tohfa-dialog-scrim" *ngIf="cancelling() as c" (click)="cancelling.set(null)">
      <div class="tohfa-dialog" role="dialog" aria-modal="true" aria-labelledby="inv-cancel-title" (click)="$event.stopPropagation()">
        <h2 class="dialog-title" id="inv-cancel-title">{{ S.cancelTitle(label(c)) }}</h2>
        <p class="dialog-body">{{ S.CANCEL_BODY }}</p>
        <label class="reason-label" for="inv-cancel-reason">{{ S.CANCEL_REASON }}</label>
        <textarea id="inv-cancel-reason" class="tohfa-input reason-input" [placeholder]="S.CANCEL_REASON_PLACEHOLDER" [(ngModel)]="cancelReason"></textarea>
        <p class="field-error" *ngIf="cancelError()" role="alert">{{ S.CANCEL_REASON_REQUIRED }}</p>
        <div class="dialog-actions">
          <button type="button" class="btn btn-outline" (click)="cancelling.set(null)">{{ S.KEEP }}</button>
          <button type="button" class="btn btn-danger" (click)="confirmCancel(c)">{{ S.CONFIRM_CANCEL }}</button>
        </div>
      </div>
    </div>

    <p class="tohfa-banner toast" [ngClass]="toast()!.ok ? 'tohfa-banner-success' : 'tohfa-banner-warning'" *ngIf="toast()" role="status">
      <span>{{ toast()!.text }}</span>
      <button type="button" [attr.aria-label]="S.DISMISS" (click)="toast.set(null)">
        <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
      </button>
    </p>
  `,
})
export class InvoicesListComponent implements OnInit {
  private readonly invoices = inject(InvoicesService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly statuses = INVOICE_STATUSES;
  readonly channels = INVOICE_CHANNELS;
  readonly customerTypes = CUSTOMER_TYPES;
  readonly pageSize = PAGE_SIZE;
  readonly pageWindow = PAGE_WINDOW;

  // UI gating only; the API re-checks the permission. No cancel/issue endpoint exists yet (spec gap 4).
  readonly canManage = this.rbac.canMutate('invoice.generate');

  readonly filter = signal<InvoiceFilter>({ ...EMPTY_INVOICE_FILTER });
  readonly page = signal(1);
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly counts = signal<InvoiceKpis | null>(null);
  readonly months = signal<string[]>([]);
  readonly menuFor = signal<string | null>(null);
  readonly detail = signal<InvoiceRow | null>(null);
  readonly history = signal<InvoiceRow | null>(null);
  readonly cancelling = signal<InvoiceRow | null>(null);
  readonly cancelError = signal(false);
  readonly toast = signal<{ text: string; ok: boolean } | null>(null);
  cancelReason = '';
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  readonly columns: readonly Column[] = [
    // Explicit widths (fixed layout) so every row lines up under its header whatever the Actions
    // cell holds. Actions = cell padding + Download + View Details + kebab slots + gaps.
    { key: 'invoiceNumber', header: S.COL_NUMBER, width: colWidth(3.75) },
    { key: 'salesOrder', header: S.COL_SO, width: colWidth(3) },
    { key: 'customerName', header: S.COL_CUSTOMER, width: colWidth(5) },
    { key: 'channel', header: S.COL_TYPE, width: colWidth(3.5) },
    { key: 'invoiceDate', header: S.COL_DATE, width: colWidth(3.25) },
    { key: 'taxablePaise', header: S.COL_TAXABLE, width: colWidth(3.75) },
    { key: 'gstPaise', header: S.colGst(this.invoices.gstRatePercent), width: colWidth(2.75) },
    { key: 'totalPaise', header: S.COL_TOTAL, width: colWidth(3.25) },
    { key: 'status', header: S.COL_STATUS, width: colWidth(3.75) },
    { key: 'id', header: S.COL_ACTIONS, width: 'calc(var(--space-32) * 7.5 + var(--space-24) + var(--space-6) * 2)' },
  ];

  readonly kpis = computed<Kpi[]>(() => {
    const c = this.counts();
    return [
      { icon: 'description', label: S.KPI_TOTAL, value: String(c?.total ?? 0), tone: 'ok' },
      { icon: 'check_circle', label: S.KPI_ISSUED, value: String(c?.issued ?? 0), tone: 'ok' },
      { icon: 'edit', label: S.KPI_DRAFT, value: String(c?.draft ?? 0), tone: 'amber' },
      { icon: 'cancel', label: S.KPI_CANCELLED, value: String(c?.cancelled ?? 0), tone: 'err' },
      { icon: 'stacks', label: S.KPI_VALUE, value: formatRupees(c?.valuePaise ?? 0, { whole: true }), tone: 'purple' },
    ];
  });

  readonly footer = computed(() => {
    const total = this.total();
    const first = total === 0 ? 0 : (this.page() - 1) * PAGE_SIZE + 1;
    return S.showing(first, Math.min(this.page() * PAGE_SIZE, total), total);
  });

  readonly headerLines = computed<DetailLine[]>(() => {
    const d = this.detail();
    if (d === null) return [];
    const dash = S.NOT_AVAILABLE;
    return [
      { label: S.ROW_NUMBER, value: d.invoiceNumber ?? dash },
      { label: S.ROW_SO, value: d.salesOrder },
      { label: S.ROW_DATE, value: formatDate(d.invoiceDate) },
      { label: S.ROW_SELLER, value: S.SELLER },
      { label: S.ROW_CUSTOMER, value: d.customerName },
      { label: S.ROW_GSTIN, value: d.gstin ?? dash },
      { label: S.ROW_TYPE, value: S.CUSTOMER_TYPE[d.customerType] },
      { label: S.ROW_CHANNEL, value: S.CHANNEL[d.channel] },
      { label: S.ROW_WAREHOUSE, value: d.warehouse },
    ];
  });

  readonly taxLines = computed<DetailLine[]>(() => {
    const d = this.detail();
    if (d === null) return [];
    const rate = this.invoices.gstRatePercent;
    const split: TaxSplit = taxSplit(d.gstin, d.gstPaise, this.invoices.homeStateCode);
    const lines: DetailLine[] = [
      { label: S.ROW_TAXABLE, value: formatRupees(d.taxablePaise) },
      { label: split.kind === 'INTRA' ? S.PLACE_INTRA : S.PLACE_INTER, value: '' },
    ];
    if (split.kind === 'INTRA') {
      lines.push({ label: S.cgst(rate / 2), value: formatRupees(split.cgstPaise) });
      lines.push({ label: S.sgst(rate / 2), value: formatRupees(split.sgstPaise) });
    } else {
      lines.push({ label: S.igst(rate), value: formatRupees(split.igstPaise) });
    }
    lines.push({ label: S.gstTotal(rate), value: formatRupees(d.gstPaise) });
    return lines;
  });

  ngOnInit(): void {
    this.invoices
      .months()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((m) => this.months.set(m));
    this.destroyRef.onDestroy(() => {
      if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    });
    this.load();
  }

  /** Closes the row menu on any click outside it. */
  @HostListener('document:click')
  closeMenu(): void {
    this.menuFor.set(null);
  }

  @HostListener('document:keydown.escape')
  closeDialogs(): void {
    this.detail.set(null);
    this.history.set(null);
    this.cancelling.set(null);
  }

  patch(change: Partial<InvoiceFilter>): void {
    this.filter.update((f) => ({ ...f, ...change }));
    this.page.set(1);
    this.loadPage();
  }

  goToPage(page: number): void {
    this.page.set(page);
    this.loadPage();
  }

  toggleMenu(id: string, event: Event): void {
    event.stopPropagation();
    this.menuFor.update((current) => (current === id ? null : id));
  }

  openDetail(row: InvoiceRow): void {
    this.menuFor.set(null);
    this.detail.set(row);
  }

  openHistory(row: InvoiceRow): void {
    this.menuFor.set(null);
    this.history.set(row);
  }

  askCancel(row: InvoiceRow): void {
    this.menuFor.set(null);
    this.detail.set(null);
    this.cancelReason = '';
    this.cancelError.set(false);
    this.cancelling.set(row);
  }

  confirmCancel(row: InvoiceRow): void {
    if (this.cancelReason.trim() === '') {
      this.cancelError.set(true);
      return;
    }
    this.invoices
      .cancel(row.id, this.cancelReason)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.cancelling.set(null);
          this.show(S.cancelled(this.label(r)), true);
          this.load();
        },
        error: () => this.show(S.ACTION_FAILED, false),
      });
  }

  issue(row: InvoiceRow): void {
    this.invoices
      .issue(row.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.detail.set(r);
          this.show(S.issued(this.label(r)), true);
          this.load();
        },
        error: () => this.show(S.ACTION_FAILED, false),
      });
  }

  /** Mock download: the CSV is built in memory and handed to the browser; nothing is fetched. */
  download(row: InvoiceRow): void {
    this.menuFor.set(null);
    this.invoices
      .download(row.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ fileName, body }) => {
          const url = URL.createObjectURL(new Blob([body], { type: 'text/csv;charset=utf-8' }));
          const a = document.createElement('a');
          a.href = url;
          a.download = fileName;
          a.click();
          URL.revokeObjectURL(url);
          this.show(S.downloaded(fileName), true);
        },
        error: () => this.show(S.ACTION_FAILED, false),
      });
  }

  inv(row: Row): InvoiceRow {
    return row as InvoiceRow;
  }

  label(row: InvoiceRow): string {
    return row.invoiceNumber ?? row.salesOrder;
  }

  money(paise: number): string {
    return formatRupees(paise);
  }

  date(value: string): string {
    return formatDate(value);
  }

  dateTime(value: string): string {
    return formatDateTime(value);
  }

  month(value: string): string {
    return formatMonth(value);
  }

  statusBadge(row: InvoiceRow): string {
    return INVOICE_STATUS_BADGE[row.status];
  }

  statusIcon(row: InvoiceRow): string {
    return INVOICE_STATUS_ICON[row.status];
  }

  channelBadge(row: InvoiceRow): string {
    return CHANNEL_BADGE[row.channel];
  }

  private show(text: string, ok: boolean): void {
    this.toast.set({ text, ok });
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.set(null), TOAST_MS);
  }

  private load(): void {
    this.loadPage();
    this.invoices
      .summary()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((c) => this.counts.set(c));
  }

  private loadPage(): void {
    this.invoices
      .list({ ...this.filter(), page: this.page(), pageSize: PAGE_SIZE })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        this.rows.set(res.items);
        this.total.set(res.total);
        this.page.set(res.page);
      });
  }
}
