/**
 * Community & Knowledge view `create_content` (mobile CreateContentScreen.tsx, origin/Dev).
 *
 * "Article", "Farming Guide" and "Information" are three labels for the one resource the API has:
 * Publish is POST /admin/learning/articles (learning.admin.manage, BR-59d), or PATCH
 * /admin/learning/articles/{id} in edit mode. "Announcement" is a different request (BR-213):
 * POST /admin/announcements, target SYSTEM_WIDE, under announcement.system_wide.create. "Video" is
 * its own form (add_video). Every decision is in community-forms.logic.ts.
 *
 * Kept from mobile as drawn, each with its reason (never a fake success):
 *   - Submit for Review: disabled; an unsaved item has no id (the review lives on the saved item).
 *   - Farming types, suitable conditions, precautions, reference sources, visibility: editable but
 *     not sent (an article has no such field), and the form says so.
 *   - Publish date / Publication: locked "immediate"; scheduling is not supported.
 *   - "Send to": only "All" can be sent; the role audiences are listed disabled, with the note.
 *   - PDF attachments: not possible, an article holds photos only (cover + up to six, BR-269).
 *
 * Edit mode (`?edit=1&kind=article&id=…`, mobile EditItemGate): the form is never drawn without
 * its article. Loading, error (with Retry) or denied is shown instead, so Publish can never POST a
 * second copy from an empty create form. The stored author is kept (the editor is not the author).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Observable } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { ArticlePhotosComponent } from './article-photos.component';
import { ANNOUNCEMENT_AUDIENCES } from './communities.logic';
import {
  NO_PHOTOS_CHANGE,
  CONTENT_TYPE_LABEL_KEY,
  articleInitialData,
  contentPublishDisabled,
  contentSaveErrorKey,
  contentSubmission,
  contentSuccessKey,
  contentTypePick,
  editGateState,
  editTargetFor,
  mayPublishContent,
  selectOptions,
  type ArticlePhotosValue,
} from './community-forms.logic';
import {
  ANNOUNCEMENT_CATEGORIES,
  FARMING_CATEGORIES,
  FARMING_TYPES,
  SELECT_PLACEHOLDER,
  VISIBILITY_OPTIONS,
  ft,
  type FormsTextKey,
} from './community-forms.strings';
import { CREATE_CONTENT_TYPES, canManageLearning, dash, parseCreateContentType, type CreateContentType } from './community.logic';
import { CommunityNav } from './community.nav';
import { CommunityService } from './community.service';
import type { CommunityStringKey } from './community.strings';
import type { LearningArticleDto } from './community.types';
import { CropPickerComponent } from './crop-picker.component';

@Component({
  selector: 'tohfa-ck-create-content',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent, CropPickerComponent, ArticlePhotosComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  styles: [
    `
      .lock { font-size: var(--fs-label); color: var(--tohfa-slate); vertical-align: middle; }
      .warn-text { color: var(--warn); font-weight: var(--fw-bold); font-size: var(--fs-dense); margin: 0 0 var(--space-12); }
    `,
  ],
  template: `
    <ng-container [ngSwitch]="gate()">
      <tohfa-customer-state *ngSwitchCase="'denied'" kind="empty" icon="lock" [title]="t('community.denied.title')" [subtitle]="t('community.denied.subtitle')"></tohfa-customer-state>
      <tohfa-customer-state *ngSwitchCase="'loading'" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state *ngSwitchCase="'error'" kind="error" [message]="loadErrorText()" (retry)="loadArticle()"></tohfa-customer-state>

      <ng-container *ngSwitchCase="'ready'">
        <div class="ck-detail-grid">
          <div class="stack">
            <section class="ck-panel">
              <div class="ck-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">article</span>{{ t('forms.section.basic') }}</h2>
              </div>
              <div class="ck-panel-body">
                <div class="field">
                  <label class="label" for="cc-type">{{ t('forms.contentType') }}</label>
                  <select id="cc-type" class="select" (change)="onTypeChange($event)">
                    <option *ngFor="let o of types" [value]="o" [selected]="o === contentType()">{{ t(typeLabel(o)) }}</option>
                  </select>
                </div>

                <ng-container *ngIf="isAnnouncement(); else articleBasic">
                  <div class="field">
                    <label class="label" for="cc-ann-title">{{ t('forms.announcementTitle') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                    <input id="cc-ann-title" class="input" aria-required="true" [value]="announcementTitle()" (input)="announcementTitle.set(v($event))" />
                  </div>
                  <div class="field">
                    <label class="label" for="cc-ann-summary">{{ t('forms.shortSummary') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                    <textarea id="cc-ann-summary" class="input" rows="3" aria-required="true" [value]="shortSummary()" (input)="shortSummary.set(v($event))"></textarea>
                  </div>
                  <div class="field">
                    <label class="label" for="cc-ann-desc">{{ t('forms.fullDescription') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                    <textarea id="cc-ann-desc" class="input" rows="5" aria-required="true" [value]="fullDescription()" (input)="fullDescription.set(v($event))"></textarea>
                  </div>
                  <div class="field">
                    <label class="label" for="cc-ann-cat">{{ t('forms.category') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                    <select id="cc-ann-cat" class="select" aria-required="true" (change)="announcementCategory.set(v($event))">
                      <option [value]="placeholder" disabled [selected]="announcementCategory() === placeholder">{{ t('forms.select') }}</option>
                      <option *ngFor="let o of announcementCategories" [value]="o" [selected]="o === announcementCategory()">{{ o }}</option>
                    </select>
                  </div>
                </ng-container>

                <ng-template #articleBasic>
                  <div class="field">
                    <label class="label" for="cc-title">{{ t('community.field.titleFor', { type: t(typeLabel(contentType())) }) }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                    <input id="cc-title" class="input" aria-required="true" [value]="title()" (input)="title.set(v($event))" />
                  </div>
                  <div class="field">
                    <label class="label" for="cc-summary">{{ t('forms.shortDescription') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                    <textarea id="cc-summary" class="input" rows="3" aria-required="true" [value]="summary()" (input)="summary.set(v($event))"></textarea>
                  </div>
                  <div class="grid-2">
                    <div class="field">
                      <label class="label" for="cc-cat">{{ t('forms.farmingCategory') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                      <select id="cc-cat" class="select" aria-required="true" (change)="category.set(v($event))">
                        <option [value]="placeholder" disabled [selected]="category() === placeholder">{{ t('forms.select') }}</option>
                        <option *ngFor="let o of categoryOptions()" [value]="o" [selected]="o === category()">{{ o }}</option>
                      </select>
                    </div>
                    <div class="field">
                      <label class="label" for="cc-read">{{ t('community.form.readTime') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                      <input id="cc-read" class="input" aria-required="true" [value]="readTime()" (input)="readTime.set(v($event))" />
                    </div>
                  </div>
                  <div class="field">
                    <label class="label" for="cc-author">{{ t('community.form.author') }} <span class="material-symbols-outlined lock" aria-hidden="true">lock</span></label>
                    <input id="cc-author" class="input" readonly [value]="authorText()" />
                  </div>
                </ng-template>
              </div>
            </section>

            <!-- [hidden], not *ngIf: switching type must not drop the photos being uploaded or the crop picks. -->
            <div [hidden]="isAnnouncement()">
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
                    <label class="label" for="cc-cond">{{ t('forms.suitableConditions') }}</label>
                    <input id="cc-cond" class="input" [value]="conditions()" (input)="conditions.set(v($event))" />
                  </div>
                  <div class="field">
                    <label class="label" for="cc-instr">{{ t('forms.instructions') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                    <textarea id="cc-instr" class="input" rows="5" aria-required="true" [value]="instructions()" (input)="instructions.set(v($event))"></textarea>
                  </div>
                  <p class="warn-text">{{ t('forms.instructions.warning') }}</p>
                  <div class="field">
                    <label class="label" for="cc-prec">{{ t('forms.precautions') }}</label>
                    <textarea id="cc-prec" class="input" rows="3" [value]="precautions()" (input)="precautions.set(v($event))"></textarea>
                  </div>
                  <div class="field">
                    <label class="label" for="cc-refs">{{ t('forms.referenceSources.perLine') }}</label>
                    <textarea id="cc-refs" class="input" rows="3" [value]="references()" (input)="references.set(v($event))"></textarea>
                    <p class="hint">{{ t('forms.referenceSources.helper') }}</p>
                  </div>
                </div>
              </section>
            </div>
          </div>

          <div class="stack">
            <div [hidden]="!isAnnouncement()" class="stack">
              <section class="ck-panel">
                <div class="ck-panel-head">
                  <h2><span class="material-symbols-outlined" aria-hidden="true">group</span>{{ t('forms.section.audience') }}</h2>
                </div>
                <div class="ck-panel-body">
                  <div class="field">
                    <label class="label" for="cc-aud">{{ t('forms.sendTo') }} <span class="required" aria-hidden="true">{{ t('forms.required') }}</span></label>
                    <select id="cc-aud" class="select" aria-required="true" (change)="audience.set(v($event))">
                      <option *ngFor="let a of audiences" [value]="a.label" [disabled]="a.target === null" [selected]="a.label === audience()">{{ a.label }}</option>
                    </select>
                    <p class="hint">{{ t('community.gap.announcement.audience') }}</p>
                  </div>
                </div>
              </section>
              <section class="ck-panel">
                <div class="ck-panel-head">
                  <h2><span class="material-symbols-outlined" aria-hidden="true">schedule</span>{{ t('forms.section.scheduling') }}</h2>
                </div>
                <div class="ck-panel-body">
                  <div class="field">
                    <label class="label" for="cc-pubnow">{{ t('forms.publication') }} <span class="material-symbols-outlined lock" aria-hidden="true">lock</span></label>
                    <input id="cc-pubnow" class="input" readonly [value]="t('forms.publishImmediately')" />
                  </div>
                </div>
              </section>
            </div>

            <div [hidden]="isAnnouncement()" class="stack">
              <section class="ck-panel">
                <div class="ck-panel-head">
                  <h2><span class="material-symbols-outlined" aria-hidden="true">photo_library</span>{{ t('forms.section.attachments') }}</h2>
                </div>
                <div class="ck-panel-body">
                  <tohfa-ck-article-photos
                    [coverUrl]="article()?.coverImageUrl ?? null"
                    [images]="article()?.images ?? []"
                    [isEdit]="article() !== null"
                    [enabled]="allowed"
                    (valueChange)="photos.set($event)"
                  ></tohfa-ck-article-photos>
                  <p class="hint">{{ t('community.gap.content.attachments') }}</p>
                </div>
              </section>

              <section class="ck-panel">
                <div class="ck-panel-head">
                  <h2><span class="material-symbols-outlined" aria-hidden="true">publish</span>{{ t('forms.section.publishing') }}</h2>
                </div>
                <div class="ck-panel-body">
                  <div class="field">
                    <label class="label" for="cc-vis">{{ t('forms.visibility') }}</label>
                    <select id="cc-vis" class="select" (change)="visibility.set(v($event))">
                      <option *ngFor="let o of visibilities" [value]="o" [selected]="o === visibility()">{{ o }}</option>
                    </select>
                  </div>
                  <div class="field">
                    <label class="label" for="cc-date">{{ t('forms.publishDate') }} <span class="material-symbols-outlined lock" aria-hidden="true">lock</span></label>
                    <input id="cc-date" class="input" readonly [value]="t('forms.publishDate.immediate')" />
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>

        <p *ngIf="!isAnnouncement()" class="hint">{{ t('community.gap.content.unsent') }}</p>
        <p class="hint">{{ t('community.gap.content.review') }}</p>
        <p *ngIf="!mayPublish()" class="ck-note ck-note-error" role="alert">{{ t(isAnnouncement() ? 'community.denied.announcement' : 'community.denied.subtitle') }}</p>
        <p *ngIf="formErrorKey() as key" class="ck-note ck-note-error" role="alert">{{ t(key) }}</p>
        <p *ngIf="saveErrorText() as text" class="ck-note ck-note-error" role="alert">{{ text }}</p>

        <div class="ck-form-footer">
          <button type="button" class="btn btn-primary" disabled>{{ t('forms.submitForReview') }}</button>
          <button type="button" class="btn" [disabled]="publishDisabled()" [attr.aria-busy]="saving()" (click)="publish()">{{ publishLabel() }}</button>
          <button type="button" class="btn" (click)="nav.back()">{{ t('forms.cancel') }}</button>
        </div>
      </ng-container>
    </ng-container>

    <div *ngIf="successKey() as key" class="ck-overlay" role="dialog" aria-modal="true" aria-labelledby="cc-done-title">
      <div class="ck-dialog">
        <h2 id="cc-done-title">{{ t('community.publish.success.title') }}</h2>
        <p>{{ t(key) }}</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" (click)="finish()">{{ t('community.action.ok') }}</button>
        </div>
      </div>
    </div>
  `,
})
export class CreateContentComponent implements OnInit {
  readonly nav = inject(CommunityNav);
  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly t = ft;
  readonly types = CREATE_CONTENT_TYPES;
  readonly announcementCategories = ANNOUNCEMENT_CATEGORIES;
  readonly farmingTypes = FARMING_TYPES;
  readonly visibilities = VISIBILITY_OPTIONS;
  readonly audiences = ANNOUNCEMENT_AUDIENCES;
  readonly placeholder = SELECT_PLACEHOLDER;

  private readonly can = (code: string): boolean => this.rbac.can(code);
  readonly allowed = canManageLearning(this.can);

  /** The article id being edited (mobile `editing`), fixed at open; undefined = create. */
  private editId: string | undefined;
  readonly article = signal<LearningArticleDto | null>(null);
  private readonly loadError = signal<unknown>(null);

  // Form (mobile useState defaults)
  readonly contentType = signal<CreateContentType>('Article');
  readonly title = signal('');
  readonly summary = signal('');
  readonly category = signal<string>(SELECT_PLACEHOLDER);
  readonly readTime = signal('');
  readonly farmingType = signal<string>(FARMING_TYPES[0]);
  readonly conditions = signal('');
  readonly instructions = signal('');
  readonly precautions = signal('');
  readonly references = signal('');
  readonly visibility = signal<string>(VISIBILITY_OPTIONS[0]);
  readonly announcementTitle = signal('');
  readonly shortSummary = signal('');
  readonly fullDescription = signal('');
  readonly announcementCategory = signal<string>(SELECT_PLACEHOLDER);
  readonly audience = signal<string>('All');

  readonly cropIds = signal<string[]>([]);
  private readonly cropsTouched = signal(false);
  readonly photos = signal<ArticlePhotosValue>(NO_PHOTOS_CHANGE);

  readonly saving = signal(false);
  private readonly saveError = signal<unknown>(null);
  readonly formErrorKey = signal<FormsTextKey | null>(null);
  readonly successKey = signal<CommunityStringKey | null>(null);

  readonly gate = computed(() =>
    this.editId === undefined ? 'ready' : editGateState({ allowed: this.allowed, loaded: this.article() !== null, error: this.loadError() }),
  );
  readonly loadErrorText = computed(() => errorMessage(this.loadError()));
  readonly isAnnouncement = computed(() => this.contentType() === 'Announcement');
  readonly mayPublish = computed(() => mayPublishContent(this.isAnnouncement(), this.can));
  readonly publishDisabled = computed(
    () =>
      this.successKey() !== null ||
      contentPublishDisabled({ mayPublish: this.mayPublish(), isSaving: this.saving(), isAnnouncement: this.isAnnouncement(), photosUploading: this.photos().uploading }),
  );
  readonly publishLabel = computed(() =>
    this.saving() ? ft('community.action.saving') : this.article() !== null ? ft('community.action.saveChanges') : ft('forms.publish'),
  );
  readonly categoryOptions = computed(() => selectOptions(FARMING_CATEGORIES, this.category()));
  readonly taggedCrops = computed(() => this.article()?.crops ?? []);
  readonly authorText = computed(() => this.article()?.author ?? this.nav.authorName() ?? dash());
  readonly saveErrorText = computed(() => {
    const err = this.saveError();
    if (err === null) return null;
    const key = contentSaveErrorKey(err);
    return key !== null ? ft(key) : errorMessage(err);
  });

  ngOnInit(): void {
    this.editId = editTargetFor('article', { edit: this.nav.edit(), kind: this.nav.kind(), id: this.nav.id() });
    // The author is the signed-in administrator, fetched (mobile useMyAdminAccount, enabled: allowed).
    if (this.allowed) this.nav.loadAuthor();
    if (this.editId !== undefined) {
      this.loadArticle();
      return;
    }
    const initial = this.nav.type();
    if (contentTypePick(initial, false) === 'add_video') {
      this.nav.go({ view: 'add_video' }, true);
      return;
    }
    this.contentType.set(initial);
  }

  /** EditItemGate: fetch the article; nothing is requested without learning.admin.manage. */
  loadArticle(): void {
    const id = this.editId;
    if (id === undefined || !this.allowed) return;
    this.loadError.set(null);
    this.api
      .getArticle(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          const init = articleInitialData(dto);
          this.title.set(init.title);
          this.summary.set(init.summary);
          this.category.set(init.category);
          this.instructions.set(init.instructions);
          this.readTime.set(init.readTime);
          this.cropIds.set(dto.crops.map((c) => c.id));
          this.article.set(dto);
        },
        error: (err: unknown) => this.loadError.set(err ?? new Error('load')),
      });
  }

  onTypeChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const item = parseCreateContentType(select.value);
    const pick = contentTypePick(item, this.article() !== null);
    if (pick === 'set') {
      this.contentType.set(item);
      return;
    }
    // Video is not a type of this form: the dropdown snaps back to the current type.
    select.value = this.contentType();
    if (pick === 'add_video') this.nav.go({ view: 'add_video' });
  }

  onCrops(ids: string[]): void {
    this.cropIds.set(ids);
    this.cropsTouched.set(true);
  }

  publish(): void {
    if (this.publishDisabled()) return;
    const article = this.article();
    const submission = contentSubmission(
      {
        contentType: this.contentType(),
        title: this.title(),
        summary: this.summary(),
        category: this.category(),
        readTime: this.readTime(),
        instructions: this.instructions(),
        announcementTitle: this.announcementTitle(),
        shortSummary: this.shortSummary(),
        fullDescription: this.fullDescription(),
        announcementCategory: this.announcementCategory(),
        audience: this.audience(),
      },
      {
        edit: article === null ? undefined : { id: article.id, author: article.author },
        authorName: this.nav.authorName(),
        selectedCropIds: this.cropIds(),
        cropsTouched: this.cropsTouched(),
        photos: this.photos(),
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
      submission.kind === 'announcement'
        ? this.api.createAnnouncement(submission.body)
        : submission.kind === 'create'
          ? this.api.createArticle(submission.body)
          : this.api.updateArticle(submission.id, submission.body);
    // Only a settled request reports anything; a failure renders the error instead.
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false);
        this.successKey.set(contentSuccessKey(submission.kind));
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

  typeLabel(type: CreateContentType): CommunityStringKey {
    return CONTENT_TYPE_LABEL_KEY[type];
  }

  v(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value;
  }
}
