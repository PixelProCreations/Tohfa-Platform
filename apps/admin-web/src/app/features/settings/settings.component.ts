/**
 * Settings host (`/settings?view=…&from=…`): the Super Admin mobile ProfileFlow
 * (origin/Dev apps/mobile/src/roles/admin/screens/warehouse/profile-settings/ProfileFlow.tsx,
 * role SUPER_ADMIN), one URL view per mobile route — see settings.logic SETTINGS_VIEWS.
 *
 *   hub              SettingsScreen (Settings & Profile)
 *   profile*         AdminProfileScreen views: main, edit, updated, security, change_password
 *   notifications    NotificationSettingsScreen          (live)
 *   bank_accounts    TohfaBankAccountManagementScreen    (live: GET/POST/PATCH /admin/platform-accounts, BR-331)
 *   security         SecurityScreen                      (navigation only)
 *   change_password  SettingsScreen inline password form (live)
 *   sessions         SessionSecurityScreen               (live)
 *   help             HelpSupportScreen                   (live)
 *   system           SystemSettingsFlow                  (audit log live; the rest dash/disabled)
 *   about*           AboutScreen and its legal pages     (static)
 *
 * Access: the route needs auth.principal.view_own; each view also needs the permission its
 * endpoint requires (settings.logic canOpenSettingsView), and a view the caller may not open
 * falls back to the hub. The API refuses the same requests independently.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { CustomerPageHeaderComponent } from '../customers/customers-parts.component';
import { BankAccountsComponent } from './bank/bank-accounts.component';
import { SystemSettingsFlowComponent } from './system/system-settings-flow.component';
import { canOpenSettingsView, parseSettingsView, type SettingsView } from './settings.logic';
import { SettingsAboutComponent } from './settings-about.component';
import { SettingsHelpComponent } from './settings-help.component';
import { SettingsHubComponent } from './settings-hub.component';
import { SettingsNotificationsComponent } from './settings-notifications.component';
import { SettingsNoticeComponent } from './settings-parts.component';
import { SettingsPasswordComponent } from './settings-password.component';
import { SettingsProfileComponent } from './settings-profile.component';
import { SettingsSecurityComponent, SettingsSessionsComponent } from './settings-security.component';
import { SettingsStore } from './settings.store';
import { SETTINGS_STRINGS, type SettingsStringKey } from './settings.strings';

interface HeaderSpec {
  titleKey: SettingsStringKey;
  subtitleKey?: SettingsStringKey;
  /** Subtitle is the account line ("Super Admin · All Warehouses"), as mobile's hub and password form. */
  accountSubtitle?: boolean;
  icon: string;
}

const HEADERS: Readonly<Record<Exclude<SettingsView, 'system' | 'bank_accounts'>, HeaderSpec>> = {
  hub: { titleKey: 'settings.title', accountSubtitle: true, icon: 'settings' },
  profile: { titleKey: 'adminProfile.title', subtitleKey: 'adminProfile.subtitle', icon: 'person' },
  profile_edit: { titleKey: 'adminProfile.action.edit', subtitleKey: 'adminProfile.edit.subtitle', icon: 'edit' },
  profile_updated: { titleKey: 'adminProfile.success.title', icon: 'check_circle' },
  profile_security: { titleKey: 'adminProfile.action.security', subtitleKey: 'adminProfile.security.subtitle', icon: 'shield' },
  profile_password: { titleKey: 'adminProfile.password.title', subtitleKey: 'adminProfile.security.subtitle', icon: 'key' },
  notifications: { titleKey: 'profile.notifications.title', icon: 'notifications' },
  security: { titleKey: 'profile.security.title', icon: 'shield' },
  change_password: { titleKey: 'settings.changePassword.title', accountSubtitle: true, icon: 'key' },
  sessions: { titleKey: 'profile.sessions.screenTitle', icon: 'devices' },
  help: { titleKey: 'profile.help.title', icon: 'help' },
  about: { titleKey: 'about.title', icon: 'info' },
  about_privacy: { titleKey: 'about.privacy', icon: 'verified_user' },
  about_terms: { titleKey: 'about.terms', icon: 'verified_user' },
  about_licenses: { titleKey: 'about.licenses', icon: 'verified_user' },
};

@Component({
  selector: 'tohfa-settings',
  standalone: true,
  imports: [
    CommonModule,
    CustomerPageHeaderComponent,
    SettingsHubComponent,
    SettingsProfileComponent,
    SettingsPasswordComponent,
    SettingsNotificationsComponent,
    SettingsSecurityComponent,
    SettingsSessionsComponent,
    SettingsHelpComponent,
    SettingsAboutComponent,
    SettingsNoticeComponent,
    SystemSettingsFlowComponent,
    BankAccountsComponent,
  ],
  providers: [SettingsStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        padding-bottom: var(--space-24);
      }
    `,
  ],
  template: `
    <ng-container [ngSwitch]="store.view()">
      <tohfa-system-settings-flow *ngSwitchCase="'system'" (exit)="store.go('hub')"></tohfa-system-settings-flow>
      <tohfa-bank-accounts *ngSwitchCase="'bank_accounts'" (exit)="store.go('hub')"></tohfa-bank-accounts>
      <ng-container *ngSwitchDefault>
        <tohfa-customer-page-header
          [title]="title()"
          [subtitle]="subtitle()"
          [icon]="header().icon"
          [backText]="s['settings.back']"
          (back)="store.back()"
        ></tohfa-customer-page-header>

        <ng-container [ngSwitch]="store.view()">
          <tohfa-settings-hub *ngSwitchCase="'hub'"></tohfa-settings-hub>
          <tohfa-settings-profile *ngSwitchCase="'profile'" view="profile"></tohfa-settings-profile>
          <tohfa-settings-profile *ngSwitchCase="'profile_edit'" view="profile_edit"></tohfa-settings-profile>
          <tohfa-settings-profile *ngSwitchCase="'profile_updated'" view="profile_updated"></tohfa-settings-profile>
          <tohfa-settings-profile *ngSwitchCase="'profile_security'" view="profile_security"></tohfa-settings-profile>
          <tohfa-settings-password *ngSwitchCase="'profile_password'" variant="profile"></tohfa-settings-password>
          <tohfa-settings-password *ngSwitchCase="'change_password'" variant="settings"></tohfa-settings-password>
          <tohfa-settings-notifications *ngSwitchCase="'notifications'"></tohfa-settings-notifications>
          <tohfa-settings-security *ngSwitchCase="'security'"></tohfa-settings-security>
          <tohfa-settings-sessions *ngSwitchCase="'sessions'"></tohfa-settings-sessions>
          <tohfa-settings-help *ngSwitchCase="'help'"></tohfa-settings-help>
          <tohfa-settings-about *ngSwitchCase="'about'" view="about"></tohfa-settings-about>
          <tohfa-settings-about *ngSwitchCase="'about_privacy'" view="about_privacy"></tohfa-settings-about>
          <tohfa-settings-about *ngSwitchCase="'about_terms'" view="about_terms"></tohfa-settings-about>
          <tohfa-settings-about *ngSwitchCase="'about_licenses'" view="about_licenses"></tohfa-settings-about>
        </ng-container>
      </ng-container>
    </ng-container>

    <tohfa-settings-notice
      *ngIf="store.notice() as n"
      [title]="n.title"
      [body]="n.body"
      (dismissed)="dismissNotice(n.then)"
    ></tohfa-settings-notice>
  `,
})
export class SettingsComponent implements OnInit {
  readonly store = inject(SettingsStore);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly s = SETTINGS_STRINGS;

  readonly header = computed(() => {
    const view = this.store.view();
    return view === 'system' || view === 'bank_accounts' ? HEADERS.hub : HEADERS[view];
  });
  readonly title = computed(() => {
    const spec = this.header();
    // Mobile titles the Super Admin hub "Settings & Profile"; system.config.manage marks that role in the matrix.
    if (this.store.view() === 'hub' && this.store.can('system.config.manage')) return this.s['settings.title.superAdmin'];
    return this.s[spec.titleKey];
  });
  readonly subtitle = computed(() => {
    const spec = this.header();
    if (spec.accountSubtitle === true) return this.store.accountLabel() || null;
    return spec.subtitleKey === undefined ? null : this.s[spec.subtitleKey];
  });

  ngOnInit(): void {
    this.route.queryParams.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const requested = parseSettingsView(params['view']);
      // Fail closed: a view the caller may not open renders the hub (the API would refuse it anyway).
      const view = canOpenSettingsView(requested, (code) => this.store.can(code)) ? requested : 'hub';
      const rawFrom = params['from'];
      this.store.view.set(view);
      this.store.from.set(typeof rawFrom === 'string' ? parseSettingsView(rawFrom) : null);
    });
  }

  dismissNotice(then: (() => void) | undefined): void {
    this.store.notice.set(null);
    if (then !== undefined) then();
  }
}
