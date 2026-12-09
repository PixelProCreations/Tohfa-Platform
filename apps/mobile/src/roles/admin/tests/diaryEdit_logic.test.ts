/**
 * BR-45: editing a diary category from Farm Data > Diary > Edit. The pure part: how a category becomes form state,
 * and which API calls a form state turns into. Category and activity keys are immutable, so the plan only ever
 * renames (name), re-links crops (cropIds), retires (isActive=false) or creates; it never sends a key.
 */
import { describe, expect, it } from 'vitest';
import type { DiaryCategoryWithSubsDto } from '../api/produce';
import { diaryEditInitialForm, planDiaryEdit, type DiaryEditForm } from '../screens/produce/diaryEditLogic';

const LAND: DiaryCategoryWithSubsDto = {
  key: 'land_preparation',
  name: 'Land Preparation',
  nameTa: 'நில தயாரிப்பு',
  isActive: true,
  subActivities: [
    { key: 'land_preparation.ploughing', name: 'Ploughing', nameTa: 'உழவு', isActive: true, cropIds: ['c-1'] },
    { key: 'land_preparation.bunding', name: 'Bunding', nameTa: null, isActive: true, cropIds: ['c-2'] },
    { key: 'land_preparation.old', name: 'Old way', nameTa: null, isActive: false, cropIds: [] },
  ],
};

describe('BR-45: diaryEditInitialForm', () => {
  it('prefills the English category name, the active activities with their keys, and the union of their crops', () => {
    expect(diaryEditInitialForm(LAND)).toEqual({
      name: 'Land Preparation',
      rows: [
        { key: 'land_preparation.ploughing', name: 'Ploughing' },
        { key: 'land_preparation.bunding', name: 'Bunding' },
      ],
      cropIds: ['c-1', 'c-2'],
    });
  });

  it('falls back to the key for a missing name, skips keyless sub-activities, and tolerates missing arrays', () => {
    expect(diaryEditInitialForm({ key: 'bare' } as DiaryCategoryWithSubsDto)).toEqual({ name: 'bare', rows: [], cropIds: [] });
    const form = diaryEditInitialForm({
      key: 'x',
      name: 'X',
      subActivities: [{ name: 'no key', isActive: true }, { key: 'x.y', isActive: true }],
    });
    expect(form.rows).toEqual([{ key: 'x.y', name: 'x.y' }]);
  });
});

describe('BR-45: re-adding a retired activity reactivates it instead of POSTing (a POST would 409)', () => {
  const WITH_RETIRED: DiaryCategoryWithSubsDto = {
    ...LAND,
    subActivities: [
      ...LAND.subActivities!,
      { key: 'land_preparation.deep_ploughing', name: 'Deep tilling', nameTa: 'ஆழ உழவு', isActive: false, cropIds: ['c-3'] },
    ],
  };
  const withRow = (name: string, cat = WITH_RETIRED, cropIds?: string[]): DiaryEditForm => {
    const f = diaryEditInitialForm(cat);
    return { ...f, rows: [...f.rows, { key: null, name }], cropIds: cropIds ?? f.cropIds };
  };

  it('a new row whose name equals a retired activity PATCHes isActive=true on it: no POST, no name or nameTa sent', () => {
    expect(planDiaryEdit(WITH_RETIRED, withRow('Old way'))).toEqual([
      { kind: 'reactivateSub', key: 'land_preparation.old', body: { isActive: true } },
    ]);
  });

  it('the name match ignores case and surrounding / repeated whitespace, and also matches the Tamil name', () => {
    for (const typed of ['  old   WAY ', 'OLD WAY', 'ஆழ உழவு']) {
      const plan = planDiaryEdit(WITH_RETIRED, withRow(typed));
      expect(plan.map((s) => s.kind), typed).toEqual(['reactivateSub']);
      expect(plan.some((s) => s.kind === 'createSub'), typed).toBe(false);
    }
  });

  it('a new row whose generated key equals a retired activity key reactivates it even when the names differ', () => {
    // "Deep Ploughing" -> land_preparation.deep_ploughing, the key of the retired "Deep tilling".
    expect(planDiaryEdit(WITH_RETIRED, withRow('Deep Ploughing'))).toEqual([
      { kind: 'reactivateSub', key: 'land_preparation.deep_ploughing', body: { isActive: true } },
    ]);
  });

  it('cropIds are sent only when the crop set was changed in the form', () => {
    expect(planDiaryEdit(WITH_RETIRED, withRow('Old way', WITH_RETIRED, ['c-1', 'c-2']))).toEqual([
      { kind: 'reactivateSub', key: 'land_preparation.old', body: { isActive: true } },
    ]);
    const plan = planDiaryEdit(WITH_RETIRED, withRow('Old way', WITH_RETIRED, ['c-9']));
    expect(plan.find((s) => s.kind === 'reactivateSub')).toEqual({
      kind: 'reactivateSub',
      key: 'land_preparation.old',
      body: { isActive: true, cropIds: ['c-9'] },
    });
  });

  it('a name matching an ACTIVE activity still plans the POST, so the server answers 409 and the duplicate message shows', () => {
    const plan = planDiaryEdit(WITH_RETIRED, withRow('ploughing'));
    expect(plan.map((s) => s.kind)).toEqual(['createSub']);
    expect(plan[0]).toMatchObject({ kind: 'createSub', body: { key: 'land_preparation.ploughing', name: 'ploughing' } });
  });

  it('a reactivation does not shift the sortOrder / fallback number of genuinely new activities', () => {
    const f = diaryEditInitialForm(WITH_RETIRED);
    const plan = planDiaryEdit(WITH_RETIRED, { ...f, rows: [...f.rows, { key: null, name: 'Old way' }, { key: null, name: 'Mulching' }] });
    expect(plan.map((s) => s.kind)).toEqual(['reactivateSub', 'createSub']);
    expect(plan[1]).toMatchObject({ kind: 'createSub', body: { name: 'Mulching', sortOrder: 4 } });
  });

  it('two new rows that resolve to the same retired activity reactivate it once; the second falls through to a create', () => {
    const f = diaryEditInitialForm(WITH_RETIRED);
    const plan = planDiaryEdit(WITH_RETIRED, { ...f, rows: [...f.rows, { key: null, name: 'Old way' }, { key: null, name: 'Old-way' }] });
    expect(plan.filter((s) => s.kind === 'reactivateSub')).toHaveLength(1);
  });

  it('reactivations run after activity updates and before creates and retires', () => {
    const f = diaryEditInitialForm(WITH_RETIRED);
    const rows = [{ key: 'land_preparation.bunding', name: 'Bunds' }, { key: null, name: 'Old way' }, { key: null, name: 'Mulching' }];
    const plan = planDiaryEdit(WITH_RETIRED, { name: 'Soil', cropIds: f.cropIds, rows });
    expect(plan.map((s) => s.kind)).toEqual(['category', 'updateSub', 'reactivateSub', 'createSub', 'retireSub']);
  });
});

describe('BR-45: planDiaryEdit', () => {
  const same = (): DiaryEditForm => diaryEditInitialForm(LAND);

  it('an untouched form plans nothing', () => {
    expect(planDiaryEdit(LAND, same())).toEqual([]);
  });

  it('a renamed category plans one category PATCH with only the name, trimmed; Tamil is never sent', () => {
    expect(planDiaryEdit(LAND, { ...same(), name: '  Soil Preparation ' })).toEqual([
      { kind: 'category', key: 'land_preparation', body: { name: 'Soil Preparation' } },
    ]);
  });

  it('a renamed activity plans a PATCH for that activity only, with only its name', () => {
    const form = same();
    form.rows[1] = { key: 'land_preparation.bunding', name: 'Bunding / leveling' };
    expect(planDiaryEdit(LAND, form)).toEqual([
      { kind: 'updateSub', key: 'land_preparation.bunding', body: { name: 'Bunding / leveling' } },
    ]);
  });

  it('changed crops PATCH every kept activity whose own set differs, replacing the set; an activity already on it is skipped', () => {
    expect(planDiaryEdit(LAND, { ...same(), cropIds: ['c-1'] })).toEqual([
      { kind: 'updateSub', key: 'land_preparation.bunding', body: { cropIds: ['c-1'] } },
    ]);
    // Clearing the picker means every crop: [] replaces the set on both.
    expect(planDiaryEdit(LAND, { ...same(), cropIds: [] })).toEqual([
      { kind: 'updateSub', key: 'land_preparation.ploughing', body: { cropIds: [] } },
      { kind: 'updateSub', key: 'land_preparation.bunding', body: { cropIds: [] } },
    ]);
  });

  it('the same crops in another order is not a change', () => {
    expect(planDiaryEdit(LAND, { ...same(), cropIds: ['c-2', 'c-1'] })).toEqual([]);
  });

  it('a rename and a crop change on one activity are one PATCH', () => {
    const form = { ...same(), cropIds: ['c-3'] };
    form.rows[0] = { key: 'land_preparation.ploughing', name: 'Deep ploughing' };
    expect(planDiaryEdit(LAND, form)).toEqual([
      { kind: 'updateSub', key: 'land_preparation.ploughing', body: { name: 'Deep ploughing', cropIds: ['c-3'] } },
      { kind: 'updateSub', key: 'land_preparation.bunding', body: { cropIds: ['c-3'] } },
    ]);
  });

  it('a new activity plans a POST with its name and the form crops (none when the picker is empty)', () => {
    const withCrops = { ...same(), rows: [...same().rows, { key: null, name: ' Mulching ' }] };
    expect(planDiaryEdit(LAND, withCrops)).toEqual([
      {
        kind: 'createSub',
        categoryKey: 'land_preparation',
        body: { key: 'land_preparation.mulching', name: 'Mulching', sortOrder: 3, cropIds: ['c-1', 'c-2'] },
      },
    ]);
    const noCrops = { name: 'Land Preparation', cropIds: [], rows: [...same().rows, { key: null, name: 'Mulching' }] };
    const plan = planDiaryEdit(LAND, noCrops);
    const create = plan.find((s) => s.kind === 'createSub');
    expect(create).toEqual({
      kind: 'createSub',
      categoryKey: 'land_preparation',
      body: { key: 'land_preparation.mulching', name: 'Mulching', sortOrder: 3 },
    });
    expect(Object.keys((create as { body: object }).body)).not.toContain('cropIds');
  });

  it('the new activity key is <categoryKey>.<name slug>; a Tamil-only name gets a numbered fallback past the existing ones', () => {
    const rows = [...same().rows, { key: null, name: 'Bed marking / layout' }, { key: null, name: 'உழவு' }, { key: null, name: 'மண்' }];
    const keys = planDiaryEdit(LAND, { ...same(), rows })
      .filter((s) => s.kind === 'createSub')
      .map((s) => (s as { body: { key: string } }).body.key);
    // LAND has 3 sub-activities (one retired), so the fallback numbers start at 3 + 1 for the first new row.
    expect(keys).toEqual(['land_preparation.bed_marking_layout', 'land_preparation.5', 'land_preparation.6']);
  });

  it('sortOrder starts at the number of existing activities (retired included) and increments per new activity', () => {
    const rows = [...same().rows, { key: null, name: 'A one' }, { key: null, name: '  ' }, { key: null, name: 'B two' }];
    const orders = planDiaryEdit(LAND, { ...same(), rows })
      .filter((s) => s.kind === 'createSub')
      .map((s) => (s as { body: { sortOrder: number } }).body.sortOrder);
    expect(orders).toEqual([3, 4]);
  });

  it('a blank new row is ignored', () => {
    expect(planDiaryEdit(LAND, { ...same(), rows: [...same().rows, { key: null, name: '   ' }] })).toEqual([]);
  });

  it('an existing activity removed from the form is retired with isActive=false; an already inactive one is never touched', () => {
    const form = same();
    form.rows.splice(0, 1);
    expect(planDiaryEdit(LAND, form)).toEqual([
      { kind: 'retireSub', key: 'land_preparation.ploughing', body: { isActive: false } },
    ]);
  });

  it('a retired activity is not part of the form: a stale row carrying its key plans nothing, and it is never re-retired', () => {
    const form = same();
    expect(form.rows.map((r) => r.key)).not.toContain('land_preparation.old');
    expect(planDiaryEdit(LAND, { ...form, rows: [...form.rows, { key: 'land_preparation.old', name: 'Old way renamed' }] })).toEqual([]);
    expect(planDiaryEdit(LAND, form).some((s) => 'key' in s && s.key === 'land_preparation.old')).toBe(false);
  });

  it('runs the calls in a fixed order: category, updates, creates, retires', () => {
    const plan = planDiaryEdit(LAND, {
      name: 'Soil',
      cropIds: ['c-1', 'c-2'],
      rows: [{ key: 'land_preparation.bunding', name: 'Bunds' }, { key: null, name: 'Mulching' }],
    });
    expect(plan.map((s) => s.kind)).toEqual(['category', 'updateSub', 'createSub', 'retireSub']);
  });

  it('never sends nameTa, and no update or retire body carries a key', () => {
    const form = same();
    form.name = 'Renamed';
    form.rows[0] = { key: 'land_preparation.ploughing', name: 'Renamed too' };
    for (const step of planDiaryEdit(LAND, form)) {
      expect(Object.keys(step.body)).not.toContain('nameTa');
      if (step.kind !== 'createSub') expect(Object.keys(step.body)).not.toContain('key');
    }
  });
});
