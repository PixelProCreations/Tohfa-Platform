/**
 * State shared between the shell's bell and the Notifications screens.
 *
 * - `unreadCount`: the server's unread total (GET /notifications?limit=1&unreadOnly=true), read
 *   by the shell's badge. As on mobile it is fetched when the shell mounts and refetched after
 *   every read write; there is no interval polling.
 * - `opened`: the row the list hands to the detail, as mobile passes the item in the route
 *   params. A detail opened from a reloaded URL falls back to GET /notifications/{id}.
 */
import { Injectable, inject, signal } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import { NOTIFICATION_VIEW_PERMISSION, type NotificationItem } from './notifications.logic';
import { NotificationsService } from './notifications.service';
import { TASK_VIEW_PERMISSION, type TaskRow } from './tasks.logic';

@Injectable({ providedIn: 'root' })
export class NotificationsStore {
  private readonly api = inject(NotificationsService);
  private readonly rbac = inject(RbacService);

  /** null until loaded, or when it failed / is not allowed (no badge then). */
  readonly unreadCount = signal<number | null>(null);
  private readonly openedItem = signal<NotificationItem | undefined>(undefined);

  refreshUnread(): void {
    if (!this.rbac.can(NOTIFICATION_VIEW_PERMISSION)) {
      this.unreadCount.set(null);
      return;
    }
    this.api.unreadCount().subscribe({
      next: (dto) => this.unreadCount.set(dto.unreadCount),
      // A failed count is not worth an interruption: the badge just disappears.
      error: () => this.unreadCount.set(null),
    });
  }

  // ─── Assigned Tasks ────────────────────────────────────────────────────────

  /** GET /admin/tasks/summary `open` for the "{n} open tasks" row; null until loaded / on failure. */
  readonly openTasks = signal<number | null>(null);
  private readonly openedTask = signal<TaskRow | undefined>(undefined);

  refreshOpenTasks(): void {
    if (!this.rbac.can(TASK_VIEW_PERMISSION)) {
      this.openTasks.set(null);
      return;
    }
    this.api.taskSummary().subscribe({
      next: (dto) => this.openTasks.set(dto.open),
      error: () => this.openTasks.set(null),
    });
  }

  /** The row the task list hands to the detail, as mobile HomeFlow passes `openedTask`. */
  setOpenedTask(task: TaskRow | undefined): void {
    this.openedTask.set(task);
  }

  openedTaskFor(itemKey: string): TaskRow | undefined {
    const task = this.openedTask();
    return task !== undefined && task.itemKey === itemKey ? task : undefined;
  }

  setOpened(item: NotificationItem): void {
    this.openedItem.set(item);
  }

  opened(id: string): NotificationItem | undefined {
    const item = this.openedItem();
    return item !== undefined && item.id === id ? item : undefined;
  }
}
