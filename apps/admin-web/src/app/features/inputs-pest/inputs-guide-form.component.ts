/**
 * `view=add_guide` / `edit_guide`: POST and PATCH /admin/treatment-guides (BR-309). An edit starts from the server's
 * row and sends only what changed. There is no single-guide GET, so the row is found in the list.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { ProduceGateComponent } from '../produce/produce-parts.component';
import { produceErrorText } from '../produce/produce.logic';
import { Resource } from '../produce/produce.resource';
import { InputsPestSelectComponent, InputsPestTextComponent, pickerState, plainOptions } from './inputs-pest-fields.component';
import {
  buildGuideCreate,
  buildGuidePatch,
  cropPickerOptions,
  guideFormFromView,
  guideListQuery,
  guideTypeLabel,
  validateGuideForm,
  type GuideFormValues,
} from './inputs-pest-library.logic';
import { GROWING_STAGES, GUIDE_TYPES, GUIDE_UNITS } from './inputs-pest-options';
import { InputsPestHeaderComponent, InputsPestSectionComponent } from './inputs-pest-parts.component';
import { PERM } from './inputs-pest-views.logic';
import { InputsPestNav } from './inputs-pest.nav';
import { InputsPestService } from './inputs-pest.service';
import { InputsPestStore } from './inputs-pest.store';
import { ipt } from './inputs-pest.strings';
import type { CursorPage, TreatmentGuideView } from './inputs-pest.types';

const orNull = (value: string): string | null => (value === '' ? null : value);

@Component({
  selector: 'tohfa-inputs-guide-form',
  standalone: true,
  imports: [InputsPestHeaderComponent, InputsPestSectionComponent, InputsPestTextComponent, InputsPestSelectComponent, ProduceGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './inputs-pest-shared.css'],
  template: `
    <tohfa-ip-header icon="menu_book" [title]="t(isEdit ? 'ip.guide.edit' : 'ip.guide.add')"></tohfa-ip-header>
    @if (isEdit && !guide()) {
      <tohfa-produce-gate [loading]="list.loading()" [error]="loadError()" (retry)="list.reload()"></tohfa-produce-gate>
    } @else {
      <form (submit)="save($event)">
        <tohfa-ip-section icon="info" [title]="t('ip.guide.overview')">
          <div class="pc-form-grid">
            <tohfa-ip-text [label]="t('ip.guide.title')" [required]="true" [value]="v().title" (changed)="set({ title: $event })"></tohfa-ip-text>
            <tohfa-ip-select [label]="t('ip.guide.type')" [required]="true" [options]="types" [value]="v().guideType" (changed)="set({ guideType: $event })"></tohfa-ip-select>
            <tohfa-ip-select [label]="t('ip.guide.input')" [clear]="t('pestCatalog.picker.clear')" [options]="inputOptions()" [storedLabel]="storedInput()" [state]="inputsState()" [hint]="t('ip.pest.approvedOnly')" [value]="v().inputId ?? ''" (changed)="setInput($event)"></tohfa-ip-select>
            <tohfa-ip-select [label]="t('ip.guide.pest')" [clear]="t('pestCatalog.picker.clear')" [options]="pestOptions()" [storedLabel]="storedPest()" [state]="pestsState()" [value]="v().pestId ?? ''" (changed)="setPest($event)"></tohfa-ip-select>
            @if (cropsEditable) {
              <tohfa-ip-select [label]="t('ip.pest.crops')" [clear]="t('pestCatalog.picker.clear')" [options]="cropOptions()" [storedLabel]="v().cropName" [state]="cropsState()" [value]="v().cropId ?? ''" (changed)="pickCrop($event)"></tohfa-ip-select>
            } @else {
              <div class="field">
                <span class="label">{{ t('ip.pest.crops') }}</span>
                <p>{{ v().cropName ?? t('pestCatalog.crops.noneSaved') }}</p>
                <span class="hint">{{ t('pestCatalog.guide.cropNoAccess') }}</span>
              </div>
            }
            <tohfa-ip-select [label]="t('ip.guide.stage')" [clear]="t('pestCatalog.picker.clear')" [options]="stages" [value]="v().growingStage" (changed)="set({ growingStage: $event })"></tohfa-ip-select>
          </div>
        </tohfa-ip-section>

        <tohfa-ip-section icon="list_alt" [title]="t('ip.guide.instructions')">
          <div class="pc-form-grid">
            <tohfa-ip-text class="pc-span" [label]="t('ip.input.method')" [required]="true" [value]="v().applicationMethod" (changed)="set({ applicationMethod: $event })"></tohfa-ip-text>
            <tohfa-ip-text class="pc-span" [label]="t('ip.guide.instructions')" [required]="true" [rows]="3" [value]="v().instructions" (changed)="set({ instructions: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('ip.input.dosage')" [value]="v().dosage" (changed)="set({ dosage: $event })"></tohfa-ip-text>
            <tohfa-ip-select [label]="t('ip.input.unit')" [clear]="t('pestCatalog.picker.clear')" [options]="units" [value]="v().unit" (changed)="set({ unit: $event })"></tohfa-ip-select>
            <tohfa-ip-text class="pc-span" [label]="t('ip.guide.timing')" [value]="v().frequency" (changed)="set({ frequency: $event })"></tohfa-ip-text>
          </div>
        </tohfa-ip-section>

        <tohfa-ip-section icon="shield" [title]="t('ip.guide.safety')">
          <div class="pc-form-grid">
            <tohfa-ip-text [label]="t('ip.guide.precautions')" [required]="true" [rows]="3" [value]="v().precautions" (changed)="set({ precautions: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('ip.guide.restrictions')" [rows]="3" [value]="v().restrictions" (changed)="set({ restrictions: $event })"></tohfa-ip-text>
          </div>
        </tohfa-ip-section>

        <div class="ck-form-footer">
          <button type="button" class="btn" (click)="nav.back()">{{ t('ip.action.cancel') }}</button>
          <button type="submit" class="btn btn-primary" [disabled]="saving()">{{ t(isEdit ? 'ip.action.saveChanges' : 'ip.guide.save') }}</button>
        </div>
      </form>
    }
  `,
})
export class InputsGuideFormComponent {
  private readonly api = inject(InputsPestService);
  private readonly dialogs = inject(ProduceDialogs);
  private readonly store = inject(InputsPestStore);
  readonly nav = inject(InputsPestNav);

  readonly t = ipt;
  readonly types = plainOptions(GUIDE_TYPES);
  readonly stages = plainOptions(GROWING_STAGES);
  readonly units = plainOptions(GUIDE_UNITS);
  readonly cropsEditable = this.store.can(PERM.crops);
  readonly isEdit = this.nav.view() === 'edit_guide';
  private readonly id = this.nav.id();

  readonly list = new Resource<CursorPage<TreatmentGuideView>>();
  readonly guide = computed(() => this.list.data()?.items.find((g) => g.id === this.id));
  readonly loadError = computed(() => (this.list.error() === null ? null : produceErrorText(this.list.error())));
  private readonly initial = computed(() => {
    const guide = this.guide();
    return guideFormFromView(guide, guide === undefined ? '' : guideTypeLabel(guide.method));
  });
  readonly v = signal<GuideFormValues>(guideFormFromView(null));
  readonly saving = signal(false);

  readonly inputOptions = computed(() => this.store.approvedInputs.data()?.items.map((i) => ({ value: i.id, label: i.name })) ?? []);
  readonly pestOptions = computed(() => this.store.activePests.data()?.items.map((p) => ({ value: p.id, label: p.name })) ?? []);
  readonly cropOptions = computed(() => {
    const id = this.v().cropId;
    return cropPickerOptions(this.store.crops.data()?.items ?? [], id === null ? [] : [id]).map((c) => ({ value: c.id, label: c.name }));
  });
  readonly inputsState = computed(() =>
    this.store.can(PERM.inputsView) ? pickerState(this.store.approvedInputs, this.inputOptions().length, 'pestCatalog.picker.emptyInputs') : ipt('pestCatalog.picker.noInputAccess'),
  );
  readonly pestsState = computed(() => pickerState(this.store.activePests, this.pestOptions().length, 'pestCatalog.picker.emptyPests'));
  readonly cropsState = computed(() =>
    pickerState(this.store.crops, this.cropOptions().length, 'pestCatalog.crops.empty', 'pestCatalog.crops.loading', 'pestCatalog.crops.loadError'),
  );
  readonly storedInput = computed(() => ipt(this.store.approvedInputs.loading() ? 'pestCatalog.picker.loading' : 'pestCatalog.guide.inputNotListed'));
  readonly storedPest = computed(() => ipt(this.store.activePests.loading() ? 'pestCatalog.picker.loading' : 'pestCatalog.guide.pestNotListed'));

  constructor() {
    this.store.loadApprovedInputs();
    this.store.loadActivePests();
    this.store.loadCrops();
    if (this.isEdit && this.id !== undefined) this.list.load('guides', () => this.api.guides(guideListQuery(true)));
    effect(() => this.v.set(this.initial()), { allowSignalWrites: true });
  }

  set(patch: Partial<GuideFormValues>): void {
    this.v.update((v) => ({ ...v, ...patch }));
  }

  setInput(id: string): void {
    this.set({ inputId: orNull(id) });
  }

  setPest(id: string): void {
    this.set({ pestId: orNull(id) });
  }

  pickCrop(id: string): void {
    this.set({ cropId: orNull(id), cropName: this.cropOptions().find((c) => c.value === id)?.label ?? null });
  }

  save(event: Event): void {
    event.preventDefault();
    if (this.saving()) return;
    if (validateGuideForm(this.v()) !== null) {
      this.dialogs.notice(ipt('ip.guide.missingTitle'), ipt('ip.guide.missingBody'));
      return;
    }
    const access = { cropsEditable: this.cropsEditable };
    const existing = this.guide();
    const patch = existing === undefined ? null : buildGuidePatch(existing, this.v(), { ...access, initialGuideType: this.initial().guideType });
    if (patch !== null && Object.keys(patch).length === 0) {
      this.dialogs.notice(ipt('pestCatalog.form.nothingChanged'), '');
      return;
    }
    this.saving.set(true);
    const request = existing === undefined || patch === null ? this.api.createGuide(buildGuideCreate(this.v(), access)) : this.api.updateGuide(existing.id, patch);
    request.subscribe({
      next: this.nav.backFromHere(),
      error: (err: unknown) => {
        this.saving.set(false);
        this.dialogs.notice(ipt('ip.guide.saveError'), produceErrorText(err), 'error');
      },
    });
  }
}
