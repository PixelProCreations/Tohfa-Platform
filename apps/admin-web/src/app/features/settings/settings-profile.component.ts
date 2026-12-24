/**
 * My Profile (mobile dashboard/AdminProfileScreen, the Super Admin's ProfileFlow 'UserProfile'
 * route) and its inner views: Edit Profile, Profile Updated and Security & Preferences. Change
 * Password is SettingsPasswordComponent (variant "profile").
 *
 * Every value is the signed-in account from GET /auth/me (BR-67); nothing is a placeholder.
 * Edit saves fullName and preferredLocale through PATCH /auth/me (BR-33 / BR-82: mobile number
 * and email are locked and never sent). No role switch: a staff admin holds one role (BR-135).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input, computed, effect, inject, signal, type OnChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import {
  LOCALES,
  NO_VALUE,
  accountStatusLabel,
  accountStatusTone,
  assignedRolesText,
  assignedZoneOf,
  buildUpdateMeBody,
  formatDateTime,
  formatDay,
  languageLabel,
  localeOf,
  resolveProfileRole,
  roleLabel,
  type Locale,
  type SettingsView,
} from './settings.logic';
import { SettingsConfirmComponent } from './settings-parts.component';
import { SettingsService } from './settings.service';
import { SettingsStore } from './settings.store';
import { SETTINGS_STRINGS } from './settings.strings';

@Component({
  selector: 'tohfa-settings-profile',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomerStateComponent, SettingsConfirmComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./settings-shared.css'],
  styles: [
    `
      .identity {
        display: flex;
        align-items: center;
        gap: var(--space-14);
      }
      .avatar {
        width: 56px;
        height: 56px;
        border-radius: var(--r-circle);
        background: var(--tohfa-primary);
        color: var(--tohfa-surface);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        flex-shrink: 0;
      }
      .dot {
        width: 8px;
        height: 8px;
        border-radius: var(--r-circle);
        background: var(--tohfa-slate);
        display: inline-block;
      }
      .dot.ok {
        background: var(--ok);
      }
      .dot.warn {
        background: var(--warn);
      }
      .dot.err {
        background: var(--err);
      }
      .kv-value.locked {
        color: var(--tohfa-slate);
      }
      .lang-row {
        display: flex;
        gap: var(--space-8);
        flex-wrap: wrap;
      }
      .lang-chip {
        min-height: var(--tohfa-min-touch-target);
        padding: 0 var(--space-16);
        border-radius: var(--r-pill);
        border: var(--border-input);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-family: var(--font);
        font-size: var(--fs-input);
        cursor: pointer;
      }
      .lang-chip.active {
        background: var(--tohfa-primary);
        border-color: var(--tohfa-primary);
        color: var(--tohfa-surface);
      }
      .required {
        color: var(--err);
      }
      .prohibited {
        display: flex;
        gap: var(--space-8);
        align-items: flex-start;
      }
      .success {
        text-align: center;
        padding: var(--space-32) var(--space-24);
      }
      .success-icon {
        font-size: 48px;
        color: var(--ok);
        margin-bottom: var(--space-8);
      }
      .status-pill {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
      }
    `,
  ],
  template: `
    <ng-container *ngIf="me() as me; else pending">
      <!-- ═══ MAIN "MY PROFILE" ═══ -->
      <ng-container *ngIf="view === 'profile'">
        <section class="st-hero">
          <div class="identity">
            <span class="avatar" aria-hidden="true">{{ avatarLetter() }}</span>
            <div>
              <p class="name">{{ me.fullName }}</p>
              <p class="meta">{{ activeRole() }} · {{ zone() }}</p>
            </div>
          </div>
          <div class="row">
            <span class="badge" [class.badge-ok]="statusTone() === 'ok'" [class.badge-warn]="statusTone() === 'warn'" [class.badge-err]="statusTone() === 'err'">
              <span class="status-pill"><span class="dot" [ngClass]="statusTone()" aria-hidden="true"></span>{{ status() }}</span>
            </span>
            <button type="button" class="btn btn-outline" (click)="store.go('profile_security')">
              <span class="material-symbols-outlined" aria-hidden="true">shield</span>
              {{ s['adminProfile.action.security'] }}
            </button>
            <button *ngIf="canEdit()" type="button" class="btn btn-primary" (click)="openEdit()">
              <span class="material-symbols-outlined" aria-hidden="true">edit</span>
              {{ s['adminProfile.action.edit'] }}
            </button>
          </div>
        </section>

        <div class="st-kpi-grid">
          <div class="st-kpi kpi-tone-0">
            <span class="st-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">call</span></span>
            <div><p class="st-kpi-val">{{ mobile() }}</p><p class="st-kpi-lbl">{{ s['adminProfile.field.mobile'] }}</p></div>
          </div>
          <div class="st-kpi kpi-tone-1">
            <span class="st-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">verified_user</span></span>
            <div><p class="st-kpi-val">{{ status() }}</p><p class="st-kpi-lbl">{{ s['adminProfile.field.status'] }}</p></div>
          </div>
          <div class="st-kpi kpi-tone-3">
            <span class="st-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">badge</span></span>
            <div><p class="st-kpi-val">{{ activeRole() }}</p><p class="st-kpi-lbl">{{ s['adminProfile.field.activeRole'] }}</p></div>
          </div>
          <div class="st-kpi kpi-tone-2">
            <span class="st-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">location_on</span></span>
            <div><p class="st-kpi-val">{{ zone() }}</p><p class="st-kpi-lbl">{{ s['adminProfile.field.assignedZone'] }}</p></div>
          </div>
        </div>

        <div class="grid-2">
          <div class="stack">
            <section class="st-panel">
              <div class="st-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">person</span>{{ s['adminProfile.section.personal'] }}</h2>
              </div>
              <div class="st-panel-body">
                <div class="kv"><span class="kv-label">{{ s['adminProfile.field.fullName'] }}</span><span class="kv-value">{{ me.fullName }}</span></div>
                <div class="kv"><span class="kv-label">{{ s['adminProfile.field.mobile'] }}</span><span class="kv-value locked">{{ mobile() }}</span></div>
                <div class="kv"><span class="kv-label">{{ s['adminProfile.field.email'] }}</span><span class="kv-value locked">{{ email() }}</span></div>
                <div class="kv"><span class="kv-label">{{ s['adminProfile.field.language'] }}</span><span class="kv-value">{{ language() }}</span></div>
                <div class="kv"><span class="kv-label">{{ s['adminProfile.field.assignedZone'] }}</span><span class="kv-value locked">{{ zone() }}</span></div>
                <div class="kv"><span class="kv-label">{{ s['adminProfile.field.status'] }}</span><span class="kv-value locked">{{ status() }}</span></div>
                <p class="note">{{ s['adminProfile.lockedNotice'] }}</p>
              </div>
            </section>
          </div>

          <div class="stack">
            <section class="st-panel">
              <div class="st-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">history</span>{{ s['adminProfile.section.account'] }}</h2>
              </div>
              <div class="st-panel-body">
                <div class="kv"><span class="kv-label">{{ s['adminProfile.field.created'] }}</span><span class="kv-value">{{ created() }}</span></div>
                <div class="kv"><span class="kv-label">{{ s['adminProfile.field.lastLogin'] }}</span><span class="kv-value">{{ lastLogin() }}</span></div>
              </div>
            </section>

            <section class="st-panel">
              <div class="st-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">admin_panel_settings</span>{{ s['adminProfile.section.role'] }}</h2>
              </div>
              <div class="st-panel-body">
                <div class="kv"><span class="kv-label">{{ s['adminProfile.field.activeRole'] }}</span><span class="kv-value">{{ activeRole() }}</span></div>
                <div class="kv"><span class="kv-label">{{ s['adminProfile.field.assignedRoles'] }}</span><span class="kv-value">{{ assignedRoles() }}</span></div>
                <p class="note prohibited">
                  <span class="material-symbols-outlined" aria-hidden="true">block</span>
                  <span>{{ s['adminProfile.roles.assignedNotice'] }}</span>
                </p>
              </div>
            </section>
          </div>
        </div>
      </ng-container>

      <!-- ═══ EDIT PROFILE ═══ -->
      <ng-container *ngIf="view === 'profile_edit'">
        <form (ngSubmit)="save()">
          <div class="grid-2">
            <section class="st-panel">
              <div class="st-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">edit</span>{{ s['adminProfile.section.personal'] }}</h2>
              </div>
              <div class="st-panel-body">
                <div class="field">
                  <label class="label" for="sp-name">{{ s['adminProfile.field.fullName'] }} <span class="required">*</span></label>
                  <input id="sp-name" name="fullName" class="input" [(ngModel)]="draftName" [placeholder]="s['adminProfile.edit.namePlaceholder']" />
                </div>
                <div class="field" style="margin-bottom: 0;">
                  <span class="label">{{ s['adminProfile.field.language'] }}</span>
                  <div class="lang-row" role="radiogroup" [attr.aria-label]="s['adminProfile.field.language']">
                    <button
                      *ngFor="let option of locales"
                      type="button"
                      role="radio"
                      class="lang-chip"
                      [class.active]="draftLocale() === option"
                      [attr.aria-checked]="draftLocale() === option"
                      (click)="draftLocale.set(option)"
                    >
                      {{ languageLabel(option) }}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <section class="st-panel">
              <div class="st-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">lock</span>{{ s['adminProfile.section.account'] }}</h2>
              </div>
              <div class="st-panel-body">
                <div class="field">
                  <span class="label">{{ s['adminProfile.field.mobile'] }}</span>
                  <input class="input" [value]="mobile()" readonly [attr.aria-label]="s['adminProfile.field.mobile']" />
                </div>
                <div class="field" style="margin-bottom: 0;">
                  <span class="label">{{ s['adminProfile.field.email'] }}</span>
                  <input class="input" [value]="email()" readonly [attr.aria-label]="s['adminProfile.field.email']" />
                </div>
                <p class="note">{{ s['adminProfile.lockedNotice'] }}</p>
              </div>
            </section>
          </div>

          <p *ngIf="saveError()" class="note danger" role="alert">
            <strong>{{ s['adminProfile.edit.failedTitle'] }}</strong> — {{ saveError() }}
          </p>

          <div class="st-footer-bar end">
            <button type="button" class="btn btn-outline" (click)="store.go('profile')">{{ s['adminProfile.action.cancel'] }}</button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">
              {{ saving() ? s['adminProfile.edit.saving'] : s['adminProfile.edit.save'] }}
            </button>
          </div>
        </form>
      </ng-container>

      <!-- ═══ PROFILE UPDATED ═══ -->
      <section *ngIf="view === 'profile_updated'" class="card st-centered success">
        <span class="material-symbols-outlined success-icon" aria-hidden="true">check_circle</span>
        <p class="name">{{ s['adminProfile.success.title'] }}</p>
        <p class="meta">{{ s['adminProfile.success.body'] }}</p>
        <div class="btn-row" style="justify-content: center;">
          <button type="button" class="btn btn-primary" (click)="store.go('profile')">{{ s['adminProfile.success.back'] }}</button>
        </div>
      </section>

      <!-- ═══ SECURITY & PREFERENCES ═══ -->
      <ng-container *ngIf="view === 'profile_security'">
        <div class="grid-2">
          <section class="st-panel">
            <div class="st-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">key</span>{{ s['adminProfile.security.section'] }}</h2>
            </div>
            <div class="st-panel-body row-between">
              <p class="muted" style="margin: 0;">{{ s['adminProfile.password.title'] }}</p>
              <button type="button" class="btn btn-primary" (click)="store.go('profile_password')">{{ s['adminProfile.password.title'] }}</button>
            </div>
          </section>

          <section *ngIf="canNotifications()" class="st-panel">
            <div class="st-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">notifications</span>{{ s['adminProfile.notifications.section'] }}</h2>
            </div>
            <div class="st-panel-body row-between">
              <p class="muted" style="margin: 0;">{{ s['adminProfile.notifications.open'] }}</p>
              <button type="button" class="btn btn-outline" (click)="store.go('notifications', 'profile_security')">{{ s['adminProfile.notifications.open'] }}</button>
            </div>
          </section>
        </div>

        <section class="st-panel" style="margin-top: var(--space-16);">
          <div class="st-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">logout</span>{{ s['adminProfile.signOut.section'] }}</h2>
          </div>
          <div class="st-panel-body">
            <div class="row-between">
              <p class="muted" style="margin: 0;">{{ confirmSignOut() ? s['adminProfile.signOut.confirm'] : s['settings.logout.message'] }}</p>
              <div class="row">
                <button *ngIf="confirmSignOut()" type="button" class="btn btn-outline" (click)="confirmSignOut.set(false)">{{ s['adminProfile.action.cancel'] }}</button>
                <button *ngIf="confirmSignOut()" type="button" class="btn btn-danger" (click)="store.logout()">{{ s['adminProfile.signOut.action'] }}</button>
                <button *ngIf="!confirmSignOut()" type="button" class="btn btn-danger" (click)="confirmSignOut.set(true)">{{ s['adminProfile.signOut.action'] }}</button>
              </div>
            </div>
          </div>
        </section>
      </ng-container>
    </ng-container>

    <ng-template #pending>
      <tohfa-customer-state *ngIf="store.meState() !== 'error'" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state
        *ngIf="store.meState() === 'error'"
        kind="error"
        [message]="meError()"
        (retry)="store.loadMe(true)"
      ></tohfa-customer-state>
    </ng-template>
  `,
})
export class SettingsProfileComponent implements OnChanges {
  @Input({ required: true }) view: SettingsView = 'profile';

  readonly store = inject(SettingsStore);
  private readonly api = inject(SettingsService);
  readonly s = SETTINGS_STRINGS;
  readonly locales = LOCALES;
  readonly languageLabel = languageLabel;

  readonly me = this.store.me;
  readonly meError = computed(() => errorMessage(this.store.meError()));
  private readonly role = computed(() => resolveProfileRole(this.me()));
  readonly activeRole = computed(() => {
    const role = this.role();
    return role === null ? NO_VALUE : roleLabel(role);
  });
  readonly assignedRoles = computed(() => assignedRolesText(this.me(), this.role()) || NO_VALUE);
  readonly zone = computed(() => assignedZoneOf(this.me(), this.role()));
  readonly mobile = computed(() => this.me()?.mobile ?? NO_VALUE);
  readonly email = computed(() => this.me()?.email ?? NO_VALUE);
  readonly status = computed(() => accountStatusLabel(this.me()?.status));
  readonly statusTone = computed(() => accountStatusTone(this.me()?.status));
  readonly language = computed(() => languageLabel(localeOf(this.me()?.preferredLocale)));
  readonly created = computed(() => {
    const at = this.me()?.createdAt;
    return at === undefined ? NO_VALUE : formatDay(at) || NO_VALUE;
  });
  readonly lastLogin = computed(() => {
    const at = this.me()?.lastLoginAt;
    return at === undefined || at === null ? NO_VALUE : formatDateTime(at) || NO_VALUE;
  });
  readonly avatarLetter = computed(() => (this.me()?.fullName.trim()[0] ?? '').toUpperCase());

  draftName = '';
  readonly draftLocale = signal<Locale>('en');
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);
  readonly confirmSignOut = signal(false);

  /** Edit opened before /auth/me answered (a deep link): fill the draft once the account arrives. */
  private draftReady = false;

  constructor() {
    effect(
      () => {
        const me = this.me();
        if (me !== undefined && this.view === 'profile_edit' && !this.draftReady) this.resetDraft();
      },
      { allowSignalWrites: true },
    );
  }

  canEdit(): boolean {
    return this.store.can('auth.profile.edit_own');
  }

  canNotifications(): boolean {
    return this.store.can('notification.own.admin_preferences');
  }

  ngOnChanges(): void {
    this.store.loadMe();
    this.confirmSignOut.set(false);
    // Entering Edit (also by URL) starts from what the server holds, as mobile handleOpenEdit.
    this.draftReady = false;
    if (this.view === 'profile_edit' && this.me() !== undefined) this.resetDraft();
  }

  openEdit(): void {
    this.store.go('profile_edit');
  }

  private resetDraft(): void {
    const me = this.me();
    this.draftName = me?.fullName ?? '';
    this.draftLocale.set(localeOf(me?.preferredLocale));
    this.saveError.set(null);
    this.draftReady = me !== undefined;
  }

  save(): void {
    const me = this.me();
    if (me === undefined || this.saving()) return;
    this.saving.set(true);
    this.saveError.set(null);
    this.api.updateMe(buildUpdateMeBody(this.draftName, me.fullName, this.draftLocale())).subscribe({
      next: (updated) => {
        this.saving.set(false);
        this.store.me.set({ ...me, ...updated });
        this.store.go('profile_updated');
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.saveError.set(errorMessage(err));
      },
    });
  }
}
