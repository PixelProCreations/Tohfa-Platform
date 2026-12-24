/**
 * System Messages (mobile SystemMessagesScreen, design M13-04): the announcements visible to the
 * signed-in admin, GET /system-messages, newest first, cursor paged. Opening a message shows its
 * detail sheet, where "Mark as read" is a real POST /system-messages/{id}/read, offered only with
 * notification.own.mark_read (mobile systemMessageAccess). The sheet reads the message from the
 * loaded rows by id, so the read state it shows is the server's answer, not a stale copy.
 *
 * "Message Type" and "Message ID" are drawn with the dash, as on mobile: the row carries no human
 * message number, only a uuid.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { applySystemMessageRead, mergePage, systemMessageAccess, toSystemMessageRow, type SystemMessageRow } from './notifications.logic';
import { NotificationsService } from './notifications.service';
import { NOTIFICATIONS_STRINGS } from './notifications.strings';

@Component({
  selector: 'tohfa-system-messages',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './notifications-shared.css'],
  template: `
    <header class="nt-page-header">
      <div class="nt-title-wrap">
        <span class="nt-title-chip" aria-hidden="true">
          <span class="material-symbols-outlined">campaign</span>
        </span>
        <div>
          <h1>{{ s['systemMessages.title'] }}</h1>
          <p class="nt-title-sub">{{ s['systemMessages.entry.subtitle'] }}</p>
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

    <section class="st-panel">
      <div class="st-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">campaign</span>{{ s['systemMessages.title'] }}</h2>
        <span *ngIf="view() === 'ready'" class="badge badge-muted">{{ rows().length }}</span>
      </div>

      <div *ngIf="view() !== 'ready' || rows().length === 0" class="st-panel-body">
        <tohfa-customer-state *ngIf="view() === 'loading'" kind="loading"></tohfa-customer-state>
        <tohfa-customer-state *ngIf="view() === 'error'" kind="error" [message]="loadError()" (retry)="refresh()"></tohfa-customer-state>
        <tohfa-customer-state
          *ngIf="view() === 'ready' && rows().length === 0"
          kind="empty"
          icon="campaign"
          [title]="s['systemMessages.empty.title']"
          [subtitle]="s['systemMessages.empty.subtitle']"
        ></tohfa-customer-state>
      </div>

      <ng-container *ngIf="view() === 'ready' && rows().length > 0">
        <button *ngFor="let m of rows(); trackBy: trackId" type="button" class="nt-row" [class.unread]="!m.isRead" (click)="openId.set(m.id)">
          <span class="nt-dot" [class.unread]="!m.isRead" aria-hidden="true"></span>
          <span class="nt-icon tone-info" aria-hidden="true"><span class="material-symbols-outlined">build</span></span>
          <span class="nt-text">
            <span class="nt-row-top">
              <p class="nt-title">{{ m.title }}</p>
              <span class="nt-row-badges">
                <span class="badge" [class.badge-ok]="m.isRead" [class.badge-warn]="!m.isRead">
                  {{ m.isRead ? s['systemMessages.status.read'] : s['systemMessages.status.unread'] }}
                </span>
                <span class="nt-time">{{ m.date }}</span>
              </span>
            </span>
            <p class="nt-message">{{ m.message }}</p>
            <p class="nt-meta">{{ s['systemMessages.field.type'] }}: {{ s['common.noValue'] }} · {{ s['systemMessages.field.id'] }}: {{ s['common.noValue'] }}</p>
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

    <div *ngIf="open() as m" class="nt-modal-backdrop" (click)="close()">
      <div class="nt-modal" role="dialog" aria-modal="true" [attr.aria-label]="m.title" (click)="$event.stopPropagation()">
        <div class="nt-modal-head">
          <span class="nt-icon tone-info" aria-hidden="true"><span class="material-symbols-outlined">build</span></span>
          <h2>{{ m.title }}</h2>
          <button type="button" class="nt-modal-close" [attr.aria-label]="s['systemMessages.close']" (click)="close()">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <div class="nt-modal-content">
          <p class="nt-modal-body">{{ m.message }}</p>
          <div class="nt-modal-kv-box">
            <div class="nt-kv">
              <div>
                <p class="nt-kv-label">{{ s['systemMessages.field.date'] }}</p>
                <p class="nt-kv-value">{{ m.date }}</p>
              </div>
              <div>
                <p class="nt-kv-label">{{ s['systemMessages.field.time'] }}</p>
                <p class="nt-kv-value">{{ m.window }}</p>
              </div>
              <div>
                <p class="nt-kv-label">{{ s['systemMessages.field.type'] }}</p>
                <p class="nt-kv-value">{{ s['common.noValue'] }}</p>
              </div>
              <div>
                <p class="nt-kv-label">{{ s['systemMessages.field.id'] }}</p>
                <p class="nt-kv-value">{{ s['common.noValue'] }}</p>
              </div>
            </div>
          </div>
          <div class="nt-status-row">
            <span class="nt-kv-label">{{ s['systemMessages.field.status'] }}</span>
            <span class="badge" [class.badge-ok]="m.isRead" [class.badge-warn]="!m.isRead">
              {{ m.isRead ? s['systemMessages.status.read'] : s['systemMessages.status.unread'] }}
            </span>
          </div>
          <p *ngIf="showMark(m) && markErrorId() === m.id" class="note danger" role="alert" style="margin-top: 0;">{{ markError() }}</p>
          <div class="btn-row" style="margin-top: 0;">
            <button type="button" class="btn btn-outline" (click)="close()">{{ s['systemMessages.close'] }}</button>
            <button *ngIf="showMark(m)" type="button" class="btn btn-primary" [disabled]="markingId() === m.id" (click)="markRead(m.id)">
              {{ markingId() === m.id ? s['systemMessages.marking'] : s['systemMessages.markRead'] }}
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class SystemMessagesComponent implements OnInit {
  private readonly api = inject(NotificationsService);
  private readonly rbac = inject(RbacService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly s = NOTIFICATIONS_STRINGS;
  readonly rows = signal<SystemMessageRow[]>([]);
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  private readonly loadErr = signal<unknown>(null);
  readonly loadError = computed(() => errorMessage(this.loadErr()));
  private readonly nextCursor = signal<string | null>(null);
  readonly hasMore = computed(() => this.nextCursor() !== null);
  readonly openId = signal<string | null>(null);
  readonly open = computed(() => {
    const id = this.openId();
    return id === null ? undefined : this.rows().find((r) => r.id === id);
  });
  readonly markingId = signal<string | null>(null);
  readonly markErrorId = signal<string | null>(null);
  readonly markError = signal<string | null>(null);
  private request?: Subscription | undefined;

  readonly access = computed(() => {
    this.rbac.activeRoles();
    return systemMessageAccess((code) => this.rbac.can(code));
  });
  readonly view = computed<'loading' | 'error' | 'ready'>(() => {
    if (this.rows().length > 0) return 'ready';
    if (this.loading()) return 'loading';
    return this.loadErr() !== null ? 'error' : 'ready';
  });

  ngOnInit(): void {
    this.refresh();
  }

  trackId(_: number, row: SystemMessageRow): string {
    return row.id;
  }

  showMark(m: SystemMessageRow): boolean {
    return !m.isRead && this.access().markRead;
  }

  refresh(): void {
    this.fetch(undefined);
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
    // Mobile sends nothing but the cursor; the server picks what is visible from the token.
    this.request = this.api
      .systemMessages({ cursor })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          this.rows.set(mergePage(this.rows(), dto.items.map(toSystemMessageRow), reset));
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

  markRead(id: string): void {
    if (this.markingId() !== null) return;
    this.markingId.set(id);
    this.markErrorId.set(null);
    this.markError.set(null);
    this.api
      .markSystemMessageRead(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          this.rows.set(applySystemMessageRead(this.rows(), dto));
          this.markingId.set(null);
        },
        error: (err: unknown) => {
          this.markingId.set(null);
          this.markErrorId.set(id);
          this.markError.set(errorMessage(err));
        },
      });
  }

  close(): void {
    this.openId.set(null);
  }

  back(): void {
    void this.router.navigate(['/notifications']);
  }
}
