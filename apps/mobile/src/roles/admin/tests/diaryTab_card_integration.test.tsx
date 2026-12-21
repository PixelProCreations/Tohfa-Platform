/**
 * BR-256: Farm Data > Diary tab renders each category with DiaryCategoryCard
 * (the owner-approved card), fed the raw server DTO, not the old key-value
 * rows. react-test-renderer against mocked produce hooks, in plain Node.
 *
 * Pins: one card per category, handed the raw DTO so its chips come from the
 * server's sub-activities; a crop-limited sub-activity shows the crop-count
 * badge and its accessibility label names the crops from the crop list;
 * search still filters the cards; Retire only for a user who can manage the
 * taxonomy; Edit hands the raw category to onEditDiaryCategory; there is no View popup.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

const alertMock = vi.hoisted(() => vi.fn());
vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: alertMock },
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Pressable: 'Pressable',
    SafeAreaView: 'SafeAreaView',
    ScrollView: 'ScrollView',
    StatusBar: 'StatusBar',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
    Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Ellipse: 'Ellipse',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));

const hooks = vi.hoisted(() => ({
  useCatalogCategories: vi.fn(),
  useCreateCropMaster: vi.fn(),
  useCropMasterList: vi.fn(),
  useDeletePlatformEvent: vi.fn(),
  useDiaryCategoryList: vi.fn(),
  usePlatformEventList: vi.fn(),
  useUpdateCropMaster: vi.fn(),
}));
vi.mock('../api/produceHooks', () => hooks);

import { CropDataScreen } from '../screens/produce/CropDataScreen';
import { DiaryCategoryCard } from '../screens/produce/DiaryCategoryCard';
import { makeCan } from '../permissions/can';
import { en, setLocale, t } from '../i18n';

const mutation = { mutate: vi.fn(), isPending: false };

const LAND = {
  key: 'land_preparation',
  name: 'Land Preparation',
  nameTa: null,
  isActive: true,
  subActivities: [
    { key: 'land_preparation.ploughing', categoryKey: 'land_preparation', name: 'Ploughing/Tilling', nameTa: null, sortOrder: 1, isActive: true, cropIds: ['k-1', 'k-2'] },
    { key: 'land_preparation.bunding', categoryKey: 'land_preparation', name: 'Bunding/Land leveling', nameTa: null, sortOrder: 2, isActive: false, cropIds: [] },
  ],
};
const SOWING = { key: 'sowing', name: 'Sowing / Planting', nameTa: null, isActive: true, subActivities: [] };

const CROPS = [
  { id: 'k-1', slug: 'tomato', name: 'Tomato', nameTa: null, categoryId: 'c', isActive: true },
  { id: 'k-2', slug: 'carrot', name: 'Carrot', nameTa: null, categoryId: 'c', isActive: true },
];

const DIARY = 'admin.diary_taxonomy.manage';
const CROP_TAXONOMY = 'admin.crop_taxonomy.manage';

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
async function mount(permissions: string[]): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <CropDataScreen
        can={makeCan(permissions)}
        initialSegment="diary_activity"
        onBack={() => undefined}
        onNavigateToCreateEvent={() => undefined}
      />,
    );
  });
  return tree;
}

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  hooks.useCropMasterList.mockReturnValue({ data: { items: CROPS }, isLoading: false, isError: false });
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.usePlatformEventList.mockReturnValue({ data: undefined, isLoading: false, isError: false });
  hooks.useUpdateCropMaster.mockReturnValue(mutation);
  hooks.useCreateCropMaster.mockReturnValue(mutation);
  hooks.useDeletePlatformEvent.mockReturnValue(mutation);
  hooks.useDiaryCategoryList.mockReturnValue({
    data: { categories: [LAND, SOWING] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
});

describe('BR-256: the Diary tab draws DiaryCategoryCard per category', () => {
  it('renders one card per category, each given the raw server DTO, with its sub-activities as chips', async () => {
    const tree = await mount([DIARY]);
    const cards = tree.root.findAllByType(DiaryCategoryCard);
    expect(cards.map((c) => (c.props as { category: { key: string } }).category.key)).toEqual(['land_preparation', 'sowing']);
    expect((cards[0]!.props as { category: unknown }).category).toBe(LAND);
    expect(byTestId(tree, 'diaryActivity.sub.land_preparation.ploughing')).toHaveLength(1);
    // The retired activity (bunding, isActive=false) is not drawn.
    expect(byTestId(tree, 'diaryActivity.sub.land_preparation.bunding')).toHaveLength(0);
    // The new header line carries the count; the old key-value rows are gone.
    expect(byTestId(tree, 'diaryActivity.card.land_preparation.meta')).toHaveLength(1);
    const labels = tree.root.findAll((n) => (n.type as unknown) === 'Text').flatMap((n) => n.children.filter((c) => typeof c === 'string'));
    for (const key of ['produce.diary.subCount', 'produce.diary.description', 'produce.field.createdBy', 'produce.field.lastUpdated'] as const) {
      expect(labels, key).not.toContain(en[key]);
    }
  });

  it('a crop-limited sub-activity shows the crop-count badge, its label naming the crops from the crop list', async () => {
    const tree = await mount([DIARY, CROP_TAXONOMY]);
    expect(byTestId(tree, 'diaryActivity.sub.land_preparation.ploughing.crops')).toHaveLength(1);
    expect(byTestId(tree, 'diaryActivity.sub.land_preparation.bunding.crops')).toHaveLength(0);
    const chip = byTestId(tree, 'diaryActivity.sub.land_preparation.ploughing')[0]!;
    expect(chip.props.accessibilityLabel).toContain(t('produce.diary.chipCropsA11y', { crops: 'Tomato, Carrot' }));
  });

  it('without the crop taxonomy permission the label falls back to the crop count', async () => {
    const tree = await mount([DIARY]);
    const chip = byTestId(tree, 'diaryActivity.sub.land_preparation.ploughing')[0]!;
    expect(chip.props.accessibilityLabel).toContain(t('produce.diary.cropsLinked', { count: 2 }));
    expect(chip.props.accessibilityLabel).not.toContain('Tomato');
  });

  it('search still filters the cards', async () => {
    const tree = await mount([DIARY]);
    const input = tree.root.findAll((n) => (n.type as unknown) === 'TextInput')[0]!;
    await act(async () => {
      (input.props.onChangeText as (v: string) => void)('sowing');
    });
    expect(tree.root.findAllByType(DiaryCategoryCard)).toHaveLength(1);
    expect(byTestId(tree, 'diaryActivity.card.sowing')).toHaveLength(1);
    expect(byTestId(tree, 'diaryActivity.card.land_preparation')).toHaveLength(0);
  });

  it('Retire shows only with admin.diary_taxonomy.manage', async () => {
    const withPerm = await mount([DIARY]);
    expect(byTestId(withPerm, 'diaryActivity.retire.land_preparation')).toHaveLength(1);
    expect(byTestId(withPerm, 'diaryActivity.retire.sowing')).toHaveLength(1);
    const without = await mount([CROP_TAXONOMY]);
    expect(byTestId(without, 'diaryActivity.retire.land_preparation')).toHaveLength(0);
    expect(without.root.findAllByType(DiaryCategoryCard)).toHaveLength(0);
  });

  it('Edit hands the raw category to onEditDiaryCategory, opens no alert and moves nothing', async () => {
    const onEdit = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <CropDataScreen
          can={makeCan([DIARY])}
          initialSegment="diary_activity"
          onBack={() => undefined}
          onNavigateToCreateEvent={() => undefined}
          onEditDiaryCategory={onEdit}
        />,
      );
    });
    await act(async () => {
      (byTestId(tree, 'diaryActivity.edit.land_preparation')[0]!.props.onPress as () => void)();
    });
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onEdit.mock.calls[0]![0]).toBe(LAND);
    expect(alertMock).not.toHaveBeenCalled();
    expect(mutation.mutate).not.toHaveBeenCalled();
  });

  it('Edit shows only with admin.diary_taxonomy.manage, and there is no View popup button', async () => {
    const withPerm = await mount([DIARY]);
    expect(byTestId(withPerm, 'diaryActivity.edit.land_preparation')).toHaveLength(1);
    expect(byTestId(withPerm, 'diaryActivity.edit.sowing')).toHaveLength(1);
    expect(byTestId(withPerm, 'diaryActivity.view.land_preparation')).toHaveLength(0);
    const without = await mount([CROP_TAXONOMY]);
    expect(byTestId(without, 'diaryActivity.edit.land_preparation')).toHaveLength(0);
  });
});
