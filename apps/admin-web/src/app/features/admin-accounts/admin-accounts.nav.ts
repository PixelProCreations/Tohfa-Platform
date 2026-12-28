/**
 * Navigation between Admin Accounts views. Mobile AdminAccountsFlow pushes routes on a stack; the
 * web writes `/admin-accounts?view=…&id=…` so Back is the browser's history and a reload reopens
 * the same view. navigate() refuses a view the caller's codes do not open (mobile navigate()).
 */
import { Location } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import {
  adminAccountsQueryParams,
  afterWriteView,
  canOpenAdminAccountsRoute,
  type AdminAccountsParams,
  type AdminAccountsRoute,
} from './admin-accounts-flow.logic';

@Injectable({ providedIn: 'root' })
export class AdminAccountsNav {
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly rbac = inject(RbacService);

  private readonly can = (code: string) => this.rbac.can(code);

  go(view: AdminAccountsRoute, params: AdminAccountsParams = {}, replaceUrl = false): void {
    if (!canOpenAdminAccountsRoute(view, this.can)) return;
    void this.router.navigate(['/admin-accounts'], { queryParams: adminAccountsQueryParams(view, params), replaceUrl });
  }

  /** Mobile back: pop one screen. With no in-app history (a pasted URL) the directory opens. */
  back(): void {
    const state = this.location.getState() as { navigationId?: number } | null;
    if (state?.navigationId !== undefined && state.navigationId > 1) this.location.back();
    else void this.router.navigate(['/admin-accounts'], { queryParams: adminAccountsQueryParams('directory') });
  }

  /** Mobile toDirectory: after a create or a zone edit, the directory (replacing the form). */
  toDirectory(): void {
    const view = afterWriteView(this.can);
    if (view === null) {
      this.back();
      return;
    }
    void this.router.navigate(['/admin-accounts'], { queryParams: adminAccountsQueryParams(view), replaceUrl: true });
  }
}
