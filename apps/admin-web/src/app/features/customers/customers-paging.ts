/**
 * One cursor-paged list for the customer detail screens (mobile useCustomersData's infinite
 * queries): first page on load(), "Load more ↓" appends the next page without repeating a row.
 * Errors become the worded message (customers.logic errorMessage); a stale page is dropped.
 */
import { signal, type DestroyRef } from '@angular/core';
import type { Observable, Subscription } from 'rxjs';
import type { CursorPage } from '../approvals/approvals.logic';
import { appendUnique, errorMessage } from './customers.logic';

export class PagedList<D, T> {
  readonly items = signal<T[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly hasMore = signal(false);
  readonly loadingMore = signal(false);
  readonly loadMoreError = signal<string | null>(null);

  private cursor: string | null = null;
  private generation = 0;
  private sub: Subscription | undefined;

  constructor(
    private readonly fetch: (cursor: string | undefined) => Observable<CursorPage<D>>,
    private readonly toRow: (dto: D) => T,
    private readonly keyOf: (row: T) => string,
    destroyRef: DestroyRef,
  ) {
    destroyRef.onDestroy(() => this.sub?.unsubscribe());
  }

  load(): void {
    const gen = ++this.generation;
    this.sub?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.loadMoreError.set(null);
    this.sub = this.fetch(undefined).subscribe({
      next: (page) => {
        if (gen !== this.generation) return;
        this.items.set(page.items.map(this.toRow));
        this.setPage(page);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        if (gen !== this.generation) return;
        this.items.set([]);
        this.hasMore.set(false);
        this.error.set(errorMessage(err));
        this.loading.set(false);
      },
    });
  }

  loadMore(): void {
    const cursor = this.cursor;
    if (cursor === null || this.loadingMore()) return;
    const gen = this.generation;
    this.loadingMore.set(true);
    this.loadMoreError.set(null);
    this.fetch(cursor).subscribe({
      next: (page) => {
        this.loadingMore.set(false);
        if (gen !== this.generation) return;
        this.items.set(appendUnique(this.items(), page.items.map(this.toRow), this.keyOf));
        this.setPage(page);
      },
      error: (err: unknown) => {
        this.loadingMore.set(false);
        if (gen === this.generation) this.loadMoreError.set(errorMessage(err));
      },
    });
  }

  private setPage(page: CursorPage<D>): void {
    this.cursor = page.page.nextCursor;
    this.hasMore.set(page.page.hasMore && page.page.nextCursor !== null);
  }
}
