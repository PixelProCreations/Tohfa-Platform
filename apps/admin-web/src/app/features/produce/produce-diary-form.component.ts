/**
 * The Diary form (mobile AdminAddFarmRecordScreen, Diary tab): it defines activities for the farmer's diary dropdowns.
 * Add sends one POST /admin/diary/activities (BR-258). Edit (BR-45) turns the form into an ordered list of calls and
 * sends them one by one, stopping at the first failure; the calls already applied are not sent again on the next Save.
 */
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal, type OnInit } from '@angular/core';
import { concatMap, from, tap, type Observable } from 'rxjs';
import { ProduceDialogs } from './produce-dialogs';
import {
  DIARY_ACTIVITY_INPUTS_MAX,
  addDiaryRow,
  diaryActivitiesBody,
  diaryEditInitialForm,
  diarySaveErrorText,
  planDiaryEdit,
  removeDiaryRow,
  validateDiaryForm,
  type DiaryEditForm,
  type DiaryEditStep,
} from './produce-diary.logic';
import { ProduceSelectAddComponent, type SelectOption } from './produce-select-add.component';
import { PERM } from './produce-views.logic';
import { ProduceNav } from './produce.nav';
import { inputValue } from './produce.resource';
import { ProduceService } from './produce.service';
import { ProduceStore } from './produce.store';
import { pt } from './produce.strings';
import type { DiaryCategoryWithSubsDto } from './produce.types';

@Component({
  selector: 'tohfa-produce-diary-form',
  standalone: true,
  imports: [ProduceSelectAddComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <form (submit)="submit($event)">
      <section class="ck-panel">
        <div class="ck-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">menu_book</span><span>{{ t(category() ? 'produce.diaryForm.headingEdit' : 'produce.diaryForm.heading') }}</span></h2>
        </div>
        <div class="ck-panel-body">
          <label class="field">
            <span class="label">{{ t('produce.diaryForm.categoryLabel') }}</span>
            <input class="input" [placeholder]="t('produce.diaryForm.categoryPlaceholder')" [value]="form().name" (input)="setName($event)" />
          </label>

          <div class="field">
            <span class="label" id="pc-diary-activities">{{ t('produce.diaryForm.activityLabel') }}</span>
            @for (row of form().rows; track i; let i = $index) {
              <div class="pc-inline">
                <input class="input" aria-labelledby="pc-diary-activities" [placeholder]="t('produce.diaryForm.activityPlaceholder')" [value]="row.name" (input)="renameRow(i, $event)" />
                <button type="button" class="btn pc-icon-btn" [disabled]="form().rows.length <= 1" [attr.aria-label]="t('produce.diaryForm.removeActivity', { n: i + 1 })" (click)="removeRow(i)">
                  <span class="material-symbols-outlined" aria-hidden="true">close</span>
                </button>
              </div>
            }
            <div><button type="button" class="btn btn-sm" [disabled]="form().rows.length >= maxRows" (click)="addRow()">{{ t('produce.diaryForm.addActivity') }}</button></div>
            @if (hasRetired()) {
              <span class="hint">{{ t('produce.diaryForm.reAddHint') }}</span>
            }
          </div>

          <tohfa-produce-select-add
            [label]="t('produce.diaryForm.cropsLabel')"
            [placeholder]="t('produce.diaryForm.cropsPlaceholder')"
            [allowAdd]="false"
            [options]="cropChoices()"
            value=""
            [tags]="cropTags()"
            (picked)="addCrop($event)"
            (removed)="removeCrop($event)"
          ></tohfa-produce-select-add>
          @if (cropChoices().length === 0 && !cropsLoading()) {
            <p class="hint">{{ t('produce.diaryForm.noCrops') }}</p>
          }
          <p class="hint pc-flush">{{ t(category() ? 'produce.diaryForm.editCropsHelper' : 'produce.diaryForm.cropsHelper') }}</p>
        </div>
      </section>
      @if (error()) {
        <p class="error-text" role="alert">{{ error() }}</p>
      }
      <div class="ck-form-footer">
        <button type="button" class="btn" (click)="cancel.emit()">{{ t('produce.cancel') }}</button>
        <button type="submit" class="btn btn-primary" [disabled]="saving()">{{ t(category() ? 'produce.diaryForm.saveEdit' : 'produce.diaryForm.save') }}</button>
      </div>
    </form>
  `,
})
export class ProduceDiaryFormComponent implements OnInit {
  private readonly api = inject(ProduceService);
  private readonly dialogs = inject(ProduceDialogs);
  private readonly store = inject(ProduceStore);
  private readonly nav = inject(ProduceNav);

  /** Null adds activities; else the category being edited. */
  readonly category = input.required<DiaryCategoryWithSubsDto | null>();
  readonly cancel = output<void>();

  readonly t = pt;
  readonly maxRows = DIARY_ACTIVITY_INPUTS_MAX;
  readonly form = signal<DiaryEditForm>({ name: '', rows: [{ key: null, name: '' }], cropIds: [] });
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly hasRetired = computed(() => (this.category()?.subActivities ?? []).some((s) => s.isActive === false));

  /** Active crops only, as mobile offers them; a linked crop that is no longer active still shows its name. */
  private readonly crops = computed(() => this.store.crops.data()?.items ?? []);
  readonly cropsLoading = this.store.crops.loading;
  readonly cropChoices = computed<SelectOption[]>(() =>
    this.crops()
      .filter((c) => c.isActive && !this.form().cropIds.includes(c.id))
      .map((c) => ({ value: c.id, label: c.name })),
  );
  readonly cropTags = computed<SelectOption[]>(() =>
    this.form().cropIds.map((id) => ({ value: id, label: this.crops().find((c) => c.id === id)?.name ?? id })),
  );

  /** The calls of a half-failed Save that the server already applied. */
  private readonly applied = new Set<string>();

  constructor() {
    this.store.loadCrops();
  }

  ngOnInit(): void {
    const category = this.category();
    if (category === null) return;
    const form = diaryEditInitialForm(category);
    this.form.set(form.rows.length === 0 ? { ...form, rows: addDiaryRow([]) } : form);
  }

  /** Whether Back would lose an edit. */
  isDirty(): boolean {
    const category = this.category();
    return category !== null && planDiaryEdit(category, this.form()).length > 0;
  }

  setName(event: Event): void {
    const name = inputValue(event);
    this.form.update((f) => ({ ...f, name }));
  }

  renameRow(index: number, event: Event): void {
    const name = inputValue(event);
    this.form.update((f) => ({ ...f, rows: f.rows.map((r, i) => (i === index ? { ...r, name } : r)) }));
  }

  addRow(): void {
    this.form.update((f) => ({ ...f, rows: addDiaryRow(f.rows) }));
  }

  removeRow(index: number): void {
    this.form.update((f) => ({ ...f, rows: removeDiaryRow(f.rows, index) }));
  }

  addCrop(id: string): void {
    this.form.update((f) => (f.cropIds.includes(id) ? f : { ...f, cropIds: [...f.cropIds, id] }));
  }

  removeCrop(id: string): void {
    this.form.update((f) => ({ ...f, cropIds: f.cropIds.filter((c) => c !== id) }));
  }

  submit(event: Event): void {
    event.preventDefault();
    if (this.saving()) return;
    const form = this.form();
    const check = validateDiaryForm(form, this.store.can(PERM.diary));
    if (check.problem !== null) {
      this.dialogs.notice(pt(check.denied ? 'produce.permissionDenied.title' : 'produce.required.title'), check.problem);
      return;
    }
    const category = this.category();
    if (category === null) {
      this.create(check.category, check.names, form.cropIds);
      return;
    }
    // A removed activity is retired on Save, which hides it from farmers: ask first.
    const retiring = planDiaryEdit(category, form).filter((s) => s.kind === 'retireSub').length;
    if (retiring === 0) {
      this.update(category, form);
      return;
    }
    this.dialogs.confirm({
      title: pt('produce.diaryForm.retireActivitiesTitle'),
      message: pt(retiring === 1 ? 'produce.diaryForm.retireActivitiesBody' : 'produce.diaryForm.retireActivitiesBodyMany', { count: retiring }),
      confirmLabel: pt('produce.action.retire'),
      destructive: true,
      onConfirm: () => this.update(category, form),
    });
  }

  private create(category: string, names: readonly string[], cropIds: readonly string[]): void {
    this.saving.set(true);
    const leave = this.nav.backFromHere();
    this.api.createDiaryActivities(diaryActivitiesBody(category, names, cropIds)).subscribe({
      next: () => {
        this.saving.set(false);
        this.dialogs.notice(
          pt('produce.diaryForm.savedTitle'),
          pt('produce.diaryForm.savedBody', { count: names.length, category }),
          'success',
          leave,
        );
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.dialogs.notice(pt('produce.error.title'), diarySaveErrorText(err), 'error');
      },
    });
  }

  private update(category: DiaryCategoryWithSubsDto, form: DiaryEditForm): void {
    this.saving.set(true);
    this.error.set(null);
    const leave = this.nav.backFromHere();
    const steps = planDiaryEdit(category, form).filter((step) => !this.applied.has(JSON.stringify(step)));
    from(steps)
      .pipe(concatMap((step) => this.run(step).pipe(tap(() => this.applied.add(JSON.stringify(step))))))
      .subscribe({
        error: (err: unknown) => {
          this.saving.set(false);
          this.error.set(diarySaveErrorText(err));
        },
        complete: () => {
          this.saving.set(false);
          this.dialogs.notice(
            pt('produce.diaryForm.savedEditTitle'),
            pt('produce.diaryForm.savedEditBody', { category: form.name.trim() }),
            'success',
            leave,
          );
        },
      });
  }

  private run(step: DiaryEditStep): Observable<unknown> {
    switch (step.kind) {
      case 'category':
        return this.api.updateDiaryCategory(step.key, step.body);
      case 'createSub':
        return this.api.createDiarySubActivity(step.categoryKey, step.body);
      case 'updateSub':
      case 'reactivateSub':
      case 'retireSub':
        return this.api.updateDiarySubActivity(step.key, step.body);
    }
  }
}
