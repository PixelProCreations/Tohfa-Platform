/** Navigation inside `/reports`: the view is in the query params, so a reload reopens it. Back opens the parent, as on mobile. */
import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, type Params } from '@angular/router';
import { filter, map } from 'rxjs';
import { financeQueryParams } from '../finance/finance-views.logic';
import { parentTarget, parseReportsView, reportsQueryParams, type ReportsTarget } from './reports-views.logic';

@Injectable({ providedIn: 'root' })
export class ReportsNav {
  private readonly router = inject(Router);

  private readonly params = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map(() => this.currentParams()),
    ),
    { initialValue: this.currentParams() },
  );

  readonly target = computed<ReportsTarget>(() => {
    const params = this.params();
    const view: unknown = params['view'];
    return { view: parseReportsView(typeof view === 'string' ? view : undefined), from: params['from'] === 'builder' ? 'builder' : undefined };
  });
  readonly view = computed(() => this.target().view);

  go(target: ReportsTarget): void {
    void this.router.navigate(['/reports'], { queryParams: reportsQueryParams(target) });
  }

  /** Replaces the entry: a form already sent must not be reopened by the browser's Back. */
  replace(target: ReportsTarget): void {
    void this.router.navigate(['/reports'], { queryParams: reportsQueryParams(target), replaceUrl: true });
  }

  back(): void {
    const parent = parentTarget(this.target());
    if (parent === null) void this.router.navigate(['/dashboard']);
    else this.go(parent);
  }

  /** The P&L statement is the Finance module's; its Back returns here. */
  profitLoss(): void {
    void this.router.navigate(['/payouts'], { queryParams: financeQueryParams({ view: 'profit-loss', from: 'reports' }) });
  }

  private currentParams(): Params {
    return this.router.parseUrl(this.router.url).queryParams;
  }
}
