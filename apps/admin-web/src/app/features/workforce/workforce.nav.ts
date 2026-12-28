/**
 * Navigation between Workforce & Staff views. Mobile StaffFlow pushes routes on a stack; the web
 * writes `/workforce?view=…` so Back is the browser's history and a reload reopens the same view.
 * A view never navigates by building URLs itself: it calls go() with a WorkforceView and params.
 */
import { Location } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { workforceQueryParams, type WorkforceParams, type WorkforceView } from './workforce.logic';

@Injectable({ providedIn: 'root' })
export class WorkforceNav {
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  go(view: WorkforceView, params: WorkforceParams = {}, replaceUrl = false): void {
    void this.router.navigate(['/workforce'], { queryParams: workforceQueryParams(view, params), replaceUrl });
  }

  /** Mobile back: pop one screen. With no in-app history (a pasted URL) the hub opens instead. */
  back(): void {
    const state = this.location.getState() as { navigationId?: number } | null;
    if (state?.navigationId !== undefined && state.navigationId > 1) this.location.back();
    else this.go('hub');
  }

  /** An admin row of the merged list: the Admin Accounts module at that account's detail. */
  openAdminAccount(id: string): void {
    void this.router.navigate(['/admin-accounts'], { queryParams: { view: 'detail', id } });
  }
}
