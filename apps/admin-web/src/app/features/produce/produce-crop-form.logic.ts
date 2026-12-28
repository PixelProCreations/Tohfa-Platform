/**
 * Pure decisions behind Add / Edit Crop Type: option lists, supported grades, the season to months mapping, the
 * editable growth stage list a growth pattern fills (BR-264), the required-field check and the exact bodies sent to
 * POST / PATCH /admin/crop-master (BR-257). Ported from the mobile cropFormLogic.ts (origin/Dev).
 */
import { pt, type ProduceStringKey } from './produce.strings';
import {
  CROP_SUPPORTED_GRADES,
  type CreateCropMasterBody,
  type CropAttributeOptionsDto,
  type CropGrowthPatternDto,
  type CropGrowthStageDto,
  type CropGrowthStageInput,
  type CropMasterDto,
  type CropSupportedGrade,
  type UpdateCropMasterBody,
} from './produce.types';

// ---------------------------------------------------------------------------
// Option lists, as the design draws them
// ---------------------------------------------------------------------------

/** Zones are reference data an API should supply; the design starts the list empty and lets the admin "+ Add". */
export const ZONE_OPTIONS: string[] = [];
export const SOIL_OPTIONS = ['Loam', 'Black Clay', 'Forest Loam'];

/** The Botanical & classification dropdowns, each fed by one list of GET /admin/crop-attribute-options. */
export type AttributeField = 'scientificName' | 'family' | 'classification' | 'variety';

const ATTRIBUTE_LIST: Record<AttributeField, keyof CropAttributeOptionsDto> = {
  scientificName: 'botanicalNames',
  family: 'families',
  classification: 'classifications',
  variety: 'varieties',
};

/**
 * The server's options for one Botanical & classification field. Loading, failed or a malformed list gives [] (the
 * dropdown then still offers the crop's own value and "+ Add"); blanks and non-strings are dropped, the order kept.
 */
export function attributeOptionsFor(data: Partial<CropAttributeOptionsDto> | null | undefined, field: AttributeField): string[] {
  const raw: unknown = data?.[ATTRIBUTE_LIST[field]];
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((v): v is string => typeof v === 'string' && v.trim() !== ''))];
}

/** Longest text each field may carry (crops.schema.ts createCropMasterBody). */
export const CROP_FIELD_MAX = {
  name: 120,
  nameTa: 120,
  botanicalName: 160,
  family: 120,
  classification: 120,
  variety: 120,
  description: 2000,
  listItem: 80,
  listItems: 20,
} as const;

// ---------------------------------------------------------------------------
// Category
// ---------------------------------------------------------------------------

/** One entry of GET /catalog/categories as the form reads it (the server sends only active categories). */
export interface CatalogCategoryLite {
  id: string;
  slug: string;
  name: string;
  sortOrder?: number | null | undefined;
}

/** One choice of the category field. `inCatalog` is false only for an edited crop's own, no longer listed category. */
export interface CategoryChoice {
  id: string;
  /** null for the kept current category, which the catalog no longer lists. */
  slug: string | null;
  /** The server's name; '' for the kept current category when its name is unknown. */
  name: string;
  inCatalog: boolean;
}

/** The current category of an edited crop: kept selectable even when the catalog no longer lists it. */
export interface KeptCategory {
  id: string;
  name?: string | null | undefined;
}

const orderOf = (c: CatalogCategoryLite): number =>
  typeof c.sortOrder === 'number' && Number.isFinite(c.sortOrder) ? c.sortOrder : Number.MAX_SAFE_INTEGER;

/**
 * The categories the form offers: EVERY category GET /catalog/categories returns (owner: the choices come from the
 * real list, never a fixed set), ordered by sortOrder then name, malformed or repeated entries dropped. An edited
 * crop's current category stays selectable when the list lacks it (inactive / removed), at the end, so Edit never
 * forces a category change. Not loaded (undefined) gives only that kept category, if any.
 */
export function offeredCategories(
  catalog: readonly CatalogCategoryLite[] | undefined,
  keep?: KeptCategory | undefined,
): CategoryChoice[] {
  const seen = new Set<string>();
  const valid = (Array.isArray(catalog) ? catalog : []).filter((c): c is CatalogCategoryLite => {
    if (c === null || typeof c !== 'object' || !nonBlank(c.id) || seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });
  const choices: CategoryChoice[] = valid
    .map((c, i) => ({ c, i }))
    .sort((a, b) => orderOf(a.c) - orderOf(b.c) || text(a.c.name).localeCompare(text(b.c.name)) || a.i - b.i)
    .map(({ c }) => ({ id: c.id, slug: nonBlank(c.slug) ? c.slug : null, name: text(c.name), inCatalog: true }));
  if (keep !== undefined && nonBlank(keep.id) && !seen.has(keep.id)) {
    choices.push({ id: keep.id, slug: null, name: text(keep.name), inCatalog: false });
  }
  return choices;
}

/** The id to send for the chosen category: the choice itself when the field offers it, otherwise undefined. */
export function resolveCategoryId(categoryId: string | undefined, choices: readonly CategoryChoice[]): string | undefined {
  if (categoryId === undefined) return undefined;
  return choices.some((c) => c.id === categoryId) ? categoryId : undefined;
}

// ---------------------------------------------------------------------------
// Season
// ---------------------------------------------------------------------------

export const SEASON_OPTIONS = ['Kharif', 'Rabi', 'Zaid', 'All Seasons'] as const;
export type SeasonLabel = (typeof SEASON_OPTIONS)[number];

const SEASON_MONTHS: Record<SeasonLabel, number[]> = {
  Kharif: [6, 7, 8, 9, 10],
  Rabi: [11, 12, 1, 2, 3],
  Zaid: [3, 4, 5, 6],
  'All Seasons': [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
};

/** The months (1..12) a Suitable Season label means. The server just stores the array. */
export function seasonMonthsFor(season: SeasonLabel): number[] {
  return [...SEASON_MONTHS[season]];
}

/** The season label closest to a crop's stored months; '' when it has none. Exact matches win, otherwise the largest overlap. */
export function seasonLabelFor(months: readonly number[] | null | undefined): SeasonLabel | '' {
  const have = new Set((months ?? []).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12));
  if (have.size === 0) return '';
  let best: SeasonLabel = 'All Seasons';
  let bestScore = -1;
  for (const label of SEASON_OPTIONS) {
    const want = new Set(SEASON_MONTHS[label]);
    const shared = [...have].filter((m) => want.has(m)).length;
    const score = shared / (have.size + want.size - shared);
    if (score > bestScore) {
      best = label;
      bestScore = score;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Growth stages (BR-264): a growth pattern fills the list, then every row is editable
// ---------------------------------------------------------------------------

/**
 * One stage row of the form. `id` is client-only (a stable React key while rows move); `days` is the digits as
 * typed. `nameTa` is the Tamil name the server supplied for this exact name: renaming clears it.
 */
export interface StageRow {
  id: string;
  name: string;
  nameTa: string | null;
  days: string;
}

/**
 * The server's limits on a crop's stage list (crops.schema.ts growthStages). Contract limits like CROP_FIELD_MAX,
 * not business thresholds: at most 20 entries, a name of at most 80 characters, at most 3650 days (ten years) a stage.
 */
export const STAGE_LIMITS = { maxStages: 20, nameMax: 80, daysMax: 3650 } as const;

/** The first problem validateStages finds; each has its own message. */
export type StageProblem = 'tooManyStages' | 'stageNameMissing' | 'stageNameTooLong' | 'stageNameDuplicate' | 'stageDaysTooLarge';

let lastStageId = 0;
function newStageId(): string {
  lastStageId += 1;
  return `stage-${lastStageId}`;
}

function newStageRow(name: string, nameTa: string | null, days: string): StageRow {
  return { id: newStageId(), name, nameTa, days };
}

const nonBlank = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** Digits only: a stage length is a whole number of days. */
export function sanitizeDays(raw: string): string {
  return raw.replace(/[^0-9]/g, '');
}

function daysOf(raw: string | undefined): number {
  const n = parseInt(raw ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** A pattern's stages as rows, in the pattern's order, with the days left blank for the admin to type. */
export function stageRowsFromPattern(pattern: Pick<CropGrowthPatternDto, 'stages'>): StageRow[] {
  const stages = Array.isArray(pattern.stages) ? pattern.stages : [];
  return stages
    .filter((s) => s && nonBlank(s.name))
    .map((s, i) => ({ s, i, order: Number.isFinite(s.sortOrder) ? s.sortOrder : Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => a.order - b.order || a.i - b.i)
    .map(({ s }) => newStageRow(s.name, nonBlank(s.nameTa) ? s.nameTa : null, ''));
}

/** Picking a pattern REPLACES the stage list with its stages and records the pattern on the crop. */
export function applyPattern(form: CropFormValues, pattern: CropGrowthPatternDto): CropFormValues {
  return { ...form, stages: stageRowsFromPattern(pattern), growthPatternKey: pattern.key };
}

/** Appends an empty row; a full list (STAGE_LIMITS.maxStages) is returned unchanged. */
export function addStage(rows: readonly StageRow[]): StageRow[] {
  if (rows.length >= STAGE_LIMITS.maxStages) return [...rows];
  return [...rows, newStageRow('', null, '')];
}

export function removeStage(rows: readonly StageRow[], id: string): StageRow[] {
  return rows.filter((r) => r.id !== id);
}

/** A new name drops the Tamil name: it translated the old text. */
export function renameStage(rows: readonly StageRow[], id: string, name: string): StageRow[] {
  return rows.map((r) => (r.id === id ? { ...r, name, nameTa: null } : r));
}

export function setStageDays(rows: readonly StageRow[], id: string, raw: string): StageRow[] {
  return rows.map((r) => (r.id === id ? { ...r, days: sanitizeDays(raw) } : r));
}

/** Swaps a row with its neighbour above (-1) or below (+1); nothing happens at either end. */
export function moveStage(rows: readonly StageRow[], id: string, direction: -1 | 1): StageRow[] {
  const from = rows.findIndex((r) => r.id === id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= rows.length) return [...rows];
  const next = [...rows];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

/** The live "Total: N days" banner: the sum of the rows' days, blanks counted as 0. */
export function stageTotal(rows: readonly StageRow[]): number {
  return rows.reduce((sum, r) => sum + daysOf(r.days), 0);
}

/** Whether the admin has typed any days, i.e. whether replacing the list would lose work. */
export function hasAnyStageDays(rows: readonly StageRow[]): boolean {
  return rows.some((r) => daysOf(r.days) > 0);
}

/** `fruit_setting` -> `Fruit setting`: a name for a stored stage an older server sent without one. */
function nameFromCode(code: string): string {
  const words = code.replace(/_/g, ' ').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The rows of a crop's own stored template, in order. Garbage entries are skipped; a missing list gives none. */
export function stageRowsFromDto(stages: readonly CropGrowthStageDto[] | null | undefined): StageRow[] {
  const list: readonly unknown[] = Array.isArray(stages) ? stages : [];
  const rows: StageRow[] = [];
  for (const item of list) {
    if (item === null || typeof item !== 'object') continue;
    const s = item as Partial<CropGrowthStageDto>;
    if (typeof s.days !== 'number' || !Number.isFinite(s.days)) continue;
    const name = nonBlank(s.name) ? s.name : nonBlank(s.stageCode) ? nameFromCode(s.stageCode) : '';
    if (name === '') continue;
    rows.push(newStageRow(name, nonBlank(s.nameTa) ? s.nameTa : null, String(Math.max(0, Math.trunc(s.days)))));
  }
  return rows;
}

/** What is sent: the rows with days > 0, in order, in the custom shape; nameTa only when there is one. */
export function growthStagesBody(rows: readonly StageRow[]): CropGrowthStageInput[] {
  return rows
    .filter((r) => daysOf(r.days) > 0)
    .map((r) => ({ name: r.name.trim(), ...(nonBlank(r.nameTa) ? { nameTa: r.nameTa.trim() } : {}), days: daysOf(r.days) }));
}

/** How the server compares names: trimmed, inner whitespace collapsed, case ignored. */
const nameKey = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** The first thing the server would reject in the stages that will be sent, or undefined. 0-day rows are not sent, so not checked. */
export function validateStages(rows: readonly StageRow[]): StageProblem | undefined {
  const sent = rows.filter((r) => daysOf(r.days) > 0);
  if (sent.length > STAGE_LIMITS.maxStages) return 'tooManyStages';
  const seen = new Set<string>();
  for (const r of sent) {
    if (daysOf(r.days) > STAGE_LIMITS.daysMax) return 'stageDaysTooLarge';
    const name = r.name.trim();
    if (name === '') return 'stageNameMissing';
    if (name.length > STAGE_LIMITS.nameMax) return 'stageNameTooLong';
    const key = nameKey(name);
    if (seen.has(key)) return 'stageNameDuplicate';
    seen.add(key);
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Expected harvest days / supported grades
// ---------------------------------------------------------------------------

/** "<n> days" for a typed number of days; undefined when blank or 0. */
export function harvestDaysText(input: string): string | undefined {
  const n = daysOf(input);
  return n > 0 ? `${n} days` : undefined;
}

/** The number out of a stored "90 days"; '' when it is another shape ("90 - 120 days"), which the field cannot show. */
export function harvestDaysFromText(text: string | null | undefined): string {
  const m = /^\s*(\d+)\s*days?\s*$/i.exec(text ?? '');
  return m && daysOf(m[1]) > 0 ? String(daysOf(m[1])) : '';
}

/** The grades the "Grades supported" dropdown offers: the fixed set, canonical order. There is no "+ Add". */
export const GRADE_OPTIONS: readonly CropSupportedGrade[] = CROP_SUPPORTED_GRADES;

export function isSupportedGrade(v: unknown): v is CropSupportedGrade {
  return typeof v === 'string' && (CROP_SUPPORTED_GRADES as readonly string[]).includes(v);
}

/**
 * The grades as stored and sent: known values only (an unknown value or REJECT is dropped), no repeats, in the
 * canonical GRADE_1, GRADE_2, GRADE_3 order whatever order they were picked in.
 */
export function canonicalGrades(grades: readonly unknown[] | null | undefined): CropSupportedGrade[] {
  const have = new Set((Array.isArray(grades) ? grades : []).filter(isSupportedGrade));
  return CROP_SUPPORTED_GRADES.filter((g) => have.has(g));
}

// ---------------------------------------------------------------------------
// The form, its required fields and the bodies it sends
// ---------------------------------------------------------------------------

export interface CropFormValues {
  name: string;
  localName: string;
  /** The chosen catalog category's id (what the body sends); undefined until one is picked. */
  categoryId: string | undefined;
  description: string;
  scientificName: string;
  family: string;
  classification: string;
  variety: string;
  season: SeasonLabel | '';
  zones: string[];
  soils: string[];
  harvestDays: string;
  /** The supported grades as enum values, in the order picked (labels are display only). */
  grades: CropSupportedGrade[];
  /** BR-264: the crop's own stage list, in order. */
  stages: StageRow[];
  /** BR-264: the pattern last picked; null when none. */
  growthPatternKey: string | null;
}

export function emptyCropForm(): CropFormValues {
  return {
    name: '',
    localName: '',
    categoryId: undefined,
    description: '',
    scientificName: '',
    family: '',
    classification: '',
    variety: '',
    season: '',
    zones: [],
    soils: [],
    harvestDays: '',
    grades: [],
    stages: [],
    growthPatternKey: null,
  };
}

const text = (v: string | null | undefined): string => (typeof v === 'string' ? v : '');
const list = (v: readonly string[] | null | undefined): string[] =>
  (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string' && x.trim() !== '');

/** Every field of an existing crop as the form shows it. Any field the server did not send is blank. */
export function cropFormFromMaster(m: CropMasterDto): CropFormValues {
  const patternKey = m.growthPatternKey;
  return {
    name: m.name,
    localName: text(m.nameTa),
    // The crop's real category, whichever it is (Grains, Dry Goods, ... included): the field preselects it.
    categoryId: nonBlank(m.categoryId) ? m.categoryId : undefined,
    description: text(m.description),
    scientificName: text(m.botanicalName),
    family: text(m.family),
    classification: text(m.classification),
    variety: text(m.variety),
    season: seasonLabelFor(m.seasonMonths),
    zones: list(m.suitableZones),
    soils: list(m.suitableSoils),
    harvestDays: harvestDaysFromText(m.durationDays),
    grades: canonicalGrades(m.supportedGrades),
    stages: stageRowsFromDto(m.growthStages),
    growthPatternKey: nonBlank(patternKey) ? patternKey : null,
  };
}

export type RequiredField =
  | 'name'
  | 'category'
  | 'scientificName'
  | 'family'
  | 'classification'
  | 'variety'
  | 'season';

/**
 * The first required (*) field that is not filled, top to bottom, or undefined.
 *
 * Create enforces every * as the design draws it. Edit keeps one exception so
 * that Edit is not blocked on every crop made before this form existed: a
 * required field that was ALREADY empty on the stored crop may stay empty, but
 * one that had a value cannot be blanked. Name and category are always required.
 */
export function firstMissingRequired(
  form: CropFormValues,
  categoryResolved: boolean,
  original: CropFormValues | undefined,
): RequiredField | undefined {
  const empty = (v: string) => v.trim() === '';
  const mayStayEmpty = (key: keyof CropFormValues): boolean => {
    if (original === undefined) return false;
    const was = original[key];
    return typeof was === 'string' ? was.trim() === '' : false;
  };
  if (empty(form.name)) return 'name';
  if (!categoryResolved) return 'category';
  const checks: [RequiredField, string, keyof CropFormValues][] = [
    ['scientificName', form.scientificName, 'scientificName'],
    ['family', form.family, 'family'],
    ['classification', form.classification, 'classification'],
    ['variety', form.variety, 'variety'],
    ['season', form.season, 'season'],
  ];
  for (const [field, value, key] of checks) {
    if (empty(value) && !mayStayEmpty(key)) return field;
  }
  return undefined;
}

/**
 * The POST /admin/crop-master body. Blank optional fields are left out (the API wrapper drops them too).
 * No slug: the server derives it from the name and generates the visible CRP-nnn code (BR-257k).
 */
export function buildCreateBody(form: CropFormValues, categoryId: string): CreateCropMasterBody {
  const body: CreateCropMasterBody = {
    name: form.name.trim(),
    categoryId,
  };
  if (form.localName.trim() !== '') body.nameTa = form.localName.trim();
  if (form.scientificName.trim() !== '') body.botanicalName = form.scientificName.trim();
  if (form.season !== '') body.seasonMonths = seasonMonthsFor(form.season);
  const duration = harvestDaysText(form.harvestDays);
  if (duration !== undefined) body.durationDays = duration;
  const grades = canonicalGrades(form.grades);
  if (grades.length > 0) body.supportedGrades = grades;
  if (form.description.trim() !== '') body.description = form.description.trim();
  if (form.family.trim() !== '') body.family = form.family.trim();
  if (form.classification.trim() !== '') body.classification = form.classification.trim();
  if (form.variety.trim() !== '') body.variety = form.variety.trim();
  if (form.zones.length > 0) body.suitableZones = [...form.zones];
  if (form.soils.length > 0) body.suitableSoils = [...form.soils];
  const stages = growthStagesBody(form.stages);
  if (stages.length > 0) body.growthStages = stages;
  if (form.growthPatternKey !== null && form.growthPatternKey !== '') body.growthPatternKey = form.growthPatternKey;
  return body;
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * The PATCH /admin/crop-master/{id} body: ONLY the fields that differ from what
 * the crop had when the form opened. {} means nothing changed (the caller must
 * not send an empty PATCH). A cleared optional field is sent as null.
 * The form has no Notes field (owner, 12/9), so `notes` is never sent and a crop's stored notes stay as they are.
 */
export function buildUpdateBody(
  form: CropFormValues,
  original: CropFormValues,
  categoryId: string,
  originalCategoryId: string,
): UpdateCropMasterBody {
  const body: UpdateCropMasterBody = {};
  const nullable = (now: string, was: string): string | null | undefined =>
    now.trim() === was.trim() ? undefined : now.trim() === '' ? null : now.trim();

  if (form.name.trim() !== original.name.trim()) body.name = form.name.trim();
  const nameTa = nullable(form.localName, original.localName);
  if (nameTa !== undefined) body.nameTa = nameTa;
  if (categoryId !== originalCategoryId) body.categoryId = categoryId;
  const botanical = nullable(form.scientificName, original.scientificName);
  if (botanical !== undefined) body.botanicalName = botanical;
  if (form.season !== original.season) body.seasonMonths = form.season === '' ? null : seasonMonthsFor(form.season);
  if (form.harvestDays.trim() !== original.harvestDays.trim()) body.durationDays = harvestDaysText(form.harvestDays) ?? null;
  // The whole set replaces the stored one, so it is sent only when the set (not the pick order) changed; [] clears it.
  const grades = canonicalGrades(form.grades);
  if (!sameList(grades, canonicalGrades(original.grades))) body.supportedGrades = grades;
  const description = nullable(form.description, original.description);
  if (description !== undefined) body.description = description;
  const family = nullable(form.family, original.family);
  if (family !== undefined) body.family = family;
  const classification = nullable(form.classification, original.classification);
  if (classification !== undefined) body.classification = classification;
  const variety = nullable(form.variety, original.variety);
  if (variety !== undefined) body.variety = variety;
  if (!sameList(form.zones, original.zones)) body.suitableZones = form.zones.length === 0 ? null : [...form.zones];
  if (!sameList(form.soils, original.soils)) body.suitableSoils = form.soils.length === 0 ? null : [...form.soils];
  // The whole list is sent when what would be stored differs (name / nameTa / days, in order); row ids never count.
  const stages = growthStagesBody(form.stages);
  const was = growthStagesBody(original.stages);
  if (JSON.stringify(stages) !== JSON.stringify(was)) body.growthStages = stages;
  if (form.growthPatternKey !== original.growthPatternKey) body.growthPatternKey = form.growthPatternKey;
  return body;
}

// ---------------------------------------------------------------------------
// Labels and the Save check (mobile AddCropTypeScreen.tsx)
// ---------------------------------------------------------------------------

/** The label of each seeded catalog slug; any other category reads as its own server name. */
const CATEGORY_LABEL = new Map<string, ProduceStringKey>([
  ['vegetables', 'produce.category.Vegetable'],
  ['fruits', 'produce.category.Fruit'],
  ['grains', 'produce.category.Grains'],
  ['spices', 'produce.category.Spice'],
  ['herbs-greens', 'produce.category.HerbsGreens'],
  ['dry-goods', 'produce.category.DryGoods'],
]);

export function categoryLabel(c: CategoryChoice): string {
  const key = c.slug === null ? undefined : CATEGORY_LABEL.get(c.slug);
  if (key !== undefined) return pt(key);
  // The kept current category of an edited crop may have no known name (the catalog no longer lists it).
  return c.name.trim() !== '' ? c.name : pt('produce.addCrop.categoryInactive');
}

export const SEASON_LABEL: Readonly<Record<SeasonLabel, ProduceStringKey>> = {
  Kharif: 'produce.addCrop.season.Kharif',
  Rabi: 'produce.addCrop.season.Rabi',
  Zaid: 'produce.addCrop.season.Zaid',
  'All Seasons': 'produce.addCrop.season.All Seasons',
};

export const GRADE_LABEL: Readonly<Record<CropSupportedGrade, ProduceStringKey>> = {
  GRADE_1: 'produce.addCrop.grade.GRADE_1',
  GRADE_2: 'produce.addCrop.grade.GRADE_2',
  GRADE_3: 'produce.addCrop.grade.GRADE_3',
};

const REQUIRED_LABEL: Readonly<Record<Exclude<RequiredField, 'name'>, ProduceStringKey>> = {
  category: 'produce.addCrop.cropCategory',
  scientificName: 'produce.addCrop.scientificName',
  family: 'produce.addCrop.family',
  classification: 'produce.addCrop.classification',
  variety: 'produce.addCrop.variety',
  season: 'produce.addCrop.season',
};

const STAGE_PROBLEM_LIMIT: Readonly<Partial<Record<StageProblem, number>>> = {
  tooManyStages: STAGE_LIMITS.maxStages,
  stageNameTooLong: STAGE_LIMITS.nameMax,
  stageDaysTooLarge: STAGE_LIMITS.daysMax,
};

/** What Save says instead of sending, in mobile's order: a missing field, the category list, then the stages. */
export function cropFormProblem(
  form: CropFormValues,
  choices: readonly CategoryChoice[],
  categoryStatus: 'ready' | 'loading' | 'error',
  original: CropFormValues | undefined,
): { title: string; message: string } | null {
  const required = pt('produce.required.title');
  const missing = firstMissingRequired(form, resolveCategoryId(form.categoryId, choices) !== undefined, original);
  if (missing === 'name') return { title: required, message: pt('produce.required.cropName') };
  // The list has not loaded (or failed), so there was nothing to pick: say so rather than "category is required".
  if (missing === 'category' && categoryStatus !== 'ready') {
    return { title: pt('produce.error.title'), message: pt('produce.error.categoryUnavailable') };
  }
  if (missing !== undefined) return { title: required, message: pt('produce.required.field', { field: pt(REQUIRED_LABEL[missing]) }) };
  const stage = validateStages(form.stages);
  if (stage === undefined) return null;
  const max = STAGE_PROBLEM_LIMIT[stage];
  return { title: required, message: pt(`produce.addCrop.stages.error.${stage}`, max === undefined ? {} : { max }) };
}
