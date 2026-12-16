/**
 * Farmer Details → Produce Listing tab.
 *
 * INTENTIONALLY STATIC (demo data, no API). Rows and activity events come from
 * farmer-listings.static-data.ts, keyed by farmer id; no HttpClient and no network call is made.
 * (docs/openapi.yaml has no farmer-scoped admin listing read, so this is also the honest state of
 * the spec.) Filters, search, date range, paging and CSV export all run locally on those rows.
 * Farmers with no static entry render the empty state (zero tiles, empty table and side cards).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, Input, computed, inject, signal } from '@angular/core';
import { format as formatMoney, parseMoney } from '@tohfa/shared-types';
import { DataTableCellDirective, DataTableComponent, type Column } from '../../shared/data-table/data-table.component';
import { FARMER_LISTINGS_STRINGS as S } from './farmer-listings-tab.strings';
import {
  STATIC_FARMER_LISTINGS,
  STATIC_FARMER_LISTING_ACTIVITY,
  cropThumbnail,
  type StaticActivityKind,
  type StaticListing,
  type StaticListingStatus,
} from './farmer-listings.static-data';

type ListingStatus = StaticListingStatus;
type Tone = 'warning' | 'success' | 'info' | 'danger' | 'neutral';

type ListingRow = {
  id: string;
  listingId: string;
  produce: string;
  photo: string;
  grade: string;
  quantity: string;
  quantityKg: string;
  price: string;
  pricePerKg: string;
  listedAt: string;
  listedOn: string;
  status: ListingStatus;
  actions: null;
};

const STATUS_TONE: Record<ListingStatus, Tone> = {
  PENDING_APPROVAL: 'warning',
  ACCEPTED: 'success',
  REJECTED: 'danger',
  FULFILLED: 'info',
};
const STATUS_ORDER: readonly ListingStatus[] = ['PENDING_APPROVAL', 'ACCEPTED', 'REJECTED', 'FULFILLED'];

/** "Sold" rows never show Edit, per the design. */
const EDITABLE: ReadonlySet<ListingStatus> = new Set<ListingStatus>(['PENDING_APPROVAL', 'ACCEPTED', 'REJECTED']);

const PAGE_SIZE = 5;

const ACTIVITY_LOOK: Record<StaticActivityKind, { icon: string; cls: string }> = {
  SUBMITTED: { icon: 'check', cls: 'ok' },
  UNDER_REVIEW: { icon: '', cls: 'hollow' },
  PENDING: { icon: '', cls: 'warn' },
  APPROVED: { icon: 'check', cls: 'ok' },
  SOLD: { icon: 'shopping_cart', cls: 'info' },
  REJECTED: { icon: 'close', cls: 'err' },
};

function isStatus(value: unknown): value is ListingStatus {
  return typeof value === 'string' && value in STATUS_TONE;
}

/** "1234.5" → "₹1,234.50" through the shared Money helpers; never a float. */
function rupees(value: string): string {
  try {
    return formatMoney(parseMoney(value));
  } catch {
    return '—';
  }
}

/** Sums decimal-string quantities in thousandths of a kg (integers), so nothing is a float. */
function sumKg(values: readonly string[]): string {
  let milli = 0;
  for (const v of values) {
    const [whole = '0', frac = ''] = v.split('.');
    milli += Number(whole) * 1000 + Number(frac.padEnd(3, '0').slice(0, 3));
  }
  const w = Math.trunc(milli / 1000);
  const f = String(milli % 1000).padStart(3, '0').replace(/0+$/, '');
  return f ? `${w}.${f}` : String(w);
}

function trimQty(q: string): string {
  return q.includes('.') ? q.replace(/0+$/, '').replace(/\.$/, '') : q;
}

function csvCell(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

const DATE_FMT: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' };
const TIME_FMT: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' };

@Component({
  selector: 'tohfa-farmer-listings-tab',
  standalone: true,
  imports: [CommonModule, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: grid;
        grid-template-columns: var(--layout-profile-row);
        gap: var(--space-14);
        align-items: start;
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .col {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
        min-width: 0;
      }
      .icon {
        font-size: var(--icon-btn);
      }
      .muted {
        color: var(--tohfa-muted);
      }

      /* ---------- Card heads ---------- */
      .card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-10);
      }
      .card-title {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-bold);
      }
      .card-title .icon {
        font-size: var(--icon-nav);
        color: var(--tohfa-brown);
      }
      .subtitle {
        margin: var(--space-6) 0 var(--space-14);
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .link {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        color: var(--tohfa-brown);
        font-size: var(--fs-cap);
        font-weight: var(--fw-bold);
        text-decoration: underline;
        background: none;
        border: none;
        padding: 0;
        font-family: var(--font);
      }
      .link .icon {
        font-size: var(--icon-row-action);
      }
      .link[aria-disabled='true'] {
        color: var(--tohfa-muted);
      }

      /* ---------- Stat tiles ---------- */
      .stats {
        display: grid;
        grid-template-columns: repeat(5, minmax(0, 1fr));
        gap: var(--space-10);
        margin-bottom: var(--space-14);
      }
      .stat {
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
        padding: var(--space-14);
        border: var(--border-card);
        border-radius: var(--r-stat-mini);
        background: var(--tohfa-surface);
      }
      .stat-label {
        font-size: var(--fs-label);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .stat-val {
        font-size: var(--fs-title-login);
        font-weight: var(--fw-bold);
        line-height: 1.1;
      }
      .tone-warning .stat-label {
        color: var(--warn);
      }
      .tone-success .stat-label,
      .tone-success .stat-val {
        color: var(--ok);
      }
      .tone-danger .stat-label,
      .tone-danger .stat-val {
        color: var(--err);
      }
      .stat-val.muted {
        color: var(--tohfa-muted);
      }

      /* ---------- Filter row ---------- */
      .filters {
        display: grid;
        grid-template-columns: 1.4fr 1fr 1fr 1fr 1fr auto;
        gap: var(--space-10);
        margin-bottom: var(--space-14);
      }
      .search {
        position: relative;
        display: flex;
        align-items: center;
      }
      .search .icon {
        position: absolute;
        left: var(--space-12);
        color: var(--tohfa-muted);
        font-size: var(--icon-input);
      }
      .search input {
        padding-left: var(--space-32);
      }
      .date-wrap {
        position: relative;
      }
      .date-wrap .dropdown {
        width: 100%;
        justify-content: flex-start;
      }
      .date-pop {
        position: absolute;
        top: 100%;
        right: 0;
        z-index: 5;
        display: flex;
        flex-direction: column;
        gap: var(--space-8);
        margin-top: var(--space-4);
        padding: var(--space-12);
        border: var(--border-card);
        border-radius: var(--r-stat-mini);
        background: var(--tohfa-surface);
        font-size: var(--fs-cell);
      }
      .date-pop label {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        color: var(--tohfa-slate);
      }
      select.dropdown {
        appearance: auto;
        width: 100%;
      }
      /* ---------- Activity timeline ---------- */
      .timeline {
        position: relative;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .tl-item {
        position: relative;
        display: grid;
        grid-template-columns: 24px minmax(0, 1fr);
        gap: var(--space-10);
        padding-bottom: var(--space-14);
      }
      .tl-item:not(:last-child)::before {
        content: '';
        position: absolute;
        left: 11px;
        top: 24px;
        bottom: 0;
        width: 2px;
        background: var(--tohfa-line, var(--tohfa-muted));
        opacity: 0.5;
      }
      .dot {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        border-radius: 50%;
        color: var(--tohfa-surface);
        box-sizing: border-box;
      }
      .dot .icon {
        font-size: var(--fs-cell);
      }
      .dot.ok {
        background: var(--ok);
      }
      .dot.info {
        background: var(--info);
      }
      .dot.err {
        background: var(--err);
      }
      .dot.warn {
        background: var(--warn);
        transform: scale(0.6);
      }
      .dot.hollow {
        border: 2px solid var(--tohfa-muted);
        background: var(--tohfa-surface);
        transform: scale(0.75);
      }
      .tl-title {
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
      }
      .tl-title.warn {
        color: var(--warn);
      }
      .tl-detail,
      .tl-time {
        margin-top: var(--space-4);
        font-size: var(--fs-badge);
        color: var(--tohfa-muted);
      }
      .dropdown {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-6);
        padding: var(--space-10) var(--space-12);
        border: var(--border-input);
        border-radius: var(--r-tab);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-family: var(--font);
        font-size: var(--fs-dense);
        text-align: left;
      }
      .dropdown .icon {
        font-size: var(--icon-chevron);
        color: var(--tohfa-slate);
      }
      .export {
        min-height: 44px;
      }

      /* ---------- Table cells ---------- */
      .strong {
        font-weight: var(--fw-bold);
      }
      .produce {
        display: inline-flex;
        align-items: center;
        gap: var(--space-8);
      }
      .thumb {
        display: inline-block;
        flex: none;
        width: 30px;
        height: 30px;
        border-radius: var(--r-xs);
        object-fit: cover;
      }
      .thumb.lg {
        width: 42px;
        height: 42px;
        border-radius: var(--r-sm);
        font-size: var(--fs-card);
      }
      .pill {
        gap: var(--space-4);
      }
      .pill .icon {
        font-size: var(--fs-cell);
      }
      .row-actions {
        display: inline-flex;
        align-items: center;
        gap: var(--space-10);
      }
      .row-actions button {
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        padding: 0;
        border: none;
        background: none;
        color: var(--info);
        font-family: var(--font);
        font-size: var(--fs-cell);
        font-weight: var(--fw-semi);
      }
      .row-actions .kebab {
        color: var(--tohfa-slate);
      }
      .row-actions .icon {
        font-size: var(--icon-row-action);
      }

      /* ---------- Summary card ---------- */
      .eyebrow {
        margin: var(--space-10) 0 var(--space-8);
        color: var(--err);
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold);
        text-transform: uppercase;
        letter-spacing: 0.3px;
      }
      .recent {
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .recent-item {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        align-items: center;
        gap: var(--space-10);
        padding: var(--space-12);
        border: var(--border-card);
        border-radius: var(--r-stat-mini);
      }
      .recent-title {
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
      }
      .recent-meta {
        margin-top: var(--space-4);
        font-size: var(--fs-badge);
        color: var(--tohfa-muted);
      }
      .recent-side {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: var(--space-8);
      }
      .recent-price {
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
      }
      .card-empty {
        margin: 0;
        padding: var(--space-12) 0;
        font-size: var(--fs-cell);
        color: var(--tohfa-slate);
      }
      .activity-head {
        margin-bottom: var(--space-12);
      }

      @media (max-width: 1200px) {
        :host {
          grid-template-columns: minmax(0, 1fr);
        }
        .stats {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        .filters {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
      }
    `,
  ],
  template: `
    <!-- Left: Produce Listing -->
    <section class="tohfa-card" aria-labelledby="produce-listing-title" #tableCard>
      <div class="card-head">
        <h2 class="card-title" id="produce-listing-title">
          <span class="material-symbols-outlined icon" aria-hidden="true">stacks</span>{{ S.TITLE }}
        </h2>
      </div>
      <p class="subtitle">{{ S.SUBTITLE }}</p>

      <div class="stats">
        <div class="stat">
          <span class="stat-label">{{ S.STAT_TOTAL }}</span>
          <span class="stat-val">{{ stats().total }}</span>
        </div>
        <div class="stat tone-warning">
          <span class="stat-label">{{ S.STAT_PENDING }}</span>
          <span class="stat-val">{{ stats().pending }}</span>
        </div>
        <div class="stat tone-success">
          <span class="stat-label">{{ S.STAT_APPROVED }}</span>
          <span class="stat-val">{{ stats().approved }}</span>
        </div>
        <div class="stat tone-danger">
          <span class="stat-label">{{ S.STAT_REJECTED }}</span>
          <span class="stat-val">{{ stats().rejected }}</span>
        </div>
        <div class="stat">
          <span class="stat-label">{{ S.STAT_TOTAL_QTY }}</span>
          <span class="stat-val">{{ stats().qty }}<span *ngIf="stats().total > 0"> kg</span></span>
        </div>
      </div>

      <div class="filters">
        <label class="search">
          <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
          <input
            #searchBox
            type="search"
            class="tohfa-input tohfa-input-filter"
            [placeholder]="S.SEARCH_PLACEHOLDER"
            [attr.aria-label]="S.SEARCH_PLACEHOLDER"
            [value]="search()"
            (input)="setSearch($any($event.target).value)"
          />
        </label>
        <select class="dropdown" [attr.aria-label]="S.FILTER_ALL_STATUS" (change)="setStatus($any($event.target).value)">
          <option value="">{{ S.FILTER_ALL_STATUS }}</option>
          <option *ngFor="let st of statusOptions" [value]="st" [selected]="statusFilter() === st">{{ S.STATUS[st] }}</option>
        </select>
        <select class="dropdown" [attr.aria-label]="S.FILTER_ALL_CROPS" (change)="setCrop($any($event.target).value)">
          <option value="">{{ S.FILTER_ALL_CROPS }}</option>
          <option *ngFor="let c of cropOptions()" [value]="c" [selected]="cropFilter() === c">{{ c }}</option>
        </select>
        <select class="dropdown" [attr.aria-label]="S.FILTER_ALL_GRADES" (change)="setGrade($any($event.target).value)">
          <option value="">{{ S.FILTER_ALL_GRADES }}</option>
          <option *ngFor="let g of gradeOptions()" [value]="g" [selected]="gradeFilter() === g">{{ g }}</option>
        </select>
        <div class="date-wrap">
          <button type="button" class="dropdown" [attr.aria-expanded]="dateOpen()" (click)="dateOpen.set(!dateOpen())">
            <span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>{{ dateLabel() }}
          </button>
          <div class="date-pop" *ngIf="dateOpen()" role="group" [attr.aria-label]="S.DATE_APPLY_HINT">
            <label>{{ S.DATE_FROM }}
              <input type="date" class="tohfa-input" [value]="dateFrom()" (input)="setDateFrom($any($event.target).value)" />
            </label>
            <label>{{ S.DATE_TO }}
              <input type="date" class="tohfa-input" [value]="dateTo()" (input)="setDateTo($any($event.target).value)" />
            </label>
            <button type="button" class="link" (click)="clearDates()">{{ S.DATE_CLEAR }}</button>
          </div>
        </div>
        <button type="button" class="tohfa-btn tohfa-btn-outline-amber export" (click)="exportCsv()">
          <span class="material-symbols-outlined icon" aria-hidden="true">download</span>{{ S.BTN_EXPORT }}
        </button>
      </div>

      <tohfa-data-table
        [embedded]="true"
        [columns]="columns"
        [rows]="pageRows()"
        [total]="filtered().length"
        [pageSize]="pageSize"
        [page]="page()"
        (pageChange)="page.set($event)"
        [alwaysShowPager]="filtered().length > 0"
        [footerLabel]="footer()"
        [prevLabel]="S.PAGER_PREV"
        [nextLabel]="S.PAGER_NEXT"
        [emptyMessage]="S.TABLE_EMPTY"
      >
        <ng-template tohfaCell="listingId" let-row>
          <span class="strong">{{ row.listingId }}</span>
        </ng-template>
        <ng-template tohfaCell="produce" let-row>
          <span class="produce">
            <img class="thumb" [src]="row.photo" alt="" />
            {{ row.produce }}
          </span>
        </ng-template>
        <ng-template tohfaCell="status" let-row>
          <span class="tohfa-badge tohfa-badge-sm pill tohfa-badge-{{ toneOf(row.status) }}">
            <span *ngIf="row.status === 'FULFILLED'" class="material-symbols-outlined icon" aria-hidden="true">shopping_cart</span>
            {{ statusLabel(row.status) }}
          </span>
        </ng-template>
        <ng-template tohfaCell="actions" let-row>
          <span class="row-actions">
            <button type="button" [title]="S.ACTION_STATIC_HINT" (click)="noop()">
              <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>{{ S.ACTION_VIEW }}
            </button>
            <button *ngIf="isEditable(row.status)" type="button" [title]="S.ACTION_STATIC_HINT" (click)="noop()">
              <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>{{ S.ACTION_EDIT }}
            </button>
            <button type="button" class="kebab" [title]="S.ACTION_MORE" [attr.aria-label]="S.ACTION_MORE" (click)="noop()">
              <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
            </button>
          </span>
        </ng-template>
      </tohfa-data-table>
    </section>

    <!-- Right column -->
    <div class="col">
      <section class="tohfa-card" aria-labelledby="listing-summary-title">
        <div class="card-head">
          <h2 class="card-title" id="listing-summary-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">stacks</span>{{ S.SUMMARY_TITLE }}
          </h2>
          <button type="button" class="link" (click)="focusTable()">
            {{ S.VIEW_ALL }}<span class="material-symbols-outlined icon" aria-hidden="true">arrow_forward</span>
          </button>
        </div>
        <p class="eyebrow">{{ S.RECENTLY_LISTED }}</p>
        <ul class="recent" *ngIf="recent().length > 0; else noRecent">
          <li class="recent-item" *ngFor="let r of recent()">
            <img class="thumb lg" [src]="r.photo" alt="" />
            <div>
              <div class="recent-title">{{ S.produceTitle(r.produce, r.grade) }}</div>
              <div class="recent-meta">{{ S.listedMeta(r.listedAt, r.quantity) }}</div>
            </div>
            <div class="recent-side">
              <span class="tohfa-badge tohfa-badge-sm tohfa-badge-{{ toneOf(r.status) }}">{{ statusLabel(r.status) }}</span>
              <span class="recent-price">{{ r.price }}</span>
            </div>
          </li>
        </ul>
        <ng-template #noRecent>
          <p class="card-empty">{{ S.RECENT_EMPTY }}</p>
        </ng-template>
      </section>

      <section class="tohfa-card" aria-labelledby="listing-activity-title">
        <div class="card-head activity-head">
          <h2 class="card-title" id="listing-activity-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">history</span>{{ S.ACTIVITY_TITLE }}
          </h2>
        </div>
        <ol class="timeline" *ngIf="timeline().length > 0; else noActivity">
          <li class="tl-item" *ngFor="let e of timeline()">
            <span class="dot {{ e.cls }}" aria-hidden="true">
              <span *ngIf="e.icon" class="material-symbols-outlined icon">{{ e.icon }}</span>
            </span>
            <div>
              <div class="tl-title" [class.warn]="e.cls === 'warn'">{{ e.title }}</div>
              <div class="tl-detail">{{ e.detail }}</div>
              <div class="tl-time">{{ e.when }}</div>
            </div>
          </li>
        </ol>
        <ng-template #noActivity>
          <p class="card-empty">{{ S.ACTIVITY_EMPTY }}</p>
        </ng-template>
      </section>
    </div>
  `,
})
export class FarmerListingsTabComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** The farmer whose static sample listings this tab shows. */
  @Input({ required: true }) set farmerId(id: string) {
    this.id.set(id);
    this.page.set(1);
  }
  private readonly id = signal('');

  readonly S = S;
  readonly pageSize = PAGE_SIZE;
  readonly statusOptions = STATUS_ORDER;

  readonly columns: readonly Column[] = [
    { key: 'listingId', header: S.COL_LISTING_ID },
    { key: 'produce', header: S.COL_PRODUCE },
    { key: 'grade', header: S.COL_GRADE },
    { key: 'quantity', header: S.COL_QUANTITY },
    { key: 'price', header: S.COL_COUNTER_PRICE },
    { key: 'listedAt', header: S.COL_LISTED_DATE },
    { key: 'status', header: S.COL_STATUS },
    { key: 'actions', header: S.COL_ACTIONS },
  ];

  // Local filter state.
  readonly search = signal('');
  readonly statusFilter = signal<ListingStatus | ''>('');
  readonly cropFilter = signal('');
  readonly gradeFilter = signal('');
  readonly dateFrom = signal('');
  readonly dateTo = signal('');
  readonly dateOpen = signal(false);
  readonly page = signal(1);

  private readonly staticKey = computed(() => {
    const id = this.id();
    return id.toUpperCase().startsWith('FMR-') ? 'farmer-001' : id;
  });

  private readonly source = computed<readonly StaticListing[]>(() => STATIC_FARMER_LISTINGS[this.staticKey()] ?? []);

  /** All rows for the farmer, newest first. Tiles and "recent" ignore the filters. */
  readonly rows = computed<ListingRow[]>(() =>
    [...this.source()].sort((a, b) => b.listedOn.localeCompare(a.listedOn)).map((l) => this.toRow(l)),
  );
  readonly recent = computed(() => this.rows().slice(0, 2));

  readonly stats = computed(() => {
    const rows = this.rows();
    const count = (st: ListingStatus): number => rows.filter((r) => r.status === st).length;
    return {
      total: rows.length,
      pending: count('PENDING_APPROVAL'),
      approved: count('ACCEPTED'),
      rejected: count('REJECTED'),
      qty: rows.length === 0 ? '—' : trimQty(sumKg(rows.map((r) => r.quantityKg))),
    };
  });

  readonly cropOptions = computed(() => [...new Set(this.rows().map((r) => r.produce))].sort());
  readonly gradeOptions = computed(() => [...new Set(this.rows().map((r) => r.grade))].sort());

  readonly filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    const st = this.statusFilter();
    const crop = this.cropFilter();
    const grade = this.gradeFilter();
    const from = this.dateFrom();
    const to = this.dateTo();
    return this.rows().filter(
      (r) =>
        (!q || r.listingId.toLowerCase().includes(q) || r.produce.toLowerCase().includes(q)) &&
        (!st || r.status === st) &&
        (!crop || r.produce === crop) &&
        (!grade || r.grade === grade) &&
        (!from || r.listedOn >= from) &&
        (!to || r.listedOn <= to),
    );
  });

  readonly pageRows = computed(() => {
    const start = (this.page() - 1) * PAGE_SIZE;
    return this.filtered().slice(start, start + PAGE_SIZE);
  });

  readonly footer = computed(() => {
    const n = this.filtered().length;
    const first = n === 0 ? 0 : (this.page() - 1) * PAGE_SIZE + 1;
    return S.showingOf(first, Math.min(this.page() * PAGE_SIZE, n), n);
  });

  readonly dateLabel = computed(() => {
    const f = this.dateFrom();
    const t = this.dateTo();
    return f || t ? `${f || '…'} – ${t || '…'}` : S.FILTER_DATE_RANGE;
  });

  /** Timeline, newest first, with the wording and dot style for each event kind. */
  readonly timeline = computed(() =>
    (STATIC_FARMER_LISTING_ACTIVITY[this.staticKey()] ?? []).map((e) => {
      const at = new Date(e.at);
      const subject = S.activityListing(e.listingNumber, e.cropName, trimQty(e.quantityKg) + S.UNIT_KG);
      const text: Record<StaticActivityKind, [string, string]> = {
        SUBMITTED: [S.ACTIVITY_SUBMITTED, subject],
        UNDER_REVIEW: [S.ACTIVITY_UNDER_REVIEW, S.ACTIVITY_SENT_FOR_APPROVAL],
        PENDING: [S.ACTIVITY_PENDING, S.ACTIVITY_AWAITING_APPROVAL],
        APPROVED: [S.ACTIVITY_APPROVED, subject],
        SOLD: [S.ACTIVITY_SOLD, subject],
        REJECTED: [S.ACTIVITY_REJECTED, subject],
      };
      const [title, detail] = text[e.kind];
      return {
        ...ACTIVITY_LOOK[e.kind],
        title,
        detail,
        when: `${at.toLocaleDateString('en-IN', DATE_FMT)}, ${at.toLocaleTimeString('en-US', TIME_FMT)}`,
      };
    }),
  );

  setSearch(v: string): void { this.search.set(v); this.page.set(1); }
  setStatus(v: string): void { this.statusFilter.set(isStatus(v) ? v : ''); this.page.set(1); }
  setCrop(v: string): void { this.cropFilter.set(v); this.page.set(1); }
  setGrade(v: string): void { this.gradeFilter.set(v); this.page.set(1); }
  setDateFrom(v: string): void { this.dateFrom.set(v); this.page.set(1); }
  setDateTo(v: string): void { this.dateTo.set(v); this.page.set(1); }
  clearDates(): void { this.dateFrom.set(''); this.dateTo.set(''); this.page.set(1); }

  // Cell templates hand rows over as the table's untyped `Row`, hence `unknown` + a guard.
  toneOf(status: unknown): Tone {
    return isStatus(status) ? STATUS_TONE[status] : 'neutral';
  }

  statusLabel(status: unknown): string {
    return isStatus(status) ? S.STATUS[status] : '—';
  }

  isEditable(status: unknown): boolean {
    return isStatus(status) && EDITABLE.has(status);
  }

  /** View / Edit / kebab have no demo destination; intentionally a no-op. */
  noop(): void {}

  /** "View All": bring the listing table into view and focus its search box. */
  focusTable(): void {
    const el = this.host.nativeElement;
    el.querySelector('section')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    el.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
  }

  /** Client-side CSV of the currently filtered rows, with the exact money strings. */
  exportCsv(): void {
    const lines = [S.CSV_HEADERS.map(csvCell).join(',')];
    for (const r of this.filtered()) {
      lines.push(
        [r.listingId, r.produce, r.grade, r.quantityKg, r.pricePerKg, r.listedOn, this.statusLabel(r.status)]
          .map(csvCell)
          .join(','),
      );
    }
    const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = S.EXPORT_FILENAME;
    a.click();
    URL.revokeObjectURL(url);
  }

  private toRow(l: StaticListing): ListingRow {
    return {
      id: l.listingNumber,
      listingId: l.listingNumber,
      produce: l.cropName,
      photo: cropThumbnail(l.cropName),
      grade: S.GRADE[l.grade],
      quantity: trimQty(l.quantityKg) + S.UNIT_KG,
      quantityKg: l.quantityKg,
      price: rupees(l.pricePerKg) + S.PER_KG,
      pricePerKg: l.pricePerKg,
      listedAt: new Date(`${l.listedOn}T00:00:00+05:30`).toLocaleDateString('en-IN', DATE_FMT),
      listedOn: l.listedOn,
      status: l.status,
      actions: null,
    };
  }
}
