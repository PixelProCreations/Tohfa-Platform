/**
 * Group Feed & Media section (mobile AdminGroupFeedSection.tsx + adminGroupMedia.ts, origin/Dev),
 * embedded in the content detail of a group. Everything here needs learning.admin.manage; the
 * caller passes `allowed` and without it nothing is requested or drawn (as mobile returns null).
 *
 *   list      GET  /admin/learning/groups/{id}/posts?page=1&limit=50 (one page, as mobile)
 *   post      POST /uploads/sign (GROUP_POST_MEDIA) -> PUT to the signed target -> POST .../posts
 *             with { body?, mediaUploadId? } (one photo / PDF, 10 MiB at most)
 *   delete    DELETE .../posts/{postId} after a confirm
 *   comments  GET .../posts/{postId}/comments when a post's replies are first opened;
 *             POST .../comments { body } to reply
 *
 * A photo opens in an in-page preview; a PDF opens its signed URL in a new tab (mobile Linking).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, Input, computed, inject, signal, type OnChanges } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, concatMap, defer, filter, last, map, of, tap } from 'rxjs';
import { errorMessage } from '../customers/customers.logic';
import {
  GROUP_MESSAGE_MAX_LENGTH,
  GROUP_POSTS_PAGE,
  authorInitials,
  buildGroupPostBody,
  canSendReply,
  canSubmitPost,
  commentAuthorLabel,
  commentsLabel,
  feedState,
  formatPostDate,
  isAdminAuthor,
  mediaPickMessage,
  postAfterComment,
  postAuthorLabel,
} from './community-groups.logic';
import { GROUP_MEDIA_ACCEPT, checkGroupMediaFile, isGroupMediaImage, signUploadBody } from './community-uploads.logic';
import { CommunityService } from './community.service';
import { COMMUNITY_STRINGS, ct } from './community.strings';
import type { AdminGroupPostCommentDto, AdminGroupPostDto } from './community.types';

@Component({
  selector: 'tohfa-ck-group-feed',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  styles: [
    `
      .gf-avatar { width: 34px; height: 34px; border-radius: var(--r-pill); display: inline-flex; align-items: center;
        justify-content: center; flex-shrink: 0; font-size: var(--fs-cap); font-weight: var(--fw-bold);
        background: var(--info-bg); color: var(--info); }
      .gf-avatar.admin { background: var(--tohfa-amber-tint); color: var(--tohfa-amber); }
      .gf-post { display: flex; flex-direction: column; gap: var(--space-10); }
      .gf-image { display: block; width: 100%; max-height: 320px; object-fit: cover; border-radius: var(--r-md);
        border: var(--border-card); padding: 0; cursor: zoom-in; background: var(--tohfa-page); }
      .gf-image img { width: 100%; max-height: 320px; object-fit: cover; display: block; border-radius: var(--r-md); }
      .gf-comments { border-top: 1px solid var(--tohfa-border); padding-top: var(--space-10); display: flex; flex-direction: column; gap: var(--space-8); }
      .gf-comment { background: var(--tohfa-page); border-radius: var(--r-xs); padding: var(--space-8); }
      .gf-preview img { max-width: 92vw; max-height: 85vh; display: block; }
      .gf-chip { display: flex; align-items: center; justify-content: space-between; gap: var(--space-8);
        background: var(--tohfa-amber-tint); border-radius: var(--r-sm); padding: var(--space-6) var(--space-10); }
    `,
  ],
  template: `
    <section *ngIf="allowed" class="ck-panel">
      <div class="ck-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">dynamic_feed</span>{{ s['community.groupFeed.sectionTitle'] }}</h2>
        <span class="badge badge-muted">{{ posts().length }}</span>
      </div>
      <div class="ck-panel-body stack">

      <div class="card stack">
        <textarea
          class="input"
          rows="3"
          [attr.maxlength]="maxLength"
          [placeholder]="s['community.groupFeed.composerPlaceholder']"
          [value]="draft()"
          [disabled]="posting()"
          (input)="draft.set($any($event.target).value)"
        ></textarea>
        <div *ngIf="pending() as file" class="gf-chip">
          <span class="name">{{ file.name }}</span>
          <button type="button" class="link-btn" [disabled]="posting()" (click)="pending.set(null)">{{ s['community.groupFeed.removeMedia'] }}</button>
        </div>
        <p *ngIf="progress() !== null" class="caption">{{ uploadingText() }}</p>
        <p *ngIf="actionError() as msg" class="error-text" role="alert">{{ msg }}</p>
        <div class="btn-row between">
          <label class="btn">
            <span class="material-symbols-outlined" aria-hidden="true">attach_file</span>
            <span>{{ s['community.groupFeed.attachMedia'] }}</span>
            <input class="ck-file-input" type="file" [accept]="accept" [disabled]="posting()" (change)="onPick($event)" />
          </label>
          <button type="button" class="btn btn-primary" [disabled]="!canPost()" [attr.aria-busy]="posting()" (click)="createPost()">
            {{ posting() ? s['community.groupFeed.sending'] : s['community.groupFeed.sendPost'] }}
          </button>
        </div>
      </div>

      <ng-container [ngSwitch]="state()">
        <div *ngSwitchCase="'loading'" class="state" role="status"><p class="state-subtitle">{{ s['community.groupFeed.loading'] }}</p></div>
        <div *ngSwitchCase="'error'" class="state" role="alert">
          <p class="error-text">{{ loadErrorText() }}</p>
          <button type="button" class="btn" (click)="load()">{{ s['community.groupFeed.retry'] }}</button>
        </div>
        <div *ngSwitchCase="'empty'" class="card"><p class="muted">{{ s['community.groupFeed.empty'] }}</p></div>
        <div *ngSwitchDefault class="stack">
          <article *ngFor="let p of posts(); trackBy: trackPost" class="card gf-post">
            <div class="row">
              <span class="gf-avatar" [class.admin]="isAdmin(p)" aria-hidden="true">{{ initials(p.authorName) }}</span>
              <div class="ck-row-main">
                <div class="row">
                  <span class="name">{{ authorLabel(p) }}</span>
                  <span class="badge" [ngClass]="isAdmin(p) ? 'badge-warn' : 'badge-info'">
                    {{ isAdmin(p) ? s['community.groupFeed.adminBadge'] : s['community.groupFeed.farmerBadge'] }}
                  </span>
                </div>
                <span class="meta">{{ when(p.createdAt) }}</span>
              </div>
              <button type="button" class="link-btn error-text" (click)="confirmDeleteId.set(p.id)">{{ s['community.groupFeed.deletePost'] }}</button>
            </div>

            <p *ngIf="p.body.trim().length > 0" class="body-text">{{ p.body }}</p>

            <ng-container *ngIf="p.media as media">
              <button *ngIf="isImage(media.mimeType); else doc" type="button" class="gf-image" (click)="previewUrl.set(media.url)">
                <img [src]="media.url" [alt]="s['community.groupFeed.openMedia']" />
              </button>
              <ng-template #doc>
                <a class="btn" [href]="media.url" target="_blank" rel="noopener noreferrer">
                  <span class="material-symbols-outlined" aria-hidden="true">description</span>
                  <span>{{ s['community.groupFeed.pdfAttachment'] }} · {{ s['community.groupFeed.openMedia'] }}</span>
                </a>
              </ng-template>
            </ng-container>

            <button type="button" class="link-btn" [attr.aria-expanded]="!!expanded()[p.id]" (click)="toggleComments(p.id)">
              <span class="material-symbols-outlined" aria-hidden="true">chat_bubble</span>
              <span>{{ repliesLabel(p.commentsCount) }}</span>
            </button>

            <div *ngIf="expanded()[p.id]" class="gf-comments">
              <p *ngIf="commentsLoading()[p.id]; else list" class="caption">{{ s['community.groupFeed.loading'] }}</p>
              <ng-template #list>
                <p *ngIf="(comments()[p.id] ?? []).length === 0" class="caption">{{ s['community.groupFeed.commentsEmpty'] }}</p>
                <div *ngFor="let c of comments()[p.id] ?? []" class="gf-comment">
                  <p class="bubble-author">{{ commentAuthor(c) }}</p>
                  <p class="bubble-text">{{ c.body }}</p>
                </div>
              </ng-template>
              <div class="row">
                <input
                  class="input"
                  type="text"
                  [attr.maxlength]="maxLength"
                  [placeholder]="s['community.groupFeed.replyPlaceholder']"
                  [value]="replyDrafts()[p.id] ?? ''"
                  (input)="setReply(p.id, $any($event.target).value)"
                />
                <button type="button" class="btn btn-primary" [disabled]="!canReply(p.id)" (click)="sendReply(p.id)">
                  {{ s['community.groupFeed.sendReply'] }}
                </button>
              </div>
            </div>
          </article>
        </div>
      </ng-container>
      </div>
    </section>

    <div *ngIf="previewUrl() as url" class="ck-overlay gf-preview" (click)="previewUrl.set(null)">
      <img [src]="url" [alt]="s['community.groupFeed.openMedia']" />
    </div>

    <div *ngIf="confirmDeleteId() !== null" class="ck-overlay" (click)="confirmDeleteId.set(null)">
      <div class="ck-dialog" role="dialog" aria-modal="true" aria-labelledby="gf-del-title" (click)="$event.stopPropagation()">
        <h2 id="gf-del-title">{{ s['community.groupFeed.deleteConfirmTitle'] }}</h2>
        <p>{{ s['community.groupFeed.deleteConfirmBody'] }}</p>
        <div class="btn-row">
          <button type="button" class="btn" (click)="confirmDeleteId.set(null)">{{ s['community.action.cancel'] }}</button>
          <button type="button" class="btn btn-danger" (click)="deletePost()">{{ s['community.groupFeed.deletePost'] }}</button>
        </div>
      </div>
    </div>
  `,
})
export class GroupFeedComponent implements OnChanges {
  @Input({ required: true }) groupId!: string;
  /** The caller holds learning.admin.manage (mobile canManageLearning). */
  @Input() allowed = false;

  private readonly api = inject(CommunityService);
  private readonly destroyRef = inject(DestroyRef);
  readonly s = COMMUNITY_STRINGS;
  readonly accept = GROUP_MEDIA_ACCEPT;
  readonly maxLength = GROUP_MESSAGE_MAX_LENGTH;

  readonly posts = signal<AdminGroupPostDto[]>([]);
  readonly loading = signal(false);
  readonly loadError = signal<unknown>(null);

  readonly draft = signal('');
  readonly pending = signal<File | null>(null);
  readonly progress = signal<number | null>(null);
  readonly posting = signal(false);
  readonly actionError = signal<string | null>(null);

  readonly expanded = signal<Record<string, boolean>>({});
  readonly comments = signal<Record<string, AdminGroupPostCommentDto[]>>({});
  readonly commentsLoading = signal<Record<string, boolean>>({});
  readonly replyDrafts = signal<Record<string, string>>({});
  readonly replySubmitting = signal<Record<string, boolean>>({});

  readonly previewUrl = signal<string | null>(null);
  readonly confirmDeleteId = signal<string | null>(null);

  readonly state = computed(() => feedState({ loading: this.loading(), error: this.loadError(), count: this.posts().length }));
  readonly canPost = computed(() => canSubmitPost(this.draft(), this.pending() !== null, this.posting()));
  readonly loadErrorText = computed(() => errorMessage(this.loadError()));
  readonly uploadingText = computed(() => ct('community.groupFeed.uploading', { pct: String(this.progress() ?? 0) }));

  private loadSub: Subscription | undefined;

  ngOnChanges(): void {
    this.load();
  }

  load(): void {
    this.loadSub?.unsubscribe();
    if (!this.allowed || !this.groupId) return;
    this.loading.set(true);
    this.loadError.set(null);
    this.loadSub = this.api
      .listGroupPosts(this.groupId, GROUP_POSTS_PAGE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.posts.set(page.items);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.loadError.set(err);
          this.loading.set(false);
        },
      });
  }

  onPick(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    this.actionError.set(null);
    if (file === undefined) return;
    const message = mediaPickMessage(checkGroupMediaFile(file));
    if (message !== null) {
      this.actionError.set(message);
      return;
    }
    this.pending.set(file);
  }

  createPost(): void {
    if (!this.canPost()) return;
    const file = this.pending();
    const text = this.draft();
    this.posting.set(true);
    this.actionError.set(null);
    const upload$ =
      file === null
        ? of<string | undefined>(undefined)
        : defer(() => {
            const body = signUploadBody('GROUP_POST_MEDIA', file);
            if (body === null) throw new Error('unsignable');
            this.progress.set(0);
            return this.api.signUpload(body);
          }).pipe(
            concatMap((target) =>
              this.api.putToSignedTarget(target, file).pipe(
                tap((step) => {
                  if (step.kind === 'progress') this.progress.set(step.pct);
                }),
                filter((step) => step.kind === 'done'),
                last(),
                map(() => target.id),
              ),
            ),
          );
    upload$
      .pipe(
        concatMap((mediaUploadId) => {
          const body = buildGroupPostBody(text, mediaUploadId);
          if (body === null) throw new Error('empty');
          return this.api.createGroupPost(this.groupId, body);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (created) => {
          this.posts.update((prev) => [created, ...prev]);
          this.draft.set('');
          this.pending.set(null);
          this.posting.set(false);
          this.progress.set(null);
        },
        error: (err: unknown) => {
          this.actionError.set(this.failText(err));
          this.posting.set(false);
          this.progress.set(null);
        },
      });
  }

  deletePost(): void {
    const postId = this.confirmDeleteId();
    if (postId === null) return;
    this.confirmDeleteId.set(null);
    this.api
      .deleteGroupPost(this.groupId, postId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.posts.update((prev) => prev.filter((p) => p.id !== postId)),
        error: (err: unknown) => this.actionError.set(this.failText(err)),
      });
  }

  toggleComments(postId: string): void {
    const next = !this.expanded()[postId];
    this.expanded.update((prev) => ({ ...prev, [postId]: next }));
    if (!next || this.comments()[postId] !== undefined) return;
    this.commentsLoading.update((prev) => ({ ...prev, [postId]: true }));
    this.api
      .listGroupPostComments(this.groupId, postId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.comments.update((prev) => ({ ...prev, [postId]: res.items }));
          this.commentsLoading.update((prev) => ({ ...prev, [postId]: false }));
        },
        error: (err: unknown) => {
          this.actionError.set(this.failText(err));
          this.commentsLoading.update((prev) => ({ ...prev, [postId]: false }));
        },
      });
  }

  setReply(postId: string, value: string): void {
    this.replyDrafts.update((prev) => ({ ...prev, [postId]: value }));
  }

  canReply(postId: string): boolean {
    return canSendReply(this.replyDrafts()[postId] ?? '', Boolean(this.replySubmitting()[postId]));
  }

  sendReply(postId: string): void {
    if (!this.canReply(postId)) return;
    const text = (this.replyDrafts()[postId] ?? '').trim();
    this.replySubmitting.update((prev) => ({ ...prev, [postId]: true }));
    this.actionError.set(null);
    this.api
      .createGroupPostComment(this.groupId, postId, text)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.comments.update((prev) => ({ ...prev, [postId]: [...(prev[postId] ?? []), created] }));
          this.posts.update((prev) => postAfterComment(prev, postId));
          this.replyDrafts.update((prev) => ({ ...prev, [postId]: '' }));
          this.replySubmitting.update((prev) => ({ ...prev, [postId]: false }));
        },
        error: (err: unknown) => {
          this.actionError.set(this.failText(err));
          this.replySubmitting.update((prev) => ({ ...prev, [postId]: false }));
        },
      });
  }

  /** Mobile: the mapped error, else the generic feed error. */
  private failText(err: unknown): string {
    const text = errorMessage(err);
    return text === '' ? ct('community.groupFeed.errorGeneric') : text;
  }

  isAdmin(p: AdminGroupPostDto): boolean {
    return isAdminAuthor(p.authorRole);
  }
  isImage(mimeType: string): boolean {
    return isGroupMediaImage(mimeType);
  }
  initials(name: string): string {
    return authorInitials(name);
  }
  authorLabel(p: AdminGroupPostDto): string {
    return postAuthorLabel(p);
  }
  commentAuthor(c: AdminGroupPostCommentDto): string {
    return commentAuthorLabel(c);
  }
  when(iso: string): string {
    return formatPostDate(iso);
  }
  repliesLabel(count: number): string {
    return commentsLabel(count);
  }
  trackPost(_index: number, p: AdminGroupPostDto): string {
    return p.id;
  }
}
