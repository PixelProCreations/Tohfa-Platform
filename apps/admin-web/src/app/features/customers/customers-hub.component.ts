/**
 * Customers Management hub (view `dashboard`), aligned with the Super Admin mobile screen
 * (Dev: apps/mobile/src/roles/admin/screens/customers-management/CustomersManagementScreen.tsx),
 * which is the source of truth for this module.
 *
 *   GET /admin/customers/dashboard?period=…   customer.list.view   the six cards and the trend
 *   GET /admin/customers?q&limit=5&sort=-createdAt   customer.list.view   Recent customers + summary
 *
 * The six cards come from the dashboard for the chosen period (default This week; the "Filter
 * Customer Period" modal changes it and the dashboard is read again). Until it has loaded, or when
 * it failed, Total / Individual / Business fall back to the list summary (BR-91e, BR-91j) and the
 * period cards dash, as on mobile. The registrations trend is drawn as bars under
 * "New registrations this period · <period>". Recent customers are the newest registrations
 * (BR-115 `-createdAt`), the mobile masked as the server sends it (BR-92).
 *
 * Quick actions (mobile): Customer Directory, GST & Business, and Support Tickets (BR-328, drawn
 * only with customer.support_history.view).
 *
 * Access: `customer.list.view`, fail closed. Without it a not-available state draws and nothing is
 * fetched. The server still decides (root CLAUDE.md §2.1).
 *
 * Layout is web-specific (apps/admin-web/CLAUDE.md): a metric grid and a two-column body instead
 * of mobile's single scroll. Data, text and behaviour are unchanged from mobile.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, type OnInit, Output, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, Subject, catchError, debounceTime, distinctUntilChanged, map, of, switchMap } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import type { KpiTone } from '../../shared/tohfa-kpi-card.component';
import {
  CUSTOMER_CREATE_PERMISSION,
  CUSTOMER_LIST_PERMISSION,
  CUSTOMER_SUPPORT_PERMISSION,
  DEFAULT_PERIOD,
  METRIC_KEYS,
  PERIOD_KEYS,
  SEARCH_DEBOUNCE_MS,
  dashboardMetricValue,
  errorMessage,
  recentCustomersParams,
  registrationsHeading,
  searchParam,
  toRecentCustomerView,
  toRegistrationTrendBars,
  type AdminCustomerDashboardDto,
  type AdminCustomerListItemDto,
  type RegistrationTrendView,
  type CustomerListSummaryDto,
  type MetricKey,
  type PeriodKey,
  type RecentCustomerView,
} from './customers.logic';
import { CustomersService } from './customers.service';
import { ASYNC_STRINGS, DASH, HUB_STRINGS } from './customers.strings';

interface MetricSpec {
  key: MetricKey;
  icon: string;
  tone: KpiTone;
}

/** Card icons and tones; titles and order come from METRIC_KEYS / HUB_STRINGS (mobile's). */
const METRIC_SPECS: Readonly<Record<MetricKey, Omit<MetricSpec, 'key'>>> = {
  total: { icon: 'groups', tone: 'amber' },
  newRegistrations: { icon: 'person_add', tone: 'ok' },
  individual: { icon: 'person', tone: 'info' },
  business: { icon: 'storefront', tone: 'purple' },
  recentOrders: { icon: 'receipt_long', tone: 'amber' },
  detailsPending: { icon: 'warning', tone: 'warn' },
};

/** Where the hub's buttons lead (host views). */
export type HubNavigation = 'customer_list' | 'add_customer' | 'support_inbox' | 'gst_business';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; rows: { row: AdminCustomerListItemDto; view: RecentCustomerView }[]; summary: CustomerListSummaryDto };

type DashboardState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; dto: AdminCustomerDashboardDto; trend: RegistrationTrendView };

@Component({
  selector: 'tohfa-customers-hub',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  styles: [
    `
      .metrics-grid {
        display: grid;
        grid-template-columns: repeat(6, minmax(0, 1fr));
        gap: var(--space-12);
        margin-bottom: var(--space-16);
      }

      .kpi-tile {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        gap: var(--space-10);
        padding: 14px 16px;
        border-radius: var(--r-card);
        border: 1px solid transparent;
        min-height: 102px;
      }

      .kpi-tile-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-8);
      }

      .kpi-tile-label {
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
        line-height: 1.3;
      }

      .kpi-tile-chip {
        width: 32px;
        height: 32px;
        border-radius: 9px;
        background: rgba(255, 255, 255, 0.78);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .kpi-tile-chip .material-symbols-outlined {
        font-size: 18px;
      }

      .kpi-tile-val {
        font-size: 22px;
        font-weight: var(--fw-xbold);
        line-height: 1.15;
      }

      .kpi-tile.tone-amber {
        background: #fdf6e9;
        border-color: #f3dfb8;
      }
      .kpi-tile.tone-amber .kpi-tile-chip,
      .kpi-tile.tone-amber .kpi-tile-val {
        color: #c97420;
      }

      .kpi-tile.tone-ok {
        background: #e9f8ef;
        border-color: #c5ebd4;
      }
      .kpi-tile.tone-ok .kpi-tile-chip,
      .kpi-tile.tone-ok .kpi-tile-val {
        color: #167a4b;
      }

      .kpi-tile.tone-info {
        background: #eaf3fd;
        border-color: #c5defa;
      }
      .kpi-tile.tone-info .kpi-tile-chip,
      .kpi-tile.tone-info .kpi-tile-val {
        color: #1d5fb8;
      }

      .kpi-tile.tone-purple {
        background: #f4eefc;
        border-color: #dfd0f7;
      }
      .kpi-tile.tone-purple .kpi-tile-chip,
      .kpi-tile.tone-purple .kpi-tile-val {
        color: #6b3eb8;
      }

      .kpi-tile.tone-warn {
        background: #fef3e8;
        border-color: #f8d8b5;
      }
      .kpi-tile.tone-warn .kpi-tile-chip,
      .kpi-tile.tone-warn .kpi-tile-val {
        color: #b45309;
      }

      .period-btn {
        display: inline-flex;
        align-items: center;
        gap: var(--space-8);
        min-height: 40px;
        padding: 0 14px;
        border-radius: var(--tohfa-radius-button);
        border: var(--border-card);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-family: var(--font);
        font-size: var(--fs-cell);
        font-weight: var(--fw-semi);
        cursor: pointer;
        transition: border-color 0.15s ease, background-color 0.15s ease;
      }

      .period-btn:hover {
        background: var(--tohfa-page);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-brown);
      }

      .period-btn .material-symbols-outlined {
        font-size: 18px;
        color: var(--tohfa-amber);
      }

      .hub-body {
        display: grid;
        grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr);
        gap: var(--space-16);
        align-items: stretch;
        margin-bottom: var(--space-16);
      }

      .panel-card {
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        overflow: hidden;
        display: flex;
        flex-direction: column;
      }

      .panel-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: var(--space-10);
        padding: 14px 18px;
        border-bottom: var(--border-divider);
        background: #faf6ef;
      }

      .panel-title {
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-brown);
      }

      .panel-tools {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        flex: 1 1 280px;
        justify-content: flex-end;
      }

      .panel-tools .search-box {
        max-width: 320px;
      }

      .panel-tools .search-input {
        height: 36px;
        background: var(--tohfa-surface);
      }

      .view-all-btn {
        min-height: 36px;
        padding: 0 12px;
        border-radius: var(--r-tab);
        border: 1px solid var(--tohfa-amber);
        background: var(--tohfa-surface);
        color: var(--tohfa-brown);
        font-family: var(--font);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        cursor: pointer;
        white-space: nowrap;
      }

      .view-all-btn:hover {
        background: var(--tohfa-amber-tint);
      }

      .recent-list {
        display: flex;
        flex-direction: column;
      }

      .recent-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
        width: 100%;
        padding: 13px 18px;
        border: none;
        border-bottom: var(--border-divider);
        border-radius: 0;
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        text-align: left;
        cursor: pointer;
        transition: background-color 0.14s ease;
      }

      .recent-row:last-child {
        border-bottom: none;
      }

      .recent-row:hover {
        background: #fdfaf5;
      }

      .recent-left {
        display: flex;
        align-items: center;
        gap: var(--space-12);
        min-width: 0;
      }

      .recent-avatar {
        width: 38px;
        height: 38px;
        border-radius: 10px;
        background: var(--tohfa-amber-tint);
        border: 1px solid var(--tohfa-amber-border);
        color: var(--tohfa-amber-active);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .recent-avatar .material-symbols-outlined {
        font-size: 19px;
      }

      .recent-info {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }

      .recent-name {
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
      }

      .recent-meta {
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .recent-right {
        display: inline-flex;
        align-items: center;
        gap: var(--space-8);
        flex-shrink: 0;
      }

      .recent-chevron {
        font-size: 18px;
        color: var(--tohfa-muted);
      }

      .chart-body {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 18px;
        flex: 1 1 auto;
        justify-content: center;
      }

      .progress-row {
        display: flex;
        align-items: center;
        gap: var(--space-12);
        font-weight: var(--fw-semi);
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      .progress-track {
        flex: 1 1 auto;
        height: 10px;
        border-radius: var(--r-pill);
        background: var(--tohfa-page);
        border: 1px solid var(--tohfa-divider);
        overflow: hidden;
      }

      .progress-fill {
        display: block;
        height: 100%;
        border-radius: var(--r-pill);
        background: var(--tohfa-amber);
      }

      .progress-label {
        flex: 0 0 auto;
        width: 72px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .progress-value {
        flex: 0 0 auto;
        min-width: 24px;
        text-align: right;
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
      }

      .chart-retry {
        align-self: flex-start;
      }

      .qa-section {
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        padding: 16px 18px;
      }

      .qa-head-title {
        margin: 0 0 12px;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-ink);
      }

      .qa-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
        gap: var(--space-12);
      }

      .qa-card {
        display: flex;
        align-items: center;
        gap: var(--space-12);
        padding: 14px 16px;
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        font-family: var(--font);
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
        text-align: left;
        cursor: pointer;
        transition: border-color 0.15s ease, background-color 0.15s ease, transform 0.12s ease;
      }

      .qa-icon-box {
        width: 38px;
        height: 38px;
        border-radius: 10px;
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .qa-card .material-symbols-outlined {
        font-size: 20px;
      }

      .qa-card:hover {
        border-color: var(--tohfa-amber);
        background: #fdfaf5;
        transform: translateY(-1px);
      }

      @media (max-width: 1200px) {
        .metrics-grid {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
      }

      @media (max-width: 1050px) {
        .hub-body {
          grid-template-columns: 1fr;
        }
      }

      @media (max-width: 680px) {
        .metrics-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
    `,
  ],
  template: `
    <header class="page-header">
      <div class="page-title-wrap">
        <span class="page-title-chip" aria-hidden="true">
          <span class="material-symbols-outlined">groups</span>
        </span>
        <div>
          <h1 class="page-title">{{ s.TITLE }}</h1>
          <p class="page-subtitle">Manage customer accounts, registrations, GST details, and support tickets.</p>
        </div>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-outline" (click)="backToDashboard.emit()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          <span>{{ s.BACK_TO_DASHBOARD }}</span>
        </button>
        <button
          type="button"
          class="period-btn"
          [attr.aria-label]="s.FILTER_A11Y"
          [title]="s.FILTER_A11Y"
          (click)="openPeriodModal()"
        >
          <span class="material-symbols-outlined" aria-hidden="true">calendar_today</span>
          <span>{{ s.PERIOD[selectedPeriod()] }}</span>
          <span class="material-symbols-outlined" style="color: var(--tohfa-slate); font-size: 18px;" aria-hidden="true">expand_more</span>
        </button>
        <button *ngIf="canCreate" type="button" class="btn btn-primary" (click)="navigate.emit('add_customer')">
          <span class="material-symbols-outlined" aria-hidden="true">add</span>
          <span>{{ s.ADD_CUSTOMER }}</span>
        </button>
      </div>
    </header>

    <div *ngIf="!canView" class="state" role="status">
      <span class="material-symbols-outlined state-icon" aria-hidden="true">lock</span>
      <p class="state-title">{{ s.NOT_AVAILABLE_TITLE }}</p>
      <p class="state-subtitle">{{ s.NOT_AVAILABLE_SUBTITLE }}</p>
    </div>

    <ng-container *ngIf="canView">
      <div class="metrics-grid">
        <div *ngFor="let m of metrics" class="kpi-tile" [ngClass]="'tone-' + m.tone">
          <div class="kpi-tile-top">
            <span class="kpi-tile-label">{{ s.METRIC[m.key] }}</span>
            <span class="kpi-tile-chip" aria-hidden="true">
              <span class="material-symbols-outlined">{{ m.icon }}</span>
            </span>
          </div>
          <span class="kpi-tile-val">{{ metric(m.key) }}</span>
        </div>
      </div>

      <div class="hub-body">
        <section class="panel-card" aria-labelledby="recent-heading">
          <div class="panel-head">
            <h2 id="recent-heading" class="panel-title">{{ s.SECTION_RECENT }}</h2>
            <div class="panel-tools">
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
              <button type="button" class="view-all-btn" (click)="navigate.emit('customer_list')">View All</button>
            </div>
          </div>

          <ng-container [ngSwitch]="state().kind">
            <div *ngSwitchCase="'loading'" class="state" style="border: none;" role="status" aria-live="polite">
              <span class="material-symbols-outlined state-icon" aria-hidden="true">hourglass_empty</span>
              <p class="state-subtitle">{{ a.LOADING }}</p>
            </div>
            <div *ngSwitchCase="'error'" class="state error" style="border: none;" role="alert">
              <span class="material-symbols-outlined state-icon" aria-hidden="true">error</span>
              <p class="state-title">{{ a.ERROR_TITLE }}</p>
              <p class="state-subtitle">{{ errorText() }}</p>
              <button type="button" class="btn btn-primary" (click)="retry()">{{ a.RETRY }}</button>
            </div>
            <ng-container *ngSwitchCase="'ready'">
              <div *ngIf="readyRows().length === 0" class="state" style="border: none;" role="status">
                <span class="material-symbols-outlined state-icon" aria-hidden="true">person_search</span>
                <p class="state-title">{{ s.EMPTY_TITLE }}</p>
                <p class="state-subtitle">{{ s.EMPTY_SUBTITLE }}</p>
              </div>
              <div *ngIf="readyRows().length > 0" class="recent-list">
                <button
                  *ngFor="let r of readyRows(); trackBy: trackById"
                  type="button"
                  class="recent-row"
                  [attr.aria-label]="r.view.a11yLabel"
                  (click)="selectCustomer.emit(r.row)"
                >
                  <div class="recent-left">
                    <span class="recent-avatar" aria-hidden="true">
                      <span class="material-symbols-outlined">{{ r.view.subtext.startsWith('Business') ? 'storefront' : 'person' }}</span>
                    </span>
                    <div class="recent-info">
                      <span class="recent-name">{{ r.view.title }}</span>
                      <span class="recent-meta">{{ r.view.subtext }}</span>
                    </div>
                  </div>
                  <div class="recent-right">
                    <span class="badge" [ngClass]="'tone-' + r.view.badgeTone">{{ r.view.badgeLabel }}</span>
                    <span class="material-symbols-outlined recent-chevron" aria-hidden="true">chevron_right</span>
                  </div>
                </button>
              </div>
            </ng-container>
          </ng-container>
        </section>

        <section class="panel-card" aria-labelledby="reg-heading">
          <div class="panel-head">
            <h2 id="reg-heading" class="panel-title">{{ chartHeading() }}</h2>
          </div>
          <div class="chart-body" [ngSwitch]="dashboard().kind">
            <p *ngSwitchCase="'loading'" class="helper-note" role="status" aria-live="polite">{{ a.LOADING }}</p>
            <ng-container *ngSwitchCase="'error'">
              <p class="state-title" role="alert">{{ a.ERROR_TITLE }}</p>
              <p class="state-subtitle">{{ dashboardError() }}</p>
              <button type="button" class="btn btn-primary chart-retry" (click)="retryDashboard()">{{ a.RETRY }}</button>
            </ng-container>
            <ng-container *ngSwitchCase="'ready'">
              <ng-container *ngIf="trend() as t">
                <ng-container *ngIf="t.hasRegistrations; else noRegistrations">
                  <div *ngFor="let bar of t.rows; trackBy: trackBar" class="progress-row">
                    <span class="progress-label" [title]="bar.label">{{ bar.label }}</span>
                    <span
                      class="progress-track"
                      role="img"
                      [attr.aria-label]="bar.label + ': ' + bar.count"
                    ><span class="progress-fill" [style.width.%]="bar.widthPercent"></span></span>
                    <span class="progress-value">{{ bar.count }}</span>
                  </div>
                </ng-container>
                <ng-template #noRegistrations>
                  <div class="progress-row">
                    <span class="progress-label">{{ dash }}</span>
                    <span class="progress-track" aria-hidden="true"></span>
                    <span class="progress-value">{{ dash }}</span>
                  </div>
                  <p class="helper-note">{{ s.CHART_NO_REGISTRATIONS }}</p>
                </ng-template>
              </ng-container>
            </ng-container>
          </div>
        </section>
      </div>

      <section class="qa-section" aria-labelledby="qa-heading">
        <h2 id="qa-heading" class="qa-head-title">{{ s.SECTION_QUICK_ACTIONS }}</h2>
        <div class="qa-grid">
          <button type="button" class="qa-card" (click)="navigate.emit('customer_list')">
            <span class="qa-icon-box" aria-hidden="true"><span class="material-symbols-outlined">contacts</span></span>
            <span>{{ s.QUICK_DIRECTORY }}</span>
          </button>
          <button type="button" class="qa-card" (click)="navigate.emit('gst_business')">
            <span class="qa-icon-box" aria-hidden="true"><span class="material-symbols-outlined">apartment</span></span>
            <span>{{ s.QUICK_GST }}</span>
          </button>
          <button
            *ngIf="canSupport"
            type="button"
            class="qa-card"
            [attr.aria-label]="s.QUICK_SUPPORT_A11Y"
            (click)="navigate.emit('support_inbox')"
          >
            <span class="qa-icon-box" aria-hidden="true"><span class="material-symbols-outlined">support_agent</span></span>
            <span>{{ s.QUICK_SUPPORT }}</span>
          </button>
          <button *ngIf="canCreate" type="button" class="qa-card" (click)="navigate.emit('add_customer')">
            <span class="qa-icon-box" aria-hidden="true"><span class="material-symbols-outlined">person_add</span></span>
            <span>{{ s.ADD_CUSTOMER }}</span>
          </button>
        </div>
      </section>
    </ng-container>

    <div *ngIf="periodModalOpen()" class="modal-overlay" (click)="closePeriodModal()">
      <div
        class="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="period-modal-title"
        (click)="$event.stopPropagation()"
        (keydown.escape)="closePeriodModal()"
      >
        <h2 id="period-modal-title" class="modal-title">{{ s.MODAL_TITLE }}</h2>
        <p class="filter-section-title">{{ s.MODAL_SELECT_PERIOD }}</p>
        <div class="chip-row" role="group" [attr.aria-label]="s.MODAL_SELECT_PERIOD">
          <button
            *ngFor="let p of periods"
            type="button"
            class="chip"
            [class.selected]="selectedPeriod() === p"
            [attr.aria-pressed]="selectedPeriod() === p"
            (click)="choosePeriod(p)"
          >
            {{ s.PERIOD[p] }}
          </button>
        </div>
        <div class="modal-buttons">
          <button type="button" class="btn btn-outline" (click)="resetPeriod()">{{ s.MODAL_RESET }}</button>
          <button type="button" class="btn btn-primary" (click)="closePeriodModal()">{{ s.MODAL_APPLY }}</button>
        </div>
      </div>
    </div>
  `,
})
export class CustomersHubComponent implements OnInit {
  private readonly rbac = inject(RbacService);
  private readonly customers = inject(CustomersService);
  private readonly destroyRef = inject(DestroyRef);

  @Input() fromDashboard = false;
  @Output() readonly navigate = new EventEmitter<HubNavigation>();
  @Output() readonly backToDashboard = new EventEmitter<void>();
  @Output() readonly selectCustomer = new EventEmitter<AdminCustomerListItemDto>();

  readonly s = HUB_STRINGS;
  readonly a = ASYNC_STRINGS;
  readonly dash = DASH;
  readonly metrics: MetricSpec[] = METRIC_KEYS.map((key) => ({ key, ...METRIC_SPECS[key] }));
  readonly periods = PERIOD_KEYS;

  readonly canView = this.rbac.can(CUSTOMER_LIST_PERMISSION);
  readonly canCreate = this.rbac.can(CUSTOMER_CREATE_PERMISSION);
  readonly canSupport = this.rbac.can(CUSTOMER_SUPPORT_PERMISSION);

  readonly search = signal('');
  readonly state = signal<LoadState>({ kind: 'loading' });
  readonly periodModalOpen = signal(false);
  readonly selectedPeriod = signal<PeriodKey>(DEFAULT_PERIOD);
  readonly dashboard = signal<DashboardState>({ kind: 'loading' });

  private readonly typing$ = new Subject<string>();
  private readonly query$ = new BehaviorSubject<string | undefined>(undefined);
  private readonly period$ = new BehaviorSubject<PeriodKey>(DEFAULT_PERIOD);

  ngOnInit(): void {
    if (!this.canView) return;

    this.period$
      .pipe(
        switchMap((period) => {
          this.dashboard.set({ kind: 'loading' });
          return this.customers.dashboard(period).pipe(
            map((dto): DashboardState => ({ kind: 'ready', dto, trend: toRegistrationTrendBars(dto.registrationsTrend) })),
            catchError((err: unknown) => of<DashboardState>({ kind: 'error', message: errorMessage(err) })),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((next) => this.dashboard.set(next));

    this.typing$
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), map(searchParam), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((q) => this.query$.next(q));

    this.query$
      .pipe(
        switchMap((q) => {
          this.state.set({ kind: 'loading' });
          return this.customers.list(recentCustomersParams(q)).pipe(
            map(
              (page): LoadState => ({
                kind: 'ready',
                rows: page.items.map((row) => ({ row, view: toRecentCustomerView(row) })),
                summary: page.summary,
              }),
            ),
            catchError((err: unknown) => of<LoadState>({ kind: 'error', message: errorMessage(err) })),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((next) => this.state.set(next));
  }

  onSearch(value: string): void {
    this.search.set(value);
    this.typing$.next(value);
  }

  retry(): void {
    this.query$.next(this.query$.value);
  }

  /** Mobile dashboardMetricValue: the dashboard, else the list summary for the non-period cards. */
  metric(key: MetricKey): string {
    const st = this.state();
    const db = this.dashboard();
    return dashboardMetricValue(key, db.kind === 'ready' ? db.dto : undefined, st.kind === 'ready' ? st.summary : undefined);
  }

  chartHeading(): string {
    return registrationsHeading(this.selectedPeriod());
  }

  trend(): RegistrationTrendView | null {
    const db = this.dashboard();
    return db.kind === 'ready' ? db.trend : null;
  }

  dashboardError(): string {
    const db = this.dashboard();
    return db.kind === 'error' ? db.message : '';
  }

  retryDashboard(): void {
    this.period$.next(this.period$.value);
  }

  trackBar(_: number, bar: { key: string }): string {
    return bar.key;
  }

  /** Mobile: tapping a period chip changes the period at once (the dashboard is read again). */
  choosePeriod(period: PeriodKey): void {
    this.selectedPeriod.set(period);
    if (period !== this.period$.value) this.period$.next(period);
  }

  readyRows(): { row: AdminCustomerListItemDto; view: RecentCustomerView }[] {
    const st = this.state();
    return st.kind === 'ready' ? st.rows : [];
  }

  errorText(): string {
    const st = this.state();
    return st.kind === 'error' ? st.message : '';
  }

  trackById(_: number, r: { row: AdminCustomerListItemDto }): string {
    return r.row.id;
  }

  openPeriodModal(): void {
    this.periodModalOpen.set(true);
  }

  closePeriodModal(): void {
    this.periodModalOpen.set(false);
  }

  /** Mobile's Reset puts the default back and closes the modal. */
  resetPeriod(): void {
    this.choosePeriod(DEFAULT_PERIOD);
    this.closePeriodModal();
  }
}
