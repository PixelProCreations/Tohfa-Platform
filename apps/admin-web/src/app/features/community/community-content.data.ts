/**
 * Signal-backed read / write state for the content screens: the web stand-ins for mobile's
 * useNumberedList (paged lists), useContentItem (one item from whichever of the four resources)
 * and the publish / review mutations. Decisions stay in community-content.logic.ts.
 *
 * Every write here is only ever fired by an explicit user action in a view, after the same
 * permission check mobile makes; nothing writes on load.
 */
import { computed, signal } from '@angular/core';
import { map, type Observable, type Subscription } from 'rxjs';
import { nextPageNumber } from './community-content.logic';
import { contentTypeOf, type ContentDto, type ContentKind } from './community.logic';
import type { CommunityService } from './community.service';
import type { NumberedPage } from './community.types';

/** A page-numbered list (mobile useNumberedList): first page on reload(), more on loadMore(). */
export class PagedList<T> {
  readonly items = signal<T[]>([]);
  /** The server's `total` from the first page; undefined until it answers. */
  readonly total = signal<number | undefined>(undefined);
  /** The first page is in flight. */
  readonly loading = signal(false);
  readonly loadingMore = signal(false);
  readonly error = signal<unknown>(null);
  private readonly next = signal<number | undefined>(undefined);
  private readonly answered = signal(false);
  readonly hasMore = computed(() => this.next() !== undefined);
  /** Every page is in (countLoadedWhere's `complete`). */
  readonly allPagesLoaded = computed(() => this.answered() && this.next() === undefined);
  private sub: Subscription | undefined;

  constructor(private readonly fetchPage: (page: number) => Observable<NumberedPage<T>>) {}

  reload(): void {
    this.sub?.unsubscribe();
    this.items.set([]);
    this.total.set(undefined);
    this.next.set(undefined);
    this.answered.set(false);
    this.error.set(null);
    this.loadingMore.set(false);
    this.loading.set(true);
    this.sub = this.fetchPage(1).subscribe({
      next: (page) => {
        this.items.set(page.items);
        this.total.set(page.total);
        this.next.set(nextPageNumber(page));
        this.answered.set(true);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(err);
        this.loading.set(false);
      },
    });
  }

  loadMore(): void {
    const page = this.next();
    if (page === undefined || this.loading() || this.loadingMore()) return;
    this.loadingMore.set(true);
    this.sub = this.fetchPage(page).subscribe({
      next: (p) => {
        this.items.update((rows) => [...rows, ...p.items]);
        this.next.set(nextPageNumber(p));
        this.loadingMore.set(false);
      },
      error: (err: unknown) => {
        this.error.set(err);
        this.loadingMore.set(false);
      },
    });
  }

  /** Forget everything without asking (a denied or hidden list). */
  clear(): void {
    this.sub?.unsubscribe();
    this.items.set([]);
    this.total.set(undefined);
    this.next.set(undefined);
    this.answered.set(false);
    this.error.set(null);
    this.loading.set(false);
    this.loadingMore.set(false);
  }

  destroy(): void {
    this.sub?.unsubscribe();
  }
}

/** GET the item from the resource its kind names, tagged with that kind. */
export function fetchContent(api: CommunityService, kind: ContentKind, id: string): Observable<ContentDto> {
  switch (kind) {
    case 'article':
      return api.getArticle(id).pipe(map((dto): ContentDto => ({ kind: 'article', dto })));
    case 'video':
      return api.getVideo(id).pipe(map((dto): ContentDto => ({ kind: 'video', dto })));
    case 'training':
      return api.getTraining(id).pipe(map((dto): ContentDto => ({ kind: 'training', dto })));
    case 'group':
      return api.getGroup(id).pipe(map((dto): ContentDto => ({ kind: 'group', dto })));
  }
}

/**
 * One opened item with its publish and review writes (mobile useContentItem + the three
 * useUpdateLearning* hooks + useReviewActions). After a write settles the item is read again, as
 * mobile's mutation invalidation refetches it.
 */
export class ContentItemState {
  readonly content = signal<ContentDto | undefined>(undefined);
  readonly loading = signal(false);
  readonly error = signal<unknown>(null);
  readonly publishing = signal(false);
  readonly publishError = signal<unknown>(null);
  readonly reviewing = signal(false);
  readonly reviewError = signal<unknown>(null);
  private sub: Subscription | undefined;
  private kind: ContentKind | undefined;
  private id: string | undefined;

  constructor(private readonly api: CommunityService) {}

  /** Mobile `asked`: only with the permission, a kind and an id. */
  load(kind: ContentKind | undefined, id: string | undefined, allowed: boolean): void {
    this.kind = kind;
    this.id = id;
    this.reload(allowed);
  }

  reload(allowed = true): void {
    this.sub?.unsubscribe();
    this.error.set(null);
    if (!allowed || this.kind === undefined || this.id === undefined) {
      this.content.set(undefined);
      this.loading.set(false);
      return;
    }
    this.loading.set(this.content() === undefined);
    this.sub = fetchContent(this.api, this.kind, this.id).subscribe({
      next: (c) => {
        this.content.set(c);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(err);
        this.loading.set(false);
      },
    });
  }

  /** PATCH isPublished on the item's own resource; a group has none (publishAction disables it). */
  publish(next: boolean, onSuccess: () => void): void {
    const item = this.content();
    if (item === undefined || item.kind === 'group' || this.publishing()) return;
    const body = { isPublished: next };
    const write: Observable<unknown> =
      item.kind === 'video'
        ? this.api.updateVideo(item.dto.id, body)
        : item.kind === 'training'
          ? this.api.updateTraining(item.dto.id, body)
          : this.api.updateArticle(item.dto.id, body);
    this.publishing.set(true);
    this.publishError.set(null);
    write.subscribe({
      next: () => {
        this.publishing.set(false);
        onSuccess();
        this.reload();
      },
      error: (err: unknown) => {
        this.publishing.set(false);
        this.publishError.set(err);
      },
    });
  }

  /** POST submit-review (learning.admin.manage) or review (learning.content.review). */
  review(decision: 'submit' | 'APPROVED' | 'REJECTED', onSuccess: () => void): void {
    const item = this.content();
    if (item === undefined || this.reviewing()) return;
    const type = contentTypeOf(item.kind);
    const write =
      decision === 'submit' ? this.api.submitForReview(type, item.dto.id) : this.api.review(type, item.dto.id, { status: decision });
    this.reviewing.set(true);
    this.reviewError.set(null);
    write.subscribe({
      next: () => {
        this.reviewing.set(false);
        onSuccess();
        this.reload();
      },
      error: (err: unknown) => {
        this.reviewing.set(false);
        this.reviewError.set(err);
      },
    });
  }

  destroy(): void {
    this.sub?.unsubscribe();
  }
}
