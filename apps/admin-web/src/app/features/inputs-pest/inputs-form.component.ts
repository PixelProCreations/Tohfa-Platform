/**
 * `view=add_input` / `edit_input`: POST and PATCH /admin/inputs (BR-304, BR-305). An edit PATCHes only what changed
 * against the row it opened with, and is never drawn without that row (saving it would create a second input).
 *
 * As on mobile, five fields have no server column: they are drawn and NOT sent (referred pest, validity date, usage
 * purpose, frequency, safety instructions).
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ProduceGateComponent } from '../produce/produce-parts.component';
import { produceErrorText } from '../produce/produce.logic';
import { Resource } from '../produce/produce.resource';
import {
  DOSAGE_UNIT_OPTIONS,
  buildCreateInputBody,
  buildUpdateInputBody,
  formValuesFromDto,
  formatNpkTotal,
  inputTypeKey,
  inputUnitKey,
  npkTotal,
  validateInputForm,
  visibleErrors,
  type InputFormField,
  type InputFormValues,
} from './inputs-catalog.logic';
import { InputsPestDateComponent, InputsPestSelectComponent, InputsPestTextComponent, plainOptions, type FieldOption } from './inputs-pest-fields.component';
import { INPUT_CATEGORIES, INPUT_CROP_CHOICES, REFERRED_PESTS } from './inputs-pest-options';
import { InputsPestHeaderComponent, InputsPestSectionComponent } from './inputs-pest-parts.component';
import { PERM } from './inputs-pest-views.logic';
import { InputsPestNav } from './inputs-pest.nav';
import { InputsPestService } from './inputs-pest.service';
import { InputsPestStore } from './inputs-pest.store';
import { ipt, type InputsPestStringKey } from './inputs-pest.strings';
import { INPUT_TYPES, INPUT_UNITS, type ApprovedInputDto } from './inputs-pest.types';

const labelled = (codes: readonly string[], keyOf: (code: string) => InputsPestStringKey | null): FieldOption[] =>
  codes.map((code) => {
    const key = keyOf(code);
    return { value: code, label: key === null ? code : ipt(key) };
  });

/** Drawn on mobile, saved nowhere. */
const NOT_SAVED = { pestDisease: '', validityDate: '', usagePurpose: '', frequency: '', safetyInstructions: '' };

@Component({
  selector: 'tohfa-inputs-form',
  standalone: true,
  imports: [InputsPestHeaderComponent, InputsPestSectionComponent, InputsPestTextComponent, InputsPestSelectComponent, InputsPestDateComponent, ProduceGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './inputs-pest-shared.css'],
  template: `
    <tohfa-ip-header icon="inventory_2" [title]="t(isEdit ? 'ip.input.edit' : 'ip.input.add')"></tohfa-ip-header>
    @if (isEdit && row.data() === undefined) {
      <tohfa-produce-gate [loading]="row.loading()" [error]="loadError()" (retry)="row.reload()"></tohfa-produce-gate>
    } @else {
      <form (submit)="save($event)">
        <tohfa-ip-section icon="info" [title]="t('ip.input.basic')">
          <div class="pc-form-grid">
            <tohfa-ip-text [label]="t('ip.input.name')" [required]="true" [value]="v().name" [error]="err('name')" (changed)="set({ name: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('inputsCatalog.form.code')" [required]="true" [value]="v().code" [error]="err('code')" (changed)="set({ code: $event })"></tohfa-ip-text>
            <tohfa-ip-select [label]="t('ip.input.pest')" [required]="true" [placeholder]="t('ip.selectDots')" [options]="pests" [value]="extra().pestDisease" (changed)="setExtra({ pestDisease: $event })"></tohfa-ip-select>
            <tohfa-ip-select [label]="t('ip.input.category')" [required]="true" [placeholder]="t('ip.selectDots')" [options]="categories" [value]="v().category" [error]="err('category')" (changed)="set({ category: $event })"></tohfa-ip-select>
            <tohfa-ip-select [label]="t('inputsCatalog.form.inputType')" [placeholder]="t('inputsCatalog.form.select')" [clear]="t('inputsCatalog.form.none')" [options]="types" [value]="v().inputType" (changed)="setType($event)"></tohfa-ip-select>
            <tohfa-ip-text [label]="t('ip.input.manufacturer')" [required]="true" [value]="v().manufacturer" [error]="err('manufacturer')" (changed)="set({ manufacturer: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('ip.input.registration')" [value]="v().registrationId" (changed)="set({ registrationId: $event })"></tohfa-ip-text>
            <tohfa-ip-date [label]="t('ip.input.validity')" [pickLabel]="t('ip.input.pickValidity')" [value]="extra().validityDate" (changed)="setExtra({ validityDate: $event })"></tohfa-ip-date>
            <tohfa-ip-text class="pc-span" [label]="t('ip.input.description')" [rows]="3" [value]="v().description" (changed)="set({ description: $event })"></tohfa-ip-text>
          </div>
        </tohfa-ip-section>

        <tohfa-ip-section icon="science" [title]="t('ip.input.composition')">
          <div class="pc-form-grid">
            <tohfa-ip-text class="pc-span" [label]="t('ip.input.ingredients')" [rows]="3" [value]="v().composition" (changed)="set({ composition: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('ip.input.purpose')" [required]="true" [value]="extra().usagePurpose" (changed)="setExtra({ usagePurpose: $event })"></tohfa-ip-text>
            <tohfa-ip-select [label]="t('ip.input.crops')" [placeholder]="t('ip.selectDots')" [options]="crops" [value]="v().applicableCrops" (changed)="set({ applicableCrops: $event })"></tohfa-ip-select>
            <tohfa-ip-text [label]="t('ip.input.dosage')" [value]="v().dosage" (changed)="set({ dosage: $event })"></tohfa-ip-text>
            <tohfa-ip-select [label]="t('ip.input.unit')" [placeholder]="t('ip.selectDots')" [options]="dosageUnits" [value]="v().unit" (changed)="set({ unit: $event })"></tohfa-ip-select>
            <tohfa-ip-text class="pc-span" [label]="t('ip.input.method')" [value]="v().applicationMethod" (changed)="set({ applicationMethod: $event })"></tohfa-ip-text>
            <tohfa-ip-select [label]="t('inputsCatalog.form.defaultUnit')" [placeholder]="t('inputsCatalog.form.select')" [clear]="t('inputsCatalog.form.none')" [options]="units" [value]="v().defaultUnit" (changed)="setUnit($event)"></tohfa-ip-select>
            <tohfa-ip-text [label]="t('inputsCatalog.form.phiDays')" mode="numeric" [value]="v().phiDays" [error]="err('phiDays')" (changed)="set({ phiDays: $event })"></tohfa-ip-text>
          </div>
          <div class="ip-grid-3">
            <tohfa-ip-text [label]="t('inputsCatalog.form.nitrogen')" mode="decimal" [value]="v().nitrogenPct" [error]="err('nitrogenPct')" (changed)="set({ nitrogenPct: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('inputsCatalog.form.phosphorus')" mode="decimal" [value]="v().phosphorusPct" [error]="err('phosphorusPct')" (changed)="set({ phosphorusPct: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('inputsCatalog.form.potassium')" mode="decimal" [value]="v().potassiumPct" [error]="err('potassiumPct')" (changed)="set({ potassiumPct: $event })"></tohfa-ip-text>
          </div>
          @if (total(); as text) {
            <p class="hint">{{ text }}</p>
          }
          @if (err('npkTotal'); as text) {
            <p class="error-text" role="alert">{{ text }}</p>
          }
          <div class="pc-form-grid">
            <tohfa-ip-text class="pc-span" [label]="t('ip.input.frequency')" [value]="extra().frequency" (changed)="setExtra({ frequency: $event })"></tohfa-ip-text>
            <tohfa-ip-text class="pc-span" [label]="t('ip.input.safety')" [rows]="3" [value]="extra().safetyInstructions" (changed)="setExtra({ safetyInstructions: $event })"></tohfa-ip-text>
          </div>
        </tohfa-ip-section>

        <tohfa-ip-section icon="description" [title]="t('ip.input.documents')">
          <div class="pc-upload">
            <span class="material-symbols-outlined" aria-hidden="true">upload_file</span>
            <div>
              <p class="name pc-flush">{{ t('ip.input.uploadTitle') }}</p>
              <p class="meta pc-flush">{{ t('ip.input.uploadBody') }}</p>
            </div>
          </div>
        </tohfa-ip-section>

        <div class="ck-form-footer">
          @if (formError()) {
            <p class="error-text ip-form-error" role="alert">{{ formError() }}</p>
          }
          <button type="button" class="btn" (click)="nav.back()">{{ t('ip.action.cancel') }}</button>
          <button type="submit" class="btn btn-primary" [disabled]="saving() || !canManage">{{ t(isEdit ? 'ip.action.saveChanges' : 'ip.action.save') }}</button>
        </div>
      </form>
    }
  `,
})
export class InputsFormComponent {
  private readonly api = inject(InputsPestService);
  readonly nav = inject(InputsPestNav);
  readonly canManage = inject(InputsPestStore).can(PERM.inputsManage);

  readonly t = ipt;
  readonly pests = plainOptions(REFERRED_PESTS);
  readonly categories = plainOptions(INPUT_CATEGORIES);
  readonly crops = plainOptions(INPUT_CROP_CHOICES);
  readonly dosageUnits = plainOptions(DOSAGE_UNIT_OPTIONS);
  readonly types = labelled(INPUT_TYPES, inputTypeKey);
  readonly units = labelled(INPUT_UNITS, inputUnitKey);

  readonly isEdit = this.nav.view() === 'edit_input';
  private readonly id = this.nav.id();
  readonly row = new Resource<ApprovedInputDto>();
  readonly loadError = computed(() => (this.row.error() === null ? null : produceErrorText(this.row.error())));

  private initial: InputFormValues = formValuesFromDto(null);
  readonly v = signal<InputFormValues>(this.initial);
  readonly extra = signal(NOT_SAVED);
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);
  private readonly attempted = signal(false);
  private readonly errors = computed(() => visibleErrors(this.v(), this.attempted()));
  readonly total = computed(() => {
    const total = npkTotal(this.v().nitrogenPct, this.v().phosphorusPct, this.v().potassiumPct);
    return total === null ? null : ipt('inputsCatalog.form.npkTotalHint', { total: formatNpkTotal(total) });
  });

  constructor() {
    const id = this.id;
    if (this.isEdit && id !== undefined) this.row.load(id, () => this.api.input(id));
    effect(
      () => {
        const dto = this.row.data();
        if (dto === undefined) return;
        this.initial = formValuesFromDto(dto);
        this.v.set(this.initial);
      },
      { allowSignalWrites: true },
    );
  }

  err(field: InputFormField): string | null {
    const key = this.errors()[field];
    return key === undefined ? null : ipt(key);
  }

  set(patch: Partial<InputFormValues>): void {
    this.v.update((v) => ({ ...v, ...patch }));
  }

  setExtra(patch: Partial<typeof NOT_SAVED>): void {
    this.extra.update((v) => ({ ...v, ...patch }));
  }

  setType(value: string): void {
    this.set({ inputType: INPUT_TYPES.find((type) => type === value) ?? '' });
  }

  setUnit(value: string): void {
    this.set({ defaultUnit: INPUT_UNITS.find((unit) => unit === value) ?? '' });
  }

  save(event: Event): void {
    event.preventDefault();
    if (this.saving() || !this.canManage) return;
    this.attempted.set(true);
    if (Object.keys(validateInputForm(this.v())).length > 0) {
      this.formError.set(ipt('inputsCatalog.form.fixFields'));
      return;
    }
    const existing = this.row.data();
    const patch = existing === undefined ? null : buildUpdateInputBody(this.initial, this.v());
    if (patch !== null && Object.keys(patch).length === 0) {
      this.formError.set(ipt('inputsCatalog.form.noChanges'));
      return;
    }
    this.formError.set(null);
    this.saving.set(true);
    const leave = this.nav.backFromHere();
    const request = existing === undefined || patch === null ? this.api.createInput(buildCreateInputBody(this.v())) : this.api.updateInput(existing.id, patch);
    request.subscribe({
      next: leave,
      error: (err: unknown) => {
        this.saving.set(false);
        this.formError.set(produceErrorText(err));
      },
    });
  }
}
