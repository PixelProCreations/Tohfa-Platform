/**
 * In-module navigation for Community & Knowledge: the web replacement for mobile's
 * CommunityKnowledgeFlow stack. The whole navigation state lives in the `/community` query params
 * (see community.logic.ts "views"), so a reload or a shared link reopens the same screen.
 *
 * Views read their parameters from the signals here, never from @Inputs, and move with `go()`.
 * `back()` is the browser's Back while there is in-app history (like mobile's stack pop), and the
 * view's `parentView` otherwise (a deep link or reload); Back from `home` leaves the module.
 *
 * It also caches the signed-in admin's name (mobile useMyAdminAccount): the author of new
 * articles and videos. A form calls `loadAuthor()` (idempotent: one GET /auth/me per session) and
 * reads the `authorName` signal, which is undefined until the answer arrives and stays undefined
 * on failure; the forms then report `community.gap.author.unknown` and send nothing.
 */
import { Location } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationStart, Router, type Params } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import {
  communityQueryParams,
  parentView,
  parseCommunityView,
  parseContentKind,
  parseCreateContentType,
  type CommunityNavTarget,
  type CommunityView,
  type ContentKind,
  type CreateContentType,
} from './community.logic';
import { CommunityService } from './community.service';

/** A query param as a non-empty string, else undefined. */
function textParam(params: Params, key: string): string | undefined {
  const value: unknown = params[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

@Injectable({ providedIn: 'root' })
export class CommunityNav {
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly api = inject(CommunityService);

  /** Navigations inside /community since the module was entered; > 0 means Back has somewhere to go. */
  private depth = 0;

  /** The current URL's query params (the root snapshot, so it works from any injector). */
  private readonly params = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map(() => this.currentParams()),
      startWith(this.currentParams()),
    ),
    { initialValue: this.currentParams() },
  );

  readonly view = computed<CommunityView>(() => parseCommunityView(this.params()['view']));
  readonly kind = computed<ContentKind | undefined>(() => parseContentKind(this.params()['kind']));
  readonly id = computed<string | undefined>(() => textParam(this.params(), 'id'));
  readonly community = computed<string | undefined>(() => textParam(this.params(), 'community'));
  readonly question = computed<string | undefined>(() => textParam(this.params(), 'question'));
  readonly type = computed<CreateContentType>(() => parseCreateContentType(this.params()['type']));
  readonly edit = computed<boolean>(() => this.params()['edit'] === '1');

  private readonly author = signal<string | undefined>(undefined);
  private authorRequested = false;
  /** The signed-in admin's full name; undefined until loadAuthor() has an answer. */
  readonly authorName = this.author.asReadonly();

  /**
   * A header title a view sets once its data has loaded (mobile draws the opened item's title on
   * the content screens); null means the host shows the view's catalogue title. Cleared on every
   * navigation so a title never outlives its view.
   */
  readonly titleOverride = signal<string | null>(null);

  constructor() {
    this.router.events
      .pipe(filter((e): e is NavigationStart => e instanceof NavigationStart))
      .subscribe(() => this.titleOverride.set(null));
    // Browser Back / Forward (and our own Location.back()) pop one in-app step.
    this.router.events
      .pipe(filter((e): e is NavigationStart => e instanceof NavigationStart && e.navigationTrigger === 'popstate'))
      .subscribe(() => {
        if (this.depth > 0) this.depth -= 1;
      });
  }

  /** Open `target` inside the module. */
  go(target: CommunityNavTarget, replaceUrl = false): void {
    if (!replaceUrl) this.depth += 1;
    void this.router.navigate(['/community'], { queryParams: communityQueryParams(target), replaceUrl });
  }

  /** Mobile's header Back. */
  back(): void {
    if (this.depth > 0) {
      this.location.back();
      return;
    }
    const parent = parentView(this.view());
    if (parent === null) {
      void this.router.navigate(['/dashboard']);
      return;
    }
    void this.router.navigate(['/community'], { queryParams: communityQueryParams({ view: parent }), replaceUrl: true });
  }

  /** Called by the host when the module is (re)entered from outside, so stale history is not reused. */
  resetHistory(): void {
    this.depth = 0;
  }

  /** Loads the signed-in admin's name once (GET /auth/me); later calls do nothing. */
  loadAuthor(): void {
    if (this.authorRequested) return;
    this.authorRequested = true;
    this.api.me().subscribe({
      next: (me) => this.author.set(typeof me.fullName === 'string' && me.fullName.trim() !== '' ? me.fullName.trim() : undefined),
      // A failure leaves it undefined (no retry loop); a reload tries again.
      error: () => this.author.set(undefined),
    });
  }

  private currentParams(): Params {
    return this.router.parseUrl(this.router.url).queryParams;
  }
}
