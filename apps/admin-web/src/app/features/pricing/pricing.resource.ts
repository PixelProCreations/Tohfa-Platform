/** Two small request helpers: a cursor-paged list, and a write that owns its Idempotency-Key. */
import { DestroyRef, computed, inject, signal } from '@angular/core';
import { firstValueFrom, type Observable, type Subscription } from 'rxjs';
import { createIdempotencyKeyCache } from './pricing-idempotency.logic';
import type { CursorPage } from './pricing.types';

type FetchPage<T> = (cursor: string | undefined) => Observable<CursorPage<T>>;

/** Keeps what is shown while the SAME list is refetched, and drops it as soon as another one is asked for. */
export class PagedList<T> {
  private readonly rows = signal<readonly T[] | null>(null);
  private readonly cursor = signal<string | null>(null);
  private readonly failure = signal<unknown>(null);
  private readonly busy = signal(false);
  private fetch: FetchPage<T> | null = null;
  private sub: Subscription | undefined;

  readonly items = computed(() => this.rows() ?? []);
  /** False until the first page is in. */
  readonly loaded = computed(() => this.rows() !== null);
  readonly hasMore = computed(() => this.cursor() !== null);
  /** Every page is in: only then is a count of the rows the whole count. */
  readonly complete = computed(() => this.loaded() && !this.hasMore());
  readonly loading = this.busy.asReadonly();
  readonly error = this.failure.asReadonly();

  /** `all` follows every page, for a list that is counted or searched as a whole. Call in an injection context. */
  constructor(private readonly all = false) {
    inject(DestroyRef).onDestroy(() => this.sub?.unsubscribe());
  }

  load(fetch: FetchPage<T>): void {
    this.fetch = fetch;
    this.rows.set(null);
    this.reload();
  }

  reload(): void {
    this.cursor.set(null);
    this.request(undefined);
  }

  loadMore(): void {
    const next = this.cursor();
    if (next !== null && !this.busy()) this.request(next);
  }

  private request(cursor: string | undefined): void {
    if (this.fetch === null) return;
    this.sub?.unsubscribe();
    this.busy.set(true);
    this.failure.set(null);
    this.sub = this.fetch(cursor).subscribe({
      next: ({ items, page }) => {
        this.rows.update((rows) => (cursor === undefined ? items : [...(rows ?? []), ...items]));
        this.cursor.set(page.hasMore ? page.nextCursor : null);
        this.busy.set(false);
        if (this.all) this.loadMore();
      },
      error: (err: unknown) => {
        this.failure.set(err);
        this.busy.set(false);
      },
    });
  }
}

/**
 * One kind of money-moving write. A retry of the same request replays its Idempotency-Key; `finish` ends the action,
 * so the next one gets a new key. The failure stays until the next run or `finish`.
 */
export class KeyedWrite {
  private readonly keys = createIdempotencyKeyCache();
  private readonly busy = signal(false);
  private readonly failure = signal<unknown>(null);
  readonly pending = this.busy.asReadonly();
  readonly error = this.failure.asReadonly();

  async run<T>(fingerprint: string, send: (key: string) => Observable<T>): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
    this.busy.set(true);
    this.failure.set(null);
    try {
      return { ok: true, value: await firstValueFrom(send(this.keys.keyFor(fingerprint))) };
    } catch (error) {
      this.failure.set(error);
      return { ok: false, error };
    } finally {
      this.busy.set(false);
    }
  }

  finish(): void {
    this.keys.reset();
    this.failure.set(null);
  }
}
