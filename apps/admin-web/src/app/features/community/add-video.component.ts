/**
 * Community & Knowledge view `add_video` (mobile AddVideoScreen.tsx, origin/Dev).
 *
 * A video is a title, description, an https:// link, a free-text duration, an author and a
 * language (BR-59d, BR-59j), plus related crops (BR-59r). Publish is POST /admin/learning/videos,
 * or PATCH /admin/learning/videos/{id} in edit mode (`?edit=1&kind=video&id=…`), both under
 * learning.admin.manage. Bodies come from community-forms.logic videoSubmission.
 *
 * Kept from mobile as drawn, each with its reason (never a fake success):
 *   - Submit for Review: disabled (review lives on the saved item).
 *   - Thumbnail and video upload buttons, "Add images or PDF documents": disabled; a video stores
 *     only a link and has no upload, thumbnail or attachment field.
 *   - Farming category, farming types, reference sources, video source, thumbnail text, "Send to":
 *     editable but not sent (no such field), and the form says so.
 *   - Publish date: locked "immediate".
 *
 * Edit mode follows EditItemGate: the form is never drawn without its video.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Observable } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { editGateState, editTargetFor, videoInitialData, videoSubmission, videoSuccessKey } from './community-forms.logic';
import {
  FARMING_CATEGORIES,
  FARMING_TYPES,
  SELECT_PLACEHOLDER,
  VIDEO_LANGUAGES,
  VIDEO_SEND_TO_DEFAULT,
  VIDEO_SEND_TO_OPTIONS,
  VIDEO_SOURCES,
  ft,
} from './community-forms.strings';
import { canManageLearning, dash } from './community.logic';
import { CommunityNav } from './community.nav';
import { CommunityService } from './community.service';
import type { CommunityStringKey } from './community.strings';
import type { LearningVideoDto } from './community.types';
import { CropPickerComponent } from './crop-picker.component';

@Component({
  selector: 'tohfa-ck-add-video',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent, CropPickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  styles: [
    `
      .lock { font-size: var(--fs-label); color: var(--tohfa-slate); vertical-align: middle; }
      .with-upload { display: flex; gap: var(--space-8); align-items: center; }
      .with-upload .input { flex: 1; }
    `,
  ],
  template: `
    <ng-container [ngSwitch]="gate()">
      <tohfa-customer-state *ngSwitchCase="'denied'" kind="empty" icon="lock" [title]="t('community.denied.title')" [subtitle]="t('community.denied.subtitle')"></tohfa-customer-state>
      <tohfa-customer-state *ngSwitchCase="'loading'" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state *ngSwitchCase="'error'" kind="error" [message]="loadErrorText()" (retry)="loadVideo()"></tohfa-customer-state>

      <ng-container *ngSwitchCase="'ready'">
        <div class="grid-2">
          <div class="stack">
            <section class="ck-panel">
              <div class="ck-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">videocam</span>{{ t('forms.section.basic') }}</h2>
              </div>
              <div class="ck-panel-body">
                <div class="field">
                  <label class="label" for="av-type">{{ t('forms.contentType') }} <span class="material-symbols-outlined lock" aria-hidden="true">lock</span></label>
                  <input id="av-type" class="input" readonly [value]="t('forms.video.contentTypeValue')" />
                </div>
                <div class="field">
                  <label class="label" for="av-title">{{ t('forms.video.title') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                  <input id="av-title" class="input" aria-required="true" [value]="title()" (input)="title.set(v($event))" />
                </div>
                <div class="field">
                  <label class="label" for="av-desc">{{ t('forms.shortDescription') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                  <textarea id="av-desc" class="input" rows="3" aria-required="true" [value]="description()" (input)="description.set(v($event))"></textarea>
                </div>
                <div class="grid-2">
                  <div class="field">
                    <label class="label" for="av-cat">{{ t('forms.farmingCategory') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                    <select id="av-cat" class="select" aria-required="true" (change)="category.set(v($event))">
                      <option [value]="placeholder" disabled [selected]="category() === placeholder">{{ t('forms.select') }}</option>
                      <option *ngFor="let o of categories" [value]="o" [selected]="o === category()">{{ o }}</option>
                    </select>
                    <p class="hint">{{ t('forms.video.categoryCaption') }}</p>
                  </div>
                  <div class="field">
                    <label class="label" for="av-lang">{{ t('forms.video.language') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                    <select id="av-lang" class="select" aria-required="true" (change)="language.set(v($event))">
                      <option [value]="placeholder" disabled [selected]="language() === placeholder">{{ t('forms.select') }}</option>
                      <option *ngFor="let o of languages" [value]="o" [selected]="o === language()">{{ o }}</option>
                    </select>
                  </div>
                </div>
                <div class="field">
                  <label class="label" for="av-author">{{ t('community.form.author') }} <span class="material-symbols-outlined lock" aria-hidden="true">lock</span></label>
                  <input id="av-author" class="input" readonly [value]="authorText()" />
                </div>
              </div>
            </section>

            <section class="ck-panel">
              <div class="ck-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">eco</span>{{ t('forms.section.farming') }}</h2>
              </div>
              <div class="ck-panel-body">
                <div class="field">
                  <span class="label">{{ t('forms.relatedCrops') }}</span>
                  <tohfa-ck-crop-picker [tagged]="taggedCrops()" [selectedIds]="cropIds()" (selectedIdsChange)="onCrops($event)"></tohfa-ck-crop-picker>
                </div>
                <div class="field">
                  <span class="label">{{ t('forms.farmingTypes') }}</span>
                  <div class="chips" role="group">
                    <button *ngFor="let ftype of farmingTypes" type="button" class="chip" [class.selected]="farmingType() === ftype" [attr.aria-pressed]="farmingType() === ftype" (click)="farmingType.set(ftype)">{{ ftype }}</button>
                  </div>
                </div>
                <div class="field">
                  <label class="label" for="av-refs">{{ t('forms.video.referenceSources') }}</label>
                  <textarea id="av-refs" class="input" rows="3" [value]="references()" (input)="references.set(v($event))"></textarea>
                  <p class="hint">{{ t('forms.referenceSources.helper') }}</p>
                </div>
              </div>
            </section>
          </div>

          <div class="stack">
            <section class="ck-panel">
              <div class="ck-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">video_library</span>{{ t('forms.video.section.media') }}</h2>
              </div>
              <div class="ck-panel-body">
                <div class="field">
                  <label class="label" for="av-src">{{ t('forms.video.source') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                  <select id="av-src" class="select" (change)="source.set(v($event))">
                    <option [value]="placeholder" disabled [selected]="source() === placeholder">{{ t('forms.select') }}</option>
                    <option *ngFor="let o of sources" [value]="o" [selected]="o === source()">{{ o }}</option>
                  </select>
                </div>
                <div class="field">
                  <label class="label" for="av-thumb">{{ t('forms.video.thumbnail') }}</label>
                  <div class="with-upload">
                    <input id="av-thumb" class="input" [value]="thumbnail()" (input)="thumbnail.set(v($event))" />
                    <button type="button" class="btn" disabled [attr.aria-label]="t('forms.video.upload')">
                      <span class="material-symbols-outlined" aria-hidden="true">upload</span>
                    </button>
                  </div>
                </div>
                <div class="field">
                  <label class="label" for="av-link">{{ t('forms.video.link') }}</label>
                  <div class="with-upload">
                    <input id="av-link" class="input" type="url" inputmode="url" [value]="videoUrl()" (input)="videoUrl.set(v($event))" />
                    <button type="button" class="btn" disabled [attr.aria-label]="t('forms.video.upload')">
                      <span class="material-symbols-outlined" aria-hidden="true">upload</span>
                    </button>
                  </div>
                </div>
                <div class="field">
                  <label class="label" for="av-dur">{{ t('community.form.duration') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                  <input id="av-dur" class="input" aria-required="true" [value]="duration()" (input)="duration.set(v($event))" />
                </div>
              </div>
            </section>

            <section class="ck-panel">
              <div class="ck-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">attach_file</span>{{ t('forms.section.attachments') }}</h2>
              </div>
              <div class="ck-panel-body">
                <button type="button" class="btn btn-block" disabled>{{ t('forms.video.attachments') }}</button>
                <p class="hint">{{ t('community.gap.video.upload') }}</p>
              </div>
            </section>

            <section class="ck-panel">
              <div class="ck-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">publish</span>{{ t('forms.section.publishing') }}</h2>
              </div>
              <div class="ck-panel-body">
                <div class="field">
                  <label class="label" for="av-send">{{ t('forms.sendTo') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                  <!-- Mobile: "All" is the default and the dropdown's header, not a row that can be picked again. -->
                  <select id="av-send" class="select" (change)="sendTo.set(v($event))">
                    <option [value]="sendToDefault" disabled [selected]="sendTo() === sendToDefault">{{ sendToDefault }}</option>
                    <option *ngFor="let o of sendToOptions" [value]="o" [selected]="o === sendTo()">{{ o }}</option>
                  </select>
                </div>
                <div class="field">
                  <label class="label" for="av-date">{{ t('forms.publishDate') }} <span class="material-symbols-outlined lock" aria-hidden="true">lock</span></label>
                  <input id="av-date" class="input" readonly [value]="t('forms.publishDate.immediate')" />
                </div>
              </div>
            </section>
          </div>
        </div>

        <p class="hint">{{ t('community.gap.video.unsent') }}</p>
        <p class="hint">{{ t('community.gap.video.thumbnail') }}</p>
        <p class="hint">{{ t('community.gap.video.review') }}</p>
        <p *ngIf="!allowed" class="ck-note ck-note-error" role="alert">{{ t('community.denied.subtitle') }}</p>
        <p *ngIf="formErrorKey() as key" class="ck-note ck-note-error" role="alert">{{ t(key) }}</p>
        <p *ngIf="saveErrorText() as text" class="ck-note ck-note-error" role="alert">{{ text }}</p>

        <div class="ck-form-footer">
          <button type="button" class="btn btn-primary" disabled>{{ t('forms.submitForReview') }}</button>
          <button type="button" class="btn" [disabled]="publishDisabled()" [attr.aria-busy]="saving()" (click)="publish()">{{ publishLabel() }}</button>
          <button type="button" class="btn" (click)="nav.back()">{{ t('forms.cancel') }}</button>
        </div>
      </ng-container>
    </ng-container>

    <div *ngIf="successKey() as key" class="ck-overlay" role="dialog" aria-modal="true" aria-labelledby="av-done-title">
      <div class="ck-dialog">
        <h2 id="av-done-title">{{ t('community.publish.success.title') }}</h2>
        <p>{{ t(key) }}</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" (click)="finish()">{{ t('community.action.ok') }}</button>
        </div>
      </div>
    </div>
  `,
})
export class AddVideoComponent implements OnInit {
  readonly nav = inject(CommunityNav);
  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly t = ft;
  readonly categories = FARMING_CATEGORIES;
  readonly languages = VIDEO_LANGUAGES;
  readonly farmingTypes = FARMING_TYPES;
  readonly sources = VIDEO_SOURCES;
  readonly sendToDefault = VIDEO_SEND_TO_DEFAULT;
  readonly sendToOptions = VIDEO_SEND_TO_OPTIONS;
  readonly placeholder = SELECT_PLACEHOLDER;

  readonly allowed = canManageLearning((code) => this.rbac.can(code));

  private editId: string | undefined;
  readonly video = signal<LearningVideoDto | null>(null);
  private readonly loadError = signal<unknown>(null);

  // Form (mobile useState defaults)
  readonly title = signal('');
  readonly description = signal('');
  readonly category = signal<string>(SELECT_PLACEHOLDER);
  readonly language = signal<string>(SELECT_PLACEHOLDER);
  readonly farmingType = signal<string>(FARMING_TYPES[0]);
  readonly references = signal('');
  readonly source = signal<string>(SELECT_PLACEHOLDER);
  readonly thumbnail = signal('');
  readonly videoUrl = signal('');
  readonly duration = signal('');
  readonly sendTo = signal<string>(VIDEO_SEND_TO_DEFAULT);

  readonly cropIds = signal<string[]>([]);
  private readonly cropsTouched = signal(false);

  readonly saving = signal(false);
  private readonly saveError = signal<unknown>(null);
  readonly formErrorKey = signal<CommunityStringKey | null>(null);
  readonly successKey = signal<CommunityStringKey | null>(null);

  readonly gate = computed(() =>
    this.editId === undefined ? 'ready' : editGateState({ allowed: this.allowed, loaded: this.video() !== null, error: this.loadError() }),
  );
  readonly loadErrorText = computed(() => errorMessage(this.loadError()));
  readonly publishDisabled = computed(() => !this.allowed || this.saving() || this.successKey() !== null);
  readonly publishLabel = computed(() =>
    this.saving() ? ft('community.action.saving') : this.video() !== null ? ft('community.action.saveChanges') : ft('forms.publish'),
  );
  readonly taggedCrops = computed(() => this.video()?.crops ?? []);
  readonly authorText = computed(() => this.video()?.author ?? this.nav.authorName() ?? dash());
  readonly saveErrorText = computed(() => {
    const err = this.saveError();
    return err === null ? null : errorMessage(err);
  });

  ngOnInit(): void {
    this.editId = editTargetFor('video', { edit: this.nav.edit(), kind: this.nav.kind(), id: this.nav.id() });
    if (this.allowed) this.nav.loadAuthor();
    if (this.editId !== undefined) this.loadVideo();
  }

  /** EditItemGate: fetch the video; nothing is requested without learning.admin.manage. */
  loadVideo(): void {
    const id = this.editId;
    if (id === undefined || !this.allowed) return;
    this.loadError.set(null);
    this.api
      .getVideo(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          const init = videoInitialData(dto);
          this.title.set(init.title);
          this.description.set(init.description);
          this.language.set(init.language);
          this.videoUrl.set(init.videoUrl);
          this.duration.set(init.duration);
          this.cropIds.set(dto.crops.map((c) => c.id));
          this.video.set(dto);
        },
        error: (err: unknown) => this.loadError.set(err ?? new Error('load')),
      });
  }

  onCrops(ids: string[]): void {
    this.cropIds.set(ids);
    this.cropsTouched.set(true);
  }

  publish(): void {
    if (this.publishDisabled()) return;
    const stored = this.video();
    const submission = videoSubmission(
      { title: this.title(), description: this.description(), language: this.language(), videoUrl: this.videoUrl(), duration: this.duration() },
      {
        edit: stored === null ? undefined : { id: stored.id, author: stored.author },
        authorName: this.nav.authorName(),
        selectedCropIds: this.cropIds(),
        cropsTouched: this.cropsTouched(),
      },
    );
    if (submission.kind === 'invalid') {
      this.formErrorKey.set(submission.errorKey);
      return;
    }
    this.formErrorKey.set(null);
    this.saveError.set(null);
    this.saving.set(true);
    const request: Observable<unknown> =
      submission.kind === 'create' ? this.api.createVideo(submission.body) : this.api.updateVideo(submission.id, submission.body);
    // Only a settled request reports anything; a failure renders the error instead.
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false);
        this.successKey.set(videoSuccessKey(submission.kind));
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.saveError.set(err ?? new Error('save'));
      },
    });
  }

  /** The success notice's OK: mobile onSubmitSuccess -> the Knowledge Library. */
  finish(): void {
    this.successKey.set(null);
    this.nav.go({ view: 'knowledge_library' });
  }

  v(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value;
  }
}
