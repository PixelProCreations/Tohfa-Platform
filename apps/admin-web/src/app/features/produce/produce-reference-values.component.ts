/**
 * "Reference values" of an existing crop (BR-307): the soil pH range and N, P, K per hectare. Saved on its own, always
 * all six fields, so an emptied field clears the stored one.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import {
  NUTRIENT_FIELDS,
  NUTRIENT_LABEL,
  REFERENCE_NOTE_MAX,
  buildCropReferencePutBody,
  cropReferenceFormFrom,
  referenceProblemText,
  sanitizeDecimal,
  validateCropReferenceForm,
  type CropReferenceForm,
} from './produce-crop-reference.logic';
import { ProduceDialogs } from './produce-dialogs';
import { formatProduceDate, produceErrorText } from './produce.logic';
import { Resource, inputValue } from './produce.resource';
import { ProduceService } from './produce.service';
import { pt, type ProduceStringKey } from './produce.strings';
import type { CropReferenceValuesDto } from './produce.types';

type NumberField = Exclude<keyof CropReferenceForm, 'note'>;

/** Room for the longest valid value: "14.0" and "999999.99". */
const PH_CHARS = 4;
const NPK_CHARS = 9;

const FIELDS: readonly { key: NumberField; label: ProduceStringKey; placeholder: ProduceStringKey; max: number }[] = [
  { key: 'soilPhMin', label: 'produce.addCrop.reference.phMin', placeholder: 'produce.addCrop.reference.phPlaceholder', max: PH_CHARS },
  { key: 'soilPhMax', label: 'produce.addCrop.reference.phMax', placeholder: 'produce.addCrop.reference.phPlaceholder', max: PH_CHARS },
  ...NUTRIENT_FIELDS.map((key) => ({ key, label: NUTRIENT_LABEL[key], placeholder: 'produce.addCrop.reference.npkPlaceholder' as const, max: NPK_CHARS })),
];

@Component({
  selector: 'tohfa-produce-reference-values',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <section class="ck-panel">
      <div class="ck-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">science</span><span>{{ t('produce.addCrop.reference.title') }}</span></h2>
      </div>
      <div class="ck-panel-body">
        <p class="hint pc-note-block">{{ t('produce.addCrop.reference.hint') }}</p>
        @if (form(); as f) {
          <div class="pc-form-grid">
            @for (field of fields; track field.key) {
              <label class="field">
                <span class="label">{{ t(field.label) }}</span>
                <input #box class="input" inputmode="decimal" [maxLength]="field.max" [placeholder]="t(field.placeholder)" [value]="f[field.key]" (input)="setNumber(field.key, box)" />
              </label>
            }
            <p class="hint pc-span pc-lead">{{ t('produce.addCrop.reference.unitNote') }}</p>
            <label class="field pc-span">
              <span class="label">{{ t('produce.addCrop.reference.note') }}</span>
              <textarea class="input" rows="3" [maxLength]="noteMax" [value]="f.note" (input)="setNote($event)"></textarea>
            </label>
          </div>
          <div class="btn-row between">
            <span class="hint">{{ lastSaved() }}</span>
            <button type="button" class="btn btn-primary" [disabled]="saving()" (click)="save()">{{ t('produce.addCrop.reference.save') }}</button>
          </div>
        } @else if (values.error()) {
          <p class="error-text" role="alert">{{ t('produce.addCrop.reference.loadFailed') }}</p>
          <button type="button" class="btn" (click)="values.reload()">{{ t('produce.addCrop.reference.retry') }}</button>
        } @else {
          <p class="hint" role="status">{{ t('produce.addCrop.reference.loading') }}</p>
        }
      </div>
    </section>
  `,
})
export class ProduceReferenceValuesComponent {
  private readonly api = inject(ProduceService);
  private readonly dialogs = inject(ProduceDialogs);

  readonly cropId = input.required<string>();
  readonly cropName = input.required<string>();

  readonly t = pt;
  readonly fields = FIELDS;
  readonly noteMax = REFERENCE_NOTE_MAX;
  readonly values = new Resource<CropReferenceValuesDto>();
  readonly form = signal<CropReferenceForm | null>(null);
  readonly saving = signal(false);
  readonly lastSaved = computed(() => {
    const at = this.values.data()?.updatedAt;
    return at ? pt('produce.addCrop.reference.lastSaved', { date: formatProduceDate(at) }) : '';
  });

  constructor() {
    effect(
      () => {
        const id = this.cropId();
        this.values.load(id, () => this.api.referenceValues(id));
      },
      { allowSignalWrites: true },
    );
    // Filled when the set arrives, and again when a save refetches it.
    effect(
      () => {
        const values = this.values.data();
        if (values !== undefined) this.form.set(cropReferenceFormFrom(values));
      },
      { allowSignalWrites: true },
    );
  }

  setNumber(key: NumberField, box: HTMLInputElement): void {
    const value = sanitizeDecimal(box.value);
    box.value = value;
    this.form.update((f) => (f === null ? f : { ...f, [key]: value }));
  }

  setNote(event: Event): void {
    const note = inputValue(event);
    this.form.update((f) => (f === null ? f : { ...f, note }));
  }

  save(): void {
    const form = this.form();
    if (form === null || this.saving()) return;
    const problem = validateCropReferenceForm(form);
    if (problem !== null) {
      this.dialogs.notice(pt('produce.required.title'), referenceProblemText(problem));
      return;
    }
    this.saving.set(true);
    this.api.putReferenceValues(this.cropId(), buildCropReferencePutBody(form)).subscribe({
      next: () => {
        this.saving.set(false);
        this.values.reload();
        this.dialogs.notice(pt('produce.addCrop.reference.savedTitle'), pt('produce.addCrop.reference.savedBody', { name: this.cropName() }), 'success');
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.dialogs.notice(pt('produce.error.title'), produceErrorText(err), 'error');
      },
    });
  }
}
