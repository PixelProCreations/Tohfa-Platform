/**
 * Customer Directory (view `customer_list`), aligned with the Super Admin mobile screen
 * (Dev: apps/mobile/src/roles/admin/screens/customers-management/CustomerDirectoryScreen.tsx).
 *
 * GET /admin/customers with the search box as `q` (300 ms debounce) and cursor paging behind
 * "Load more", 100 customers a page (`limit=100`, directoryListParams).
 * Type and Status filters run client-side on the loaded rows, exactly as mobile does, so the
 * count line counts what is shown. Mobile has no Retailer type, Blocked status, warehouse filter,
 * GST column, bulk selection or page-size control, so neither does this screen.
 *
 * Access: `customer.list.view`, fail closed. The add button needs `customer.record.create`.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, type OnInit, Output, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, Subject, debounceTime, distinctUntilChanged, map, switchMap, catchError, of } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import {
  CUSTOMER_CREATE_PERMISSION,
  CUSTOMER_LIST_PERMISSION,
  DIR_STATUS_FILTERS,
  DIR_TYPE_FILTERS,
  SEARCH_DEBOUNCE_MS,
  appendPage,
  directoryListParams,
  errorMessage,
  filterDirectory,
  searchParam,
  toDirectoryRowView,
  type AdminCustomerListItemDto,
  type CustomerListPage,
  type DirFilterStatus,
  type DirFilterType,
} from './customers.logic';
import { CustomersService } from './customers.service';
import { ASYNC_STRINGS, DIRECTORY_STRINGS, HUB_STRINGS } from './customers.strings';

type PageResult = { ok: true; page: CustomerListPage } | { ok: false; message: string };

@Component({
  selector: 'tohfa-customer-directory',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  styles: [
    `
      .count-line {
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
        margin: 0;
        white-space: nowrap;
      }

      .toolbar {
        flex-wrap: wrap;
      }

      .cust-cell {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .cust-avatar {
        width: 34px;
        height: 34px;
        border-radius: 9px;
        background: var(--tohfa-amber-tint);
        border: 1px solid var(--tohfa-amber-border);
        color: var(--tohfa-amber-active);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .cust-avatar .material-symbols-outlined {
        font-size: 18px;
      }

      .cust-name {
        display: block;
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
      }

      .cust-code {
        display: block;
        font-size: 11.5px;
        color: var(--tohfa-slate);
      }

      .load-more {
        display: flex;
        justify-content: center;
        margin-top: var(--space-14);
      }

      .inline-error {
        color: var(--err);
        font-size: var(--fs-dense);
        text-align: center;
        margin: var(--space-8) 0 0;
      }
    `,
  ],
  template: `
    <header class="page-header">
      <div class="page-title-wrap">
        <span class="page-title-chip" aria-hidden="true">
          <span class="material-symbols-outlined">contacts</span>
        </span>
        <div>
          <h1 class="page-title">{{ s.TITLE }}</h1>
          <p class="page-subtitle">Browse, search, and filter registered customer accounts.</p>
        </div>
      </div>
      <div class="header-actions">
        <div class="cm-view-switch" role="group" aria-label="Layout view">
          <button type="button" class="cm-view-btn" [class.active]="viewMode() === 'table'" (click)="viewMode.set('table')">
            <span class="material-symbols-outlined" style="font-size: 16px;" aria-hidden="true">table_rows</span>
            <span>Table</span>
          </button>
          <button type="button" class="cm-view-btn" [class.active]="viewMode() === 'cards'" (click)="viewMode.set('cards')">
            <span class="material-symbols-outlined" style="font-size: 16px;" aria-hidden="true">grid_view</span>
            <span>Cards</span>
          </button>
        </div>
        <button type="button" class="btn btn-outline" [attr.aria-label]="s.BACK_A11Y" (click)="back.emit()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          <span>Back to Customers</span>
        </button>
        <button *ngIf="canCreate" type="button" class="btn btn-primary" [attr.aria-label]="s.ADD_A11Y" (click)="addCustomer.emit()">
          <span class="material-symbols-outlined" aria-hidden="true">add</span>
          <span>{{ addLabel }}</span>
        </button>
      </div>
    </header>

    <div *ngIf="!canView" class="state" role="status">
      <span class="material-symbols-outlined state-icon" aria-hidden="true">lock</span>
      <p class="state-title">{{ s.NOT_AVAILABLE_TITLE }}</p>
      <p class="state-subtitle">{{ s.NOT_AVAILABLE_SUBTITLE }}</p>
    </div>

    <ng-container *ngIf="canView">
      <div class="cm-kpi-grid" *ngIf="!loading() && error() === null">
        <div class="cm-kpi tone-amber">
          <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">groups</span></span>
          <span>
            <span class="cm-kpi-label">Total Customers</span>
            <span class="cm-kpi-val">{{ items().length }}</span>
          </span>
        </div>
        <div class="cm-kpi tone-ok">
          <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">verified_user</span></span>
          <span>
            <span class="cm-kpi-label">Active / New</span>
            <span class="cm-kpi-val">{{ activeOrNewCount() }}</span>
          </span>
        </div>
        <div class="cm-kpi tone-info">
          <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">storefront</span></span>
          <span>
            <span class="cm-kpi-label">Business (B2B/HORECA)</span>
            <span class="cm-kpi-val">{{ businessCount() }}</span>
          </span>
        </div>
        <div class="cm-kpi tone-warn">
          <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">pause_circle</span></span>
          <span>
            <span class="cm-kpi-label">Inactive</span>
            <span class="cm-kpi-val">{{ inactiveCount() }}</span>
          </span>
        </div>
      </div>

      <div class="toolbar">
        <label class="search-box">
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

        <select class="cm-select" aria-label="Customer type" [value]="filterType()" (change)="filterType.set($any($event.target).value)">
          <option *ngFor="let t of typeFilters" [value]="t">Type: {{ typeLabel(t) }}</option>
        </select>

        <select class="cm-select" aria-label="Customer status" [value]="filterStatus()" (change)="filterStatus.set($any($event.target).value)">
          <option *ngFor="let st of statusFilters" [value]="st">Status: {{ statusLabel(st) }}</option>
        </select>

        <button *ngIf="hasActiveFilter()" type="button" class="btn btn-outline" (click)="resetFilters()">Reset</button>

        <span class="count-line" aria-live="polite">{{ loading() ? s.LOADING : s.COUNT(filtered().length) }}</span>
      </div>

      <div *ngIf="loading()" class="state" role="status">
        <span class="material-symbols-outlined state-icon" aria-hidden="true">hourglass_empty</span>
        <p class="state-subtitle">{{ a.LOADING }}</p>
      </div>

      <div *ngIf="!loading() && error() !== null" class="state error" role="alert">
        <span class="material-symbols-outlined state-icon" aria-hidden="true">error</span>
        <p class="state-title">{{ a.ERROR_TITLE }}</p>
        <p class="state-subtitle">{{ error() }}</p>
        <button type="button" class="btn btn-primary" (click)="retry()">{{ a.RETRY }}</button>
      </div>

      <ng-container *ngIf="!loading() && error() === null">
        <div *ngIf="filtered().length === 0" class="state" role="status">
          <span class="material-symbols-outlined state-icon" aria-hidden="true">person_search</span>
          <p class="state-title">{{ s.EMPTY }}</p>
        </div>

        <div *ngIf="filtered().length > 0 && viewMode() === 'table'" class="cm-table-card">
          <div class="cm-table-scroll">
            <table class="cm-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Customer</th>
                  <th>Type &amp; Contact</th>
                  <th>Orders &amp; Activity</th>
                  <th>Status</th>
                  <th style="text-align: right;">Action</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let r of filtered(); let idx = index; trackBy: trackById">
                  <ng-container *ngIf="view(r) as v">
                    <td style="color: var(--tohfa-slate); font-weight: var(--fw-semi); width: 44px;">{{ idx + 1 }}</td>
                    <td>
                      <div class="cust-cell">
                        <span class="cust-avatar" aria-hidden="true">
                          <span class="material-symbols-outlined">{{ v.line1.startsWith('Individual') ? 'person' : 'storefront' }}</span>
                        </span>
                        <div>
                          <span class="cust-name">{{ r.name }}</span>
                          <span class="cust-code">{{ r.customerCode }}</span>
                        </div>
                      </div>
                    </td>
                    <td>{{ v.line1 }}</td>
                    <td style="color: var(--tohfa-slate);">{{ v.line2 }}</td>
                    <td>
                      <span class="badge" [ngClass]="'tone-' + v.badgeTone">{{ v.badgeLabel }}</span>
                    </td>
                    <td style="text-align: right;">
                      <button type="button" class="cm-action-btn" (click)="selectCustomer.emit(r)">
                        <span>View Profile</span>
                        <span class="material-symbols-outlined" style="font-size: 15px;" aria-hidden="true">arrow_forward</span>
                      </button>
                    </td>
                  </ng-container>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div *ngIf="filtered().length > 0 && viewMode() === 'cards'" class="row-list">
          <button
            *ngFor="let r of filtered(); trackBy: trackById"
            type="button"
            class="row-card"
            (click)="selectCustomer.emit(r)"
          >
            <ng-container *ngIf="view(r) as v">
              <span class="row-top">
                <span class="row-title">{{ v.title }}</span>
                <span class="badge" [ngClass]="'tone-' + v.badgeTone">{{ v.badgeLabel }}</span>
              </span>
              <span class="row-meta">{{ v.line1 }}</span>
              <span class="row-meta">{{ v.line2 }}</span>
            </ng-container>
          </button>
        </div>

        <div *ngIf="hasMore()" class="load-more">
          <button type="button" class="btn btn-outline" [disabled]="loadingMore()" (click)="loadMore()">
            {{ loadingMore() ? a.LOADING : s.LOAD_MORE }}
          </button>
        </div>
        <p *ngIf="loadMoreError() !== null" class="inline-error" role="alert">{{ loadMoreError() }}</p>
      </ng-container>
    </ng-container>

    <div *ngIf="filterModalOpen()" class="modal-overlay" (click)="closeFilters()">
      <div
        class="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dir-filter-title"
        (click)="$event.stopPropagation()"
        (keydown.escape)="closeFilters()"
      >
        <h2 id="dir-filter-title" class="modal-title">{{ s.FILTER_TITLE }}</h2>

        <p class="filter-section-title">{{ s.FILTER_TYPE }}</p>
        <div class="chip-row" role="group" [attr.aria-label]="s.FILTER_TYPE">
          <button
            *ngFor="let t of typeFilters"
            type="button"
            class="chip"
            [class.selected]="filterType() === t"
            [attr.aria-pressed]="filterType() === t"
            (click)="filterType.set(t)"
          >
            {{ typeLabel(t) }}
          </button>
        </div>

        <p class="filter-section-title">{{ s.FILTER_STATUS }}</p>
        <div class="chip-row" role="group" [attr.aria-label]="s.FILTER_STATUS">
          <button
            *ngFor="let st of statusFilters"
            type="button"
            class="chip"
            [class.selected]="filterStatus() === st"
            [attr.aria-pressed]="filterStatus() === st"
            (click)="filterStatus.set(st)"
          >
            {{ statusLabel(st) }}
          </button>
        </div>

        <div class="modal-buttons">
          <button type="button" class="btn btn-outline" (click)="resetFilters()">{{ s.FILTER_RESET }}</button>
          <button type="button" class="btn btn-primary" (click)="closeFilters()">{{ s.FILTER_APPLY }}</button>
        </div>
      </div>
    </div>
  `,
})
export class CustomerDirectoryComponent implements OnInit {
  private readonly rbac = inject(RbacService);
  private readonly customers = inject(CustomersService);
  private readonly destroyRef = inject(DestroyRef);

  @Output() readonly back = new EventEmitter<void>();
  @Output() readonly addCustomer = new EventEmitter<void>();
  @Output() readonly selectCustomer = new EventEmitter<AdminCustomerListItemDto>();

  readonly s = DIRECTORY_STRINGS;
  readonly a = ASYNC_STRINGS;
  /** Same visible label as the hub's add button; mobile's is an icon with ADD_A11Y as its label. */
  readonly addLabel = HUB_STRINGS.ADD_CUSTOMER;
  readonly typeFilters = DIR_TYPE_FILTERS;
  readonly statusFilters = DIR_STATUS_FILTERS;

  readonly canView = this.rbac.can(CUSTOMER_LIST_PERMISSION);
  readonly canCreate = this.rbac.can(CUSTOMER_CREATE_PERMISSION);

  readonly search = signal('');
  readonly viewMode = signal<'table' | 'cards'>('table');
  readonly items = signal<AdminCustomerListItemDto[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly hasMore = signal(false);
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  readonly error = signal<string | null>(null);
  readonly loadMoreError = signal<string | null>(null);
  readonly filterModalOpen = signal(false);
  readonly filterType = signal<DirFilterType>('All');
  readonly filterStatus = signal<DirFilterStatus>('All');

  readonly hasActiveFilter = computed(() => this.filterType() !== 'All' || this.filterStatus() !== 'All');
  readonly filtered = computed(() => filterDirectory(this.items(), this.filterType(), this.filterStatus()));
  readonly activeOrNewCount = computed(() => this.items().filter((c) => toDirectoryRowView(c).badgeTone !== 'inactive').length);
  readonly businessCount = computed(() => this.items().filter((c) => !toDirectoryRowView(c).line1.startsWith('Individual')).length);
  readonly inactiveCount = computed(() => this.items().filter((c) => toDirectoryRowView(c).badgeTone === 'inactive').length);

  private readonly typing$ = new Subject<string>();
  private readonly query$ = new BehaviorSubject<string | undefined>(undefined);

  ngOnInit(): void {
    if (!this.canView) return;

    this.typing$
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), map(searchParam), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((q) => this.query$.next(q));

    this.query$
      .pipe(
        switchMap((q) => {
          this.loading.set(true);
          this.loadMoreError.set(null);
          return this.fetch(q, undefined);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        this.loading.set(false);
        if (!res.ok) {
          this.error.set(res.message);
          this.items.set([]);
          this.hasMore.set(false);
          return;
        }
        this.error.set(null);
        this.items.set(res.page.items);
        this.nextCursor.set(res.page.page.nextCursor);
        this.hasMore.set(res.page.page.hasMore && res.page.page.nextCursor !== null);
      });
  }

  private fetch(q: string | undefined, cursor: string | undefined) {
    return this.customers.list(directoryListParams(q, cursor)).pipe(
      map((page): PageResult => ({ ok: true, page })),
      catchError((err: unknown) => of<PageResult>({ ok: false, message: errorMessage(err) })),
    );
  }

  onSearch(value: string): void {
    this.search.set(value);
    this.typing$.next(value);
  }

  retry(): void {
    this.query$.next(this.query$.value);
  }

  loadMore(): void {
    const cursor = this.nextCursor();
    if (cursor === null || this.loadingMore()) return;
    this.loadingMore.set(true);
    this.loadMoreError.set(null);
    const q = this.query$.value;
    this.fetch(q, cursor)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        this.loadingMore.set(false);
        // A search typed while the page was in flight owns the list now; drop the stale page.
        if (q !== this.query$.value) return;
        if (!res.ok) {
          this.loadMoreError.set(res.message);
          return;
        }
        this.items.set(appendPage(this.items(), res.page));
        this.nextCursor.set(res.page.page.nextCursor);
        this.hasMore.set(res.page.page.hasMore && res.page.page.nextCursor !== null);
      });
  }

  view = toDirectoryRowView;

  trackById(_: number, r: AdminCustomerListItemDto): string {
    return r.id;
  }

  typeLabel(t: DirFilterType): string {
    if (t === 'All') return this.s.FILTER_ALL;
    return t === 'Individual' ? this.s.TYPE.individual : this.s.TYPE.b2b;
  }

  statusLabel(st: DirFilterStatus): string {
    if (st === 'All') return this.s.FILTER_ALL;
    if (st === 'Active') return this.s.STATUS.active;
    return st === 'New' ? this.s.STATUS.new : this.s.STATUS.inactive;
  }

  openFilters(): void {
    this.filterModalOpen.set(true);
  }

  closeFilters(): void {
    this.filterModalOpen.set(false);
  }

  /** Mobile's Reset clears both filters and closes the modal. */
  resetFilters(): void {
    this.filterType.set('All');
    this.filterStatus.set('All');
    this.closeFilters();
  }
}
