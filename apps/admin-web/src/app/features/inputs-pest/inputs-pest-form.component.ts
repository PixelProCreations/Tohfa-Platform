/**
 * `view=add_pest` / `edit_pest`: POST and PATCH /admin/pest-library (BR-308). Crops go as `cropIds`, and only from an
 * account that may open the crop master; otherwise the saved names are shown read-only.
 *
 * As on mobile, eight fields have no server column: they are drawn and NOT sent (verification source, plant parts,
 * indicators, lookalikes, growing conditions, weather risk, application guide, safety precautions). The description
 * notes are only the symptoms of a new entry that has none.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { ProduceGateComponent } from '../produce/produce-parts.component';
import { produceErrorText } from '../produce/produce.logic';
import { Resource } from '../produce/produce.resource';
import { InputsPestSelectComponent, InputsPestTextComponent, pickerState, plainOptions } from './inputs-pest-fields.component';
import {
  buildPestCreate,
  buildPestPatch,
  cropPickerOptions,
  pestFormFromItem,
  pickTreatments,
  selectedCropNames,
  toggleId,
  validatePestForm,
  type PestFormError,
  type PestFormValues,
} from './inputs-pest-library.logic';
import { PEST_CATEGORIES } from './inputs-pest-options';
import { InputsPestHeaderComponent, InputsPestSectionComponent } from './inputs-pest-parts.component';
import { PERM } from './inputs-pest-views.logic';
import { InputsPestNav } from './inputs-pest.nav';
import { InputsPestService } from './inputs-pest.service';
import { InputsPestStore } from './inputs-pest.store';
import { ipt } from './inputs-pest.strings';
import type { PestLibraryItem } from './inputs-pest.types';

/** Drawn on mobile, saved nowhere. */
const NOT_SAVED = { source: '', plantParts: '', indicators: '', similar: '', growing: '', weather: '', guide: '', safety: '' };

@Component({
  selector: 'tohfa-inputs-pest-form',
  standalone: true,
  imports: [InputsPestHeaderComponent, InputsPestSectionComponent, InputsPestTextComponent, InputsPestSelectComponent, ProduceGateComponent, ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './inputs-pest-shared.css'],
  template: `
    <tohfa-ip-header icon="bug_report" [title]="t(isEdit ? 'ip.pest.edit' : 'ip.pest.add')"></tohfa-ip-header>
    @if (isEdit && row.data() === undefined) {
      <tohfa-produce-gate [loading]="row.loading()" [error]="loadError()" (retry)="row.reload()"></tohfa-produce-gate>
    } @else {
      <form (submit)="save($event)">
        <tohfa-ip-section icon="search" [title]="t('ip.pest.identification')">
          <div class="pc-form-grid">
            <tohfa-ip-text [label]="t('ip.pest.name')" [required]="true" [value]="v().name" (changed)="set({ name: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('ip.pest.scientific')" [value]="v().scientificName" (changed)="set({ scientificName: $event })"></tohfa-ip-text>
            <tohfa-ip-select class="pc-span" [label]="t('ip.pest.category')" [required]="true" [placeholder]="t('ip.selectDots')" [options]="categories" [value]="v().category" (changed)="set({ category: $event })"></tohfa-ip-select>
            <tohfa-ip-text class="pc-span" [label]="t('ip.pest.notes')" [required]="true" [rows]="3" [value]="v().descriptionNotes" (changed)="set({ descriptionNotes: $event })"></tohfa-ip-text>
            <tohfa-ip-text class="pc-span" [label]="t('ip.pest.source')" [required]="true" [rows]="3" [hint]="t('ip.pest.sourceNote')" [value]="extra().source" (changed)="setExtra({ source: $event })"></tohfa-ip-text>
          </div>
        </tohfa-ip-section>

        <tohfa-ip-section icon="eco" [title]="t('ip.pest.cropsSection')">
          <div class="field pc-lead">
            <span class="label">{{ t('ip.pest.crops') }}</span>
            @if (cropsEditable) {
              <button type="button" class="btn ip-picker-btn" (click)="picking.set(true)">
                <span>{{ cropText() || t('ip.selectDots') }}</span>
                <span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
              </button>
            } @else {
              <p class="pc-flush">{{ cropText() || t('pestCatalog.crops.noneSaved') }}</p>
              <span class="hint">{{ t('pestCatalog.crops.noAccess') }}</span>
            }
          </div>
          <div class="pc-form-grid">
            <tohfa-ip-text [label]="t('ip.pest.parts')" [value]="extra().plantParts" (changed)="setExtra({ plantParts: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('ip.pest.symptoms')" [required]="true" [value]="v().symptomsText" (changed)="set({ symptomsText: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('ip.pest.indicators')" [value]="extra().indicators" (changed)="setExtra({ indicators: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('ip.pest.similar')" [value]="extra().similar" (changed)="setExtra({ similar: $event })"></tohfa-ip-text>
          </div>
        </tohfa-ip-section>

        <tohfa-ip-section icon="calendar_month" [title]="t('ip.pest.seasonal')">
          <div class="pc-form-grid">
            <tohfa-ip-text [label]="t('ip.pest.period')" [value]="v().season" (changed)="set({ season: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('ip.pest.growing')" [value]="extra().growing" (changed)="setExtra({ growing: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('ip.pest.weather')" [value]="extra().weather" (changed)="setExtra({ weather: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('ip.pest.severity')" [value]="v().riskLevel" (changed)="set({ riskLevel: $event })"></tohfa-ip-text>
          </div>
        </tohfa-ip-section>

        <tohfa-ip-section icon="shield" [title]="t('ip.pest.prevention')">
          <div class="pc-form-grid">
            <tohfa-ip-text class="pc-span" [label]="t('ip.pest.practices')" [value]="v().preventionText" (changed)="set({ preventionText: $event })"></tohfa-ip-text>
            <tohfa-ip-select [label]="t('ip.pest.organic')" [clear]="t('pestCatalog.picker.clear')" [options]="treatmentOptions()" [state]="inputsState()" [hint]="t('ip.pest.approvedOnly')" [value]="v().organicTreatments.join(', ')" (changed)="pickTreatment($event)"></tohfa-ip-select>
            <tohfa-ip-select [label]="t('ip.pest.guide')" [clear]="t('pestCatalog.picker.clear')" [options]="guideOptions()" [state]="guidesState()" [hint]="t('ip.pest.publishedOnly')" [value]="extra().guide" (changed)="setExtra({ guide: $event })"></tohfa-ip-select>
            <tohfa-ip-text class="pc-span" [label]="t('ip.pest.safety')" [rows]="3" [value]="extra().safety" (changed)="setExtra({ safety: $event })"></tohfa-ip-text>
            <tohfa-ip-text class="pc-span" [label]="t('pestCatalog.form.recommendedTreatment')" [rows]="3" [value]="v().recommendedTreatment" (changed)="set({ recommendedTreatment: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('pestCatalog.form.intervalDays')" mode="numeric" [value]="v().intervalDays" (changed)="set({ intervalDays: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('pestCatalog.form.phiDays')" mode="numeric" [value]="v().phiDays" (changed)="set({ phiDays: $event })"></tohfa-ip-text>
          </div>
        </tohfa-ip-section>

        <div class="ck-form-footer">
          <button type="button" class="btn" (click)="nav.back()">{{ t('ip.action.cancel') }}</button>
          <button type="submit" class="btn btn-primary" [disabled]="saving()">{{ t(isEdit ? 'ip.action.saveChanges' : 'ip.action.save') }}</button>
        </div>
      </form>
    }

    @if (picking()) {
      <tohfa-produce-modal [title]="t('pestCatalog.crops.pickerTitle')" (closed)="picking.set(false)">
        @if (store.crops.data() === undefined) {
          @if (store.crops.error()) {
            <p class="error-text" role="alert">{{ t('pestCatalog.crops.loadError') }}</p>
            <button type="button" class="btn" (click)="store.crops.reload()">{{ t('pestCatalog.action.retry') }}</button>
          } @else {
            <p class="muted">{{ t('pestCatalog.crops.loading') }}</p>
          }
        } @else {
          <div class="ip-options">
            @for (crop of cropOptions(); track crop.id) {
              <button type="button" class="chip" role="checkbox" [class.selected]="v().cropIds.includes(crop.id)" [attr.aria-checked]="v().cropIds.includes(crop.id)" (click)="toggleCrop(crop.id)">{{ crop.name }}</button>
            } @empty {
              <p class="muted">{{ t('pestCatalog.crops.empty') }}</p>
            }
          </div>
        }
        <div class="btn-row">
          <button type="button" class="btn btn-primary" data-autofocus (click)="picking.set(false)">{{ t('pestCatalog.action.done') }}</button>
        </div>
      </tohfa-produce-modal>
    }
  `,
})
export class InputsPestFormComponent {
  private readonly api = inject(InputsPestService);
  private readonly dialogs = inject(ProduceDialogs);
  readonly nav = inject(InputsPestNav);
  readonly store = inject(InputsPestStore);

  readonly t = ipt;
  readonly categories = plainOptions(PEST_CATEGORIES);
  readonly cropsEditable = this.store.can(PERM.crops);
  readonly isEdit = this.nav.view() === 'edit_pest';
  readonly row = new Resource<PestLibraryItem>();
  readonly loadError = computed(() => (this.row.error() === null ? null : produceErrorText(this.row.error())));

  private readonly initial = computed(() => pestFormFromItem(this.row.data()));
  readonly v = signal<PestFormValues>(pestFormFromItem(null));
  readonly extra = signal(NOT_SAVED);
  readonly saving = signal(false);
  readonly picking = signal(false);

  readonly cropOptions = computed(() => cropPickerOptions(this.store.crops.data()?.items ?? [], this.v().cropIds));
  readonly cropText = computed(() =>
    selectedCropNames(this.v().cropIds, this.store.crops.data()?.items, {
      cropIds: this.initial().cropIds,
      crops: this.row.data()?.crops ?? [],
    }).join(', '),
  );

  private readonly inputNames = computed(() => this.store.approvedInputs.data()?.items.map((i) => i.name) ?? []);
  /** The entry's own saved list stays on offer as one row, so a change can be undone. */
  readonly treatmentOptions = computed(() => {
    const saved = this.initial().organicTreatments.join(', ');
    return plainOptions([...new Set([...(saved === '' ? [] : [saved]), ...this.inputNames()])]);
  });
  readonly inputsState = computed(() =>
    this.store.can(PERM.inputsView) ? pickerState(this.store.approvedInputs, this.inputNames().length, 'pestCatalog.picker.emptyInputs') : ipt('pestCatalog.picker.noInputAccess'),
  );
  readonly guideOptions = computed(() => plainOptions([...new Set(this.store.activeGuides.data()?.items.map((g) => g.title) ?? [])]));
  readonly guidesState = computed(() => pickerState(this.store.activeGuides, this.guideOptions().length, 'pestCatalog.picker.emptyGuides'));

  constructor() {
    this.store.loadApprovedInputs();
    this.store.loadActiveGuides();
    this.store.loadCrops();
    const id = this.nav.id();
    if (this.isEdit && id !== undefined) this.row.load(id, () => this.api.pest(id));
    effect(() => this.v.set(this.initial()), { allowSignalWrites: true });
  }

  set(patch: Partial<PestFormValues>): void {
    this.v.update((v) => ({ ...v, ...patch }));
  }

  setExtra(patch: Partial<typeof NOT_SAVED>): void {
    this.extra.update((v) => ({ ...v, ...patch }));
  }

  pickTreatment(picked: string): void {
    this.set({ organicTreatments: pickTreatments(picked, this.initial().organicTreatments) });
  }

  toggleCrop(id: string): void {
    this.set({ cropIds: toggleId(this.v().cropIds, id) });
  }

  save(event: Event): void {
    event.preventDefault();
    if (this.saving()) return;
    const error = validatePestForm(this.v());
    if (error !== null) {
      this.showFormError(error);
      return;
    }
    const access = { cropsEditable: this.cropsEditable };
    const existing = this.row.data();
    const patch = existing === undefined ? null : buildPestPatch(existing, this.v(), access);
    if (patch !== null && Object.keys(patch).length === 0) {
      this.dialogs.notice(ipt('pestCatalog.form.nothingChanged'), '');
      return;
    }
    this.saving.set(true);
    const request = existing === undefined || patch === null ? this.api.createPest(buildPestCreate(this.v(), access)) : this.api.updatePest(existing.id, patch);
    request.subscribe({
      next: this.nav.backFromHere(),
      error: (err: unknown) => {
        this.saving.set(false);
        this.dialogs.notice(ipt('pestCatalog.error.saveTitle'), produceErrorText(err), 'error');
      },
    });
  }

  private showFormError(error: PestFormError): void {
    if (error === 'name') this.dialogs.notice(ipt('ip.pest.nameTitle'), ipt('ip.pest.nameBody'));
    else if (error === 'category') this.dialogs.notice(ipt('ip.pest.categoryTitle'), ipt('ip.pest.categoryBody'));
    else {
      const field = ipt(error === 'intervalDays' ? 'pestCatalog.form.intervalDays' : 'pestCatalog.form.phiDays');
      this.dialogs.notice(ipt('pestCatalog.error.formTitle'), ipt('pestCatalog.error.daysInvalid', { field }));
    }
  }
}
