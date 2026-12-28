/**
 * Navigation inside `/produce`: the web form of the mobile ProduceControlFlow stack. The whole state is in the query
 * params (produce-views.logic.ts). Back is the browser's Back while there is in-module history, else the view's parent
 * (a reload or a pasted link); Back from the calendar leaves the module.
 */
import { Location } from '@angular/common';
import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationStart, Router, type Params } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { parentTarget, parseProduceView, produceQueryParams, type ProduceTarget } from './produce-views.logic';

function text(params: Params, key: string): string | undefined {
  const value: unknown = params[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

@Injectable({ providedIn: 'root' })
export class ProduceNav {
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  /** Steps taken inside the module; > 0 means Back has somewhere to go. */
  private depth = 0;

  private readonly params = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map(() => this.currentParams()),
      startWith(this.currentParams()),
    ),
    { initialValue: this.currentParams() },
  );

  readonly target = computed<ProduceTarget>(() => {
    const p = this.params();
    const from = text(p, 'from');
    return {
      view: parseProduceView(text(p, 'view')),
      tab: text(p, 'tab'),
      id: text(p, 'id'),
      mode: text(p, 'mode') === 'view' ? 'view' : undefined,
      from: from === 'history' || from === 'breakdown' ? from : undefined,
    };
  });
  readonly view = computed(() => this.target().view);
  readonly id = computed(() => this.target().id);
  readonly tab = computed(() => this.target().tab);

  constructor() {
    this.router.events
      .pipe(filter((e): e is NavigationStart => e instanceof NavigationStart && e.navigationTrigger === 'popstate'))
      .subscribe(() => {
        if (this.depth > 0) this.depth -= 1;
      });
  }

  go(target: ProduceTarget, replaceUrl = false): void {
    if (!replaceUrl) this.depth += 1;
    void this.router.navigate(['/produce'], { queryParams: produceQueryParams(target), replaceUrl });
  }

  back(): void {
    if (this.depth > 0) {
      this.location.back();
      return;
    }
    const parent = parentTarget(this.target());
    if (parent === null) void this.router.navigate(['/dashboard']);
    else this.go(parent, true);
  }

  /** Back for the end of a save: does nothing if another view was opened before the answer came. */
  backFromHere(): () => void {
    const here = this.target();
    return () => {
      if (this.target() === here) this.back();
    };
  }

  /** The host calls this on entry, so history from an earlier visit is not reused. */
  resetHistory(): void {
    this.depth = 0;
  }

  private currentParams(): Params {
    return this.router.parseUrl(this.router.url).queryParams;
  }
}
