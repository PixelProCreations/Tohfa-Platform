/**
 * Farmers Management → Farmer Directory (design SA-M3-S01), showing what the Super Admin mobile
 * Farmers list shows (Dev: roles/admin/screens/farmers/AdminAllFarmersScreen.tsx) as a table.
 *
 * Data: GET /v1/admin/farmers (cursor paged; search, zone, status and rating tier are all server
 * filters) and GET /v1/admin/farmers/summary, both `farmer.profile.view_all`. Scope is enforced by
 * the API: a scoped admin simply receives fewer rows, so this screen never filters for security.
 *
 * As on mobile, an admin who sees every farmer gets eight KPI cards, the zone breakdown and Quick
 * Access; a scoped admin gets four cards. That is read from the permission's scope, not a role name.
 *
 * Spec gap: `AdminFarmerListItem` carries no certification status and, on this branch, no farming
 * type, so "Certification expired" never shows and Farming is a dash until the API sends them.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged, type Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column } from '../../shared/data-table/data-table.component';
import {
  ACCOUNT_STATUSES,
  RATING_TIER_CODES,
  directoryKpis,
  directoryQuery,
  directoryTitle,
  hasActiveFilters,
  kycDisplay,
  ratingDisplay,
  statusDisplay,
  tierDisplay,
  zoneBarPercent,
  type DirectoryFilters,
} from './farmer-directory.logic';
import {
  FarmersService,
  type AdminFarmerAccountStatus,
  type AdminFarmerListItem,
  type AdminFarmerRatingTierCode,
  type AdminFarmerSummary,
} from './farmers.service';
import { FARMERS_STRINGS as S } from './farmers.strings';

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

type LoadState = 'loading' | 'ready' | 'error' | 'denied';

function toRow(item: AdminFarmerListItem) {
  return {
    id: item.id,
    farmerId: item.tohfaFarmerId,
    name: item.fullName,
    zone: item.zone?.name ?? null,
    farming: item.farmingMethod ?? null,
    kyc: kycDisplay(item.kycStatus),
    certExpired: item.certificationStatus === 'Expired',
    rating: ratingDisplay(item.overallRating, item.ratingTier),
    status: statusDisplay(item.accountStatus),
    actions: null,
  };
}

type FarmerRow = ReturnType<typeof toRow>;

@Component({
  selector: 'tohfa-farmer-directory',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-18);
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .icon {
        font-size: var(--icon-btn);
      }

      /* ---------- Page header ---------- */
      .page-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-16);
      }
      .page-title {
        margin: 0;
        font-size: var(--fs-page);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
      }
      .page-subtitle {
        margin: var(--space-4) 0 0;
        font-size: var(--fs-cell);
        color: var(--tohfa-slate);
      }
      .header-actions {
        display: flex;
        gap: var(--space-10);
      }
      .header-actions .tohfa-btn-secondary {
        color: var(--tohfa-ink);
      }

      /* ---------- KPI row ---------- */
      .kpis {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-14);
      }
      .kpi-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--space-8);
      }
      .kpi-card .tohfa-kpi-label {
        font-size: var(--fs-dense);
        padding-top: var(--space-6);
      }
      .kpi-card .tohfa-kpi-val {
        margin: var(--space-14) 0 var(--space-4);
      }
      .tohfa-kpi-chip .icon {
        font-size: var(--icon-kpi-chip);
      }
      .tone-amber {
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .tone-success {
        background: var(--ok-bg);
        color: var(--ok);
      }
      .tone-warning {
        background: var(--warn-bg);
        color: var(--warn);
      }
      .tone-neutral {
        background: var(--neutral-status-bg);
        color: var(--neutral-status);
      }
      .tone-danger {
        background: var(--err-bg);
        color: var(--err);
      }

      /* ---------- Zones + quick access ---------- */
      .section-title {
        margin: 0 0 var(--space-14);
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }
      .zone-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 4fr) auto;
        align-items: center;
        gap: var(--space-14);
        padding: var(--space-6) 0;
        font-size: var(--fs-cell);
      }
      .zone-track {
        height: var(--space-8);
        overflow: hidden;
        background: var(--neutral-status-bg);
        border-radius: var(--r-xs);
      }
      .zone-fill {
        height: 100%;
        background: var(--tohfa-brown);
      }
      .quick-actions {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-10);
      }
      .qa-tile {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-8);
        padding: var(--space-14);
        min-height: 72px;
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-md);
        color: var(--tohfa-ink);
        font-family: var(--font);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        text-decoration: none;
        cursor: pointer;
        transition: background-color 0.15s ease, border-color 0.15s ease;
      }
      .qa-tile:hover {
        background: var(--tohfa-page);
        border-color: var(--tohfa-amber-border);
      }
      .qa-tile:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .qa-tile .icon {
        color: var(--tohfa-amber);
        font-size: var(--icon-nav);
      }
      /* ---------- Filters ---------- */
      .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-10);
      }
      .search {
        position: relative;
        flex: 1 1 260px;
        max-width: 345px;
      }
      .search .icon {
        position: absolute;
        left: var(--space-14);
        top: 50%;
        transform: translateY(-50%);
        color: var(--tohfa-muted);
        font-size: var(--icon-input);
        pointer-events: none;
      }
      .search .tohfa-input {
        padding: var(--space-10) var(--space-14) var(--space-10) 38px;
        border-radius: var(--r-md);
      }
      .filter-pill {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        padding: var(--space-10) var(--space-12) var(--space-10) var(--space-14);
        background: var(--tohfa-surface);
        border: var(--border-input);
        border-radius: var(--r-md);
        font-size: var(--fs-cell);
        font-weight: var(--fw-semi);
        color: var(--tohfa-ink);
        cursor: pointer;
      }
      .filter-pill:focus-within {
        border-color: var(--tohfa-amber);
        box-shadow: var(--tohfa-focus-ring);
      }
      .filter-pill select {
        appearance: none;
        border: none;
        background: transparent;
        font: inherit;
        color: inherit;
        padding: 0;
        outline: none;
        cursor: inherit;
      }
      .filter-pill .icon {
        font-size: var(--icon-chevron);
        color: var(--tohfa-slate);
      }
      .clear-filters {
        border: none;
        background: none;
        padding: 0 var(--space-4);
        color: var(--tohfa-brown);
        font-family: var(--font);
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        cursor: pointer;
      }
      .clear-filters:hover {
        color: var(--tohfa-brown-deep);
      }

      /* ---------- Table cells ---------- */
      .strong {
        font-weight: var(--fw-bold);
      }
      .row-actions {
        display: inline-flex;
        align-items: center;
        gap: var(--space-12);
      }
      .row-actions a {
        display: inline-flex;
        align-items: center;
        color: var(--tohfa-slate);
        border-radius: var(--r-xs);
      }
      .row-actions a:hover,
      .name-link:hover {
        color: var(--tohfa-amber);
      }
      .row-actions a:focus-visible,
      .name-link:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .row-actions .icon {
        font-size: var(--icon-nav);
      }
      .name-link {
        color: inherit;
        text-decoration: none;
        border-radius: var(--r-xs);
      }
      .rating {
        display: inline-flex;
        align-items: center;
        gap: var(--space-8);
      }
      .cert-expired {
        margin-left: var(--space-8);
      }
      .state {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-14);
        text-align: center;
        font-size: var(--fs-cell);
        color: var(--tohfa-slate);
      }
      .state .section-title,
      .state p {
        margin: 0;
        color: var(--tohfa-ink);
      }
      .banner-error {
        margin: 0;
      }
    `,
  ],
  template: `
    <header class="page-header">
      <div>
        <h1 class="page-title">{{ title() }}</h1>
        <p class="page-subtitle">{{ S.SUBTITLE }}</p>
      </div>
      <div class="header-actions" *ngIf="fromDashboard()">
        <a routerLink="/dashboard" class="tohfa-btn tohfa-btn-secondary">
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK_TO_DASHBOARD }}
        </a>
      </div>
    </header>

    <section class="tohfa-card state" *ngIf="state() === 'denied'; else directory">
      <h2 class="section-title">{{ S.NOT_AVAILABLE_TITLE }}</h2>
      <span>{{ S.NOT_AVAILABLE_SUBTITLE }}</span>
    </section>

    <ng-template #directory>
      <section class="kpis">
        <div class="tohfa-kpi-card kpi-card" *ngFor="let kpi of kpis()">
          <div class="kpi-top">
            <span class="tohfa-kpi-label">{{ kpi.label }}</span>
            <span class="tohfa-kpi-chip tone-{{ kpi.tone }}">
              <span class="material-symbols-outlined icon" aria-hidden="true">{{ kpi.icon }}</span>
            </span>
          </div>
          <div class="tohfa-kpi-val">{{ summary() ? kpi.value(summary()!) : S.NO_VALUE }}</div>
        </div>
      </section>

      <ng-container *ngIf="fullView()">
        <section class="tohfa-card" *ngIf="zones().length > 0">
          <h2 class="section-title">{{ S.ZONES_TITLE }}</h2>
          <div class="zone-row" *ngFor="let z of zones()">
            <span>{{ z.name }}</span>
            <div class="zone-track"><div class="zone-fill" [style.width.%]="zoneBarPercent(z.ratio)"></div></div>
            <span class="strong">{{ z.count }}</span>
          </div>
        </section>

        <section class="tohfa-card">
          <h2 class="section-title">{{ S.QUICK_ACCESS }}</h2>
          <div class="quick-actions">
            <a class="qa-tile" routerLink="/farmers/farm-records">
              <span class="material-symbols-outlined icon" aria-hidden="true">description</span>{{ S.QA_FARM_RECORDS }}
            </a>
            <a class="qa-tile" routerLink="/farmers/verification-compliance">
              <span class="material-symbols-outlined icon" aria-hidden="true">verified_user</span>{{ S.QA_COMPLIANCE }}
            </a>
          </div>
        </section>
      </ng-container>

      <section class="tohfa-card filters">
        <label class="search">
          <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
          <input
            class="tohfa-input"
            type="search"
            maxlength="100"
            [placeholder]="S.SEARCH_PLACEHOLDER"
            [attr.aria-label]="S.SEARCH_PLACEHOLDER"
            [ngModel]="search()"
            (ngModelChange)="onSearch($event)"
          />
        </label>

        <label class="filter-pill">
          <span>{{ S.FILTER_ZONE }}</span>
          <select [ngModel]="zoneId()" (ngModelChange)="setZone($event)">
            <option value="">{{ S.FILTER_ALL }}</option>
            <option *ngFor="let z of zones()" [value]="z.id">{{ z.name }}</option>
          </select>
          <span class="material-symbols-outlined icon" aria-hidden="true">expand_more</span>
        </label>

        <label class="filter-pill">
          <span>{{ S.FILTER_STATUS }}</span>
          <select [ngModel]="status()" (ngModelChange)="setStatus($event)">
            <option value="">{{ S.FILTER_ALL }}</option>
            <option *ngFor="let o of statusOptions" [value]="o.value">{{ o.label }}</option>
          </select>
          <span class="material-symbols-outlined icon" aria-hidden="true">expand_more</span>
        </label>

        <label class="filter-pill">
          <span>{{ S.FILTER_TIER }}</span>
          <select [ngModel]="ratingTier()" (ngModelChange)="setRatingTier($event)">
            <option value="">{{ S.FILTER_ALL }}</option>
            <option *ngFor="let o of tierOptions" [value]="o.value">{{ o.label }}</option>
          </select>
          <span class="material-symbols-outlined icon" aria-hidden="true">expand_more</span>
        </label>

        <button *ngIf="filtered()" type="button" class="clear-filters" (click)="clearFilters()">{{ S.CLEAR_FILTERS }}</button>
      </section>

      <section class="tohfa-card state" *ngIf="state() === 'loading'" role="status">{{ S.LOADING }}</section>

      <section class="tohfa-card state" *ngIf="state() === 'error'" role="alert">
        <p>{{ S.ERROR_TITLE }}</p>
        <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="reload()">{{ S.RETRY }}</button>
      </section>

      <ng-container *ngIf="state() === 'ready'">
        <!-- hasMore stays false: this screen appends with "Load more" instead of the table's pager. -->
        <tohfa-data-table
          [columns]="columns"
          [rows]="rows()"
          [total]="null"
          [emptyMessage]="filtered() ? S.EMPTY_FILTERED : S.EMPTY"
          [footerLabel]="rows().length > 0 ? S.count(rows().length) : ''"
        >
          <ng-template tohfaCell="farmerId" let-row>
            <span class="strong">{{ row.farmerId }}</span>
          </ng-template>
          <ng-template tohfaCell="name" let-row>
            <a class="name-link" [routerLink]="['/farmers', row.id]">{{ row.name }}</a>
          </ng-template>
          <ng-template tohfaCell="kyc" let-row>
            <span class="tohfa-badge tohfa-badge-{{ row.kyc.tone }}">{{ row.kyc.label }}</span>
            <span *ngIf="row.certExpired" class="tohfa-badge tohfa-badge-danger cert-expired">{{ S.CERT_EXPIRED }}</span>
          </ng-template>
          <ng-template tohfaCell="rating" let-row>
            <span class="rating" *ngIf="row.rating; else noRating">
              <span class="strong">{{ row.rating.score }}</span>
              <span *ngIf="row.rating.tier" class="tohfa-badge tohfa-badge-{{ row.rating.tone }}">{{ row.rating.tier }}</span>
            </span>
            <ng-template #noRating>{{ S.NO_VALUE }}</ng-template>
          </ng-template>
          <ng-template tohfaCell="status" let-row>
            <span class="tohfa-badge tohfa-badge-{{ row.status.tone }}">{{ row.status.label }}</span>
          </ng-template>
          <ng-template tohfaCell="actions" let-row>
            <span class="row-actions">
              <a [routerLink]="['/farmers', row.id]" [title]="S.ACTION_VIEW" [attr.aria-label]="S.ACTION_VIEW">
                <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>
              </a>
              <a
                *ngIf="canEdit()"
                [routerLink]="['/farmers', row.id, 'edit']"
                [title]="S.ACTION_EDIT"
                [attr.aria-label]="S.ACTION_EDIT"
              >
                <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>
              </a>
            </span>
          </ng-template>
          <button
            tohfaTableFooter
            *ngIf="nextCursor() !== null"
            type="button"
            class="tohfa-btn tohfa-btn-secondary"
            [disabled]="loadingMore()"
            (click)="loadMore()"
          >
            {{ loadingMore() ? S.LOADING : moreError() ? S.RETRY : S.LOAD_MORE }}
          </button>
        </tohfa-data-table>
        <p class="tohfa-banner tohfa-banner-danger banner-error" *ngIf="moreError()" role="alert">{{ S.ERROR_TITLE }}</p>
      </ng-container>
    </ng-template>
  `,
})
export class FarmerDirectoryComponent implements OnInit {
  private readonly service = inject(FarmersService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput = new Subject<string>();
  /** The list request in flight; a new one replaces it so a slow old answer cannot overwrite it. */
  private request: Subscription | undefined;

  readonly S = S;
  readonly zoneBarPercent = zoneBarPercent;
  readonly fromDashboard = signal(false);

  /** Mobile `isFullAdmin`: the roles docs/rbac.json lets see every farmer. Layout only. */
  readonly fullView = computed(() => this.rbac.scopeFor('farmer.profile.view_all') === 'all');
  /** PATCH /admin/farmers/{id}: the row pencil opens Edit Farmer Profile. */
  readonly canEdit = computed(() => this.rbac.can('farmer.profile.edit'));
  readonly title = computed(() => directoryTitle(this.fullView()));
  readonly kpis = computed(() => directoryKpis(this.fullView()));

  readonly columns: readonly Column[] = [
    { key: 'farmerId', header: S.COL_FARMER_ID },
    { key: 'name', header: S.COL_FARMER_NAME },
    { key: 'zone', header: S.COL_ZONE },
    { key: 'farming', header: S.COL_FARMING },
    { key: 'kyc', header: S.COL_KYC },
    { key: 'rating', header: S.COL_RATING },
    { key: 'status', header: S.COL_STATUS },
    { key: 'actions', header: S.COL_ACTIONS },
  ];

  readonly statusOptions = ACCOUNT_STATUSES.map((value) => ({ value, label: statusDisplay(value).label }));
  readonly tierOptions = RATING_TIER_CODES.map((value) => ({ value, label: tierDisplay({ code: value, label: value }).label }));

  readonly summary = signal<AdminFarmerSummary | null>(null);
  readonly zones = computed(() => this.summary()?.zones ?? []);
  readonly rows = signal<FarmerRow[]>([]);
  readonly state = signal<LoadState>('loading');
  readonly nextCursor = signal<string | null>(null);
  readonly loadingMore = signal(false);
  readonly moreError = signal(false);

  readonly search = signal('');
  readonly zoneId = signal('');
  readonly status = signal<AdminFarmerAccountStatus | ''>('');
  readonly ratingTier = signal<AdminFarmerRatingTierCode | ''>('');

  private readonly filters = computed<DirectoryFilters>(() => ({
    search: this.search(),
    zoneId: this.zoneId(),
    status: this.status(),
    ratingTier: this.ratingTier(),
  }));
  readonly filtered = computed(() => hasActiveFilters(this.filters()));

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => this.fromDashboard.set(params.get('from') === 'dashboard'));

    if (!this.rbac.can('farmer.profile.view_all')) {
      this.state.set('denied');
      return;
    }

    this.searchInput
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.fetchFirst());

    this.reload();
  }

  onSearch(value: string): void {
    this.search.set(value);
    this.searchInput.next(value.trim());
  }

  setZone(value: string): void {
    this.zoneId.set(value);
    this.fetchFirst();
  }

  setStatus(value: AdminFarmerAccountStatus | ''): void {
    this.status.set(value);
    this.fetchFirst();
  }

  setRatingTier(value: AdminFarmerRatingTierCode | ''): void {
    this.ratingTier.set(value);
    this.fetchFirst();
  }

  clearFilters(): void {
    this.onSearch('');
    this.zoneId.set('');
    this.status.set('');
    this.ratingTier.set('');
    this.fetchFirst();
  }

  /** First load and Retry: the list, plus the summary when it is not there yet. */
  reload(): void {
    if (this.summary() === null) {
      this.service
        .summary()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (s) => this.summary.set(s), error: () => this.summary.set(null) });
    }
    this.fetchFirst();
  }

  loadMore(): void {
    const cursor = this.nextCursor();
    if (cursor === null || this.loadingMore()) return;
    this.loadingMore.set(true);
    this.moreError.set(false);
    this.fetch(cursor, () => {
      this.loadingMore.set(false);
      this.moreError.set(true);
    });
  }

  private fetchFirst(): void {
    this.state.set('loading');
    this.rows.set([]);
    this.nextCursor.set(null);
    this.loadingMore.set(false);
    this.moreError.set(false);
    this.fetch(undefined, (err) => this.state.set((err as { status?: number } | null)?.status === 403 ? 'denied' : 'error'));
  }

  private fetch(cursor: string | undefined, onError: (err: unknown) => void): void {
    this.request?.unsubscribe();
    this.request = this.service
      .list(directoryQuery(this.filters(), PAGE_SIZE, cursor))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.rows.update((rows) => [...rows, ...res.items.map(toRow)]);
          this.nextCursor.set(res.page.hasMore ? res.page.nextCursor : null);
          this.loadingMore.set(false);
          this.state.set('ready');
        },
        error: onError,
      });
  }
}
