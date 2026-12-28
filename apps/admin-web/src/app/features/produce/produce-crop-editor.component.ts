/**
 * The crop type form (mobile AddCropTypeScreen, BR-257 / BR-263 / BR-264). Edit PATCHes only what changed against the
 * crop as it was when the form opened; nothing changed sends nothing and goes back. Save waits for an image upload.
 */
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal, type OnInit } from '@angular/core';
import { isCropImageUploadIdRejected } from './produce-api.logic';
import { CropImageUpload, ProduceCropImageComponent } from './produce-crop-image.component';
import { ProduceCropStagesComponent } from './produce-crop-stages.component';
import {
  CROP_FIELD_MAX,
  GRADE_LABEL,
  GRADE_OPTIONS,
  SEASON_LABEL,
  SEASON_OPTIONS,
  SOIL_OPTIONS,
  ZONE_OPTIONS,
  applyPattern,
  attributeOptionsFor,
  buildCreateBody,
  buildUpdateBody,
  categoryLabel,
  cropFormFromMaster,
  cropFormProblem,
  emptyCropForm,
  hasAnyStageDays,
  isSupportedGrade,
  offeredCategories,
  resolveCategoryId,
  sanitizeDays,
  type AttributeField,
  type CropFormValues,
  type SeasonLabel,
  type StageRow,
} from './produce-crop-form.logic';
import { ProduceDialogs } from './produce-dialogs';
import { ProduceReferenceValuesComponent } from './produce-reference-values.component';
import { ProduceSelectAddComponent, plainOptions, type SelectOption } from './produce-select-add.component';
import { produceErrorText } from './produce.logic';
import { ProduceNav } from './produce.nav';
import { Resource, inputValue } from './produce.resource';
import { ProduceService } from './produce.service';
import { ProduceStore } from './produce.store';
import { pt, type ProduceStringKey } from './produce.strings';
import type { CropAttributeOptionsDto, CropGrowthPatternListDto, CropMasterDto } from './produce.types';

type TagList = 'zones' | 'soils';
type TextField = 'name' | 'localName' | 'description';

const ATTRIBUTES: readonly { key: AttributeField; label: ProduceStringKey; placeholder: ProduceStringKey; max: number }[] = [
  { key: 'scientificName', label: 'produce.addCrop.scientificName', placeholder: 'produce.addCrop.scientificNamePlaceholder', max: CROP_FIELD_MAX.botanicalName },
  { key: 'family', label: 'produce.addCrop.family', placeholder: 'produce.addCrop.familyPlaceholder', max: CROP_FIELD_MAX.family },
  { key: 'classification', label: 'produce.addCrop.classification', placeholder: 'produce.addCrop.classificationPlaceholder', max: CROP_FIELD_MAX.classification },
  { key: 'variety', label: 'produce.addCrop.variety', placeholder: 'produce.addCrop.varietyPlaceholder', max: CROP_FIELD_MAX.variety },
];

const TAG_LISTS: readonly { key: TagList; label: ProduceStringKey; placeholder: ProduceStringKey; base: readonly string[] }[] = [
  { key: 'zones', label: 'produce.addCrop.zone', placeholder: 'produce.addCrop.zonePlaceholder', base: ZONE_OPTIONS },
  { key: 'soils', label: 'produce.addCrop.soil', placeholder: 'produce.addCrop.soilPlaceholder', base: SOIL_OPTIONS },
];

const HARVEST_DAY_DIGITS = 4;

@Component({
  selector: 'tohfa-produce-crop-editor',
  standalone: true,
  imports: [ProduceSelectAddComponent, ProduceCropImageComponent, ProduceCropStagesComponent, ProduceReferenceValuesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  templateUrl: './produce-crop-editor.component.html',
})
export class ProduceCropEditorComponent implements OnInit {
  private readonly api = inject(ProduceService);
  private readonly dialogs = inject(ProduceDialogs);
  private readonly destroyRef = inject(DestroyRef);
  readonly store = inject(ProduceStore);
  readonly nav = inject(ProduceNav);

  /** Null adds a crop. */
  readonly crop = input.required<CropMasterDto | null>();
  readonly readOnly = input.required<boolean>();

  readonly t = pt;
  readonly max = CROP_FIELD_MAX;
  readonly harvestDigits = HARVEST_DAY_DIGITS;
  readonly attributes = ATTRIBUTES;
  readonly tagLists = TAG_LISTS;
  readonly seasons: readonly SelectOption[] = SEASON_OPTIONS.map((s) => ({ value: s, label: pt(SEASON_LABEL[s]) }));
  readonly gradeOptions: readonly SelectOption[] = GRADE_OPTIONS.map((g) => ({ value: g, label: pt(GRADE_LABEL[g]) }));

  readonly form = signal<CropFormValues>(emptyCropForm());
  private original: CropFormValues | undefined;
  /** The crop when the form opened: a list refetch behind the form must not move the base of the PATCH. */
  readonly editing = signal<CropMasterDto | null>(null);
  image!: CropImageUpload;
  readonly saving = signal(false);

  /** "+ Add" values and the crop's own, so they stay selectable whatever the server lists. */
  private readonly extra = signal<Partial<Record<AttributeField | TagList, readonly string[]>>>({});
  /** A multi-value dropdown shows the last value picked; its chips are the chosen set. */
  readonly lastPicked = signal<Partial<Record<TagList | 'grades', string>>>({});

  private readonly attributeOptions = new Resource<CropAttributeOptionsDto>();
  private readonly patterns = new Resource<CropGrowthPatternListDto>();
  private readonly patternList = computed(() => this.patterns.data()?.items ?? []);
  readonly patternOptions = computed<SelectOption[]>(() => this.patternList().map((p) => ({ value: p.key, label: p.name })));
  readonly patternValue = computed(() => (this.patternList().some((p) => p.key === this.form().growthPatternKey) ? (this.form().growthPatternKey ?? '') : ''));

  readonly categoryStatus = computed(() => (this.store.categories.data() ? 'ready' : this.store.categories.error() ? 'error' : 'loading'));
  private readonly choices = computed(() => {
    const crop = this.editing();
    return offeredCategories(this.store.categories.data()?.items, crop ? { id: crop.categoryId } : undefined);
  });
  readonly categoryOptions = computed<SelectOption[]>(() => this.choices().map((c) => ({ value: c.id, label: categoryLabel(c) })));
  readonly categoryValue = computed(() => resolveCategoryId(this.form().categoryId, this.choices()) ?? '');

  readonly options = computed<Record<AttributeField | TagList, SelectOption[]>>(() => {
    const extra = this.extra();
    const merged = (key: AttributeField | TagList, base: readonly string[]) => plainOptions([...new Set([...base, ...(extra[key] ?? [])])]);
    const data = this.attributeOptions.data();
    return {
      scientificName: merged('scientificName', attributeOptionsFor(data, 'scientificName')),
      family: merged('family', attributeOptionsFor(data, 'family')),
      classification: merged('classification', attributeOptionsFor(data, 'classification')),
      variety: merged('variety', attributeOptionsFor(data, 'variety')),
      zones: merged('zones', ZONE_OPTIONS),
      soils: merged('soils', SOIL_OPTIONS),
    };
  });
  readonly tags = computed<Record<TagList | 'grades', SelectOption[]>>(() => ({
    zones: plainOptions(this.form().zones),
    soils: plainOptions(this.form().soils),
    grades: this.form().grades.map((g) => ({ value: g, label: pt(GRADE_LABEL[g]) })),
  }));

  constructor() {
    this.store.loadCategories();
    this.attributeOptions.load('attributes', () => this.api.attributeOptions());
    this.patterns.load('patterns', () => this.api.growthPatterns());
    this.destroyRef.onDestroy(() => this.image?.dispose());
  }

  ngOnInit(): void {
    const crop = this.crop();
    this.editing.set(crop);
    this.image = new CropImageUpload(this.api, crop?.imageUrl);
    if (crop === null) return;
    this.original = cropFormFromMaster(crop);
    this.form.set(this.original);
    const own = (value: string): string[] => (value === '' ? [] : [value]);
    this.extra.set({
      scientificName: own(this.original.scientificName),
      family: own(this.original.family),
      classification: own(this.original.classification),
      variety: own(this.original.variety),
      zones: this.original.zones,
      soils: this.original.soils,
    });
  }

  setText(field: TextField, event: Event): void {
    this.patch({ [field]: inputValue(event) });
  }

  setHarvestDays(box: HTMLInputElement): void {
    box.value = sanitizeDays(box.value);
    this.patch({ harvestDays: box.value });
  }

  setCategory(categoryId: string): void {
    this.patch({ categoryId });
  }

  setSeason(season: string): void {
    this.patch({ season: season as SeasonLabel });
  }

  setAttribute(key: AttributeField, value: string): void {
    this.patch({ [key]: value });
  }

  addAttribute(key: AttributeField, value: string): void {
    this.remember(key, value);
    this.setAttribute(key, value);
  }

  setStages(stages: StageRow[]): void {
    this.patch({ stages });
  }

  pickTag(key: TagList, value: string): void {
    const current = this.form()[key];
    if (!current.includes(value)) {
      if (current.length >= CROP_FIELD_MAX.listItems) this.dialogs.notice(pt('produce.required.title'), pt('produce.addCrop.tooMany'));
      else this.patch({ [key]: [...current, value] });
    }
    this.lastPicked.update((p) => ({ ...p, [key]: value }));
  }

  addTag(key: TagList, value: string): void {
    this.remember(key, value);
    this.pickTag(key, value);
  }

  removeTag(key: TagList, value: string): void {
    this.patch({ [key]: this.form()[key].filter((v) => v !== value) });
  }

  pickGrade(value: string): void {
    if (!isSupportedGrade(value)) return;
    if (!this.form().grades.includes(value)) this.patch({ grades: [...this.form().grades, value] });
    this.lastPicked.update((p) => ({ ...p, grades: value }));
  }

  removeGrade(value: string): void {
    this.patch({ grades: this.form().grades.filter((g) => g !== value) });
  }

  /** Replacing the list throws away typed days, so it asks first when there are any. */
  pickPattern(key: string): void {
    const pattern = this.patternList().find((p) => p.key === key);
    if (pattern === undefined) return;
    const apply = (): void => this.form.update((f) => applyPattern(f, pattern));
    if (!hasAnyStageDays(this.form().stages)) {
      apply();
      return;
    }
    this.dialogs.confirm({
      title: pt('produce.addCrop.stages.replaceTitle'),
      message: pt('produce.addCrop.stages.replaceBody', { pattern: pattern.name }),
      confirmLabel: pt('produce.addCrop.stages.replaceConfirm'),
      onConfirm: apply,
    });
  }

  save(event: Event): void {
    event.preventDefault();
    if (this.readOnly() || this.saving() || this.image.uploading()) return;
    const form = this.form();
    const problem = cropFormProblem(form, this.choices(), this.categoryStatus(), this.original);
    if (problem !== null) {
      this.dialogs.notice(problem.title, problem.message);
      return;
    }
    const categoryId = this.categoryValue();
    const imageUploadId = this.image.saveField();
    const crop = this.editing();

    if (crop !== null && this.original !== undefined) {
      const body = buildUpdateBody(form, this.original, categoryId, crop.categoryId);
      if (imageUploadId !== undefined) body.imageUploadId = imageUploadId;
      if (Object.keys(body).length === 0) this.nav.back();
      else this.send(this.api.updateCrop(crop.id, body), 'produce.addCrop.updated', form.name.trim());
      return;
    }
    const body = buildCreateBody(form, categoryId);
    if (typeof imageUploadId === 'string') body.imageUploadId = imageUploadId;
    this.send(this.api.createCrop(body), 'produce.addCrop.registered', form.name.trim());
  }

  private send(request: ReturnType<ProduceService['updateCrop']>, title: ProduceStringKey, name: string): void {
    this.saving.set(true);
    const leave = this.nav.backFromHere();
    request.subscribe({
      next: () => {
        this.saving.set(false);
        this.dialogs.notice(pt(title), pt('produce.addCrop.savedBody', { name }), 'success', leave);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        const message = isCropImageUploadIdRejected(err) ? pt('produce.addCrop.image.error.rejected') : produceErrorText(err);
        this.dialogs.notice(pt('produce.error.title'), message, 'error');
      },
    });
  }

  private patch(change: Partial<CropFormValues>): void {
    this.form.update((f) => ({ ...f, ...change }));
  }

  private remember(key: AttributeField | TagList, value: string): void {
    this.extra.update((e) => ({ ...e, [key]: [...new Set([...(e[key] ?? []), value])] }));
  }
}
