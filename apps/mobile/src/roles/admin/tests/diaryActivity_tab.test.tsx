/**
 * BR-256: Crop Data "Diary activity" tab, wired to GET /admin/diary/categories.
 * react-test-renderer against mocked produce hooks, in plain Node.
 *
 * Pins: every category is listed with its sub-activities (inactive ones
 * included, marked); the four KPI tiles carry real counts; Tamil app language
 * prefers nameTa; loading / error (with retry) / empty / no-permission states;
 * a created category appears once the list is refetched; a response missing
 * optional fields does not crash; the Crop types and Platform events segments
 * are unchanged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: () => undefined },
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

import { CropDataScreen, type CropDataSegment } from '../screens/produce/CropDataScreen';
import { makeCan } from '../permissions/can';
import { en, setLocale, t } from '../i18n';

const mutation = { mutate: vi.fn(), isPending: false };
const refetch = vi.fn();

const LAND = {
  key: 'land_preparation',
  name: 'Land Preparation',
  nameTa: 'நில தயாரிப்பு',
  iconKey: 'plow',
  sortOrder: 10,
  isActive: true,
  subActivities: [
    { key: 'land_preparation.ploughing', categoryKey: 'land_preparation', name: 'Ploughing/Tilling', nameTa: 'உழவு', sortOrder: 1, isActive: true },
    { key: 'land_preparation.bunding', categoryKey: 'land_preparation', name: 'Bunding/Land leveling', nameTa: null, sortOrder: 2, isActive: false },
  ],
};
const SOWING = { key: 'sowing', name: 'Sowing / Planting', nameTa: null, iconKey: null, sortOrder: 20, isActive: true, subActivities: [] };
const RETIRED = {
  key: 'retired_type',
  name: 'Retired Type',
  nameTa: null,
  iconKey: null,
  sortOrder: 30,
  isActive: false,
  subActivities: [{ key: 'retired_type.a', categoryKey: 'retired_type', name: 'Old sub', nameTa: null, sortOrder: 1, isActive: false }],
};

function diaryReturn(categories: unknown[] | undefined, extra: Record<string, unknown> = {}) {
  hooks.useDiaryCategoryList.mockReturnValue({
    data: categories === undefined ? undefined : { categories },
    isLoading: false,
    isError: false,
    refetch,
    ...extra,
  });
}

function textOf(node: ReactTestInstance): string[] {
  return node
    .findAll((n) => (n.type as unknown) === 'Text')
    .flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'));
}
const allText = (tree: renderer.ReactTestRenderer) => textOf(tree.root).join('\n');
function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
async function mount(
  permissions: string[] = ['admin.diary_taxonomy.manage'],
  initialSegment: CropDataSegment = 'diary_activity',
): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <CropDataScreen
        can={makeCan(permissions)}
        initialSegment={initialSegment}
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
  hooks.useCropMasterList.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.usePlatformEventList.mockReturnValue({ data: undefined, isLoading: false, isError: false });
  hooks.useUpdateCropMaster.mockReturnValue(mutation);
  hooks.useCreateCropMaster.mockReturnValue(mutation);
  hooks.useDeletePlatformEvent.mockReturnValue(mutation);
  diaryReturn([LAND, SOWING, RETIRED]);
});
afterEach(() => setLocale('en'));

describe('BR-256: Diary activity tab list', () => {
  it('lists every category, inactive included, each with its ACTIVE sub-activities by name', async () => {
    const tree = await mount();
    for (const key of ['land_preparation', 'sowing', 'retired_type']) {
      expect(byTestId(tree, `diaryActivity.card.${key}`), key).toHaveLength(1);
    }
    const land = textOf(byTestId(tree, 'diaryActivity.card.land_preparation')[0]!);
    expect(land).toContain('Land Preparation');
    expect(land).toContain('Ploughing/Tilling');
    expect(land).not.toContain('Bunding/Land leveling');
    // A retired category keeps its card (and Inactive badge) but its retired activity is not drawn.
    expect(textOf(byTestId(tree, 'diaryActivity.card.retired_type')[0]!)).not.toContain('Old sub');
    expect(textOf(byTestId(tree, 'diaryActivity.card.sowing')[0]!)).toContain('Sowing / Planting');
  });

  it('shows the design fields per category: name, sub-activity count, status (no internal key)', async () => {
    const tree = await mount();
    const land = textOf(byTestId(tree, 'diaryActivity.card.land_preparation')[0]!);
    // The internal key is not shown on the card; only the name, the count and the status are.
    expect(land.some((x) => x.includes('land_preparation'))).toBe(false);
    // The card shows the ACTIVE sub-activity count inside its "code · N activities" line (the retired one is not counted).
    expect(land).toContain(t('produce.diary.activitiesCountOne'));
    expect(land).toContain(en['produce.status.active']);
    expect(textOf(byTestId(tree, 'diaryActivity.card.retired_type')[0]!)).toContain(en['produce.status.inactive']);
  });

  it('does not draw a retired sub-activity at all, and an active one carries no Inactive marker', async () => {
    const tree = await mount();
    expect(byTestId(tree, 'diaryActivity.sub.land_preparation.bunding')).toHaveLength(0);
    expect(textOf(byTestId(tree, 'diaryActivity.sub.land_preparation.ploughing')[0]!)).not.toContain(en['produce.status.inactive']);
  });

  it('a category with no sub-activities says so instead of showing an empty gap', async () => {
    const tree = await mount();
    expect(textOf(byTestId(tree, 'diaryActivity.card.sowing')[0]!)).toContain(en['produce.diary.noSubActivities']);
  });

  it('the count line is the real number of categories', async () => {
    const tree = await mount();
    expect(allText(tree)).toContain(t('produce.cropData.count.categories', { count: 3 }));
  });

  it('search filters the list by category or sub-activity name', async () => {
    const tree = await mount();
    const input = tree.root.findAll((n) => (n.type as unknown) === 'TextInput')[0]!;
    await act(async () => {
      (input.props.onChangeText as (v: string) => void)('ploughing');
    });
    expect(byTestId(tree, 'diaryActivity.card.land_preparation')).toHaveLength(1);
    expect(byTestId(tree, 'diaryActivity.card.sowing')).toHaveLength(0);
  });
});

describe('BR-256: Diary activity KPI tiles', () => {
  it('carry real counts: categories, active, sub-activities, retired', async () => {
    const tree = await mount();
    const labels = tree.root
      .findAll((n) => typeof n.props.accessibilityLabel === 'string')
      .map((n) => n.props.accessibilityLabel as string);
    const has = (key: keyof typeof en, value: string) =>
      labels.some((l) => l.toLowerCase().startsWith(`${en[key].toLowerCase()}: ${value}`));
    expect(has('produce.kpi.diary.total', '3')).toBe(true);
    expect(has('produce.kpi.diary.active', '2')).toBe(true);
    expect(has('produce.kpi.diary.subActivities', '3')).toBe(true);
    expect(has('produce.kpi.diary.retired', '1')).toBe(true);
  });

  it('draw dashes, not zeros, until the list has loaded', async () => {
    diaryReturn(undefined, { isLoading: true });
    const tree = await mount();
    const labels = tree.root
      .findAll((n) => typeof n.props.accessibilityLabel === 'string')
      .map((n) => n.props.accessibilityLabel as string);
    expect(labels.some((l) => l.toLowerCase().startsWith(`${en['produce.kpi.diary.total'].toLowerCase()}: —`))).toBe(true);
  });
});

describe('BR-256: Diary activity language', () => {
  it('shows nameTa when the app is in Tamil and one exists, else the English name', async () => {
    setLocale('ta');
    const tree = await mount();
    const land = textOf(byTestId(tree, 'diaryActivity.card.land_preparation')[0]!);
    expect(land).toContain('நில தயாரிப்பு');
    expect(land).toContain('உழவு');
    expect(textOf(byTestId(tree, 'diaryActivity.card.sowing')[0]!)).toContain('Sowing / Planting');
  });
});

describe('BR-256: Diary activity states', () => {
  it('while loading shows a loading line and no cards', async () => {
    diaryReturn(undefined, { isLoading: true });
    const tree = await mount();
    expect(byTestId(tree, 'diaryActivity.loading')).toHaveLength(1);
    expect(allText(tree)).toContain(en['async.loading']);
    expect(byTestId(tree, 'diaryActivity.card.sowing')).toHaveLength(0);
  });

  it('on error says so and Retry refetches', async () => {
    diaryReturn(undefined, { isError: true });
    const tree = await mount();
    expect(byTestId(tree, 'diaryActivity.error')).toHaveLength(1);
    expect(allText(tree)).toContain(en['produce.diary.loadError']);
    await act(async () => {
      (byTestId(tree, 'diaryActivity.retry')[0]!.props.onPress as () => void)();
    });
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('an empty taxonomy shows an empty state, not a blank screen', async () => {
    diaryReturn([]);
    const tree = await mount();
    expect(byTestId(tree, 'diaryActivity.empty')).toHaveLength(1);
    expect(allText(tree)).toContain(en['produce.diary.empty']);
  });

  it('without the diary taxonomy permission nothing is requested and the list says access is missing', async () => {
    const tree = await mount([]);
    expect(hooks.useDiaryCategoryList).toHaveBeenCalledWith({ enabled: false });
    expect(allText(tree)).toContain(en['produce.diary.noAccess']);
    expect(byTestId(tree, 'diaryActivity.card.sowing')).toHaveLength(0);
  });

  it('with the permission the list is requested', async () => {
    await mount();
    expect(hooks.useDiaryCategoryList).toHaveBeenCalledWith({ enabled: true });
  });
});

describe('BR-256: a newly created entry type shows after the list is refetched', () => {
  it('the new category appears when the hook returns the refetched list', async () => {
    const tree = await mount();
    expect(byTestId(tree, 'diaryActivity.card.irrigation_check')).toHaveLength(0);
    diaryReturn([
      LAND,
      SOWING,
      RETIRED,
      { key: 'irrigation_check', name: 'Irrigation Check', nameTa: null, iconKey: null, sortOrder: 0, isActive: true, subActivities: [] },
    ]);
    await act(async () => {
      tree.update(
        <CropDataScreen
          can={makeCan(['admin.diary_taxonomy.manage'])}
          initialSegment="diary_activity"
          onBack={() => undefined}
            onNavigateToCreateEvent={() => undefined}
        />,
      );
    });
    expect(textOf(byTestId(tree, 'diaryActivity.card.irrigation_check')[0]!)).toContain('Irrigation Check');
  });

  it('the Add Activity Category flow is removed: the Diary tab has exactly one CTA, + Add Diary Entry; cards carry Edit and Retire, no View', async () => {
    const onForm = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <CropDataScreen
          can={makeCan(['admin.diary_taxonomy.manage'])}
          initialSegment="diary_activity"
          onBack={() => undefined}
          onNavigateToCreateEvent={() => undefined}
          onNavigateToFarmRecordForm={onForm}
        />,
      );
    });
    expect(en['produce.cta.addActivity' as keyof typeof en]).toBeUndefined();
    expect(allText(tree)).not.toContain('Add Activity Category');
    const ctas = tree.root.findAll(
      (n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).some((x) => x.startsWith('+ ')),
    );
    expect(ctas).toHaveLength(1);
    expect(textOf(ctas[0]!)).toContain(en['produce.cta.addDiaryEntry']);
    // Edit now opens the Diary form in edit mode; the View popup is gone.
    expect(allText(tree)).toContain(en['produce.action.edit']);
    expect(allText(tree)).not.toContain(en['produce.action.view']);
    expect(allText(tree)).toContain(en['produce.action.retire']);
    await act(async () => {
      (byTestId(tree, 'cropData.cta.addDiaryEntry')[0]!.props.onPress as () => void)();
    });
    expect(onForm).toHaveBeenCalledWith('Diary');
  });

  it('renders a bare category and a bare sub-activity', async () => {
    diaryReturn([{ key: 'bare' }, { key: 'x', name: 'X', subActivities: [{ key: 'x.y', isActive: true }] }, { name: 'no key' }]);
    const tree = await mount();
    expect(byTestId(tree, 'diaryActivity.card.bare')).toHaveLength(1);
    expect(textOf(byTestId(tree, 'diaryActivity.card.x')[0]!)).toContain('x.y');
  });

  it('a data object with no categories array shows the empty state', async () => {
    hooks.useDiaryCategoryList.mockReturnValue({ data: {}, isLoading: false, isError: false, refetch });
    const tree = await mount();
    expect(byTestId(tree, 'diaryActivity.empty')).toHaveLength(1);
  });
});

describe('BR-256: the other two segments are unchanged', () => {
  it('Crop types still lists crops and shows no diary list', async () => {
    hooks.useCropMasterList.mockReturnValue({
      data: {
        items: [{ id: 'k-1', slug: 'tomato', name: 'Tomato', nameTa: null, categoryId: 'c', botanicalName: null, defaultUnit: 'kg', seasonMonths: null, shelfLifeDays: null, iconKey: null, isActive: true }],
      },
      isLoading: false,
      isError: false,
    });
    const tree = await mount(['admin.crop_taxonomy.manage'], 'crop_types');
    expect(allText(tree)).toContain('Tomato');
    expect(byTestId(tree, 'diaryActivity.card.sowing')).toHaveLength(0);
    expect(allText(tree)).toContain(en['produce.cta.addCropType']);
  });

  it('Platform events still lists events and shows no diary list', async () => {
    hooks.usePlatformEventList.mockReturnValue({
      data: {
        items: [{ id: 'ev-1', title: 'Harvest fair', description: null, eventType: 'WORKSHOP', eventDate: '2026-10-01', startTime: null, endTime: null, locationName: null, targetAudience: 'ALL', isPublished: true, createdAt: '2026-09-01T00:00:00Z', updatedAt: null }],
        total: 1,
        page: 1,
        limit: 100,
      },
      isLoading: false,
      isError: false,
    });
    const tree = await mount(['platform.event.manage'], 'platform_events');
    expect(allText(tree)).toContain('Harvest fair');
    expect(byTestId(tree, 'diaryActivity.card.sowing')).toHaveLength(0);
  });
});
