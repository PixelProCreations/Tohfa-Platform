/**
 * Security (mobile SecurityScreen) and Session & Security (mobile SessionSecurityScreen).
 *
 * Security is navigation only: Password -> Change Password, the two Security Alerts rows ->
 * Session & Security. 2FA is read-only (provisioned by policy). Mobile hides the "Security
 * Status" grid, login methods, trusted device and password-changed date: no API reports them.
 *
 * Session & Security lists GET /auth/me/sessions (BR-67): exactly the allow-listed fields. The
 * access token carries no session id, so the server cannot say which row is this device: the
 * Current Session and Session Information cards show the dash, as mobile does. The trusted-device
 * switch is mobile's local, unsaved switch (no API stores it). Only the CURRENT session can be
 * logged out (POST /auth/logout); mobile offers no "end other sessions" control, so neither does
 * this page, although the Super Admin holds auth.session.terminate_other.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { NO_VALUE, toSessionRow, type SessionRowView } from './settings.logic';
import { SettingsConfirmComponent } from './settings-parts.component';
import { SettingsService } from './settings.service';
import { SettingsStore } from './settings.store';
import { SETTINGS_STRINGS, st } from './settings.strings';

@Component({
  selector: 'tohfa-settings-security',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./settings-shared.css'],
  styles: [
    `
      .two-fa-head {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        margin-bottom: var(--space-6);
      }
      .view-link {
        background: none;
        border: 0;
        color: var(--tohfa-primary);
        font-weight: var(--fw-semi);
        font-family: var(--font);
        cursor: pointer;
        min-height: var(--tohfa-min-touch-target);
      }
    `,
  ],
  template: `
    <div class="grid-2">
      <div class="stack">
        <section *ngIf="canChangePassword()" class="st-panel">
          <div class="st-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">key</span>{{ s['profile.security.password.section'] }}</h2>
          </div>
          <button type="button" class="menu-row" (click)="store.go('change_password', 'security')">
            <span class="menu-row-icon" aria-hidden="true"><span class="material-symbols-outlined">key</span></span>
            <span class="menu-row-text">
              <p class="menu-row-title">{{ s['profile.security.password.row'] }}</p>
              <p class="menu-row-sub">{{ s['profile.security.password.mask'] }}</p>
            </span>
            <span class="material-symbols-outlined menu-row-chevron" aria-hidden="true">chevron_right</span>
          </button>
        </section>

        <section class="st-panel">
          <div class="st-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">block</span>{{ s['profile.security.twoFa.section'] }}</h2>
          </div>
          <div class="st-panel-body">
            <div class="two-fa-head">
              <p class="menu-row-title">{{ s['profile.security.twoFa.title'] }}</p>
            </div>
            <p class="muted" style="margin: 0;">{{ twoFaBody() }}</p>
          </div>
        </section>
      </div>

      <section *ngIf="canSessions()" class="st-panel" style="align-self: start;">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">devices</span>{{ s['profile.security.alerts.section'] }}</h2>
        </div>
        <div class="menu-row static">
          <span class="menu-row-text"><p class="menu-row-title">{{ s['profile.security.alerts.recent'] }}</p></span>
          <button type="button" class="btn btn-outline btn-sm" (click)="store.go('sessions', 'security')">{{ s['profile.security.view'] }}</button>
        </div>
        <div class="menu-row static">
          <span class="menu-row-text"><p class="menu-row-title">{{ s['profile.security.alerts.history'] }}</p></span>
          <button type="button" class="btn btn-outline btn-sm" (click)="store.go('sessions', 'security')">{{ s['profile.security.view'] }}</button>
        </div>
      </section>
    </div>
  `,
})
export class SettingsSecurityComponent {
  readonly store = inject(SettingsStore);
  readonly s = SETTINGS_STRINGS;
  /**
   * Mobile fills {{role}} from the warehouse scope it was opened with; the Super Admin host passes
   * "All Warehouses", which would read "Main Warehouse Admin". The signed-in role is used instead.
   */
  readonly twoFaBody = computed(() => st('profile.security.twoFa.body', { role: this.store.roleText() || NO_VALUE }));

  canChangePassword(): boolean {
    return this.store.can('auth.password.change_own');
  }

  canSessions(): boolean {
    return this.store.can('auth.principal.view_own');
  }
}

@Component({
  selector: 'tohfa-settings-sessions',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent, SettingsConfirmComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./settings-shared.css'],
  styles: [
    `
      .current {
        border: 1.5px solid var(--ok-bd);
      }
      .active-row {
        display: flex;
        align-items: center;
        gap: var(--space-6);
        color: var(--ok);
        font-weight: var(--fw-semi);
        margin-bottom: var(--space-10);
      }
      .dot {
        width: 8px;
        height: 8px;
        border-radius: var(--r-circle);
        background: var(--ok);
      }
      .pairs {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-12) var(--space-16);
        margin: 0;
      }
      .pairs dt {
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }
      .pairs dd {
        margin: var(--space-4) 0 0;
        font-weight: var(--fw-semi);
        word-break: break-word;
      }
      .history-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-10) 0;
      }
      .history-row + .history-row {
        border-top: 1px solid var(--tohfa-divider);
      }
      .sessions {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-14);
        margin-top: var(--space-14);
      }
      @media (max-width: 900px) {
        .sessions {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      .sessions .card + .card {
        margin-top: 0;
      }
      .logout {
        margin-top: var(--space-24);
      }
    `,
  ],
  template: `
    <div class="grid-2">
      <section class="st-panel current">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">devices</span>{{ s['profile.sessions.current'] }}</h2>
          <span class="badge badge-ok"><span class="dot" aria-hidden="true" style="margin-right: 4px;"></span>{{ s['profile.sessions.active'] }}</span>
        </div>
        <div class="st-panel-body">
          <dl class="pairs">
            <div><dt>{{ s['profile.sessions.device'] }}</dt><dd>{{ dash }}</dd></div>
            <div><dt>{{ s['profile.sessions.browser'] }}</dt><dd>{{ dash }}</dd></div>
            <div><dt>{{ s['profile.sessions.location'] }}</dt><dd>{{ dash }}</dd></div>
            <div><dt>{{ s['profile.sessions.lastActive'] }}</dt><dd>{{ dash }}</dd></div>
          </dl>
        </div>
      </section>

      <section class="st-panel">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">info</span>{{ s['profile.sessions.info'] }}</h2>
        </div>
        <div class="st-panel-body">
          <dl class="pairs">
            <div><dt>{{ s['profile.sessions.sessionId'] }}</dt><dd>{{ dash }}</dd></div>
            <div><dt>{{ s['profile.sessions.status'] }}</dt><dd>{{ s['profile.sessions.active'] }}</dd></div>
            <div><dt>{{ s['profile.sessions.started'] }}</dt><dd>{{ dash }}</dd></div>
            <div><dt>{{ s['profile.sessions.lastActive'] }}</dt><dd>{{ dash }}</dd></div>
          </dl>
        </div>
      </section>
    </div>

    <div class="grid-2" style="margin-top: var(--space-16);">
      <section class="st-panel" style="align-self: start;">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">verified_user</span>{{ s['profile.sessions.trusted'] }}</h2>
        </div>
        <div class="menu-row static">
          <span class="menu-row-text"><p class="menu-row-title">{{ s['profile.sessions.remembered'] }}</p></span>
          <label class="switch">
            <input type="checkbox" [checked]="remembered()" [attr.aria-label]="s['profile.sessions.remembered']" (change)="remembered.set($any($event.target).checked)" />
            <span class="switch-track"></span>
          </label>
        </div>
      </section>

      <section class="st-panel">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">history</span>{{ s['profile.sessions.history'] }}</h2>
        </div>
        <div class="st-panel-body">
          <div *ngIf="sessions().length === 0" class="history-row">
            <div><p class="menu-row-title">{{ dash }}</p><p class="meta">{{ dash }}</p></div>
            <span>{{ dash }}</span>
          </div>
          <div *ngFor="let session of sessions()" class="history-row">
            <div><p class="menu-row-title">{{ session.device }}</p><p class="meta">{{ session.started }}</p></div>
            <span class="badge badge-ok">{{ s['profile.sessions.active'] }}</span>
          </div>
        </div>
      </section>
    </div>

    <section class="st-panel" style="margin-top: var(--space-16);">
      <div class="st-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">security</span>{{ s['profile.sessions.title'] }}</h2>
      </div>
      <div class="st-panel-body">
        <tohfa-customer-state *ngIf="state() === 'loading'" kind="loading"></tohfa-customer-state>
        <tohfa-customer-state *ngIf="state() === 'error'" kind="error" [message]="loadError()" (retry)="load()"></tohfa-customer-state>
        <tohfa-customer-state *ngIf="state() === 'ready' && sessions().length === 0" kind="empty" icon="devices" [title]="s['profile.sessions.empty']"></tohfa-customer-state>
        <ng-container *ngIf="state() === 'ready' && sessions().length > 0">
          <p class="note" style="margin-top: 0;">{{ s['profile.sessions.note'] }}</p>
          <div class="sessions">
            <section *ngFor="let session of sessions()" class="card">
              <dl class="pairs">
                <div><dt>{{ s['profile.sessions.device'] }}</dt><dd>{{ session.device }}</dd></div>
                <div><dt>{{ s['profile.sessions.lastActive'] }}</dt><dd>{{ session.lastActive ?? dash }}</dd></div>
                <div><dt>{{ s['profile.sessions.started'] }}</dt><dd>{{ session.started }}</dd></div>
                <div><dt>{{ s['profile.sessions.expires'] }}</dt><dd>{{ session.expires }}</dd></div>
                <div><dt>{{ s['profile.sessions.ip'] }}</dt><dd>{{ session.ip ?? dash }}</dd></div>
                <div><dt>{{ s['profile.sessions.userAgent'] }}</dt><dd>{{ session.userAgent ?? dash }}</dd></div>
              </dl>
            </section>
          </div>
        </ng-container>
      </div>
    </section>

    <div class="st-footer-bar end">
      <button type="button" class="btn btn-danger" (click)="confirmLogout.set(true)">
        <span class="material-symbols-outlined" aria-hidden="true">logout</span>
        {{ s['profile.sessions.logout'] }}
      </button>
    </div>

    <tohfa-settings-confirm
      *ngIf="confirmLogout()"
      icon="logout"
      [title]="s['profile.sessions.logout']"
      [message]="s['profile.sessions.logout.message']"
      [confirmLabel]="s['profile.sessions.logout.confirm']"
      [destructive]="true"
      (cancelled)="confirmLogout.set(false)"
      (confirmed)="logout()"
    ></tohfa-settings-confirm>
  `,
})
export class SettingsSessionsComponent implements OnInit {
  private readonly store = inject(SettingsStore);
  private readonly api = inject(SettingsService);
  private readonly destroyRef = inject(DestroyRef);
  readonly s = SETTINGS_STRINGS;
  readonly dash = NO_VALUE;

  readonly sessions = signal<SessionRowView[]>([]);
  readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  private readonly loadErr = signal<unknown>(null);
  readonly loadError = computed(() => errorMessage(this.loadErr()));
  readonly remembered = signal(true);
  readonly confirmLogout = signal(false);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.state.set('loading');
    this.api
      .sessions()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          const now = new Date();
          this.sessions.set((rows ?? []).map((row) => toSessionRow(row, now)));
          this.state.set('ready');
        },
        error: (err: unknown) => {
          this.loadErr.set(err);
          this.state.set('error');
        },
      });
  }

  logout(): void {
    this.confirmLogout.set(false);
    this.store.logout();
  }
}
