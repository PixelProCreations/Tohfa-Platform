/**
 * Notifications list (mobile NotificationsScreen + LiveNotificationsRoute): the signed-in admin's
 * own notifications, GET /notifications.
 *
 * - All / Unread are server tabs (`unreadOnly`); the category tabs after them narrow the rows
 *   already loaded, as on mobile (the API has no category).
 * - Cursor paging: "Load more" stands in for mobile's onEndReached, "Refresh" for pull-to-refresh.
 * - Opening an unread row POSTs /notifications/{id}/read, then opens the detail. A failed single
 *   read is not shown (mobile: the row stays unread, the next refresh shows the server state).
 * - "Mark all read" POSTs /notifications/read-all, then reloads the list and the bell count.
 * - The System Messages row on top is drawn on notification.own.view (mobile systemMessageAccess).
 * - Below it, the phone's "Assigned Tasks" row ("{n} open tasks" from GET /admin/tasks/summary),
 *   drawn on task.own.view; it opens the task list (tasks-list.component.ts).
 * - Super Admin gets no action links: its mobile host passes no onOpenTarget. No delete, clear or
 *   snooze: there is no endpoint for them.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import {
  CATEGORY_FILTERS,
  CATEGORY_FILTER_LABEL_KEY,
  CATEGORY_LOOK,
  FILTER_LABEL_KEY,
  NOTIFICATION_FILTERS,
  NOTIFICATION_MARK_READ_PERMISSION,
  applyReadLocally,
  filterByCategory,
  mergePage,
  systemMessageAccess,
  toNotificationItem,
  unreadOnlyOf,
  type CategoryFilter,
  type LiveNotificationFilter,
  type NotificationItem,
} from './notifications.logic';
import { NotificationsService } from './notifications.service';
import { NotificationsStore } from './notifications.store';
import { NOTIFICATIONS_STRINGS } from './notifications.strings';
import { TASK_VIEW_PERMISSION, openTasksText } from './tasks.logic';

@Component({
  selector: 'tohfa-notifications',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './notifications-shared.css'],
  template: `
    <header class="nt-page-header">
      <div class="nt-title-wrap">
        <span class="nt-title-chip" aria-hidden="true">
          <span class="material-symbols-outlined">notifications</span>
        </span>
        <div>
          <h1>{{ s['notifications.title'] }}</h1>
          <p class="nt-title-sub" *ngIf="unreadCount() !== null">
            {{ unreadCount() === 0 ? s['notifications.empty.unread'] : unreadCount() + ' ' + s['notifications.filter.unread'].toLowerCase() }}
          </p>
        </div>
      </div>
      <div class="nt-actions">
        <button type="button" class="btn btn-outline" [disabled]="loading()" (click)="refresh()">
          <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
          {{ s['notifications.refresh'] }}
        </button>
        <button *ngIf="canMarkRead()" type="button" class="btn btn-primary" [disabled]="markAllPending()" (click)="markAllRead()">
          <span class="material-symbols-outlined" aria-hidden="true">done_all</span>
          {{ s['notifications.markAllRead'] }}
        </button>
      </div>
    </header>

    <p *ngIf="markAllError()" class="note danger" role="alert" style="margin-bottom: var(--space-14); margin-top: 0;">
      <strong>{{ s['notifications.actionFailed.title'] }}</strong> {{ markAllError() }}
    </p>

    <div *ngIf="systemMessages().view || canViewTasks()" class="nt-quick-grid">
      <button *ngIf="systemMessages().view" type="button" class="nt-quick-card" [attr.aria-label]="s['systemMessages.entry.title']" (click)="openSystemMessages()">
        <span class="nt-icon tone-info" aria-hidden="true"><span class="material-symbols-outlined">build</span></span>
        <span class="menu-row-text">
          <p class="menu-row-title">{{ s['systemMessages.entry.title'] }}</p>
          <p class="menu-row-sub">{{ s['systemMessages.entry.subtitle'] }}</p>
        </span>
        <span class="material-symbols-outlined menu-row-chevron" aria-hidden="true">chevron_right</span>
      </button>

      <button *ngIf="canViewTasks()" type="button" class="nt-quick-card" [attr.aria-label]="s['tasks.entry.title']" (click)="openTasks()">
        <span class="nt-icon nt-icon-round tone-brand" aria-hidden="true"><span class="material-symbols-outlined">work</span></span>
        <span class="menu-row-text">
          <p class="menu-row-title">{{ s['tasks.entry.title'] }}</p>
          <p *ngIf="openTasksText() as sub" class="menu-row-sub">{{ sub }}</p>
        </span>
        <span class="material-symbols-outlined menu-row-chevron" aria-hidden="true">chevron_right</span>
      </button>
    </div>

    <div class="nt-filter-bar" role="tablist" [attr.aria-label]="s['notifications.title']">
      <div class="nt-filter-row">
        <div class="nt-pill-group">
          <button
            *ngFor="let f of filters"
            type="button"
            role="tab"
            class="nt-pill"
            [class.active]="category() === null && filter() === f"
            [attr.aria-selected]="category() === null && filter() === f"
            (click)="selectFilter(f)"
          >
            <span>{{ s[filterLabel[f]] }}</span>
            <span *ngIf="f === 'Unread' && unreadCount() !== null && unreadCount()! > 0" class="nt-pill-count">{{ unreadCount() }}</span>
          </button>
        </div>
      </div>
      <div class="nt-filter-divider"></div>
      <div class="nt-filter-row">
        <div class="nt-pill-group">
          <button
            *ngFor="let c of categories"
            type="button"
            role="tab"
            class="nt-pill"
            [class.active]="category() === c"
            [attr.aria-selected]="category() === c"
            (click)="selectCategory(c)"
          >
            {{ s[categoryLabel[c]] }}
          </button>
        </div>
      </div>
    </div>

    <section class="st-panel">
      <div class="st-panel-head">
        <h2>
          <span class="material-symbols-outlined" aria-hidden="true">inbox</span>
          {{ category() !== null ? s[categoryLabel[category()!]] : s[filterLabel[filter()]] }}
        </h2>
        <span *ngIf="view() === 'ready'" class="badge badge-muted">{{ shown().length }}</span>
      </div>
      <div *ngIf="view() !== 'ready' || shown().length === 0" class="st-panel-body">
        <tohfa-customer-state *ngIf="view() === 'loading'" kind="loading"></tohfa-customer-state>
        <tohfa-customer-state *ngIf="view() === 'error'" kind="error" [message]="loadError()" (retry)="refresh()"></tohfa-customer-state>
        <tohfa-customer-state
          *ngIf="view() === 'ready' && shown().length === 0"
          kind="empty"
          icon="notifications"
          [title]="emptyUnread() ? s['notifications.empty.unread'] : s['notifications.empty.title']"
          [subtitle]="emptyUnread() ? null : s['notifications.empty.subtitle']"
        ></tohfa-customer-state>
      </div>
      <ng-container *ngIf="view() === 'ready' && shown().length > 0">
        <button *ngFor="let item of shown(); trackBy: trackId" type="button" class="nt-row" [class.unread]="!item.isRead" (click)="open(item)">
          <span class="nt-dot" [class.unread]="!item.isRead" aria-hidden="true"></span>
          <span class="nt-icon" [ngClass]="'tone-' + look[item.category].tone" aria-hidden="true">
            <span class="material-symbols-outlined">{{ look[item.category].icon }}</span>
          </span>
          <span class="nt-text">
            <span class="nt-row-top">
              <p class="nt-title">{{ item.title !== '' ? item.title : s['notifications.title'] }}</p>
              <span class="nt-row-badges">
                <span class="badge" [class.badge-brand]="!item.isRead" [class.badge-muted]="item.isRead" style="text-transform: capitalize;">{{ item.category }}</span>
                <span class="nt-time">{{ item.timestamp }}</span>
              </span>
            </span>
            <p class="nt-message">{{ item.message }}</p>
          </span>
          <span class="material-symbols-outlined nt-row-chevron" aria-hidden="true">chevron_right</span>
        </button>
        <div *ngIf="hasMore()" class="nt-more">
          <button type="button" class="btn btn-outline btn-sm" [disabled]="loadingMore()" (click)="loadMore()">
            {{ loadingMore() ? s['notifications.loadingMore'] : s['notifications.loadMore'] }}
          </button>
        </div>
      </ng-container>
    </section>
  `,
})
export class NotificationsComponent implements OnInit {
  private readonly api = inject(NotificationsService);
  private readonly store = inject(NotificationsStore);
  private readonly rbac = inject(RbacService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly s = NOTIFICATIONS_STRINGS;
  readonly filters = NOTIFICATION_FILTERS;
  readonly filterLabel = FILTER_LABEL_KEY;
  readonly categories = CATEGORY_FILTERS;
  readonly categoryLabel = CATEGORY_FILTER_LABEL_KEY;
  readonly look = CATEGORY_LOOK;

  readonly filter = signal<LiveNotificationFilter>('All');
  readonly unreadCount = this.store.unreadCount;
  readonly category = signal<CategoryFilter | null>(null);
  readonly items = signal<NotificationItem[]>([]);
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  private readonly loadErr = signal<unknown>(null);
  readonly loadError = computed(() => errorMessage(this.loadErr()));
  private readonly nextCursor = signal<string | null>(null);
  readonly hasMore = computed(() => this.nextCursor() !== null);
  readonly markAllPending = signal(false);
  readonly markAllError = signal<string | null>(null);
  private request?: Subscription | undefined;

  readonly shown = computed(() => filterByCategory(this.items(), this.category()));
  readonly emptyUnread = computed(() => this.category() === null && this.filter() === 'Unread');
  readonly view = computed<'loading' | 'error' | 'ready'>(() => {
    if (this.items().length > 0) return 'ready';
    if (this.loading()) return 'loading';
    return this.loadErr() !== null ? 'error' : 'ready';
  });
  readonly canMarkRead = computed(() => {
    this.rbac.activeRoles();
    return this.rbac.can(NOTIFICATION_MARK_READ_PERMISSION);
  });
  readonly systemMessages = computed(() => {
    this.rbac.activeRoles();
    return systemMessageAccess((code) => this.rbac.can(code));
  });

  readonly canViewTasks = computed(() => {
    this.rbac.activeRoles();
    return this.rbac.can(TASK_VIEW_PERMISSION);
  });
  readonly openTasksText = computed(() => openTasksText(this.store.openTasks()));

  ngOnInit(): void {
    this.refresh();
  }

  trackId(_: number, item: NotificationItem): string {
    return item.id;
  }

  selectFilter(next: LiveNotificationFilter): void {
    this.category.set(null);
    if (next === this.filter()) return;
    this.filter.set(next);
    this.items.set([]);
    this.refresh();
  }

  /** As mobile: a category tab narrows the All list, so it switches the server tab back to All. */
  selectCategory(next: CategoryFilter): void {
    this.category.set(next);
    if (this.filter() !== 'All') {
      this.filter.set('All');
      this.items.set([]);
      this.refresh();
    }
  }

  refresh(): void {
    this.fetch(undefined);
    this.store.refreshOpenTasks();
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
    const unreadOnly = unreadOnlyOf(this.filter());
    this.request = this.api
      .list({ cursor, unreadOnly })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          const now = new Date();
          this.items.set(mergePage(this.items(), dto.items.map((d) => toNotificationItem(d, now)), reset));
          this.nextCursor.set(dto.page.hasMore ? dto.page.nextCursor : null);
          // The list carries the same unread total the bell shows; keep them in step.
          this.store.unreadCount.set(dto.unreadCount);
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

  open(item: NotificationItem): void {
    if (!item.isRead && this.canMarkRead()) {
      const unreadOnly = unreadOnlyOf(this.filter());
      this.api.markRead(item.id).subscribe({
        next: () => {
          this.items.set(applyReadLocally(this.items(), item.id, unreadOnly));
          this.store.refreshUnread();
        },
        error: () => undefined,
      });
    }
    this.store.setOpened(item);
    void this.router.navigate(['/notifications', item.id]);
  }

  markAllRead(): void {
    if (this.markAllPending()) return;
    this.markAllPending.set(true);
    this.markAllError.set(null);
    this.api
      .markAllRead()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.markAllPending.set(false);
          this.refresh();
          this.store.refreshUnread();
        },
        error: (err: unknown) => {
          this.markAllPending.set(false);
          this.markAllError.set(errorMessage(err));
        },
      });
  }

  openSystemMessages(): void {
    void this.router.navigate(['/notifications/system-messages']);
  }

  openTasks(): void {
    void this.router.navigate(['/notifications/tasks']);
  }
}
