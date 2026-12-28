/**
 * Pure decisions behind the pest library and treatment guide views (BR-308, BR-309): list queries, retire /
 * reactivate bodies, form <-> row mapping, create bodies, PATCH diffs and the list cards. Ported from the Super Admin
 * mobile pestFormLogic.ts and the mappers of its two list screens (origin/Dev). No Angular: plain Node tests it.
 *
 * Why the PATCH builders diff against the row instead of sending the whole form: the server bodies are strict and
 * arrays REPLACE, so sending an untouched field could rewrite data the admin never saw (e.g. the crop text list of a
 * legacy entry). Only what changed is sent; a cleared optional field goes as `null`.
 */
import type {
  CropOption,
  CreatePestDto,
  CreateTreatmentGuideDto,
  ListPestLibraryQuery,
  ListTreatmentGuidesQuery,
  PestLibraryItem,
  TreatmentGuideView,
  TreatmentMethod,
  UpdatePestDto,
  UpdateTreatmentGuideDto,
} from './inputs-pest.types';
import { formatAdminDay } from '../notifications/notifications.logic';
import { ipt, type InputsPestStringKey } from './inputs-pest.strings';

/** Server maximum for `limit` on both lists; search / status filters stay client-side. */
export const PEST_LIST_LIMIT = 100;

// ─── List queries and retire / reactivate ──────────────────────────────────────

/** `includeInactive` is sent only when true: the server default is active-only. */
export function pestListQuery(includeInactive: boolean): ListPestLibraryQuery {
  return { limit: PEST_LIST_LIMIT, ...(includeInactive ? { includeInactive: true } : {}) };
}

export function guideListQuery(includeInactive: boolean): ListTreatmentGuidesQuery {
  return { limit: PEST_LIST_LIMIT, ...(includeInactive ? { includeInactive: true } : {}) };
}

/** Retire an active row, reactivate a retired one. There is no hard delete. */
export function activeTogglePayload(currentlyActive: boolean): { isActive: boolean } {
  return { isActive: !currentlyActive };
}

// ─── Small helpers ──────────────────────────────────────────────────────────────

/** '2026-10-09T...' -> '9 Oct 2026' in India time; '' when absent or unparsable. */
export function formatAdminDate(iso: string | null | undefined): string {
  return iso ? formatAdminDay(iso) : '';
}

/** The text fields that edit a string[] show it joined with '; ' and split it back on ';'. */
export function joinList(items: readonly string[]): string {
  return items.join('; ');
}

export function splitList(text: string): string[] {
  return text
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sa].every((v) => sb.has(v));
}

/** Trimmed text, or null when empty. */
function textOrNull(v: string): string | null {
  const s = v.trim();
  return s.length > 0 ? s : null;
}

/** '' -> null; a whole number 0-365 -> that number; anything else -> undefined (invalid). */
export function parseDays(text: string): number | null | undefined {
  const s = text.trim();
  if (s.length === 0) return null;
  if (!/^\d{1,3}$/.test(s)) return undefined;
  const n = Number(s);
  return n <= 365 ? n : undefined;
}

export function toggleId(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

// ─── Crops (crop master) ──────────────────────────────────────────────────────

/** Active crops plus any already-selected one (so a retired crop stays visible to unselect), by name. */
export function cropPickerOptions(items: readonly CropOption[], selected: readonly string[]): CropOption[] {
  return items
    .filter((c) => c.isActive || selected.includes(c.id))
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Names to show for the selected crop ids. With the crop master loaded, every name comes from it.
 * Before it loads (or without access to it) the row's own `crops` names are shown, but only while
 * the selection is still the row's own: a changed selection is never labelled with stale names.
 */
export function selectedCropNames(
  selected: readonly string[],
  master: readonly CropOption[] | undefined,
  initial: { cropIds: readonly string[]; crops: readonly string[] },
): string[] {
  if (master !== undefined) {
    const byId = new Map(master.map((c) => [c.id, c.name]));
    return selected.map((id) => byId.get(id)).filter((n): n is string => n !== undefined);
  }
  return sameSet(selected, initial.cropIds) ? [...initial.crops] : [];
}

// ─── Pest form ────────────────────────────────────────────────────────────────

export interface PestFormValues {
  name: string;
  scientificName: string;
  category: string;
  /** "Description and identification notes": not stored; used as symptoms on create only when symptoms is empty. */
  descriptionNotes: string;
  symptomsText: string;
  season: string;
  riskLevel: string;
  preventionText: string;
  organicTreatments: string[];
  recommendedTreatment: string;
  intervalDays: string;
  phiDays: string;
  cropIds: string[];
}

export function pestFormFromItem(item: PestLibraryItem | null | undefined): PestFormValues {
  if (!item) {
    return {
      name: '',
      scientificName: '',
      category: '',
      descriptionNotes: '',
      symptomsText: '',
      season: '',
      riskLevel: '',
      preventionText: '',
      organicTreatments: [],
      recommendedTreatment: '',
      intervalDays: '',
      phiDays: '',
      cropIds: [],
    };
  }
  return {
    name: item.name,
    scientificName: item.scientificName ?? '',
    category: item.category,
    descriptionNotes: '',
    symptomsText: joinList(item.symptoms),
    season: item.season ?? '',
    riskLevel: item.riskLevel,
    preventionText: joinList(item.prevention),
    organicTreatments: [...item.organicTreatments],
    recommendedTreatment: item.recommendedTreatment ?? '',
    intervalDays: item.intervalDays === null ? '' : String(item.intervalDays),
    phiDays: item.phiDays === null ? '' : String(item.phiDays),
    cropIds: [...(item.cropIds ?? [])],
  };
}

export type PestFormError = 'name' | 'category' | 'intervalDays' | 'phiDays';

/** Mirrors the server limits the admin can actually hit from this form. */
export function validatePestForm(v: PestFormValues): PestFormError | null {
  if (v.name.trim().length < 2) return 'name';
  if (v.category.trim().length === 0) return 'category';
  if (parseDays(v.intervalDays) === undefined) return 'intervalDays';
  if (parseDays(v.phiDays) === undefined) return 'phiDays';
  return null;
}

export interface CropAccess {
  /** True only when the crop master list could be offered (admin.crop_taxonomy.manage). */
  cropsEditable: boolean;
}

/**
 * POST body. Crops go as `cropIds` (never the legacy names, never both: 422), and only when the
 * crop master could be offered; without it nothing about crops is sent. Empty optionals are omitted
 * (riskLevel then takes the server default).
 */
export function buildPestCreate(v: PestFormValues, access: CropAccess): CreatePestDto {
  const symptoms = splitList(v.symptomsText.trim() ? v.symptomsText : v.descriptionNotes);
  const scientificName = textOrNull(v.scientificName);
  const riskLevel = textOrNull(v.riskLevel);
  const season = textOrNull(v.season);
  const recommendedTreatment = textOrNull(v.recommendedTreatment);
  const intervalDays = parseDays(v.intervalDays);
  const phiDays = parseDays(v.phiDays);
  return {
    name: v.name.trim(),
    category: v.category.trim(),
    ...(scientificName !== null ? { scientificName } : {}),
    ...(riskLevel !== null ? { riskLevel } : {}),
    ...(season !== null ? { season } : {}),
    ...(access.cropsEditable && v.cropIds.length > 0 ? { cropIds: [...v.cropIds] } : {}),
    symptoms,
    organicTreatments: v.organicTreatments.map((s) => s.trim()).filter((s) => s.length > 0),
    prevention: splitList(v.preventionText),
    ...(recommendedTreatment !== null ? { recommendedTreatment } : {}),
    ...(typeof intervalDays === 'number' ? { intervalDays } : {}),
    ...(typeof phiDays === 'number' ? { phiDays } : {}),
  };
}

/**
 * PATCH body: only fields that differ from the row. `null` clears scientificName, season,
 * recommendedTreatment, intervalDays, phiDays. name / category / riskLevel cannot be cleared on the
 * server, so an emptied one is simply not sent. Arrays replace. An empty object means nothing changed.
 */
export function buildPestPatch(initial: PestLibraryItem, v: PestFormValues, access: CropAccess): UpdatePestDto {
  const body: UpdatePestDto = {};
  const name = v.name.trim();
  if (name.length > 0 && name !== initial.name) body.name = name;
  const category = v.category.trim();
  if (category.length > 0 && category !== initial.category) body.category = category;
  const riskLevel = v.riskLevel.trim();
  if (riskLevel.length > 0 && riskLevel !== initial.riskLevel) body.riskLevel = riskLevel;

  const scientificName = textOrNull(v.scientificName);
  if (scientificName !== initial.scientificName) body.scientificName = scientificName;
  const season = textOrNull(v.season);
  if (season !== initial.season) body.season = season;
  const recommendedTreatment = textOrNull(v.recommendedTreatment);
  if (recommendedTreatment !== initial.recommendedTreatment) body.recommendedTreatment = recommendedTreatment;
  const intervalDays = parseDays(v.intervalDays);
  if (intervalDays !== undefined && intervalDays !== initial.intervalDays) body.intervalDays = intervalDays;
  const phiDays = parseDays(v.phiDays);
  if (phiDays !== undefined && phiDays !== initial.phiDays) body.phiDays = phiDays;

  // Compare the text the admin saw, so an untouched list is never re-split and re-sent.
  if (v.symptomsText !== joinList(initial.symptoms)) body.symptoms = splitList(v.symptomsText);
  if (v.preventionText !== joinList(initial.prevention)) body.prevention = splitList(v.preventionText);
  if (!sameList(v.organicTreatments, initial.organicTreatments)) body.organicTreatments = [...v.organicTreatments];

  if (access.cropsEditable && !sameSet(v.cropIds, initial.cropIds ?? [])) body.cropIds = [...v.cropIds];
  return body;
}

// ─── Treatment guide form ─────────────────────────────────────────────────────

/** The "Method: ..." line the form has always written into applicationSteps for "Application method". */
export const METHOD_STEP_PREFIX = 'Method: ';

/** Guide type label (as the form and list show it) -> API method. Unknown labels snake_case. */
const GUIDE_TYPE_METHOD: Record<string, TreatmentMethod> = {
  Preventive: 'preventive',
  Curative: 'curative',
  'Integrated Pest Management': 'integrated_pest_management',
  Nutritional: 'nutritional',
  'Organic Treatment': 'organic_treatment',
  'Input Application': 'organic',
};

export function methodFromGuideType(label: string): TreatmentMethod {
  return GUIDE_TYPE_METHOD[label] ?? (label.trim().toLowerCase().replace(/ /g, '_') as TreatmentMethod);
}

export function methodFromSteps(steps: readonly string[]): string {
  const step = steps.find((s) => s.startsWith(METHOD_STEP_PREFIX));
  return step === undefined ? '' : step.slice(METHOD_STEP_PREFIX.length).trim();
}

/** Replaces (or adds, or drops) the "Method:" line and keeps every other step as it was. */
export function replaceMethodStep(steps: readonly string[], method: string): string[] {
  const isMethod = (s: string) => s.startsWith(METHOD_STEP_PREFIX);
  const m = method.trim();
  if (m.length === 0) return steps.filter((s) => !isMethod(s));
  const line = `${METHOD_STEP_PREFIX}${m}`;
  const at = steps.findIndex(isMethod);
  if (at === -1) return [line, ...steps];
  // Keep the first "Method:" line's position, drop any duplicates, keep every other step.
  return steps.filter((s, i) => i === at || !isMethod(s)).map((s) => (isMethod(s) ? line : s));
}

export interface GuideFormValues {
  title: string;
  guideType: string;
  inputId: string | null;
  pestId: string | null;
  cropId: string | null;
  cropName: string | null;
  growingStage: string;
  applicationMethod: string;
  instructions: string;
  dosage: string;
  /** Not a server column: joined onto dosage ("5 mL/L"). */
  unit: string;
  frequency: string;
  precautions: string;
  restrictions: string;
}

/** Initial values; `guideTypeLabel` is the list's label for the row's method. Nothing is prefilled on create. */
export function guideFormFromView(view: TreatmentGuideView | null | undefined, guideTypeLabel = ''): GuideFormValues {
  if (!view) {
    return {
      title: '',
      guideType: '',
      inputId: null,
      pestId: null,
      cropId: null,
      cropName: null,
      growingStage: '',
      applicationMethod: '',
      instructions: '',
      dosage: '',
      unit: '',
      frequency: '',
      precautions: '',
      restrictions: '',
    };
  }
  return {
    title: view.title,
    guideType: guideTypeLabel,
    inputId: view.inputId,
    pestId: view.pestId,
    cropId: view.cropId,
    cropName: view.cropName,
    growingStage: view.growingStage ?? '',
    applicationMethod: methodFromSteps(view.applicationSteps),
    instructions: view.summary,
    dosage: view.dosage ?? '',
    unit: '',
    frequency: view.frequency ?? '',
    precautions: view.safetyNotes ?? '',
    restrictions: view.restrictions ?? '',
  };
}

export function validateGuideForm(v: GuideFormValues): 'missing' | null {
  if (v.title.trim().length < 2 || !v.guideType || v.instructions.trim().length < 3) return 'missing';
  return null;
}

function dosageText(v: GuideFormValues): string {
  return [v.dosage.trim(), v.unit.trim()].filter(Boolean).join(' ');
}

/**
 * POST body. Linked input -> inputId, timing / frequency -> frequency, restrictions -> restrictions
 * (no longer folded into safetyNotes), precautions -> safetyNotes. The crop goes only when the crop
 * master could be offered.
 */
export function buildGuideCreate(v: GuideFormValues, access: CropAccess): CreateTreatmentGuideDto {
  const dosage = dosageText(v);
  const steps = replaceMethodStep([], v.applicationMethod);
  const safetyNotes = textOrNull(v.precautions);
  const growingStage = textOrNull(v.growingStage);
  const frequency = textOrNull(v.frequency);
  const restrictions = textOrNull(v.restrictions);
  return {
    title: v.title.trim(),
    method: methodFromGuideType(v.guideType),
    summary: v.instructions.trim(),
    ...(v.pestId ? { pestId: v.pestId } : {}),
    ...(access.cropsEditable && v.cropId ? { cropId: v.cropId, ...(v.cropName ? { cropName: v.cropName } : {}) } : {}),
    ...(dosage ? { dosage } : {}),
    ...(steps.length > 0 ? { applicationSteps: steps } : {}),
    ...(safetyNotes !== null ? { safetyNotes } : {}),
    ...(v.inputId ? { inputId: v.inputId } : {}),
    ...(growingStage !== null ? { growingStage } : {}),
    ...(frequency !== null ? { frequency } : {}),
    ...(restrictions !== null ? { restrictions } : {}),
  };
}

/** PATCH body: only changed fields; `null` clears pestId, inputId, crop, dosage, safetyNotes and the four BR-309 fields. */
export function buildGuidePatch(
  initial: TreatmentGuideView,
  v: GuideFormValues,
  access: CropAccess & { initialGuideType: string },
): UpdateTreatmentGuideDto {
  const body: UpdateTreatmentGuideDto = {};
  const title = v.title.trim();
  if (title.length > 0 && title !== initial.title) body.title = title;
  if (v.guideType && v.guideType !== access.initialGuideType) body.method = methodFromGuideType(v.guideType);
  const summary = v.instructions.trim();
  if (summary.length > 0 && summary !== initial.summary) body.summary = summary;

  if (v.pestId !== initial.pestId) body.pestId = v.pestId;
  if (v.inputId !== initial.inputId) body.inputId = v.inputId;
  if (access.cropsEditable && v.cropId !== initial.cropId) {
    body.cropId = v.cropId;
    body.cropName = v.cropId === null ? null : v.cropName;
  }

  const dosage = textOrNull(dosageText(v));
  if (dosage !== (initial.dosage ?? null)) body.dosage = dosage;
  if (v.applicationMethod.trim() !== methodFromSteps(initial.applicationSteps)) {
    body.applicationSteps = replaceMethodStep(initial.applicationSteps, v.applicationMethod);
  }
  const safetyNotes = textOrNull(v.precautions);
  if (safetyNotes !== initial.safetyNotes) body.safetyNotes = safetyNotes;
  const growingStage = textOrNull(v.growingStage);
  if (growingStage !== initial.growingStage) body.growingStage = growingStage;
  const frequency = textOrNull(v.frequency);
  if (frequency !== initial.frequency) body.frequency = frequency;
  const restrictions = textOrNull(v.restrictions);
  if (restrictions !== initial.restrictions) body.restrictions = restrictions;
  return body;
}

// ─── List cards ───────────────────────────────────────────────────────────────

/** The filter chips both mobile lists have. A guide that is not active counts as Draft; no pest entry ever does. */
export const LIBRARY_STATUSES = ['All', 'Published', 'Draft'] as const;
export type LibraryStatus = (typeof LIBRARY_STATUSES)[number];

const notEmpty = (part: string): boolean => part.length > 0;

export interface PestCard {
  id: string;
  name: string;
  scientificName: string;
  status: 'Published' | 'Retired';
  badge: string;
  metaLine: string;
  isActive: boolean;
  raw: PestLibraryItem;
}

export function toPestCard(item: PestLibraryItem): PestCard {
  const updated = formatAdminDate(item.updatedAt);
  return {
    id: item.id,
    name: item.name,
    scientificName: item.scientificName ?? '',
    status: item.isActive ? 'Published' : 'Retired',
    badge: ipt(item.isActive ? 'ip.status.Published' : 'pestCatalog.badge.retired'),
    metaLine: [
      item.category,
      item.crops.join(', '),
      item.season ? ipt('ip.pest.risk', { season: item.season }) : '',
      updated ? ipt('ip.pest.updated', { date: updated }) : '',
    ]
      .filter(notEmpty)
      .join(' · '),
    isActive: item.isActive,
    raw: item,
  };
}

const contains = (query: string, fields: readonly string[]): boolean => {
  const q = query.trim().toLowerCase();
  return q === '' || fields.some((f) => f.toLowerCase().includes(q));
};

export function filterPests(cards: readonly PestCard[], query: string, status: LibraryStatus): PestCard[] {
  return cards.filter(
    (c) => contains(query, [c.name, c.scientificName, c.raw.crops.join(', '), c.raw.category]) && (status === 'All' || c.status === status),
  );
}

function dateLines(createdAt: string, updatedAt: string): string[] {
  const created = formatAdminDate(createdAt);
  const updated = formatAdminDate(updatedAt);
  return [
    created ? ipt('pestCatalog.history.created', { date: created }) : '',
    updated ? ipt('pestCatalog.history.updated', { date: updated }) : '',
  ].filter(notEmpty);
}

export function pestHistoryLines(item: PestLibraryItem): string[] {
  return [ipt('pestCatalog.history.recordId', { id: item.id }), ...dateLines(item.createdAt, item.updatedAt)];
}

/** The picker holds one name; the entry's saved list is offered as one row, which gives back that exact list. */
export function pickTreatments(picked: string, saved: readonly string[]): string[] {
  if (picked === '') return [];
  return picked === saved.join(', ') ? [...saved] : [picked];
}

const METHOD_LABEL: Readonly<Record<string, InputsPestStringKey>> = {
  preventive: 'ip.guide.method.preventive',
  curative: 'ip.guide.method.curative',
  integrated_pest_management: 'ip.guide.method.integrated_pest_management',
  nutritional: 'ip.guide.method.nutritional',
  organic_treatment: 'ip.guide.method.organic_treatment',
  organic: 'ip.guide.method.organic',
};

/** API method -> the guide type label the list and form show. */
export function guideTypeLabel(method: string): string {
  const key = METHOD_LABEL[method];
  if (key !== undefined) return ipt(key);
  const spaced = method.replace(/_/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export interface GuideCard {
  id: string;
  title: string;
  guideType: string;
  /** The linked pest's name, or "None". */
  linkedItem: string;
  crops: string;
  status: 'Published' | 'Draft';
  badge: string;
  metaLine: string;
  isActive: boolean;
  raw: TreatmentGuideView;
}

export function toGuideCard(guide: TreatmentGuideView, pestName: (pestId: string) => string): GuideCard {
  const guideType = guideTypeLabel(guide.method);
  const linkedItem = guide.pestId ? pestName(guide.pestId) : ipt('ip.guides.none');
  const crops = guide.cropName ?? ipt('ip.guides.allCrops');
  return {
    id: guide.id,
    title: guide.title,
    guideType,
    linkedItem,
    crops,
    status: guide.isActive ? 'Published' : 'Draft',
    badge: ipt(guide.isActive ? 'ip.status.Published' : 'pestCatalog.badge.retired'),
    metaLine: [guideType, guide.pestId ? ipt('pestCatalog.guides.linked', { name: linkedItem }) : '', ipt('ip.guides.crops', { crops })]
      .filter(notEmpty)
      .join(' · '),
    isActive: guide.isActive,
    raw: guide,
  };
}

export function filterGuides(cards: readonly GuideCard[], query: string, status: LibraryStatus): GuideCard[] {
  return cards.filter((c) => contains(query, [c.title, c.linkedItem, c.crops, c.guideType]) && (status === 'All' || c.status === status));
}

/** The "Version History" notice: the row's real dates only. */
export function guideHistoryLines(card: GuideCard): string[] {
  return [card.title, '', ipt('ip.guides.current', { status: card.badge }), ...dateLines(card.raw.createdAt, card.raw.updatedAt)];
}
