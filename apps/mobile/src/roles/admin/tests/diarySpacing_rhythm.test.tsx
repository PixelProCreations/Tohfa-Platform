/**
 * Diary tab spacing, owner 12/8 (screenshot of Diary > Edit): the section headers sat tight against the inputs
 * and buttons around them ("Linked crops" jammed under + Add, "Activity" tight under the category input, the
 * helper line tight under the crops select). The Diary tab uses the same fieldLabel as every other tab
 * (lg above, sm below), so these pin that rhythm on the Diary tab itself, in ADD and EDIT mode:
 *   - Category / Activity / Linked crops labels all carry fieldLabel: marginTop >= lg, marginBottom sm;
 *   - whatever precedes the Linked crops label (the + Add button in edit mode, the last activity row in add
 *     mode, the re-add hint) leaves at least lg above it, and the label is sm above the select;
 *   - the helper line is sm under the select box and adds nothing below;
 *   - activity rows after the first are sm apart, and edit mode's + Add is sm under the last row.
 * StyleSheet.create is the identity here, so a node's style prop holds the real style objects.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: () => undefined },
    BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Pressable: 'Pressable',
    SafeAreaView: 'SafeAreaView',
    ScrollView: 'ScrollView',
    StatusBar: 'StatusBar',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
    Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Ellipse: 'Ellipse', Line: 'Line', Path: 'Path', Polyline: 'Polyline', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));

const hooks = vi.hoisted(() => ({
  useCreateDiaryActivities: vi.fn(),
  useUpdateDiaryCategory: vi.fn(),
  useUpdateDiarySubActivity: vi.fn(),
  useCreateDiarySubActivity: vi.fn(),
  useCropMasterList: vi.fn(),
  useCreateAdminAnimal: vi.fn(),
  useCreateAdminDiaryEntry: vi.fn(),
  useCreateAdminFarmAsset: vi.fn(),
  useUpdateAdminFarmAsset: vi.fn(),
}));
vi.mock('../api/produceHooks', () => hooks);
vi.mock('../api/adminFarmRecordsHooks', () => ({
  useCreateAdminAnimal: hooks.useCreateAdminAnimal,
  useCreateAdminDiaryEntry: hooks.useCreateAdminDiaryEntry,
  useCreateAdminFarmAsset: hooks.useCreateAdminFarmAsset,
  useUpdateAdminFarmAsset: hooks.useUpdateAdminFarmAsset,
}));

import { AdminAddFarmRecordScreen } from '../screens/farmers/AdminAddFarmRecordScreen';
import type { DiaryCategoryWithSubsDto } from '../api/produce';
import { setLocale, t } from '../i18n';
import { adminSpacing } from '../theme';

type Style = Record<string, unknown>;
const mutation = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };

const CROPS = [
  { id: 'crop-carrot', code: 'CRP-001', slug: 'carrot', name: 'Carrot', nameTa: null, categoryId: 'c1', isActive: true },
  { id: 'crop-beans', code: 'CRP-002', slug: 'beans', name: 'Beans', nameTa: null, categoryId: 'c1', isActive: true },
];

const CATEGORY: DiaryCategoryWithSubsDto = {
  key: 'land_preparation',
  name: 'Land Preparation',
  nameTa: null,
  isActive: true,
  subActivities: [
    { key: 'land_preparation.ploughing', name: 'Ploughing', nameTa: null, isActive: true, cropIds: ['crop-carrot'] },
    { key: 'land_preparation.bunding', name: 'Bunding', nameTa: null, isActive: true, cropIds: ['crop-carrot'] },
    { key: 'land_preparation.old', name: 'Old way', nameTa: null, isActive: false, cropIds: [] },
  ],
};

/** No retired activity and no linked crop: nothing sits between + Add and the Linked crops label, or under the select. */
const PLAIN: DiaryCategoryWithSubsDto = {
  ...CATEGORY,
  subActivities: [{ key: 'land_preparation.ploughing', name: 'Ploughing', nameTa: null, isActive: true, cropIds: [] }],
};

function flat(style: unknown): Style {
  if (!style) return {};
  if (Array.isArray(style)) return style.reduce<Style>((acc, s) => ({ ...acc, ...flat(s) }), {});
  return style as Style;
}
const num = (v: unknown): number => (typeof v === 'number' ? v : 0);

async function mount(edit: boolean, category: DiaryCategoryWithSubsDto = CATEGORY): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <AdminAddFarmRecordScreen
        initialTab="Diary"
        saveEnabled={false}
        canManageDiary
        mode={edit ? 'edit' : 'add'}
        diaryEdit={edit ? category : undefined}
        onBack={() => undefined}
      />,
    );
  });
  return tree;
}
function labelNode(tree: renderer.ReactTestRenderer, text: string): ReactTestInstance {
  const found = tree.root.findAll((n) => (n.type as unknown) === 'Text' && n.children.filter((c) => typeof c === 'string').join('') === text);
  expect(found.length, `Text "${text}"`).toBe(1);
  return found[0]!;
}
/** The children of the Diary form card, in render order (host nodes only). */
function cardChildren(tree: renderer.ReactTestRenderer): ReactTestInstance[] {
  const card = labelNode(tree, t('produce.diaryForm.categoryLabel')).parent!;
  return card.children.filter((c): c is ReactTestInstance => typeof c !== 'string');
}
const indexOfText = (kids: ReactTestInstance[], node: ReactTestInstance): number => kids.indexOf(node);

beforeEach(() => {
  setLocale('en');
  hooks.useCropMasterList.mockReturnValue({ data: { items: CROPS }, isLoading: false, isError: false });
  for (const h of [
    hooks.useCreateDiaryActivities,
    hooks.useUpdateDiaryCategory,
    hooks.useUpdateDiarySubActivity,
    hooks.useCreateDiarySubActivity,
    hooks.useCreateAdminAnimal,
    hooks.useCreateAdminDiaryEntry,
    hooks.useCreateAdminFarmAsset,
    hooks.useUpdateAdminFarmAsset,
  ]) {
    h.mockReturnValue(mutation);
  }
});

describe.each([
  ['add', false],
  ['edit', true],
] as const)('Diary tab spacing, %s mode', (_name, edit) => {
  it('Category, Activity and Linked crops labels are lg above and sm below, one shared style', async () => {
    const tree = await mount(edit);
    const styles = [
      t('produce.diaryForm.categoryLabel'),
      t('produce.diaryForm.activityLabel'),
      t('produce.diaryForm.cropsLabel'),
    ].map((text) => labelNode(tree, text).props.style);
    for (const s of styles) {
      expect(num(flat(s).marginTop)).toBeGreaterThanOrEqual(adminSpacing.lg);
      expect(flat(s).marginBottom).toBe(adminSpacing.sm);
    }
    expect(styles[1]).toBe(styles[0]);
    expect(styles[2]).toBe(styles[0]);
  });

  it('Activity label has air under the category input and sits sm above the first activity row', async () => {
    const tree = await mount(edit);
    const kids = cardChildren(tree);
    const activity = labelNode(tree, t('produce.diaryForm.activityLabel'));
    const i = indexOfText(kids, activity);
    expect(kids[i - 1]!.props.testID).toBe('farmrec.add.diary.category');
    expect(num(flat(kids[i - 1]!.props.style).marginBottom)).toBe(0);
    expect(num(flat(activity.props.style).marginTop)).toBeGreaterThanOrEqual(adminSpacing.lg);
    expect(flat(activity.props.style).marginBottom).toBe(adminSpacing.sm);
    expect(num(flat(kids[i + 1]!.props.style).marginTop)).toBe(0);
  });

  it('whatever precedes the Linked crops label leaves at least lg above it', async () => {
    const tree = await mount(edit, PLAIN);
    const kids = cardChildren(tree);
    const label = labelNode(tree, t('produce.diaryForm.cropsLabel'));
    const i = indexOfText(kids, label);
    const prev = flat(kids[i - 1]!.props.style);
    expect(num(prev.marginBottom) + num(flat(label.props.style).marginTop)).toBeGreaterThanOrEqual(adminSpacing.lg);
    if (edit) expect(kids[i - 1]!.props.testID, 'edit mode: + Add is the last thing above').toBe('farmrec.add.diary.addActivity');
    // and the select box right under it carries no top margin of its own: the label's sm is the whole gap
    expect(kids[i + 1]!.props.testID).toBe('farmrec.add.diary.crops');
    expect(num(flat(kids[i + 1]!.props.style).marginTop)).toBe(0);
  });

  it('the helper line is sm under the select box and adds nothing below', async () => {
    const tree = await mount(edit, PLAIN);
    const kids = cardChildren(tree);
    const helper = labelNode(tree, t(edit ? 'produce.diaryForm.editCropsHelper' : 'produce.diaryForm.cropsHelper'));
    const i = indexOfText(kids, helper);
    expect(kids[i - 1]!.props.testID).toBe('farmrec.add.diary.crops');
    expect(num(flat(kids[i - 1]!.props.style).marginBottom)).toBe(0);
    expect(flat(helper.props.style).marginTop).toBe(adminSpacing.sm);
    expect(num(flat(helper.props.style).marginBottom)).toBe(0);
  });

  it('the helper line stays sm under the chip row when crops are chosen (chips are xs under the select)', async () => {
    const tree = await mount(edit);
    const select = tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'farmrec.add.diary.crops')[0]!;
    // pick a crop through the picker the select opens
    await act(async () => {
      (select.props.onPress as () => void)();
    });
    const option = tree.root
      .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
      .find((n) => n.findAll((c) => (c.type as unknown) === 'Text' && c.children.join('') === 'Beans').length > 0);
    await act(async () => {
      (option!.props.onPress as () => void)();
    });
    const kids = cardChildren(tree);
    const helper = labelNode(tree, t(edit ? 'produce.diaryForm.editCropsHelper' : 'produce.diaryForm.cropsHelper'));
    const i = indexOfText(kids, helper);
    const chips = kids[i - 1]!;
    expect(num(flat(chips.props.style).marginBottom)).toBe(0);
    expect(num(flat(chips.props.style).marginTop)).toBe(adminSpacing.xs);
    expect(flat(helper.props.style).marginTop).toBe(adminSpacing.sm);
  });
});

describe('Diary tab spacing: activity rows and + Add', () => {
  it('add mode: rows after the first are sm below the one above, all rows share one style', async () => {
    const tree = await mount(false);
    const add = tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'farmrec.add.diary.addActivity')[0]!;
    await act(async () => {
      (add.props.onPress as () => void)();
    });
    await act(async () => {
      (tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'farmrec.add.diary.addActivity')[0]!.props.onPress as () => void)();
    });
    const rows = tree.root
      .findAll((n) => (n.type as unknown) === 'View' && n.children.some((c) => typeof c !== 'string' && String(c.props.testID ?? '').startsWith('farmrec.add.diary.activity.')))
      .map((n) => flat(n.props.style));
    expect(rows.length).toBe(3);
    expect(num(rows[0]!.marginTop)).toBe(0);
    expect(rows[1]!.marginTop).toBe(adminSpacing.sm);
    expect(rows[2]!.marginTop).toBe(adminSpacing.sm);
  });

  it('edit mode: + Add is sm under the last activity row', async () => {
    const tree = await mount(true);
    const kids = cardChildren(tree);
    const add = kids.find((k) => k.props.testID === 'farmrec.add.diary.addActivity')!;
    expect(flat(add.props.style).marginTop).toBe(adminSpacing.sm);
    const prev = kids[kids.indexOf(add) - 1]!;
    expect(num(flat(prev.props.style).marginBottom)).toBe(0);
  });

  it('edit mode: the re-add hint is sm under + Add and the Linked crops label is still lg below it', async () => {
    const tree = await mount(true);
    const kids = cardChildren(tree);
    const hint = kids.find((k) => k.props.testID === 'farmrec.add.diary.reAddHint')!;
    expect(hint).toBeDefined();
    expect(flat(hint.props.style).marginTop).toBe(adminSpacing.sm);
    const label = labelNode(tree, t('produce.diaryForm.cropsLabel'));
    expect(kids[kids.indexOf(label) - 1]).toBe(hint);
    expect(num(flat(hint.props.style).marginBottom) + num(flat(label.props.style).marginTop)).toBeGreaterThanOrEqual(adminSpacing.lg);
  });
});
