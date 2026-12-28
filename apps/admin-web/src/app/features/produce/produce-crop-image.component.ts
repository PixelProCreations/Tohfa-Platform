/**
 * The crop image (BR-263): pick a JPG, PNG or WebP, sign it as a CROP_IMAGE, send it to storage with progress, then
 * Replace / Remove. The states and what Save sends come from the reducer the community covers use; the object URL of a
 * local preview is released with the form.
 */
import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { switchMap, type Subscription } from 'rxjs';
import {
  IMAGE_ACCEPT,
  UPLOAD_MAX_BYTES,
  checkImageFile,
  classifyUploadError,
  cropImageReducer,
  cropImageSaveField,
  initialCropImageState,
  isCropImageUploading,
  previewUriOf,
  type SingleImageEvent,
  type SingleImageState,
  type UploadErrorKind,
} from '../community/community-uploads.logic';
import { cropImageSignBody } from './produce-api.logic';
import type { ProduceService } from './produce.service';
import { pt, type ProduceStringKey } from './produce.strings';

/** One form's image. The form creates it, reads `uploading` and `saveField()`, and calls `dispose()`. */
export class CropImageUpload {
  private readonly state = signal<SingleImageState>({ kind: 'empty' });
  private readonly hadImage: boolean;
  private readonly urls: string[] = [];
  private sub: Subscription | undefined;

  readonly current = this.state.asReadonly();
  readonly uploading = computed(() => isCropImageUploading(this.state()));
  readonly preview = computed(() => previewUriOf(this.state()));

  constructor(private readonly api: ProduceService, imageUrl: string | null | undefined) {
    const initial = initialCropImageState(imageUrl);
    this.hadImage = initial.kind === 'existing';
    this.state.set(initial);
  }

  upload(file: File): void {
    if (this.uploading()) return;
    const check = checkImageFile(file);
    const body = cropImageSignBody(file);
    if (!check.ok || body === null) {
      this.send({ type: 'pickRejected', error: check.ok ? 'failed' : check.error });
      return;
    }
    const localUri = URL.createObjectURL(file);
    this.urls.push(localUri);
    this.send({ type: 'uploadStarted', file, localUri });
    let uploadId = '';
    this.sub = this.api
      .signCropImage(body)
      .pipe(
        switchMap((target) => {
          uploadId = target.id;
          return this.api.putToSignedTarget(target, file);
        }),
      )
      .subscribe({
        next: (step) => this.send(step.kind === 'progress' ? { type: 'progress', pct: step.pct } : { type: 'uploadSucceeded', uploadId }),
        error: (err: unknown) => this.send({ type: 'uploadFailed', error: classifyUploadError(err) }),
      });
  }

  /** The file a failed upload can send again. */
  retryFile(): File | undefined {
    const s = this.state();
    return s.kind === 'error' && s.error === 'failed' ? s.file : undefined;
  }

  remove(): void {
    this.send({ type: 'removed' });
  }

  /** undefined: leave it out; an id: set or replace; null: remove the stored image. */
  saveField(): string | null | undefined {
    return cropImageSaveField(this.state(), this.hadImage);
  }

  dispose(): void {
    this.sub?.unsubscribe();
    for (const url of this.urls) URL.revokeObjectURL(url);
  }

  private send(event: SingleImageEvent): void {
    this.state.update((s) => cropImageReducer(s, event));
  }
}

const ERROR_TEXT: Readonly<Record<UploadErrorKind, ProduceStringKey>> = {
  tooLarge: 'produce.addCrop.image.error.tooLarge',
  wrongType: 'produce.addCrop.image.error.wrongType',
  failed: 'produce.addCrop.image.error.failed',
};

@Component({
  selector: 'tohfa-produce-crop-image',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    @if (image().current(); as state) {
      <div class="pc-upload">
        @if (image().preview(); as src) {
          <img class="pc-thumb" [class.busy]="image().uploading()" [src]="src" [alt]="t('produce.addCrop.image.previewLabel')" />
        } @else {
          <span class="material-symbols-outlined" aria-hidden="true">upload</span>
        }
        <input #file type="file" hidden [accept]="accept" (change)="chosen(file)" />
        <div class="row">
          @if (state.kind === 'uploading') {
            <button type="button" class="btn" disabled aria-live="polite">{{ t('produce.addCrop.image.uploading', { pct: state.pct }) }}</button>
          } @else if (image().preview()) {
            <button type="button" class="btn" [disabled]="disabled()" (click)="file.click()">{{ t('produce.addCrop.image.replace') }}</button>
            <button type="button" class="btn btn-danger" [disabled]="disabled()" (click)="image().remove()">{{ t('produce.addCrop.image.remove') }}</button>
          } @else {
            <button type="button" class="btn" [disabled]="disabled()" (click)="file.click()">{{ t('produce.addCrop.upload') }}</button>
          }
        </div>
        <p class="hint">{{ t('produce.addCrop.image.hint', { maxMb: maxMb }) }}</p>
      </div>
      @if (state.kind === 'error') {
        <p class="error-text" role="alert">
          {{ t(errorText[state.error]) }}
          <button type="button" class="link-btn" [disabled]="disabled()" (click)="retry(file)">{{ t('produce.addCrop.image.retry') }}</button>
        </p>
      }
    }
  `,
})
export class ProduceCropImageComponent {
  readonly image = input.required<CropImageUpload>();
  readonly disabled = input(false);

  readonly t = pt;
  readonly accept = IMAGE_ACCEPT;
  readonly maxMb = UPLOAD_MAX_BYTES / (1024 * 1024);
  readonly errorText = ERROR_TEXT;

  chosen(box: HTMLInputElement): void {
    const file = box.files?.[0];
    // Cleared so that choosing the same file again still counts as a change.
    box.value = '';
    if (file !== undefined) this.image().upload(file);
  }

  retry(box: HTMLInputElement): void {
    const file = this.image().retryFile();
    if (file === undefined) box.click();
    else this.image().upload(file);
  }
}
