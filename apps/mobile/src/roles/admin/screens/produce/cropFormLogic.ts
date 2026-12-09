/**
 * Pure decisions behind the Add / Edit Crop Type form (the Crops tab design of
 * the Farm Records "Add record" screen, docs/antigravity/08a-farm-records-fields.md
 * section 5): option lists, the season to months mapping, the editable growth
 * stage list a growth pattern fills (BR-264), the required-field check and the
 * exact bodies sent to POST / PATCH /admin/crop-master. No React, no
 * react-native, so it is unit-tested in plain Node (tests/cropFormLogic.test.ts).
 */
import type {
  CreateCropMasterBody,
  CropGrowthPatternDto,
  CropGrowthStageDto,
  CropGrowthStageInput,
  CropMasterDto,
  UpdateCropMasterBody,
} from '../../api/produce';

// ---------------------------------------------------------------------------
// Option lists, as the design draws them
// ---------------------------------------------------------------------------

export const FORM_CATEGORIES = ['Vegetable', 'Fruit', 'Spice', 'Others'] as const;
export type FormCategory = (typeof FORM_CATEGORIES)[number];

/** The seeded catalog slug each category chip means (db/seed/001_reference.sql). "Others" has none seeded. */
const FORM_CATEGORY_SLUG: Record<FormCategory, string> = {
  Vegetable: 'vegetables',
  Fruit: 'fruits',
  Spice: 'spices',
  Others: 'others',
};

export const SCIENTIFIC_NAME_OPTIONS = ['Daucus carota', 'Solanum lycopersicum', 'Phaseolus vulgaris', 'Brassica oleracea'];
export const FAMILY_OPTIONS = ['Apiaceae', 'Solanaceae', 'Fabaceae', 'Brassicaceae'];
export const CLASSIFICATION_OPTIONS = ['Root Crop', 'Fruiting Vegetable', 'Legume', 'Leafy Vegetable'];
export const VARIETY_OPTIONS = ['Ooty Carrot', 'Nantes', 'Pusa Kesar', 'Roma'];
/** Zones are reference data an API should supply; the design starts the list empty and lets the admin "+ Add". */
export const ZONE_OPTIONS: string[] = [];
export const SOIL_OPTIONS = ['Loam', 'Black Clay', 'Forest Loam'];
export const GRADE_OPTIONS = ['Grade (G1)', 'Grade (G2)', 'Grade (G3)', 'Not Mentions'];

/** Longest text each field may carry (crops.schema.ts createCropMasterBody). */
export const CROP_FIELD_MAX = {
  name: 120,
  nameTa: 120,
  botanicalName: 160,
  family: 120,
  classification: 120,
  variety: 120,
  gradeSystem: 120,
  description: 2000,
  notes: 2000,
  listItem: 80,
  listItems: 20,
} as const;

// ---------------------------------------------------------------------------
// Category
// ---------------------------------------------------------------------------

interface CatalogCategoryLite {
  id: string;
  slug: string;
}

/**
 * The categories the form offers: Vegetable, Fruit and Spice always (as the old
 * form did), "Others" only when the catalog really has a matching category, so
 * the chip can never resolve to nothing.
 */
export function offeredCategories(catalog: readonly CatalogCategoryLite[] | undefined): FormCategory[] {
  const hasOthers = (catalog ?? []).some((c) => c.slug === FORM_CATEGORY_SLUG.Others);
  return FORM_CATEGORIES.filter((c) => c !== 'Others' || hasOthers);
}

/** The catalog id of a chosen category, or `fallbackId` when none is chosen (an edited crop in a category the chips do not cover). */
export function resolveCategoryId(
  category: FormCategory | undefined,
  catalog: readonly CatalogCategoryLite[] | undefined,
  fallbackId: string | undefined,
): string | undefined {
  if (category === undefined) return fallbackId;
  return (catalog ?? []).find((c) => c.slug === FORM_CATEGORY_SLUG[category])?.id;
}

export function formCategoryForSlug(slug: string | undefined): FormCategory | undefined {
  return FORM_CATEGORIES.find((c) => FORM_CATEGORY_SLUG[c] === slug);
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
// Expected harvest days / grades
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

/** Grades supported chips joined as stored: "Grade (G1), Grade (G2)". */
export function gradeSystemFromChips(chips: readonly string[]): string {
  return chips.map((c) => c.trim()).filter((c) => c !== '').join(', ');
}

export function gradeChipsFromText(text: string | null | undefined): string[] {
  return (text ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c !== '');
}

// ---------------------------------------------------------------------------
// The form, its required fields and the bodies it sends
// ---------------------------------------------------------------------------

export interface CropFormValues {
  name: string;
  localName: string;
  category: FormCategory | undefined;
  description: string;
  scientificName: string;
  family: string;
  classification: string;
  variety: string;
  season: SeasonLabel | '';
  zones: string[];
  soils: string[];
  harvestDays: string;
  grades: string[];
  /** BR-264: the crop's own stage list, in order. */
  stages: StageRow[];
  /** BR-264: the pattern last picked; null when none. */
  growthPatternKey: string | null;
  notes: string;
}

export function emptyCropForm(): CropFormValues {
  return {
    name: '',
    localName: '',
    category: undefined,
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
    notes: '',
  };
}

/** The crop row the edit form starts from (CropTypeItem's fields plus the full DTO when the list supplied it). */
export interface CropFormSource {
  name: string;
  tamilName: string | null;
  categoryId: string;
  category: FormCategory | undefined;
  master?: CropMasterDto | undefined;
}

const text = (v: string | null | undefined): string => (typeof v === 'string' ? v : '');
const list = (v: readonly string[] | null | undefined): string[] =>
  (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string' && x.trim() !== '');

/** Every field of an existing crop as the form shows it. Any field the server did not send is blank. */
export function cropFormFromSource(crop: CropFormSource): CropFormValues {
  const m = crop.master;
  const patternKey = m?.growthPatternKey;
  return {
    name: crop.name,
    localName: text(crop.tamilName),
    category: crop.category,
    description: text(m?.description),
    scientificName: text(m?.botanicalName),
    family: text(m?.family),
    classification: text(m?.classification),
    variety: text(m?.variety),
    season: seasonLabelFor(m?.seasonMonths),
    zones: list(m?.suitableZones),
    soils: list(m?.suitableSoils),
    harvestDays: harvestDaysFromText(m?.durationDays),
    grades: gradeChipsFromText(m?.gradeSystem),
    stages: stageRowsFromDto(m?.growthStages),
    growthPatternKey: nonBlank(patternKey) ? patternKey : null,
    notes: text(m?.notes),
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
  const grades = gradeSystemFromChips(form.grades);
  if (grades !== '') body.gradeSystem = grades;
  if (form.description.trim() !== '') body.description = form.description.trim();
  if (form.family.trim() !== '') body.family = form.family.trim();
  if (form.classification.trim() !== '') body.classification = form.classification.trim();
  if (form.variety.trim() !== '') body.variety = form.variety.trim();
  if (form.zones.length > 0) body.suitableZones = [...form.zones];
  if (form.soils.length > 0) body.suitableSoils = [...form.soils];
  if (form.notes.trim() !== '') body.notes = form.notes.trim();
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
  const grades = gradeSystemFromChips(form.grades);
  if (grades !== gradeSystemFromChips(original.grades)) body.gradeSystem = grades === '' ? null : grades;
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
  const notes = nullable(form.notes, original.notes);
  if (notes !== undefined) body.notes = notes;
  // The whole list is sent when what would be stored differs (name / nameTa / days, in order); row ids never count.
  const stages = growthStagesBody(form.stages);
  const was = growthStagesBody(original.stages);
  if (JSON.stringify(stages) !== JSON.stringify(was)) body.growthStages = stages;
  if (form.growthPatternKey !== original.growthPatternKey) body.growthPatternKey = form.growthPatternKey;
  return body;
}
