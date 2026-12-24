/**
 * Assigned Tasks list (mobile TaskActionCenterScreen, "Task / Action Center"), opened from the
 * Notifications "Assigned Tasks" row. GET /admin/tasks?state=open|done (cursor paged) and
 * GET /admin/tasks/summary for the KPI tiles, both for the caller's whole scope (no warehouseId:
 * Super Admin is all-warehouse, so each card names its warehouse as on mobile).
 *
 * - Open / Done chips map 1:1 to `state`; the search narrows the rows already loaded (mobile
 *   filterTaskRows). "Load more" stands in for mobile's Load more button.
 * - No priority, assignee or "in progress": the server has none. Tapping a task opens its detail.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import type { WarehouseDto } from '../approvals/approvals.logic';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { NotificationsService } from './notifications.service';
import { NotificationsStore } from './notifications.store';
import { NOTIFICATIONS_STRINGS } from './notifications.strings';
import {
  TASK_FILTER_LABEL_KEY,
  TASK_STATE_FILTERS,
  TASK_VIEW_PERMISSION,
  filterTaskRows,
  mergeTaskPage,
  taskKpis,
  taskStateParam,
  toTaskRow,
  warehouseNameOf,
  type TaskRow,
  type TaskStateFilter,
  type TaskSummaryDto,
} from './tasks.logic';

@Component({
  selector: 'tohfa-tasks-list',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './notifications-shared.css'],
  template: `
    <header class="nt-page-header">
      <div class="nt-title-wrap">
        <span class="nt-title-chip" aria-hidden="true">
          <span class="material-symbols-outlined">assignment</span>
        </span>
        <div>
          <h1>{{ s['dashboardHome.task.title'] }}</h1>
          <p class="nt-title-sub">{{ s['tasks.entry.title'] }}</p>
        </div>
      </div>
      <div class="nt-actions">
        <button type="button" class="btn btn-outline" [disabled]="loading()" (click)="refresh()">
          <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
          {{ s['notifications.refresh'] }}
        </button>
        <button type="button" class="btn btn-outline" [attr.aria-label]="s['notifications.a11y.back']" (click)="back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          {{ s['notifications.a11y.back'] }}
        </button>
      </div>
    </header>

    <div class="st-kpi-grid">
      <div *ngFor="let k of kpis(); let i = index" class="st-kpi" [ngClass]="'kpi-tone-' + i">
        <span class="st-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">{{ kpiIcons[i] }}</span></span>
        <span>
          <p class="st-kpi-val">{{ k.value }}</p>
          <p class="st-kpi-lbl">{{ k.label }}</p>
        </span>
      </div>
    </div>

    <div class="nt-toolbar">
      <div class="nt-pill-group" role="tablist">
        <button
          *ngFor="let f of filters"
          type="button"
          role="tab"
          class="nt-pill"
          [class.active]="filter() === f"
          [attr.aria-selected]="filter() === f"
          (click)="selectFilter(f)"
        >
          {{ s[filterLabel[f]] }}
        </button>
      </div>
      <label class="nt-search">
        <span class="material-symbols-outlined" aria-hidden="true">search</span>
        <input
          type="search"
          [attr.aria-label]="s['dashboardHome.task.searchPlaceholder']"
          [placeholder]="s['dashboardHome.task.searchPlaceholder']"
          [value]="query()"
          (input)="query.set($any($event.target).value)"
          autocomplete="off"
        />
      </label>
    </div>

    <section class="st-panel">
      <div class="st-panel-head">
        <h2>
          <span class="material-symbols-outlined" aria-hidden="true">task_alt</span>
          {{ s[filterLabel[filter()]] }}
        </h2>
        <span *ngIf="view() === 'ready'" class="badge badge-muted">{{ shown().length }}</span>
      </div>
      <div *ngIf="view() !== 'ready' || shown().length === 0" class="st-panel-body">
        <tohfa-customer-state *ngIf="view() === 'loading'" kind="loading"></tohfa-customer-state>
        <tohfa-customer-state *ngIf="view() === 'error'" kind="error" [message]="loadError()" (retry)="refresh()"></tohfa-customer-state>
        <tohfa-customer-state
          *ngIf="view() === 'ready' && shown().length === 0"
          kind="empty"
          icon="task_alt"
          [title]="s['dashboardHome.task.empty.title']"
          [subtitle]="s['dashboardHome.task.empty.subtitle']"
        ></tohfa-customer-state>
      </div>
      <ng-container *ngIf="view() === 'ready' && shown().length > 0">
        <button *ngFor="let t of shown(); trackBy: trackKey" type="button" class="nt-row" [attr.aria-label]="t.title" (click)="open(t)">
          <span class="nt-icon" [ngClass]="t.done ? 'tone-ok' : 'tone-brand'" aria-hidden="true">
            <span class="material-symbols-outlined">{{ t.done ? 'task_alt' : 'pending_actions' }}</span>
          </span>
          <span class="nt-text nt-task">
            <span class="nt-task-head">
              <p class="nt-task-title">{{ t.title }}</p>
              <span class="nt-row-badges">
                <span *ngIf="t.dueToday && !t.done" class="badge badge-warn">{{ s['dashboardHome.task.dueToday'] }}</span>
                <span class="badge" [ngClass]="t.done ? 'badge-ok' : 'badge-brand'">
                  {{ t.done ? s['dashboardHome.task.state.done'] : s['dashboardHome.task.state.open'] }}
                </span>
              </span>
            </span>
            <span class="nt-row-top">
              <p *ngIf="allWarehouses()" class="nt-task-wh">{{ warehouseName(t.warehouseId) }}</p>
              <p class="nt-time">{{ t.dueLabel ?? t.createdLabel }}</p>
            </span>
            <p *ngIf="t.details !== null" class="nt-message">{{ t.details }}</p>
          </span>
          <span class="material-symbols-outlined nt-row-chevron" aria-hidden="true">chevron_right</span>
        </button>
        <div *ngIf="hasMore()" class="nt-more">
          <button type="button" class="btn btn-outline btn-sm" [disabled]="loadingMore()" (click)="loadMore()">
            {{ loadingMore() ? s['notifications.loadingMore'] : s['dashboardHome.loadMore'] }}
          </button>
        </div>
      </ng-container>
    </section>
  `,
})
export class TasksListComponent implements OnInit {
  private readonly api = inject(NotificationsService);
  private readonly store = inject(NotificationsStore);
  private readonly rbac = inject(RbacService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly s = NOTIFICATIONS_STRINGS;
  readonly filters = TASK_STATE_FILTERS;
  readonly filterLabel = TASK_FILTER_LABEL_KEY;
  readonly kpiIcons = ['assignment', 'fact_check', 'shopping_bag', 'assignment_return'] as const;

  readonly filter = signal<TaskStateFilter>('open');
  readonly query = signal('');
  readonly items = signal<TaskRow[]>([]);
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  private readonly loadErr = signal<unknown>(null);
  readonly loadError = computed(() => errorMessage(this.loadErr()));
  private readonly nextCursor = signal<string | null>(null);
  readonly hasMore = computed(() => this.nextCursor() !== null);
  private readonly summary = signal<TaskSummaryDto | null>(null);
  readonly kpis = computed(() => taskKpis(this.summary()));
  private readonly warehouses = signal<WarehouseDto[]>([]);
  private request?: Subscription | undefined;

  /** Mobile isAllWarehouses(scope): the task scope is every warehouse (Super Admin), not one. */
  readonly allWarehouses = computed(() => {
    this.rbac.activeRoles();
    return this.rbac.scopeFor(TASK_VIEW_PERMISSION) === 'all';
  });
  readonly shown = computed(() => filterTaskRows(this.items(), this.query()));
  readonly view = computed<'loading' | 'error' | 'ready'>(() => {
    if (this.items().length > 0) return 'ready';
    if (this.loading()) return 'loading';
    return this.loadErr() !== null ? 'error' : 'ready';
  });

  ngOnInit(): void {
    this.refresh();
    // Names only: mobile reads the warehouse list on warehouse.all.view, else "Warehouse".
    if (this.allWarehouses() && this.rbac.can('warehouse.all.view')) {
      this.api
        .warehouses()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (list) => this.warehouses.set(list), error: () => undefined });
    }
  }

  trackKey(_: number, t: TaskRow): string {
    return t.itemKey;
  }

  warehouseName(id: string): string {
    return warehouseNameOf(this.warehouses(), id);
  }

  selectFilter(next: TaskStateFilter): void {
    if (next === this.filter()) return;
    this.filter.set(next);
    this.items.set([]);
    this.fetch(undefined);
  }

  refresh(): void {
    this.fetch(undefined);
    this.api
      .taskSummary()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          this.summary.set(dto);
          this.store.openTasks.set(dto.open);
        },
        error: () => this.summary.set(null),
      });
  }

  loadMore(): void {
    const cursor = this.nextCursor();
    if (cursor === null || this.loadingMore()) return;
    this.fetch(cursor);
  }

  private fetch(cursor: string | undefined): void {
    const reset = cursor === undefined;
    this.request?.unsubscribe();
    if (reset) {
      this.loading.set(true);
      this.loadErr.set(null);
    } else {
      this.loadingMore.set(true);
    }
    this.request = this.api
      .tasks({ state: taskStateParam(this.filter()), cursor })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          const now = new Date();
          this.items.set(mergeTaskPage(this.items(), dto.items.map((d) => toTaskRow(d, now)), reset));
          this.nextCursor.set(dto.page.hasMore ? dto.page.nextCursor : null);
          this.loading.set(false);
          this.loadingMore.set(false);
        },
        error: (err: unknown) => {
          this.loadErr.set(err);
          this.loading.set(false);
          this.loadingMore.set(false);
        },
      });
  }

  open(task: TaskRow): void {
    this.store.setOpenedTask(task);
    void this.router.navigate(['/notifications/tasks', task.itemKey]);
  }

  back(): void {
    void this.router.navigate(['/notifications']);
  }
}
