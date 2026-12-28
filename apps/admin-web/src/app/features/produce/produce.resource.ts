/**
 * Small view helpers: one GET as signals, a debounced search signal, and reading an input event.
 *
 * A Resource keeps the last answer while the SAME request is refetched (so a list does not blink after a save), but
 * drops it as soon as the key changes, so one month's or zone's figures are never shown under another's heading. A
 * slower, older answer can never replace a newer one: load() cancels the request in flight.
 */
import { DestroyRef, inject, signal, type Signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { debounceTime, distinctUntilChanged, map, type Observable, type Subscription } from 'rxjs';

export class Resource<T> {
  private readonly value = signal<T | undefined>(undefined);
  private readonly failure = signal<unknown>(null);
  private readonly busy = signal(false);
  private request: (() => Observable<T>) | null = null;
  private key: string | null = null;
  private sub: Subscription | undefined;

  readonly data = this.value.asReadonly();
  /** The failure of the last request, or null. A view shows it only while there is no data. */
  readonly error = this.failure.asReadonly();
  readonly loading = this.busy.asReadonly();

  /** Call in an injection context: the request in flight is cancelled with the owner. */
  constructor() {
    inject(DestroyRef).onDestroy(() => this.sub?.unsubscribe());
  }

  load(key: string, request: () => Observable<T>): void {
    if (key !== this.key) this.value.set(undefined);
    this.key = key;
    this.request = request;
    this.reload();
  }

  /** Loads only what has not been asked for yet (or failed). */
  ensure(key: string, request: () => Observable<T>): void {
    if (key === this.key && this.failure() === null) return;
    this.load(key, request);
  }

  reload(): void {
    if (this.request === null) return;
    this.sub?.unsubscribe();
    this.busy.set(true);
    this.failure.set(null);
    this.sub = this.request().subscribe({
      next: (value) => {
        this.value.set(value);
        this.busy.set(false);
      },
      error: (err: unknown) => {
        this.failure.set(err);
        this.busy.set(false);
      },
    });
  }

  /** Changes the loaded answer in place, e.g. to append a page. */
  update(change: (value: T) => T): void {
    const current = this.value();
    if (current !== undefined) this.value.set(change(current));
  }

  clear(): void {
    this.sub?.unsubscribe();
    this.request = null;
    this.key = null;
    this.value.set(undefined);
    this.failure.set(null);
    this.busy.set(false);
  }
}

const SEARCH_DEBOUNCE_MS = 300;

/** `source`, trimmed, once typing pauses. Call in an injection context. */
export function debouncedSearch(source: Signal<string>): Signal<string> {
  return toSignal(
    toObservable(source).pipe(
      debounceTime(SEARCH_DEBOUNCE_MS),
      map((text) => text.trim()),
      distinctUntilChanged(),
    ),
    { initialValue: '' },
  );
}

export function inputValue(event: Event): string {
  return (event.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value;
}
