/**
 * BR-269: the "Cover photo" and "Photos" controls of Create / Edit Article (mobile
 * ArticlePhotosField.tsx + articleImageUpload.ts, origin/Dev). Every decision lives in
 * community-uploads.logic.ts (the reducers, checks and save fields) and community-forms.logic.ts;
 * this component draws them and runs the uploads.
 *
 * Each pick: a hidden `<input type=file accept=IMAGE_ACCEPT>` behind a labelled button ->
 * checkImageFile -> POST /v1/uploads/sign (purpose ARTICLE_IMAGE, which the server gates on
 * learning.admin.manage) -> PUT the bytes to the signed target with progress -> the target `id`
 * becomes `coverImageUploadId` / an entry of `imageUploadIds`.
 *
 * The form reads the result through `valueChange` (ArticlePhotosValue): whether a photo is still
 * uploading (Save waits) or failed (Save refuses), and the two save fields with their PATCH
 * semantics. Inputs are read once, at init: the form only draws this control once the edited
 * article is in hand (EditItemGate).
 *
 * Object URLs made for thumbnails are revoked when a photo is replaced or removed
 * (droppedLocalUris) and when the control goes away.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
  computed,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { switchMap, map } from 'rxjs';
import {
  ARTICLE_EXTRA_IMAGES_MAX,
  IMAGE_ACCEPT,
  UPLOAD_MAX_BYTES,
  articleGalleryReducer,
  checkImageFile,
  classifyUploadError,
  cropImageReducer,
  droppedLocalUris,
  galleryIsFull,
  galleryThumbUri,
  initialArticleGalleryState,
  initialCropImageState,
  previewUriOf,
  signUploadBody,
  type ArticleGalleryEvent,
  type ArticleGalleryItem,
  type ArticleGalleryState,
  type SingleImageEvent,
  type SingleImageState,
  type UploadErrorKind,
} from './community-uploads.logic';
import { articlePhotosValue, galleryNoticeKey, maxMebibytes, uploadErrorKey, type ArticlePhotosValue } from './community-forms.logic';
import { ft } from './community-forms.strings';
import { CommunityService } from './community.service';
import type { LearningArticleImageDto } from './community.types';

@Component({
  selector: 'tohfa-ck-article-photos',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  styles: [
    `
      .ck-cover-wrap { max-width: 480px; }
      .ck-cover-wrap .ck-photo { margin-bottom: var(--space-8); }
      .ck-uploading img { opacity: 0.5; }
      .ck-photo-cell { display: flex; flex-direction: column; gap: var(--space-4); }
    `,
  ],
  template: `
    <!-- Cover -->
    <div class="field">
      <span class="label" id="ck-cover-label">{{ t('community.photos.cover.label') }}</span>
      <div class="ck-cover-wrap">
        <div *ngIf="coverPreview() as uri" class="ck-photo ck-photo-cover" [class.ck-uploading]="coverUploading()">
          <img [src]="uri" [alt]="t('community.photos.cover.label')" />
          <span *ngIf="coverUploadPct() as pct" class="ck-photo-status">{{ t('community.photos.uploading', { pct: pct.value }) }}</span>
        </div>
        <input
          #coverInput
          type="file"
          class="ck-file-input"
          tabindex="-1"
          aria-hidden="true"
          [accept]="accept"
          (change)="onCoverPicked($event)"
        />
        <button
          *ngIf="coverShowsPicker(); else coverActions"
          type="button"
          class="btn btn-block"
          aria-describedby="ck-cover-label"
          [disabled]="!enabled || coverUploading()"
          [attr.aria-busy]="coverUploading()"
          (click)="openCover()"
        >
          <span class="material-symbols-outlined" aria-hidden="true">add_photo_alternate</span>
          <span>{{ coverUploadPct() ? t('community.photos.uploading', { pct: coverUploadPct()!.value }) : t('community.photos.cover.choose') }}</span>
        </button>
        <ng-template #coverActions>
          <div class="btn-row start">
            <button type="button" class="btn" [disabled]="!enabled" (click)="openCover()">{{ t('community.photos.cover.replace') }}</button>
            <button type="button" class="btn" [disabled]="!enabled" (click)="removeCover()">{{ t('community.photos.remove') }}</button>
          </div>
        </ng-template>
        <div *ngIf="coverErrorKey() as key" class="row-between">
          <p class="error-text" role="alert">{{ t(key) }}</p>
          <button type="button" class="link-btn" [disabled]="!enabled" (click)="retryCover()">{{ t('community.photos.retry') }}</button>
        </div>
      </div>
    </div>

    <!-- Extra photos -->
    <div class="field">
      <span class="label">{{ t('community.photos.extra.label') }}</span>
      <input
        #galleryInput
        type="file"
        class="ck-file-input"
        tabindex="-1"
        aria-hidden="true"
        [accept]="accept"
        (change)="onGalleryPicked($event)"
      />
      <div class="ck-photo-grid">
        <div *ngFor="let item of gallery().items; let i = index; trackBy: byKey" class="ck-photo-cell">
          <div class="ck-photo" [class.ck-uploading]="item.kind === 'uploading'">
            <img [src]="thumb(item)" [alt]="t('community.photos.thumbLabel', { n: i + 1 })" />
            <button
              *ngIf="item.kind !== 'uploading'"
              type="button"
              class="ck-photo-remove"
              [disabled]="!enabled"
              [attr.aria-label]="t('community.photos.removeLabel', { n: i + 1 })"
              (click)="removePhoto(item.key)"
            >
              <span class="material-symbols-outlined" aria-hidden="true">close</span>
            </button>
            <span *ngIf="item.kind === 'uploading'" class="ck-photo-status">{{ t('community.photos.uploading', { pct: item.pct }) }}</span>
            <span *ngIf="item.kind === 'failed'" class="ck-photo-status failed" role="alert">{{ t(errorKey(item.error)) }}</span>
          </div>
          <button
            *ngIf="item.kind === 'failed' && item.error === 'failed'"
            type="button"
            class="link-btn"
            [disabled]="!enabled"
            (click)="retryPhoto(item.key)"
          >
            {{ t('community.photos.retry') }}
          </button>
        </div>
        <button type="button" class="ck-photo-add" [disabled]="addDisabled()" (click)="openGallery()">
          <span class="material-symbols-outlined" aria-hidden="true">add_photo_alternate</span>
          <span>{{ t('community.photos.add') }}</span>
        </button>
      </div>
      <p class="hint">{{ t('community.photos.count', { count: gallery().items.length, max: maxPhotos }) }}</p>
      <p *ngIf="gallery().notice as notice" class="error-text" role="alert">{{ t(noticeKey(notice)) }}</p>
      <p class="hint">{{ t('community.photos.hint', { maxMb: maxMb, max: maxPhotos }) }}</p>
    </div>
  `,
})
export class ArticlePhotosComponent implements OnInit {
  /** The article's stored cover (signed URL) when editing; null on create. */
  @Input() coverUrl: string | null | undefined = null;
  /** The article's stored extra photos when editing; [] on create. */
  @Input() images: readonly LearningArticleImageDto[] | null | undefined = [];
  @Input() isEdit = false;
  /** False without learning.admin.manage: drawn, but nothing can be picked. */
  @Input() enabled = false;
  @Output() readonly valueChange = new EventEmitter<ArticlePhotosValue>();

  @ViewChild('coverInput', { static: true }) private coverInput?: ElementRef<HTMLInputElement>;
  @ViewChild('galleryInput', { static: true }) private galleryInput?: ElementRef<HTMLInputElement>;

  private readonly api = inject(CommunityService);
  private readonly destroyRef = inject(DestroyRef);

  readonly t = ft;
  readonly accept = IMAGE_ACCEPT;
  readonly maxPhotos = ARTICLE_EXTRA_IMAGES_MAX;
  readonly maxMb = maxMebibytes(UPLOAD_MAX_BYTES);

  readonly cover = signal<SingleImageState>({ kind: 'empty' });
  readonly gallery = signal<ArticleGalleryState>(initialArticleGalleryState(undefined));
  private hadCoverOnOpen = false;
  private nextKey = 0;
  /** Bumped on each cover pick so a superseded upload's late answer is ignored. */
  private coverAttempt = 0;

  readonly coverPreview = computed(() => previewUriOf(this.cover()));
  readonly coverUploading = computed(() => this.cover().kind === 'uploading');
  /** Wrapped so a 0% progress is still truthy in the template. */
  readonly coverUploadPct = computed(() => {
    const c = this.cover();
    return c.kind === 'uploading' ? { value: c.pct } : null;
  });
  readonly coverShowsPicker = computed(() => this.coverPreview() === undefined || this.coverUploading());
  readonly coverErrorKey = computed(() => {
    const c = this.cover();
    return c.kind === 'error' ? uploadErrorKey(c.error) : null;
  });
  readonly addDisabled = computed(() => !this.enabled || galleryIsFull(this.gallery()));

  ngOnInit(): void {
    this.hadCoverOnOpen = typeof this.coverUrl === 'string' && this.coverUrl !== '';
    this.cover.set(initialCropImageState(this.coverUrl));
    this.gallery.set(initialArticleGalleryState(this.images));
    this.destroyRef.onDestroy(() => this.revokeAll());
  }

  // ── Cover ────────────────────────────────────────────────────────────────

  openCover(): void {
    if (!this.enabled || this.coverUploading()) return;
    this.coverInput?.nativeElement.click();
  }

  onCoverPicked(event: Event): void {
    const file = takeFile(event);
    if (file === undefined || !this.enabled) return;
    const check = checkImageFile(file);
    if (!check.ok) {
      this.dispatchCover({ type: 'pickRejected', error: check.error });
      return;
    }
    this.startCover(file);
  }

  retryCover(): void {
    const c = this.cover();
    if (c.kind !== 'error') return;
    // Re-send the same file when there is one; a rejected pick has none, so pick again.
    if (c.file !== undefined) this.startCover(c.file);
    else this.openCover();
  }

  removeCover(): void {
    this.dispatchCover({ type: 'removed' });
  }

  private startCover(file: File): void {
    this.dispatchCover({ type: 'uploadStarted', file, localUri: URL.createObjectURL(file) });
    const attempt = ++this.coverAttempt;
    this.upload(
      file,
      (pct) => attempt === this.coverAttempt && this.dispatchCover({ type: 'progress', pct }),
      (uploadId) => attempt === this.coverAttempt && this.dispatchCover({ type: 'uploadSucceeded', uploadId }),
      (error) => attempt === this.coverAttempt && this.dispatchCover({ type: 'uploadFailed', error }),
    );
  }

  private dispatchCover(event: SingleImageEvent): void {
    const prev = this.cover();
    const next = cropImageReducer(prev, event);
    if (next === prev) return;
    this.cover.set(next);
    const before = coverLocalUris(prev);
    const after = new Set(coverLocalUris(next));
    for (const uri of before) if (!after.has(uri)) URL.revokeObjectURL(uri);
    this.emit();
  }

  // ── Extra photos ─────────────────────────────────────────────────────────

  openGallery(): void {
    if (this.addDisabled()) return;
    this.galleryInput?.nativeElement.click();
  }

  onGalleryPicked(event: Event): void {
    const file = takeFile(event);
    if (file === undefined || !this.enabled) return;
    const check = checkImageFile(file);
    if (!check.ok) {
      this.dispatchGallery({ type: 'pickRejected', error: check.error });
      return;
    }
    if (galleryIsFull(this.gallery())) {
      // The reducer answers 'limit' without taking the file; no object URL is made for it.
      this.dispatchGallery({ type: 'added', key: '', file, localUri: '' });
      return;
    }
    this.nextKey += 1;
    const key = `new-${this.nextKey}`;
    this.dispatchGallery({ type: 'added', key, file, localUri: URL.createObjectURL(file) });
    this.uploadPhoto(key, file);
  }

  retryPhoto(key: string): void {
    const item = this.gallery().items.find((i) => i.key === key);
    if (item === undefined || item.kind !== 'failed') return;
    this.dispatchGallery({ type: 'retried', key });
    this.uploadPhoto(key, item.file);
  }

  removePhoto(key: string): void {
    this.dispatchGallery({ type: 'removed', key });
  }

  private uploadPhoto(key: string, file: File): void {
    this.upload(
      file,
      (pct) => this.dispatchGallery({ type: 'progress', key, pct }),
      (uploadId) => this.dispatchGallery({ type: 'succeeded', key, uploadId }),
      (error) => this.dispatchGallery({ type: 'failed', key, error }),
    );
  }

  private dispatchGallery(event: ArticleGalleryEvent): void {
    const prev = this.gallery();
    const next = articleGalleryReducer(prev, event);
    if (next === prev) return;
    this.gallery.set(next);
    for (const uri of droppedLocalUris(prev, next)) URL.revokeObjectURL(uri);
    this.emit();
  }

  // ── Upload pipeline (sign -> PUT) ────────────────────────────────────────

  /** Never throws: a failure is reported classified (classifyUploadError). */
  private upload(file: File, onProgress: (pct: number) => void, onDone: (uploadId: string) => void, onFail: (error: UploadErrorKind) => void): void {
    const body = signUploadBody('ARTICLE_IMAGE', file);
    if (body === null) {
      const check = checkImageFile(file);
      onFail(check.ok ? 'failed' : check.error);
      return;
    }
    this.api
      .signUpload(body)
      .pipe(
        switchMap((target) => this.api.putToSignedTarget(target, file).pipe(map((step) => ({ step, id: target.id })))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ step, id }) => (step.kind === 'progress' ? onProgress(step.pct) : onDone(id)),
        error: (err: unknown) => onFail(classifyUploadError(err)),
      });
  }

  private emit(): void {
    this.valueChange.emit(articlePhotosValue(this.cover(), this.gallery(), this.hadCoverOnOpen, this.isEdit));
  }

  private revokeAll(): void {
    for (const uri of coverLocalUris(this.cover())) URL.revokeObjectURL(uri);
    for (const item of this.gallery().items) if (item.kind !== 'existing') URL.revokeObjectURL(item.localUri);
  }

  // ── Template helpers ─────────────────────────────────────────────────────

  thumb(item: ArticleGalleryItem): string {
    return galleryThumbUri(item);
  }
  errorKey(kind: UploadErrorKind): ReturnType<typeof uploadErrorKey> {
    return uploadErrorKey(kind);
  }
  noticeKey(notice: NonNullable<ArticleGalleryState['notice']>): ReturnType<typeof galleryNoticeKey> {
    return galleryNoticeKey(notice);
  }
  byKey(_: number, item: ArticleGalleryItem): string {
    return item.key;
  }
}

/** The picked file, and the input cleared so picking the same file again fires `change`. */
function takeFile(event: Event): File | undefined {
  const input = event.target as HTMLInputElement | null;
  const file = input?.files?.[0];
  if (input !== null) input.value = '';
  return file;
}

/** The object URLs a cover state holds (its own and the one it would fall back to). */
function coverLocalUris(state: SingleImageState): string[] {
  const own = state.kind === 'uploading' || state.kind === 'ready' ? [state.localUri] : [];
  const prev = state.kind === 'uploading' || state.kind === 'error' ? state.previous : undefined;
  return prev !== undefined && prev.kind === 'ready' ? [...own, prev.localUri] : own;
}
