/**
 * Crop Data card buttons: View on the Diary activity segment (no Edit: the Add/Edit Activity Category flow was
 * removed) and View/Edit on the Platform events and Crop types segments (BR-58 platform events). The Crop types
 * segment is the pattern: Edit hands the row to the shared Add screen in edit
 * mode. react-test-renderer against mocked produce hooks, in plain Node.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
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
  useUpdateDiaryCategory: vi.fn(),
}));
vi.mock('../api/produceHooks', () => hooks);

import { CropDataScreen, type CropDataSegment } from '../screens/produce/CropDataScreen';
import { makeCan } from '../permissions/can';
import { en, setLocale } from '../i18n';

const mutation = { mutate: vi.fn(), isPending: false };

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
const RETIRED = { key: 'retired_type', name: 'Retired Type', nameTa: null, iconKey: null, sortOrder: 30, isActive: false, subActivities: [] };

const EVENT = {
  id: 'ev-1',
  title: 'Organic workshop',
  description: null,
  eventType: 'WORKSHOP',
  eventDate: '2026-12-20',
  startTime: '10:00',
  endTime: '12:00',
  locationName: 'Ooty',
  targetAudience: 'ALL',
  isPublished: true,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: null,
};

function textOf(node: ReactTestInstance): string[] {
  return node
    .findAll((n) => (n.type as unknown) === 'Text')
    .flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'));
}
function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
/** The pressable inside `scope` whose label is `label`. */
function pill(scope: ReactTestInstance, label: string): ReactTestInstance | undefined {
  return scope.findAll(
    (n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).includes(label),
  )[0];
}
async function press(node: ReactTestInstance | undefined): Promise<void> {
  expect(node, 'button should exist').toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
}

const nav = {
  addCrop: vi.fn(),
  createEvent: vi.fn(),
};
async function mount(permissions: string[], initialSegment: CropDataSegment): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <CropDataScreen
        can={makeCan(permissions)}
        initialSegment={initialSegment}
        onBack={() => undefined}
        onNavigateToAddCropType={nav.addCrop}
        onNavigateToCreateEvent={nav.createEvent}
      />,
    );
  });
  return tree;
}

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  hooks.useCropMasterList.mockReturnValue({
    data: { items: [{ id: 'c1', slug: 'tomato', name: 'Tomato', nameTa: 'தக்காளி', categoryId: 'cat1', isActive: true }] },
    isLoading: false,
    isError: false,
  });
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [{ id: 'cat1', slug: 'vegetables', name: 'Vegetables' }] }, isLoading: false, isError: false });
  hooks.usePlatformEventList.mockReturnValue({ data: { items: [EVENT], total: 1, page: 1, limit: 100 }, isLoading: false, isError: false });
  hooks.useUpdateCropMaster.mockReturnValue(mutation);
  hooks.useCreateCropMaster.mockReturnValue(mutation);
  hooks.useDeletePlatformEvent.mockReturnValue(mutation);
  hooks.useUpdateDiaryCategory.mockReturnValue({ mutateAsync: vi.fn() });
  hooks.useDiaryCategoryList.mockReturnValue({ data: { categories: [LAND, RETIRED] }, isLoading: false, isError: false, refetch: vi.fn() });
});
afterEach(() => setLocale('en'));

const DIARY = ['admin.diary_taxonomy.manage'];
const EVENTS = ['platform.event.manage'];
const CROPS = ['admin.crop_taxonomy.manage'];

describe('BR-45: Diary activity Edit (the View popup was removed: it duplicated the card)', () => {
  it('has Edit and Retire on a card for a manager, and no View button or details alert', async () => {
    const tree = await mount(DIARY, 'diary_activity');
    const card = byTestId(tree, 'diaryActivity.card.land_preparation')[0]!;
    expect(pill(card, en['produce.action.edit'])).toBeDefined();
    expect(pill(card, en['produce.action.retire'])).toBeDefined();
    expect(tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).includes(en['produce.action.view']))).toHaveLength(0);
    expect(alertMock).not.toHaveBeenCalled();
  });

  it('hands the raw category to onEditDiaryCategory, which the flow opens the Diary form with', async () => {
    const onEdit = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <CropDataScreen
          can={makeCan(DIARY)}
          initialSegment="diary_activity"
          onBack={() => undefined}
          onNavigateToCreateEvent={nav.createEvent}
          onEditDiaryCategory={onEdit}
        />,
      );
    });
    await press(pill(byTestId(tree, 'diaryActivity.card.land_preparation')[0]!, en['produce.action.edit']));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect((onEdit.mock.calls[0]![0] as { key: string }).key).toBe('land_preparation');
    expect(alertMock).not.toHaveBeenCalled();
  });

  it('Edit and Retire are hidden without admin.diary_taxonomy.manage (the cards are not shown at all)', async () => {
    const tree = await mount([...CROPS, ...EVENTS], 'diary_activity');
    expect(byTestId(tree, 'diaryActivity.card.land_preparation')).toHaveLength(0);
  });

  it('Retire opens the confirm dialog (see diaryRetire_confirm.test.tsx): no Alert and no navigation', async () => {
    const tree = await mount(DIARY, 'diary_activity');
    await press(pill(byTestId(tree, 'diaryActivity.card.land_preparation')[0]!, en['produce.action.retire']));
    expect(nav.addCrop).not.toHaveBeenCalled();
    expect(nav.createEvent).not.toHaveBeenCalled();
    expect(alertMock).not.toHaveBeenCalled();
  });
});

describe('BR-58: Platform events Edit', () => {
  it('hands the event row to the Create/Edit event route', async () => {
    const tree = await mount(EVENTS, 'platform_events');
    const card = tree.root.findAll((n) => typeof n.type === 'string' && textOf(n).includes('Organic workshop'))[0]!;
    await press(pill(card, en['produce.action.edit']));
    expect(nav.createEvent).toHaveBeenCalledTimes(1);
    expect(nav.createEvent).toHaveBeenCalledWith(EVENT);
  });

  it('Edit is hidden without platform.event.manage', async () => {
    const tree = await mount(DIARY, 'platform_events');
    expect(tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).includes(en['produce.action.edit']))).toHaveLength(0);
  });

  it('View still shows the existing event-details alert', async () => {
    const tree = await mount(EVENTS, 'platform_events');
    await press(
      tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).includes(en['produce.action.view']))[0],
    );
    expect(alertMock).toHaveBeenCalledWith(en['produce.event.detailTitle'], 'Organic workshop');
  });

  it('Create Event button still opens the screen in CREATE mode (no event)', async () => {
    const tree = await mount(EVENTS, 'platform_events');
    await press(
      tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).includes(en['produce.cta.createEvent']))[0],
    );
    expect(nav.createEvent.mock.calls[0]).toEqual([]);
  });
});

describe('Crop types segment is unchanged', () => {
  it('Edit and View both pass the crop row to the Add Crop Type route', async () => {
    const tree = await mount(CROPS, 'crop_types');
    const edit = tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).includes(en['produce.action.edit']))[0];
    await press(edit);
    expect(nav.addCrop).toHaveBeenCalledTimes(1);
    expect(nav.addCrop.mock.calls[0]![0]).toMatchObject({ id: 'c1', code: 'tomato', name: 'Tomato' });
    const view = tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).includes(en['produce.action.view']))[0];
    await press(view);
    expect(nav.addCrop).toHaveBeenCalledTimes(2);
  });
});
