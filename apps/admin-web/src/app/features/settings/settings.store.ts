/**
 * State the Settings screens share, provided by the host (SettingsComponent): the URL-driven
 * navigation (mobile ProfileFlow's stack, as `?view=&from=`), the signed-in account
 * (GET /auth/me) and the two ways out of the session.
 */
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { RbacService } from '../../core/rbac.service';
import { roleLabel, isAdminRoleCode, settingsBackTarget, type CurrentUserDto, type SettingsView } from './settings.logic';
import { SettingsService } from './settings.service';
import { SETTINGS_STRINGS } from './settings.strings';

export type LoadState = 'idle' | 'loading' | 'ready' | 'error';

@Injectable()
export class SettingsStore {
  private readonly router = inject(Router);
  private readonly api = inject(SettingsService);
  private readonly auth = inject(AuthService);
  private readonly rbac = inject(RbacService);

  readonly view = signal<SettingsView>('hub');
  readonly from = signal<SettingsView | null>(null);

  readonly me = signal<CurrentUserDto | undefined>(undefined);
  readonly meState = signal<LoadState>('idle');
  readonly meError = signal<unknown>(null);

  /** A one-button notice (mobile Alert.alert); `then` runs when it is dismissed. */
  readonly notice = signal<{ title: string; body: string; then?: () => void } | null>(null);

  /** The active role's label, for the account line (display only; nothing is authorised by it). */
  readonly roleText = computed(() => {
    const role = this.auth.activeRole();
    return isAdminRoleCode(role) ? roleLabel(role) : '';
  });

  /**
   * Mobile's Super Admin host passes "Super Admin · All Warehouses". The Super Admin is the role
   * holding system.config.manage (docs/rbac.json), so the matrix decides, not a role check.
   */
  readonly accountLabel = computed(() => {
    const role = this.roleText();
    return this.rbac.can('system.config.manage') ? `${role} · ${SETTINGS_STRINGS['settings.account.scopeAll']}` : role;
  });

  can(code: string): boolean {
    return this.rbac.can(code);
  }

  go(view: SettingsView, from: SettingsView | null = null): void {
    const queryParams: Record<string, string> = {};
    if (view !== 'hub') queryParams['view'] = view;
    if (from !== null) queryParams['from'] = from;
    void this.router.navigate(['/settings'], { queryParams });
  }

  back(): void {
    const target = settingsBackTarget(this.view(), this.from());
    if (target === null) void this.router.navigate(['/dashboard']);
    else this.go(target);
  }

  loadMe(force = false): void {
    if (!force && (this.meState() === 'loading' || this.meState() === 'ready')) return;
    this.meState.set('loading');
    this.meError.set(null);
    this.api.me().subscribe({
      next: (me) => {
        this.me.set(me);
        this.meState.set('ready');
      },
      error: (err: unknown) => {
        this.meError.set(err);
        this.meState.set('error');
      },
    });
  }

  /**
   * Sign out: POST /auth/logout revokes this session's refresh token; the local sign-out proceeds
   * whatever it answers (mobile logout(): the refresh token expires on its own).
   */
  logout(): void {
    this.api.logout().subscribe({ next: () => this.auth.logout(), error: () => this.auth.logout() });
  }

  /** After a password change the server already revoked every session: only clear locally. */
  signOutLocally(): void {
    this.auth.logout();
  }
}
