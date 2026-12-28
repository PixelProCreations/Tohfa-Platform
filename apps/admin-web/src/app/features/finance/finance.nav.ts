/**
 * Navigation inside `/payouts`: the web form of the mobile FinanceManagementFlow, whose whole state is in the query
 * params (finance-views.logic.ts). Like mobile, Back always opens the view's parent; the browser's own Back still walks
 * the history.
 */
import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, type Params } from '@angular/router';
import { filter, map } from 'rxjs';
import { financeQueryParams, parentTarget, parseFinanceOrigin, parseFinanceView, type FinanceTarget } from './finance-views.logic';

function text(params: Params, key: string): string | undefined {
  const value: unknown = params[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

@Injectable({ providedIn: 'root' })
export class FinanceNav {
  private readonly router = inject(Router);

  private readonly params = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map(() => this.currentParams()),
    ),
    { initialValue: this.currentParams() },
  );

  readonly target = computed<FinanceTarget>(() => {
    const p = this.params();
    return { view: parseFinanceView(text(p, 'tab')), id: text(p, 'id'), item: text(p, 'item'), from: parseFinanceOrigin(text(p, 'from')) };
  });
  readonly view = computed(() => this.target().view);

  go(target: FinanceTarget): void {
    void this.router.navigate(['/payouts'], { queryParams: financeQueryParams(target) });
  }

  /** Replaces the entry: the view left behind must not be reopened by the browser's Back (a form already sent). */
  replace(target: FinanceTarget): void {
    void this.router.navigate(['/payouts'], { queryParams: financeQueryParams(target), replaceUrl: true });
  }

  back(): void {
    const target = this.target();
    const parent = parentTarget(target);
    if (parent === null) void this.router.navigate([target.from === 'reports' ? '/reports' : '/dashboard']);
    else this.go(parent);
  }

  /** Purchase & Sales is its own module, as SalesFlow is on mobile. */
  purchases(): void {
    void this.router.navigate(['/purchases']);
  }

  /** The live reports hub, where mobile's "create export" button goes. */
  reportsHub(): void {
    void this.router.navigate(['/reports']);
  }

  /** The customer's wallet and the cash top-up live in Customers Management; one flow, one place that moves money. */
  customerWallet(customerId: string, view: 'customer_wallet' | 'cash_topup' = 'customer_wallet'): void {
    void this.router.navigate(['/customers'], { queryParams: { view, id: customerId, ...(view === 'cash_topup' ? { src: 'wallet' } : {}) } });
  }

  private currentParams(): Params {
    return this.router.parseUrl(this.router.url).queryParams;
  }
}
