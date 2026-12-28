/**
 * Navigation inside `/inputs-pest`: the web form of the mobile InputsPestManagementFlow, whose whole state is in the
 * query params (inputs-pest-views.logic.ts). Like mobile, Back always opens the view's parent, never an earlier form;
 * the browser's own Back still walks the history.
 */
import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, type Params } from '@angular/router';
import { filter, map } from 'rxjs';
import { inputsPestQueryParams, parentView, parseInputsPestView, type InputsPestTarget, type InputsPestView } from './inputs-pest-views.logic';

function text(params: Params, key: string): string | undefined {
  const value: unknown = params[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

@Injectable({ providedIn: 'root' })
export class InputsPestNav {
  private readonly router = inject(Router);

  private readonly params = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map(() => this.currentParams()),
    ),
    { initialValue: this.currentParams() },
  );

  readonly target = computed<InputsPestTarget>(() => {
    const p = this.params();
    return { view: parseInputsPestView(text(p, 'view')), id: text(p, 'id') };
  });
  readonly view = computed(() => this.target().view);
  readonly id = computed(() => this.target().id);

  go(view: InputsPestView, id?: string, replaceUrl = false): void {
    void this.router.navigate(['/inputs-pest'], { queryParams: inputsPestQueryParams({ view, id }), replaceUrl });
  }

  back(): void {
    const parent = parentView(this.view());
    if (parent === null) void this.router.navigate(['/dashboard']);
    else this.go(parent, undefined, true);
  }

  /** Back for the end of a save: does nothing if another view was opened before the answer came. */
  backFromHere(): () => void {
    const here = this.target();
    return () => {
      if (this.target() === here) this.back();
    };
  }

  private currentParams(): Params {
    return this.router.parseUrl(this.router.url).queryParams;
  }
}
