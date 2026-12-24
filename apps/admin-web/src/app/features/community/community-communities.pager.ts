/**
 * A numbered-page list held in signals: the web stand-in for mobile's useNumberedList (items,
 * total, hasMore, allPagesLoaded, loadMore, refresh). Decisions are the pure helpers in
 * community-communities.logic.ts; this class only sequences requests.
 *
 * `reset(fetch)` cancels whatever is in flight and starts again from page 1 with the new request
 * (a changed search or filter); `reset(null)` clears it without fetching (a denied or skipped
 * read, mobile `enabled: false`). Call `destroy()` from the owning view's ngOnDestroy.
 */
import { computed, signal } from '@angular/core';
import type { Observable, Subscription } from 'rxjs';
import { mergePage, pagerComplete, pagerHasMore } from './community-communities.logic';
import type { NumberedPage } from './community.types';

export type PageFetch<T> = (page: number) => Observable<NumberedPage<T>>;

export class NumberedPager<T> {
  readonly items = signal<T[]>([]);
  readonly total = signal<number | undefined>(undefined);
  readonly loading = signal(false);
  readonly error = signal<unknown>(null);
  readonly hasMore = computed(() => pagerHasMore(this.items().length, this.total()));
  readonly allPagesLoaded = computed(() => pagerComplete(this.items().length, this.total()));

  private fetch: PageFetch<T> | null = null;
  private page = 0;
  private sub: Subscription | undefined;

  reset(fetch: PageFetch<T> | null): void {
    this.sub?.unsubscribe();
    this.fetch = fetch;
    this.page = 0;
    this.items.set([]);
    this.total.set(undefined);
    this.error.set(null);
    this.loading.set(false);
    if (fetch !== null) this.next();
  }

  /** Mobile's onEndReached / "Load more". */
  loadMore(): void {
    if (this.loading() || !this.hasMore()) return;
    this.next();
  }

  /** Retry after an error: the same request from page 1. */
  refresh(): void {
    this.reset(this.fetch);
  }

  destroy(): void {
    this.sub?.unsubscribe();
  }

  private next(): void {
    const fetch = this.fetch;
    if (fetch === null) return;
    const page = this.page + 1;
    this.loading.set(true);
    this.error.set(null);
    this.sub = fetch(page).subscribe({
      next: (res) => {
        const merged = mergePage(this.items(), res);
        this.page = page;
        this.items.set(merged.items);
        this.total.set(merged.total);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(err);
        this.loading.set(false);
      },
    });
  }
}
