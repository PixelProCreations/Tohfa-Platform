/**
 * Farm Data > Diary: the card's chips, the "add activities" form (BR-258) and the edit plan (BR-45): form state ->
 * the ordered list of calls Save makes. Ported from the mobile diaryEditLogic.ts, DiaryCategoryCard.tsx and
 * AdminAddFarmRecordScreen.tsx (origin/Dev).
 *
 * Category and activity keys are immutable (farmers' diary entries point at them), so no body carries an EXISTING key.
 * Tamil names are not on the form, so nameTa is never sent and the server keeps what it holds. The form has ONE crop
 * picker, so crops apply to every activity; only a real change to that set is pushed.
 */
import { diarySubKeyFrom, problemOf, produceErrorText, taxonomyKeyFrom, taxonomyName } from './produce.logic';
import { pt } from './produce.strings';
import type { CreateDiaryActivitiesBody, DiaryCategoryWithSubsDto } from './produce.types';

export interface DiaryEditRow {
  /** The existing activity's key; null for a row the admin added in this form. */
  key: string | null;
  name: string;
}

export interface DiaryEditForm {
  name: string;
  rows: DiaryEditRow[];
  cropIds: string[];
}

export type DiaryEditStep =
  | { kind: 'category'; key: string; body: { name: string } }
  | { kind: 'updateSub'; key: string; body: { name?: string; cropIds?: string[] } }
  /** A new row that names a RETIRED activity of this category: bring that one back (a POST would 409). */
  | { kind: 'reactivateSub'; key: string; body: { isActive: true; cropIds?: string[] } }
  | { kind: 'createSub'; categoryKey: string; body: { key: string; name: string; sortOrder: number; cropIds?: string[] } }
  | { kind: 'retireSub'; key: string; body: { isActive: false } };

interface ActiveSub {
  key: string;
  name: string;
  cropIds: string[];
}

/**
 * Active sub-activities with a key, as the card's chips read them (isActive must be exactly true). Retired ones are
 * not part of the form: they are not prefilled, never updated, and never retired a second time. They still count
 * toward the new activities' sortOrder and fallback key number (see planDiaryEdit).
 */
function activeSubs(category: DiaryCategoryWithSubsDto): ActiveSub[] {
  const subs: ActiveSub[] = [];
  for (const s of category.subActivities ?? []) {
    if (typeof s.key !== 'string' || s.key === '' || s.isActive !== true) continue;
    subs.push({
      key: s.key,
      name: s.name ?? s.key,
      cropIds: Array.isArray(s.cropIds) ? s.cropIds.filter((id): id is string => typeof id === 'string' && id !== '') : [],
    });
  }
  return subs;
}

interface RetiredSub extends ActiveSub {
  nameTa: string | null;
}

/** Retired sub-activities (isActive exactly false) with a key: what a re-added name or key is matched against. */
function retiredSubs(category: DiaryCategoryWithSubsDto): RetiredSub[] {
  const subs: RetiredSub[] = [];
  for (const s of category.subActivities ?? []) {
    if (typeof s.key !== 'string' || s.key === '' || s.isActive !== false) continue;
    subs.push({
      key: s.key,
      name: s.name ?? s.key,
      nameTa: s.nameTa ?? null,
      cropIds: Array.isArray(s.cropIds) ? s.cropIds.filter((id): id is string => typeof id === 'string' && id !== '') : [],
    });
  }
  return subs;
}

/** Case- and whitespace-insensitive form of a typed or stored name, for matching only. */
function foldName(name: string | null | undefined): string {
  return (name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function diaryEditInitialForm(category: DiaryCategoryWithSubsDto): DiaryEditForm {
  const subs = activeSubs(category);
  const cropIds: string[] = [];
  for (const s of subs) for (const id of s.cropIds) if (!cropIds.includes(id)) cropIds.push(id);
  return {
    name: category.name ?? category.key,
    rows: subs.map((s) => ({ key: s.key, name: s.name })),
    cropIds,
  };
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/**
 * The calls Save makes, in order: the category rename, activity updates, new activities, retirements. Empty when
 * nothing changed. A blank NEW row is ignored (like the add form); blank existing rows are rejected by the screen's
 * validation before this runs.
 */
export function planDiaryEdit(category: DiaryCategoryWithSubsDto, form: DiaryEditForm): DiaryEditStep[] {
  const steps: DiaryEditStep[] = [];
  const original = diaryEditInitialForm(category);
  const subs = activeSubs(category);

  const name = form.name.trim();
  if (name !== '' && name !== (category.name ?? category.key)) {
    steps.push({ kind: 'category', key: category.key, body: { name } });
  }

  const cropsChanged = !sameSet(form.cropIds, original.cropIds);
  const keptKeys = new Set<string>();
  for (const row of form.rows) {
    if (row.key === null) continue;
    keptKeys.add(row.key);
    const sub = subs.find((s) => s.key === row.key);
    if (sub === undefined) continue;
    const body: { name?: string; cropIds?: string[] } = {};
    const rowName = row.name.trim();
    if (rowName !== '' && rowName !== sub.name) body.name = rowName;
    if (cropsChanged && !sameSet(form.cropIds, sub.cropIds)) body.cropIds = [...form.cropIds];
    if (Object.keys(body).length > 0) steps.push({ kind: 'updateSub', key: sub.key, body });
  }

  // A new row that names a retired activity of this category (same name in either language, or the key its name
  // would get) brings that activity back with isActive=true: POSTing it would 409 on the existing key. Each
  // retired activity is claimed by at most one row; a second row that resolves to it is created (and so 409s).
  const retired = retiredSubs(category);
  const reactivated = new Set<string>();
  const newRows: DiaryEditRow[] = [];
  for (const row of form.rows) {
    const rowName = row.name.trim();
    if (row.key !== null || rowName === '') continue;
    const folded = foldName(rowName);
    // A name with no latin letters or digits has no slug of its own, so only the name can match then.
    const slug = taxonomyKeyFrom(rowName);
    const generatedKey = slug === '' ? null : diarySubKeyFrom(category.key, rowName, 0);
    const match = retired.find(
      (r) => !reactivated.has(r.key) && (foldName(r.name) === folded || foldName(r.nameTa) === folded || r.key === generatedKey),
    );
    if (match === undefined) {
      newRows.push(row);
      continue;
    }
    reactivated.add(match.key);
    steps.push({
      kind: 'reactivateSub',
      key: match.key,
      body: { isActive: true, ...(cropsChanged && !sameSet(form.cropIds, match.cropIds) ? { cropIds: [...form.cropIds] } : {}) },
    });
  }

  // The server wants the new activity's key. Retired activities keep theirs, so they count toward the fallback
  // number a name with no latin letters or digits (Tamil only) gets.
  let created = 0;
  for (const row of newRows) {
    const rowName = row.name.trim();
    created += 1;
    steps.push({
      kind: 'createSub',
      categoryKey: category.key,
      body: {
        key: diarySubKeyFrom(category.key, rowName, (category.subActivities?.length ?? 0) + created),
        name: rowName,
        // The server requires it: after every existing activity (retired ones keep their slot), then one more per
        // activity added in this same save.
        sortOrder: (category.subActivities?.length ?? 0) + created - 1,
        ...(form.cropIds.length > 0 ? { cropIds: [...form.cropIds] } : {}),
      },
    });
  }

  for (const sub of subs) {
    if (!keptKeys.has(sub.key)) steps.push({ kind: 'retireSub', key: sub.key, body: { isActive: false } });
  }
  return steps;
}

// ---------------------------------------------------------------------------
// The card
// ---------------------------------------------------------------------------

/** Chips shown before the rest fold behind "+N more" (a design choice, not a business threshold). */
export const CHIP_FOLD_COUNT = 4;

export interface DiaryChip {
  key: string;
  name: string;
  /** The crop ids the sub-activity is limited to; empty means every crop. */
  cropIds: string[];
}

/** The category's ACTIVE sub-activities, in server order: the same rule the edit form prefills by. */
export function diaryChips(category: DiaryCategoryWithSubsDto): DiaryChip[] {
  return activeSubs(category).map((s) => ({ key: s.key, name: taxonomyName(s.name, s.key), cropIds: s.cropIds }));
}

export function activitiesCountText(count: number): string {
  return count === 1 ? pt('produce.diary.activitiesCountOne') : pt('produce.diary.activitiesCount', { count });
}

export function cropsCountText(count: number): string {
  return count === 1 ? pt('produce.diary.cropsLinkedOne') : pt('produce.diary.cropsLinked', { count });
}

/** A chip's accessible label: its name, then the linked crops by name (or their count when no name is known). */
export function diaryChipLabel(chip: DiaryChip, cropNameById: ReadonlyMap<string, string>): string {
  if (chip.cropIds.length === 0) return chip.name;
  const names = chip.cropIds.map((id) => cropNameById.get(id)).filter((n): n is string => typeof n === 'string' && n !== '');
  return `${chip.name}, ${names.length > 0 ? pt('produce.diary.chipCropsA11y', { crops: names.join(', ') }) : cropsCountText(chip.cropIds.length)}`;
}

// ---------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------

/** How many activity inputs the form offers at once: a form-length limit, not a business threshold. */
export const DIARY_ACTIVITY_INPUTS_MAX = 20;

export function addDiaryRow(rows: readonly DiaryEditRow[]): DiaryEditRow[] {
  return rows.length >= DIARY_ACTIVITY_INPUTS_MAX ? [...rows] : [...rows, { key: null, name: '' }];
}

/** The last row cannot be removed. */
export function removeDiaryRow(rows: readonly DiaryEditRow[], index: number): DiaryEditRow[] {
  return rows.length <= 1 ? [...rows] : rows.filter((_, i) => i !== index);
}

export type DiaryFormCheck =
  | { problem: string; denied?: true }
  | { problem: null; category: string; names: string[] };

/** The checks both Saves share, in mobile's order. */
export function validateDiaryForm(form: DiaryEditForm, canManage: boolean): DiaryFormCheck {
  if (!canManage) return { problem: pt('produce.permissionDenied.diaryActivities'), denied: true };
  const category = form.name.trim();
  if (category === '') return { problem: pt('produce.diaryForm.categoryRequired') };
  // An existing activity cleared to blank would otherwise be retired without the admin ever choosing to.
  if (form.rows.some((r) => r.key !== null && r.name.trim() === '')) return { problem: pt('produce.diaryForm.activityNameRequired') };
  const names = form.rows.map((r) => r.name.trim()).filter((n) => n !== '');
  if (names.length === 0) return { problem: pt('produce.diaryForm.activityRequired') };
  const seen = new Set<string>();
  for (const name of names) {
    const folded = name.toLowerCase();
    if (seen.has(folded)) return { problem: pt('produce.diaryForm.duplicateActivity', { name }) };
    seen.add(folded);
  }
  return { problem: null, category, names };
}

export function diaryActivitiesBody(category: string, names: readonly string[], cropIds: readonly string[]): CreateDiaryActivitiesBody {
  return { category: { name: category }, activities: names.map((name) => ({ name })), ...(cropIds.length > 0 ? { cropIds: [...cropIds] } : {}) };
}

/** 409 on these endpoints means a duplicate name; 422 a rejected body; the rest via produceErrorText. */
export function diarySaveErrorText(err: unknown): string {
  const { status, code } = problemOf(err);
  if (status === 409 || code === 'CONFLICT') return pt('produce.diaryForm.duplicateActivityServer');
  if (status === 422) return pt('admin.error.VALIDATION_FAILED');
  return produceErrorText(err);
}
