/**
 * Navigation inside `/pricing`: the web form of the mobile PricingFlow, whose whole state is in the query params
 * (pricing-views.logic.ts). Like mobile, Back always opens the view's parent; the browser's own Back still walks the
 * history.
 */
import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, type Params } from '@angular/router';
import { filter, map } from 'rxjs';
import { parentTarget, parseGrade, parseOrigin, parsePricingView, pricingQueryParams, type PricingTarget } from './pricing-views.logic';

function text(params: Params, key: string): string | undefined {
  const value: unknown = params[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

@Injectable({ providedIn: 'root' })
export class PricingNav {
  private readonly router = inject(Router);

  private readonly params = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map(() => this.currentParams()),
    ),
    { initialValue: this.currentParams() },
  );

  readonly target = computed<PricingTarget>(() => {
    const p = this.params();
    return {
      view: parsePricingView(text(p, 'tab')),
      cropId: text(p, 'cropId'),
      grade: parseGrade(text(p, 'grade')),
      from: parseOrigin(text(p, 'from')),
    };
  });
  readonly view = computed(() => this.target().view);

  go(target: PricingTarget): void {
    void this.router.navigate(['/pricing'], { queryParams: pricingQueryParams(target) });
  }

  back(): void {
    const parent = parentTarget(this.target());
    if (parent === null) void this.router.navigate(['/dashboard']);
    else this.go(parent);
  }

  private currentParams(): Params {
    return this.router.parseUrl(this.router.url).queryParams;
  }
}
