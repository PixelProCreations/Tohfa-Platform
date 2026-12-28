/**
 * Mobile useAccountActor: what the BR-110 disable decision needs besides `can` — the signed-in
 * admin (GET /auth/me: id and role codes) and the server's role definitions (GET /roles, only
 * fetched with role.definition.view). Both are undefined / empty while loading, which
 * disableDecision treats as "do not offer" (fail closed). Loaded once per session; `refresh()`
 * re-reads them.
 */
import { Injectable, computed, inject, signal } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import type { RoleDefinitionDto } from './admin-accounts.api';
import type { ActorLike } from './admin-accounts-flow.logic';
import { ADMIN_ACCOUNT_CODES } from './admin-accounts.logic';
import { AdminAccountsService } from './admin-accounts.service';

@Injectable({ providedIn: 'root' })
export class AdminAccountsActor {
  private readonly api = inject(AdminAccountsService);
  private readonly rbac = inject(RbacService);

  readonly me = signal<ActorLike | undefined>(undefined);
  readonly roles = signal<readonly RoleDefinitionDto[]>([]);
  readonly rolesLoading = signal(false);
  readonly rolesError = signal<unknown>(null);
  readonly rolesAvailable = computed(() => this.rbac.can(ADMIN_ACCOUNT_CODES.roleView));

  private meRequested = false;
  private rolesRequested = false;

  /** Idempotent: one GET /auth/me and (with role.definition.view) one GET /roles. */
  load(): void {
    if (!this.meRequested) {
      this.meRequested = true;
      this.api.me().subscribe({
        next: (u) => this.me.set({ id: u.id, roles: (u.roles ?? []).map((r) => r.code) }),
        error: () => (this.meRequested = false),
      });
    }
    if (!this.rolesRequested && this.rolesAvailable()) this.loadRoles();
  }

  /** GET /roles again (the matrix's Retry). */
  refreshRoles(): void {
    if (this.rolesAvailable()) this.loadRoles();
  }

  private loadRoles(): void {
    this.rolesRequested = true;
    this.rolesLoading.set(true);
    this.rolesError.set(null);
    this.api.listRoles().subscribe({
      next: (res) => {
        this.roles.set(res.items ?? []);
        this.rolesLoading.set(false);
      },
      error: (err: unknown) => {
        this.rolesRequested = false;
        this.rolesError.set(err);
        this.rolesLoading.set(false);
      },
    });
  }
}
