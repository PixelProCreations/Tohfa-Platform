/**
 * BR-45: Edit on a Farm Data > Diary category card reopens the Diary activity form prefilled. This file is the pure
 * part: category -> form state, and form state -> the list of API calls Save has to make.
 *
 * Category and activity keys are immutable (they are the primary keys farmers' diary entries point at), so a form
 * row carries its key only to say which row it is; no body below carries an EXISTING key (a new activity's own key
 * is sent on create, the server requires it). Tamil names are not on the
 * form, so nameTa is never sent: a rename keeps whatever Tamil name the server already holds.
 *
 * The form has ONE crop picker, so crops apply to every activity in the category: the initial value is the union
 * of the active activities' crops, and only a real change to that set is pushed (replacing each activity's set).
 */
import type { DiaryCategoryWithSubsDto } from '../../api/produce';
import { diarySubKeyFrom, taxonomyKeyFrom } from './produceLogic';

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
