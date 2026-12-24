/**
 * GST & Business (view `gst_business`), ported from the Super Admin mobile screen (Dev:
 * apps/mobile/src/roles/admin/screens/customers-management/GstBusinessScreen.tsx, BR-323). One card
 * per business customer (B2B and HORECA; retail never appears) with the SERVER's Recorded /
 * Incomplete status. A card opens GST & Business Details (view `gst_detail`), not the profile.
 *
 *   GET /admin/customers?q&segment=BUSINESS&gstRecord=RECORDED|INCOMPLETE&cursor&limit=50
 *                                                             customer.list.view
 *
 * The record filter is server-side so it holds across pages; the summary line is the list
 * `summary` (whole visible set, BR-91e), never a count of the loaded page. Nothing here writes.
 * Access: `customer.list.view`, fail closed (nothing is fetched without it).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, type OnInit, Output, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, Subject, catchError, debounceTime, distinctUntilChanged, map, of, switchMap } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { CustomerPageHeaderComponent, CustomerStateComponent } from './customers-parts.component';
import {
  SEARCH_DEBOUNCE_MS,
  appendPage,
  errorMessage,
  searchParam,
  type AdminCustomerListItemDto,
  type CustomerListPage,
  type CustomerListSummaryDto,
} from './customers.logic';
import { CustomersService } from './customers.service';
import { ASYNC_STRINGS, GST_BUSINESS_STRINGS } from './customers.strings';
import {
  GST_LIST_FILTERS,
  GST_LIST_PERMISSION,
  gstListParams,
  summaryLine,
  toGstCardView,
  type GstCardView,
  type GstListFilter,
} from './gst-business.logic';

type PageResult = { ok: true; page: CustomerListPage } | { ok: false; message: string };
interface Query {
  q: string | undefined;
  filter: GstListFilter;
}

@Component({
  selector: 'tohfa-customer-gst-business',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  styles: [
    `
      .toolbar {
        align-items: center;
        flex-wrap: wrap;
        justify-content: space-between;
      }

      .gst-tabs {
        display: inline-flex;
        flex-wrap: wrap;
        gap: var(--space-8);
      }

      .summary-line {
        margin: 0;
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
        white-space: nowrap;
      }

      .biz-name {
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
        display: block;
      }

      .biz-sub {
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
        display: block;
        margin-top: 2px;
      }
    `,
  ],
  template: `
    <tohfa-customer-page-header
      [title]="s.TITLE"
      subtitle="Monitor GSTIN records and billing details for business customers."
      icon="apartment"
      backText="Back to Customers"
      (back)="back.emit()"
    ></tohfa-customer-page-header>

    <tohfa-customer-state
      *ngIf="!canView"
      kind="empty"
      icon="lock"
      [title]="s.NOT_AVAILABLE_TITLE"
      [subtitle]="s.NOT_AVAILABLE_SUBTITLE"
    ></tohfa-customer-state>

    <ng-container *ngIf="canView">
      <div class="cm-kpi-grid cols-3" *ngIf="!loading() && error() === null">
        <div class="cm-kpi tone-info">
          <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">apartment</span></span>
          <span>
            <span class="cm-kpi-label">Business Customers</span>
            <span class="cm-kpi-val">{{ cards().length }}</span>
          </span>
        </div>
        <div class="cm-kpi tone-ok">
          <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">verified</span></span>
          <span>
            <span class="cm-kpi-label">GST Recorded</span>
            <span class="cm-kpi-val">{{ recordedCount() }}</span>
          </span>
        </div>
        <div class="cm-kpi tone-warn">
          <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">pending_actions</span></span>
          <span>
            <span class="cm-kpi-label">Incomplete Records</span>
            <span class="cm-kpi-val">{{ incompleteCount() }}</span>
          </span>
        </div>
      </div>

      <div class="toolbar">
        <div class="gst-tabs" role="group" [attr.aria-label]="s.FILTER_SECTION">
          <button
            *ngFor="let f of filters"
            type="button"
            class="chip"
            [class.selected]="filter() === f"
            [attr.aria-pressed]="filter() === f"
            (click)="applyInlineFilter(f)"
          >
            {{ s.FILTER[f] }}
          </button>
        </div>

        <label class="search-box" style="max-width: 340px;">
          <span class="sr-only">{{ s.SEARCH_PLACEHOLDER }}</span>
          <span class="material-symbols-outlined search-icon" aria-hidden="true">search</span>
          <input
            type="search"
            class="search-input"
            [placeholder]="s.SEARCH_PLACEHOLDER"
            [value]="search()"
            (input)="onSearch($any($event.target).value)"
            autocomplete="off"
          />
        </label>

        <span class="summary-line" aria-live="polite">{{ loading() ? s.LOADING : summary() }}</span>
      </div>

      <tohfa-customer-state *ngIf="loading()" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state *ngIf="!loading() && error() !== null" kind="error" [message]="error()" (retry)="retry()"></tohfa-customer-state>

      <ng-container *ngIf="!loading() && error() === null">
        <tohfa-customer-state
          *ngIf="cards().length === 0"
          kind="empty"
          icon="domain_disabled"
          [title]="s.EMPTY_TITLE"
          [subtitle]="s.EMPTY_SUBTITLE"
        ></tohfa-customer-state>

        <div *ngIf="cards().length > 0" class="cm-table-card">
          <div class="cm-table-scroll">
            <table class="cm-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Business Name</th>
                  <th>Customer Code &amp; Type</th>
                  <th>GSTIN &amp; Billing</th>
                  <th>Status</th>
                  <th style="text-align: right;">Action</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let c of cards(); let idx = index; trackBy: trackById">
                  <td style="color: var(--tohfa-slate); font-weight: var(--fw-semi); width: 44px;">{{ idx + 1 }}</td>
                  <td><span class="biz-name">{{ c.title }}</span></td>
                  <td><span class="biz-sub">{{ c.meta1 }}</span></td>
                  <td><span class="biz-sub">{{ c.meta2 }}</span></td>
                  <td>
                    <span class="badge" [ngClass]="c.incomplete ? 'tone-warning' : 'tone-success'">{{ c.badgeLabel }}</span>
                  </td>
                  <td style="text-align: right;">
                    <button type="button" class="cm-action-btn" (click)="selectBusiness.emit(c.id)">
                      <span>View Details</span>
                      <span class="material-symbols-outlined" style="font-size: 15px;" aria-hidden="true">arrow_forward</span>
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div *ngIf="hasMore()" class="load-more">
          <button type="button" class="btn btn-outline" [disabled]="loadingMore()" (click)="loadMore()">
            {{ loadingMore() ? a.LOADING : s.LOAD_MORE }}
          </button>
        </div>
        <p *ngIf="loadMoreError() !== null" class="inline-error" role="alert">{{ loadMoreError() }}</p>
      </ng-container>
    </ng-container>

    <div *ngIf="filterOpen()" class="modal-overlay" (click)="filterOpen.set(false)">
      <div
        class="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gst-filter-title"
        (click)="$event.stopPropagation()"
        (keydown.escape)="filterOpen.set(false)"
      >
        <h2 id="gst-filter-title" class="modal-title">{{ s.FILTER_TITLE }}</h2>
        <p class="filter-section-title">{{ s.FILTER_SECTION }}</p>
        <div class="chip-row" role="group" [attr.aria-label]="s.FILTER_SECTION">
          <button
            *ngFor="let f of filters"
            type="button"
            class="chip"
            [class.selected]="draftFilter() === f"
            [attr.aria-pressed]="draftFilter() === f"
            (click)="draftFilter.set(f)"
          >
            {{ s.FILTER[f] }}
          </button>
        </div>
        <div class="modal-buttons">
          <button type="button" class="btn btn-outline" (click)="resetFilter()">{{ s.FILTER_RESET }}</button>
          <button type="button" class="btn btn-primary" (click)="applyFilter()">{{ s.FILTER_APPLY }}</button>
        </div>
      </div>
    </div>
  `,
})
export class CustomerGstBusinessComponent implements OnInit {
  private readonly customers = inject(CustomersService);
  private readonly destroyRef = inject(DestroyRef);

  @Output() readonly back = new EventEmitter<void>();
  /** The customer uuid; the host opens GST & Business Details for it. */
  @Output() readonly selectBusiness = new EventEmitter<string>();

  readonly s = GST_BUSINESS_STRINGS;
  readonly a = ASYNC_STRINGS;
  readonly filters = GST_LIST_FILTERS;
  readonly canView = inject(RbacService).can(GST_LIST_PERMISSION);

  readonly search = signal('');
  readonly filter = signal<GstListFilter>('ALL');
  readonly draftFilter = signal<GstListFilter>('ALL');
  readonly filterOpen = signal(false);
  readonly cards = signal<GstCardView[]>([]);
  readonly recordedCount = computed(() => this.cards().filter((c) => !c.incomplete).length);
  readonly incompleteCount = computed(() => this.cards().filter((c) => c.incomplete).length);
  readonly summaryDto = signal<CustomerListSummaryDto | undefined>(undefined);
  readonly hasMore = signal(false);
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  readonly error = signal<string | null>(null);
  readonly loadMoreError = signal<string | null>(null);

  private items: AdminCustomerListItemDto[] = [];
  private nextCursor: string | null = null;
  private readonly typing$ = new Subject<string>();
  private readonly query$ = new BehaviorSubject<Query>({ q: undefined, filter: 'ALL' });

  ngOnInit(): void {
    if (!this.canView) return;

    this.typing$
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), map(searchParam), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((q) => this.query$.next({ ...this.query$.value, q }));

    this.query$
      .pipe(
        switchMap((query) => {
          this.loading.set(true);
          this.loadMoreError.set(null);
          return this.fetch(query, undefined);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        this.loading.set(false);
        if (!res.ok) {
          this.error.set(res.message);
          this.setItems([]);
          this.hasMore.set(false);
          return;
        }
        this.error.set(null);
        this.summaryDto.set(res.page.summary);
        this.setItems(res.page.items);
        this.setPage(res.page);
      });
  }

  summary(): string {
    return summaryLine(this.summaryDto());
  }

  private fetch(query: Query, cursor: string | undefined) {
    return this.customers.list(gstListParams(query.q, query.filter, cursor)).pipe(
      map((page): PageResult => ({ ok: true, page })),
      catchError((err: unknown) => of<PageResult>({ ok: false, message: errorMessage(err) })),
    );
  }

  private setItems(items: AdminCustomerListItemDto[]): void {
    this.items = items;
    this.cards.set(items.map(toGstCardView));
  }

  private setPage(page: CustomerListPage): void {
    this.nextCursor = page.page.nextCursor;
    this.hasMore.set(page.page.hasMore && page.page.nextCursor !== null);
  }

  onSearch(value: string): void {
    this.search.set(value);
    this.typing$.next(value);
  }

  retry(): void {
    this.query$.next({ ...this.query$.value });
  }

  openFilter(): void {
    this.draftFilter.set(this.filter());
    this.filterOpen.set(true);
  }

  applyInlineFilter(next: GstListFilter): void {
    this.draftFilter.set(next);
    this.setFilter(next);
  }

  applyFilter(): void {
    this.filterOpen.set(false);
    this.setFilter(this.draftFilter());
  }

  /** Mobile's Reset clears the filter, applies it and closes the panel. */
  resetFilter(): void {
    this.draftFilter.set('ALL');
    this.filterOpen.set(false);
    this.setFilter('ALL');
  }

  private setFilter(next: GstListFilter): void {
    if (next === this.filter()) return;
    this.filter.set(next);
    this.query$.next({ ...this.query$.value, filter: next });
  }

  loadMore(): void {
    const cursor = this.nextCursor;
    if (cursor === null || this.loadingMore()) return;
    this.loadingMore.set(true);
    this.loadMoreError.set(null);
    const query = this.query$.value;
    this.fetch(query, cursor)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        this.loadingMore.set(false);
        // A search or filter changed while the page was in flight owns the list now; drop it.
        if (query !== this.query$.value) return;
        if (!res.ok) {
          this.loadMoreError.set(res.message);
          return;
        }
        this.setItems(appendPage(this.items, res.page));
        this.setPage(res.page);
      });
  }

  trackById(_: number, c: GstCardView): string {
    return c.id;
  }
}
