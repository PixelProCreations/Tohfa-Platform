/**
 * Notification Settings (mobile NotificationSettingsScreen): the 14 admin categories of
 * GET /notification-preferences/admin (a category never stored is on, BR-82). The switches edit
 * a local draft; Save sends one PATCH /notification-preferences/admin/{category} per CHANGED
 * category (there is no bulk endpoint), then shows what the server stored. Reset to Default turns
 * every category on and saves the same way. While the master IN_APP_MASTER is off the others are
 * greyed (the server stores them regardless). A failed save re-reads the stored state, because
 * some categories may have been saved before it stopped.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { concatMap, from, toArray } from 'rxjs';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import {
  NOTIFICATION_PREFERENCE_GROUPS,
  changedPreferences,
  defaultPreferenceState,
  toPreferenceState,
  type AdminNotificationCategory,
  type PreferenceState,
} from './settings.logic';
import { SettingsService } from './settings.service';
import { SETTINGS_STRINGS } from './settings.strings';

@Component({
  selector: 'tohfa-settings-notifications',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./settings-shared.css'],
  styles: [
    `
      .groups {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-16);
        margin-top: var(--space-16);
        align-items: start;
      }
      @media (max-width: 900px) {
        .groups {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      .groups > .st-panel + .st-panel {
        margin-top: 0;
      }
    `,
  ],
  template: `
    <tohfa-customer-state *ngIf="state() === 'loading'" kind="loading"></tohfa-customer-state>
    <tohfa-customer-state *ngIf="state() === 'error'" kind="error" [message]="loadError()" (retry)="load()"></tohfa-customer-state>

    <ng-container *ngIf="draft() as d">
      <section class="st-panel">
        <div class="menu-row static">
          <span class="menu-row-icon" aria-hidden="true"><span class="material-symbols-outlined">notifications_active</span></span>
          <span class="menu-row-text">
            <p class="menu-row-title">{{ s['profile.notifications.master'] }}</p>
            <p class="menu-row-sub">{{ s['profile.notifications.master.sub'] }}</p>
          </span>
          <label class="switch">
            <input type="checkbox" [checked]="d.IN_APP_MASTER" [disabled]="saving()" [attr.aria-label]="s['profile.notifications.master']" (change)="set('IN_APP_MASTER', $any($event.target).checked)" />
            <span class="switch-track"></span>
          </label>
        </div>
      </section>

      <div class="groups">
        <section *ngFor="let group of groups" class="st-panel">
          <div class="st-panel-head">
            <h2>{{ s[group.titleKey] }}</h2>
          </div>
          <div *ngFor="let item of group.items" class="menu-row static">
            <span class="menu-row-text"><p class="menu-row-title">{{ s[item.labelKey] }}</p></span>
            <label class="switch">
              <input
                type="checkbox"
                [checked]="d[item.category]"
                [disabled]="!d.IN_APP_MASTER || saving()"
                [attr.aria-label]="s[item.labelKey]"
                (change)="set(item.category, $any($event.target).checked)"
              />
              <span class="switch-track"></span>
            </label>
          </div>
        </section>
      </div>

      <p *ngIf="saveError()" class="note danger" role="alert">{{ saveError() }}</p>

      <div class="st-footer-bar end">
        <button type="button" class="btn btn-outline" [disabled]="saving()" (click)="resetDefaults()">{{ s['profile.notifications.reset'] }}</button>
        <button type="button" class="btn btn-primary" [disabled]="saving() || changes().length === 0" (click)="save()">
          <span class="material-symbols-outlined" aria-hidden="true">save</span>
          {{ saving() ? s['profile.notifications.saving'] : s['profile.notifications.save'] }}
        </button>
      </div>
    </ng-container>
  `,
})
export class SettingsNotificationsComponent implements OnInit {
  private readonly api = inject(SettingsService);
  private readonly destroyRef = inject(DestroyRef);
  readonly s = SETTINGS_STRINGS;
  readonly groups = NOTIFICATION_PREFERENCE_GROUPS;

  readonly saved = signal<PreferenceState | undefined>(undefined);
  readonly draft = signal<PreferenceState | undefined>(undefined);
  readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  private readonly loadErr = signal<unknown>(null);
  readonly loadError = computed(() => errorMessage(this.loadErr()));
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);
  readonly changes = computed(() => {
    const saved = this.saved();
    const draft = this.draft();
    return saved === undefined || draft === undefined ? [] : changedPreferences(saved, draft);
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    if (this.saved() === undefined) this.state.set('loading');
    this.api
      .notificationPreferences()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          const state = toPreferenceState(dto);
          this.saved.set(state);
          this.draft.set(state);
          this.state.set('ready');
        },
        error: (err: unknown) => {
          // A failed re-read after a save keeps the screen; only the first read shows the error state.
          if (this.saved() !== undefined) return;
          this.loadErr.set(err);
          this.state.set('error');
        },
      });
  }

  set(category: AdminNotificationCategory, enabled: boolean): void {
    const draft = this.draft();
    if (draft !== undefined) this.draft.set({ ...draft, [category]: enabled });
  }

  save(): void {
    this.persist(this.changes());
  }

  resetDefaults(): void {
    const saved = this.saved();
    if (saved === undefined) return;
    const defaults = defaultPreferenceState();
    this.draft.set(defaults);
    this.persist(changedPreferences(saved, defaults));
  }

  /** One PATCH per changed category, in screen order, then the server's state replaces the draft. */
  private persist(changes: { category: AdminNotificationCategory; enabled: boolean }[]): void {
    if (changes.length === 0 || this.saving()) return;
    this.saving.set(true);
    this.saveError.set(null);
    from(changes)
      .pipe(
        concatMap((c) => this.api.updateNotificationPreference(c.category, c.enabled)),
        toArray(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.load();
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.saveError.set(errorMessage(err));
          this.load();
        },
      });
  }
}
