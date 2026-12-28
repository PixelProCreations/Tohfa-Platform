/** Farm Data > Diary: chips, the add form and the edit plan (BR-45, BR-256, BR-258). Run with `npm run test:unit`. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DIARY_ACTIVITY_INPUTS_MAX,
  addDiaryRow,
  diaryActivitiesBody,
  diaryChipLabel,
  diaryChips,
  diaryEditInitialForm,
  diarySaveErrorText,
  planDiaryEdit,
  removeDiaryRow,
  validateDiaryForm,
} from '../src/app/features/produce/produce-diary.logic';

const category = {
  key: 'soil', name: 'Soil', isActive: true,
  subActivities: [
    { key: 'soil.plough', name: 'Ploughing', isActive: true, cropIds: ['c1'] },
    { key: 'soil.dig', name: 'Digging', isActive: true, cropIds: [] },
    { key: 'soil.old', name: 'Old way', isActive: false, cropIds: [] },
    { name: 'no key', isActive: true },
  ],
};

describe('BR-256: card chips', () => {
  it('shows active sub-activities with a key only', () => {
    assert.deepEqual(diaryChips(category).map((c) => c.name), ['Ploughing', 'Digging']);
  });
  it('names the linked crops, or counts them when unknown', () => {
    const chip = { key: 'k', name: 'Ploughing', cropIds: ['c1'] };
    assert.equal(diaryChipLabel(chip, new Map([['c1', 'Carrot']])), 'Ploughing, Linked crops: Carrot');
    assert.equal(diaryChipLabel(chip, new Map()), 'Ploughing, 1 crop');
  });
});

describe('BR-258: add form', () => {
  const row = (name: string, key: string | null = null) => ({ key, name });
  it('checks permission, category, blank existing rows, activities and duplicates in that order', () => {
    assert.equal(validateDiaryForm({ name: 'A', rows: [row('x')], cropIds: [] }, false).problem, 'You do not have permission to add diary activities.');
    assert.equal(validateDiaryForm({ name: ' ', rows: [row('x')], cropIds: [] }, true).problem, 'Please enter an activity category.');
    assert.equal(validateDiaryForm({ name: 'A', rows: [row(' ', 'a.b')], cropIds: [] }, true).problem, 'Enter a name for every activity, or remove the empty ones.');
    assert.equal(validateDiaryForm({ name: 'A', rows: [row(' ')], cropIds: [] }, true).problem, 'Please enter at least one activity.');
    assert.equal(validateDiaryForm({ name: 'A', rows: [row('Dig'), row(' dig ')], cropIds: [] }, true).problem, '"dig" is entered more than once.');
    assert.deepEqual(validateDiaryForm({ name: ' A ', rows: [row(' Dig '), row('')], cropIds: [] }, true), { problem: null, category: 'A', names: ['Dig'] });
  });
  it('sends crops only when some are linked', () => {
    assert.deepEqual(diaryActivitiesBody('A', ['Dig'], []), { category: { name: 'A' }, activities: [{ name: 'Dig' }] });
    assert.deepEqual(diaryActivitiesBody('A', ['Dig'], ['c']).cropIds, ['c']);
  });
  it('holds 1..20 rows', () => {
    let rows = [row('')];
    for (let i = 0; i < 30; i += 1) rows = addDiaryRow(rows);
    assert.equal(rows.length, DIARY_ACTIVITY_INPUTS_MAX);
    assert.equal(removeDiaryRow([row('x')], 0).length, 1);
    assert.deepEqual(removeDiaryRow([row('x'), row('y')], 0), [row('y')]);
  });
});

describe('BR-45: edit plan', () => {
  it('starts from the active rows and the union of their crops, and plans nothing when unchanged', () => {
    const form = diaryEditInitialForm(category);
    assert.deepEqual(form.rows.map((r) => r.key), ['soil.plough', 'soil.dig']);
    assert.deepEqual(form.cropIds, ['c1']);
    assert.deepEqual(planDiaryEdit(category, form), []);
  });
  it('orders rename, updates, reactivations, creates, retirements', () => {
    const steps = planDiaryEdit(category, {
      name: 'Soil work',
      rows: [{ key: 'soil.plough', name: 'Deep ploughing' }, { key: null, name: ' OLD  way ' }, { key: null, name: 'Mulching' }, { key: null, name: '' }],
      cropIds: ['c1'],
    });
    assert.deepEqual(steps, [
      { kind: 'category', key: 'soil', body: { name: 'Soil work' } },
      { kind: 'updateSub', key: 'soil.plough', body: { name: 'Deep ploughing' } },
      { kind: 'reactivateSub', key: 'soil.old', body: { isActive: true } },
      { kind: 'createSub', categoryKey: 'soil', body: { key: 'soil.mulching', name: 'Mulching', sortOrder: 4, cropIds: ['c1'] } },
      { kind: 'retireSub', key: 'soil.dig', body: { isActive: false } },
    ]);
  });
  it('words a 409 as a duplicate name', () => {
    assert.match(diarySaveErrorText({ problem: { status: 409, code: 'CONFLICT' } }), /^An activity with this name already exists/);
    assert.equal(diarySaveErrorText({ status: 0 }), 'No connection. Check your internet and try again.');
  });
});
