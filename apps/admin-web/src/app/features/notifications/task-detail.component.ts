/**
 * Task Details (mobile TaskDetailScreen): one live task (BR-77) with "Mark as done" (BR-78).
 *
 * There is no GET for a single task: the detail shows the row the list loaded
 * (NotificationsStore.openedTaskFor, as mobile HomeFlow passes `openedTask`), or, opened from a
 * reloaded URL, finds the itemKey in the open list and then the done list of the caller's scope.
 * A task outside the scope is in neither, so it reads "Task not found" (no 403 leak).
 *
 * - Card 1: "{type} · {ref}" with an Open / Done chip, then the params details line when any.
 * - Card 2 "Task Information": Type, Reference, Due Date ("—" when none), Warehouse (only in the
 *   all-warehouse scope, as mobile), Created On.
 * - Footer: "Mark as done" while the task is open. "Open record" is not drawn: mobile shows it only
 *   when the host passes onOpenTarget, and the Super Admin host passes none (the phone shows only
 *   Mark as done).
 * - Mark as done: POST /admin/tasks/{itemKey}/done with one Idempotency-Key reused across retries;
 *   on success the key is reset, the open count refreshed and the list reopened (mobile onBack +
 *   query invalidation); on failure "The task could not be updated" with the reason.
 * - No OTP value is ever shown or fetched: the task payload carries none.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import type { WarehouseDto } from '../approvals/approvals.logic';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { NotificationsService } from './notifications.service';
import { NotificationsStore } from './notifications.store';
import { NOTIFICATIONS_STRINGS } from './notifications.strings';
import {
  TASK_VIEW_PERMISSION,
  createTaskIdempotencyKeys,
  toTaskRow,
  warehouseNameOf,
  type TaskRow,
  type TaskStateFilter,
} from './tasks.logic';

/** The detail's lookup reads one full page per state (LimitParam maximum). */
const LOOKUP_LIMIT = 100;

@Component({
  selector: 'tohfa-task-detail',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './notifications-shared.css'],
  template: `
    <header class="nt-page-header">
      <div class="nt-title-wrap">
        <span class="nt-title-chip" aria-hidden="true">
          <span class="material-symbols-outlined">task_alt</span>
        </span>
        <div>
          <h1>{{ s['dashboardHome.task.detail.title'] }}</h1>
          <p class="nt-title-sub" *ngIf="task() as t">{{ t.typeLabel }}</p>
        </div>
      </div>
      <div class="nt-actions">
        <button type="button" class="btn btn-outline" [attr.aria-label]="s['notifications.a11y.back']" (click)="back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          {{ s['notifications.a11y.back'] }}
        </button>
      </div>
    </header>

    <section *ngIf="!task()" class="st-panel">
      <div class="st-panel-body">
        <tohfa-customer-state *ngIf="state() === 'loading'" kind="loading"></tohfa-customer-state>
        <tohfa-customer-state *ngIf="state() === 'error'" kind="error" [message]="loadError()" (retry)="lookup()"></tohfa-customer-state>
        <tohfa-customer-state
          *ngIf="state() === 'notFound'"
          kind="empty"
          icon="task_alt"
          [title]="s['dashboardHome.task.detail.notFound']"
          [subtitle]="s['dashboardHome.task.detail.notFoundSubtitle']"
        ></tohfa-customer-state>
      </div>
    </section>

    <ng-container *ngIf="task() as t">
      <div class="grid-2">
        <section class="st-panel" style="align-self: start;" role="group" [attr.aria-label]="t.title">
          <div class="st-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">assignment</span>{{ t.title }}</h2>
            <span class="badge" [ngClass]="t.done ? 'badge-ok' : 'badge-brand'">
              {{ t.done ? s['dashboardHome.task.state.done'] : s['dashboardHome.task.state.open'] }}
            </span>
          </div>
          <div class="st-panel-body nt-detail-body">
            <p *ngIf="t.details !== null" class="nt-detail-message">{{ t.details }}</p>
            <p *ngIf="t.details === null" class="nt-meta" style="margin-top: 0;">{{ t.createdLabel }}</p>
          </div>
        </section>

        <section class="st-panel">
          <div class="st-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">info</span>{{ s['dashboardHome.task.detail.info'] }}</h2>
          </div>
          <div class="st-panel-body">
            <div class="kv">
              <span class="kv-label">{{ s['dashboardHome.task.detail.type'] }}</span>
              <span class="kv-value">{{ t.typeLabel }}</span>
            </div>
            <div class="kv">
              <span class="kv-label">{{ s['dashboardHome.task.detail.reference'] }}</span>
              <span class="kv-value">{{ t.refCode === '' ? s['dashboardHome.noValue'] : t.refCode }}</span>
            </div>
            <div class="kv">
              <span class="kv-label">{{ s['dashboardHome.task.detail.due'] }}</span>
              <span class="kv-value">{{ t.dueLabel ?? s['dashboardHome.noValue'] }}</span>
            </div>
            <div *ngIf="allWarehouses()" class="kv">
              <span class="kv-label">{{ s['dashboardHome.task.detail.warehouse'] }}</span>
              <span class="kv-value">{{ warehouseName(t.warehouseId) }}</span>
            </div>
            <div class="kv">
              <span class="kv-label">{{ s['dashboardHome.task.detail.created'] }}</span>
              <span class="kv-value">{{ t.createdLabel }}</span>
            </div>
          </div>
        </section>
      </div>

      <p *ngIf="doneError()" class="note danger" role="alert">
        <strong>{{ s['dashboardHome.task.detail.doneFailed'] }}</strong> {{ doneError() }}
      </p>

      <div *ngIf="!t.done" class="st-footer-bar end nt-sticky-footer">
        <button type="button" class="btn btn-primary" [disabled]="pending()" (click)="markDone(t)">
          <span class="material-symbols-outlined" aria-hidden="true">task_alt</span>
          {{ s['dashboardHome.task.detail.markDone'] }}
        </button>
      </div>
    </ng-container>
  `,
})
export class TaskDetailComponent implements OnInit {
  private readonly api = inject(NotificationsService);
  private readonly store = inject(NotificationsStore);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly keys = createTaskIdempotencyKeys(() => crypto.randomUUID());

  readonly s = NOTIFICATIONS_STRINGS;
  readonly task = signal<TaskRow | undefined>(undefined);
  readonly state = signal<'loading' | 'error' | 'notFound' | 'ready'>('loading');
  private readonly loadErr = signal<unknown>(null);
  readonly loadError = computed(() => errorMessage(this.loadErr()));
  readonly pending = signal(false);
  readonly doneError = signal<string | null>(null);
  private readonly warehouses = signal<WarehouseDto[]>([]);
  private itemKey = '';

  /** Mobile isAllWarehouses(scope): the Super Admin's task scope is every warehouse. */
  readonly allWarehouses = computed(() => {
    this.rbac.activeRoles();
    return this.rbac.scopeFor(TASK_VIEW_PERMISSION) === 'all';
  });

  ngOnInit(): void {
    if (this.allWarehouses() && this.rbac.can('warehouse.all.view')) {
      this.api
        .warehouses()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (list) => this.warehouses.set(list), error: () => undefined });
    }
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.itemKey = params.get('itemKey') ?? '';
      const cached = this.store.openedTaskFor(this.itemKey);
      if (cached !== undefined) {
        this.task.set(cached);
        this.state.set('ready');
      } else {
        this.lookup();
      }
    });
  }

  warehouseName(id: string): string {
    return warehouseNameOf(this.warehouses(), id);
  }

  /** Reloaded URL: the open list first (mobile), then the done list. */
  lookup(): void {
    this.task.set(undefined);
    this.state.set('loading');
    this.findIn('open', () => this.findIn('done', () => this.state.set('notFound')));
  }

  private findIn(state: TaskStateFilter, notFound: () => void): void {
    this.api
      .tasks({ state, limit: LOOKUP_LIMIT })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          const hit = dto.items.find((d) => d.itemKey === this.itemKey);
          if (hit === undefined) {
            notFound();
            return;
          }
          this.task.set(toTaskRow(hit, new Date()));
          this.state.set('ready');
        },
        error: (err: unknown) => {
          this.loadErr.set(err);
          this.state.set('error');
        },
      });
  }

  markDone(task: TaskRow): void {
    if (this.pending()) return;
    this.pending.set(true);
    this.doneError.set(null);
    this.api
      .markTaskDone(task.itemKey, this.keys.keyFor(task.itemKey))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.keys.reset();
          this.pending.set(false);
          this.task.set({ ...task, done: true });
          this.store.setOpenedTask(undefined);
          this.store.refreshOpenTasks();
          void this.router.navigate(['/notifications/tasks']);
        },
        error: (err: unknown) => {
          this.pending.set(false);
          this.doneError.set(errorMessage(err));
        },
      });
  }

  back(): void {
    void this.router.navigate(['/notifications/tasks']);
  }
}
