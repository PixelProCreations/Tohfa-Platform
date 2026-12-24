/**
 * Notification Detail (mobile NotificationDetailScreen, design M1-S06): one notification,
 * read-only. Category badge, title, message, time, then Reference and Date. The Super Admin host
 * passes no onOpenTarget, so there is no action button.
 *
 * The row comes from the list (NotificationsStore.opened), as mobile passes it in the route
 * params. A reloaded URL has no row in memory, so the web reads it with GET /notifications/{id};
 * a 404 shows mobile's "Notification not found".
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { CATEGORY_LOOK, toNotificationItem, type NotificationItem } from './notifications.logic';
import { NotificationsService } from './notifications.service';
import { NotificationsStore } from './notifications.store';
import { NOTIFICATIONS_STRINGS } from './notifications.strings';

@Component({
  selector: 'tohfa-notification-detail',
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
          <h1>{{ s['notifications.detail.title'] }}</h1>
          <p class="nt-title-sub" *ngIf="item() as n">{{ n.timestamp }}</p>
        </div>
      </div>
      <div class="nt-actions">
        <button type="button" class="btn btn-outline" [attr.aria-label]="s['notifications.a11y.back']" (click)="back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          {{ s['notifications.a11y.back'] }}
        </button>
      </div>
    </header>

    <section *ngIf="!item()" class="st-panel">
      <div class="st-panel-body">
        <tohfa-customer-state *ngIf="state() === 'loading'" kind="loading"></tohfa-customer-state>
        <tohfa-customer-state *ngIf="state() === 'error'" kind="error" [message]="loadError()" (retry)="load()"></tohfa-customer-state>
        <tohfa-customer-state
          *ngIf="state() === 'notFound'"
          kind="empty"
          icon="notifications_off"
          [title]="s['notifications.detail.notFound.title']"
          [subtitle]="s['notifications.detail.notFound.subtitle']"
        ></tohfa-customer-state>
      </div>
    </section>

    <div *ngIf="item() as n" class="grid-2">
      <section class="st-panel">
        <div class="st-panel-head">
          <h2>
            <span class="nt-icon" [ngClass]="'tone-' + look[n.category].tone" aria-hidden="true">
              <span class="material-symbols-outlined">{{ look[n.category].icon }}</span>
            </span>
            <span>{{ n.category }}</span>
          </h2>
          <span class="nt-time">{{ n.timestamp }}</span>
        </div>
        <div class="st-panel-body nt-detail-body">
          <p *ngIf="n.title !== ''" class="nt-detail-title">{{ n.title }}</p>
          <p class="nt-detail-message">{{ n.message }}</p>
        </div>
      </section>

      <section class="st-panel" style="align-self: start;">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">info</span>{{ s['notifications.detail.title'] }}</h2>
        </div>
        <div class="st-panel-body">
          <div class="kv">
            <span class="kv-label">{{ s['notifications.detail.reference'] }}</span>
            <span class="kv-value">{{ n.reference ?? s['common.noValue'] }}</span>
          </div>
          <div class="kv">
            <span class="kv-label">{{ s['notifications.detail.date'] }}</span>
            <span class="kv-value">{{ n.date || n.timestamp }}</span>
          </div>
        </div>
      </section>
    </div>
  `,
})
export class NotificationDetailComponent implements OnInit {
  private readonly api = inject(NotificationsService);
  private readonly store = inject(NotificationsStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly s = NOTIFICATIONS_STRINGS;
  readonly look = CATEGORY_LOOK;
  readonly item = signal<NotificationItem | undefined>(undefined);
  readonly state = signal<'loading' | 'error' | 'notFound' | 'ready'>('loading');
  private readonly loadErr = signal<unknown>(null);
  readonly loadError = computed(() => errorMessage(this.loadErr()));
  private id = '';

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.id = params.get('id') ?? '';
      const cached = this.store.opened(this.id);
      if (cached !== undefined) {
        this.item.set(cached);
        this.state.set('ready');
      } else {
        this.load();
      }
    });
  }

  load(): void {
    this.item.set(undefined);
    this.state.set('loading');
    this.api
      .get(this.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          this.item.set(toNotificationItem(dto, new Date()));
          this.state.set('ready');
        },
        error: (err: unknown) => {
          const e = err as { status?: unknown; problem?: { code?: unknown } } | null;
          if (e?.status === 404 || e?.status === 422 || e?.problem?.code === 'NOT_FOUND') {
            this.state.set('notFound');
            return;
          }
          this.loadErr.set(err);
          this.state.set('error');
        },
      });
  }

  back(): void {
    void this.router.navigate(['/notifications']);
  }
}
