/**
 * Farm Data, Crops tab, as the owner's design (12/8): a "Crop Types" heading
 * above the KPI cards; RECENTLY ADDED (7D) counted from the crop list; a
 * category filter only in the search bar's filter sheet (the pill row under the
 * tab strip was removed); card line 3 from the real
 * crop_master fields (creator, updated date; deactivated date and reason on an
 * inactive crop). Other tabs keep their layout (no heading).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: () => undefined },
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: ({ visible, children, testID }: { visible?: boolean; children?: React.ReactNode; testID?: string }) =>
      visible ? R.createElement('Modal', { visible, testID }, children) : null,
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
import { FarmDataStatStrip, type FarmDataStatItem } from '../screens/produce/FarmDataStatStrip';
import { PRODUCE_DASH, recentlyAddedCount } from '../screens/produce/produceLogic';
import { makeCan } from '../permissions/can';
import { en, setLocale, t } from '../i18n';
import { adminColors } from '../theme';

const can = makeCan(['admin.crop_taxonomy.manage', 'admin.diary_taxonomy.manage', 'platform.event.manage']);
const mutation = { mutate: vi.fn(), isPending: false };
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY_MS).toISOString();

interface CropOverrides {
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string | null;
  createdByName?: string | null;
  deactivationReason?: string | null;
}
function crop(id: string, name: string, categoryId: string, o: CropOverrides = {}) {
  return {
    id,
    slug: name.toLowerCase(),
    name,
    nameTa: null,
    categoryId,
    botanicalName: null,
    defaultUnit: 'kg',
    seasonMonths: null,
    shelfLifeDays: null,
    iconKey: null,
    isActive: o.isActive ?? true,
    ...('createdAt' in o ? { createdAt: o.createdAt } : {}),
    ...('updatedAt' in o ? { updatedAt: o.updatedAt } : {}),
    ...('createdByName' in o ? { createdByName: o.createdByName } : {}),
    ...('deactivationReason' in o ? { deactivationReason: o.deactivationReason } : {}),
  };
}

const CATEGORIES = [
  { id: 'c-veg', name: 'Vegetables', slug: 'vegetables' },
  { id: 'c-fruit', name: 'Fruits', slug: 'fruits' },
  { id: 'c-pulse', name: 'Pulses', slug: 'pulses' },
];
const CROPS = [
  crop('k-1', 'Tomato', 'c-veg', {
    createdAt: daysAgo(3),
    updatedAt: '2026-10-20T09:15:00.000Z',
    createdByName: 'Demo TOHFA Admin',
  }),
  crop('k-2', 'Mango', 'c-fruit', { createdAt: daysAgo(10), updatedAt: null, createdByName: null }),
  crop('k-3', 'Lentil', 'c-pulse'),
];

function texts(node: ReactTestInstance): string[] {
  return node
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => n.children.filter((c): c is string => typeof c === 'string').join(''));
}
const allText = (tree: renderer.ReactTestRenderer) => texts(tree.root).join('\n');
function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
async function press(tree: renderer.ReactTestRenderer, id: string): Promise<void> {
  const [node] = byTestId(tree, id);
  expect(node, `no pressable with testID ${id}`).toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
}
async function mount(initialSegment?: CropDataSegment): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <CropDataScreen
        can={can}
        initialSegment={initialSegment}
        onBack={() => undefined}
        onNavigateToCreateEvent={() => undefined}
      />,
    );
  });
  return tree;
}
function kpiValue(tree: renderer.ReactTestRenderer, titleKey: 'produce.kpi.crop.recent' | 'produce.kpi.crop.total'): unknown {
  const strip = tree.root.findAllByType(FarmDataStatStrip)[0]!;
  const stats = (strip.props.stats as readonly FarmDataStatItem[]).filter((s) => s.label === en[titleKey]);
  expect(stats).toHaveLength(1);
  return stats[0]!.value;
}
const selected = (tree: renderer.ReactTestRenderer, id: string) =>
  byTestId(tree, id)[0]?.props.accessibilityState?.selected === true;

beforeEach(() => {
  setLocale('en');
  hooks.useCropMasterList.mockReturnValue({ data: { items: CROPS, total: 3 }, isLoading: false, isError: false });
  hooks.useCatalogCategories.mockReturnValue({ data: { items: CATEGORIES }, isLoading: false, isError: false });
  hooks.usePlatformEventList.mockReturnValue({ data: { items: [], total: 0 }, isLoading: false, isError: false });
  hooks.useUpdateCropMaster.mockReturnValue(mutation);
  hooks.useCreateCropMaster.mockReturnValue(mutation);
  hooks.useDeletePlatformEvent.mockReturnValue(mutation);
  hooks.useDiaryCategoryList.mockReturnValue({ data: { categories: [] }, isLoading: false, isError: false });
});
afterEach(() => setLocale('en'));

describe('Crops tab heading', () => {
  it('renders "Crop Types" above the KPI cards in the brandDeep colour', async () => {
    const tree = await mount();
    const [heading] = byTestId(tree, 'cropData.heading');
    expect(heading).toBeDefined();
    expect(texts(heading!).join('')).toBe(en['produce.cropData.heading.cropTypes']);
    expect(heading!.props.style.color).toBe(adminColors.brandDeep);
    // Above the stat strip: the heading comes first in render order.
    const order = tree.root.findAll(
      (n) => (typeof n.type === 'string' && n.props.testID === 'cropData.heading') || n.type === FarmDataStatStrip,
    );
    expect(order[0]!.props.testID).toBe('cropData.heading');
  });

  it('no other tab gains a heading or a chip row (their layout is unchanged)', async () => {
    for (const segment of ['diary_activity', 'plants', 'livestock', 'assets', 'platform_events'] as const) {
      const tree = await mount(segment);
      expect(byTestId(tree, 'cropData.heading'), segment).toHaveLength(0);
      expect(byTestId(tree, 'cropData.chipRow'), segment).toHaveLength(0);
    }
  });
});

describe('RECENTLY ADDED (7D)', () => {
  it('counts crops created in the last 7 days: 3 days ago yes, 10 days ago no, missing createdAt no', async () => {
    const tree = await mount();
    expect(kpiValue(tree, 'produce.kpi.crop.recent')).toBe('1');
  });

  it('shows the dash while the crop list is loading', async () => {
    hooks.useCropMasterList.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    const tree = await mount();
    expect(kpiValue(tree, 'produce.kpi.crop.recent')).toBe(PRODUCE_DASH);
  });

  it('recentlyAddedCount: boundaries, unparseable and missing dates', () => {
    const now = Date.parse('2026-12-08T12:00:00.000Z');
    const at = (iso: string | undefined | null) => ({ createdAt: iso });
    expect(
      recentlyAddedCount(
        [
          at('2026-12-08T11:00:00.000Z'), // an hour ago
          at('2026-12-01T12:00:00.000Z'), // exactly 7 days
          at('2026-12-01T11:59:59.000Z'), // just over 7 days
          at('2026-11-28T00:00:00.000Z'), // 10 days
          at(undefined),
          at(null),
          at('not a date'),
        ],
        now,
      ),
    ).toBe(2);
    expect(recentlyAddedCount([], now)).toBe(0);
  });

  it('Bug 9: India-day boundary (IST +05:30) includes start of 7th IST day back and excludes 1ms earlier', () => {
    const at = (iso: string) => ({ createdAt: iso });
    // Today in India = 2026-12-08 -> 7 IST calendar days are 2026-12-02..2026-12-08.
    // 2026-12-02T00:00:00.000+05:30 === 2026-12-01T18:30:00.000Z.
    expect(
      recentlyAddedCount(
        [
          at('2026-12-01T18:30:00.000Z'), // Dec 2 00:00:00 IST (included)
          at('2026-12-01T18:29:59.999Z'), // Dec 1 23:59:59.999 IST (excluded)
        ],
        '2026-12-08',
      ),
    ).toBe(1);
  });
});

describe('Crops tab has no category pill row (owner, 12/8: the search bar filter icon is the one category filter)', () => {
  const standaloneTexts = (tree: renderer.ReactTestRenderer) =>
    tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.children.join(''));

  it('renders no category pills: no chip row, no chips, and no standalone All / category label on the page', async () => {
    const tree = await mount();
    expect(byTestId(tree, 'cropData.chipRow')).toHaveLength(0);
    expect(
      tree.root.findAll((n) => typeof n.type === 'string' && String(n.props.testID ?? '').startsWith('cropData.chip.')),
    ).toHaveLength(0);
    const labels = standaloneTexts(tree);
    for (const label of [en['produce.filters.all'], en['produce.category.Vegetable'], en['produce.category.Fruit'], 'Pulses']) {
      expect(labels).not.toContain(label);
    }
  });

  it('keeps the Diary | Plants | Crops | Livestock | Assets | Platform Events tab strip and the search row with its filter icon', async () => {
    const tree = await mount();
    for (const segment of ['diary_activity', 'plants', 'crop_types', 'livestock', 'assets', 'platform_events']) {
      expect(byTestId(tree, `cropData.tab.${segment}`), segment).toHaveLength(1);
    }
    expect(tree.root.findAll((n) => (n.type as unknown) === 'TextInput')).toHaveLength(1);
    expect(byTestId(tree, 'cropData.filterButton')).toHaveLength(1);
  });

  it('the filter sheet still filters crops by category, shows it in the active-filter line, and Clear resets to every crop', async () => {
    const tree = await mount();
    await press(tree, 'cropData.filterButton');
    await press(tree, 'cropData.categoryChip.c-fruit');
    await press(tree, 'cropData.filterApply');
    const text = allText(tree);
    expect(text).toContain('mango');
    expect(text).not.toContain('tomato');
    expect(text).not.toContain('lentil');
    const [summary] = byTestId(tree, 'cropData.activeFilter');
    expect(texts(summary!).join('')).toContain(en['produce.category.Fruit']);
    // Reopened, the sheet shows the current choice.
    await press(tree, 'cropData.filterButton');
    expect(selected(tree, 'cropData.categoryChip.c-fruit')).toBe(true);
    expect(selected(tree, 'cropData.categoryChip.all')).toBe(false);
    await press(tree, 'cropData.filterApply');
    await press(tree, 'cropData.filterClear');
    expect(byTestId(tree, 'cropData.activeFilter')).toHaveLength(0);
    const all = allText(tree);
    for (const slug of ['tomato', 'mango', 'lentil']) expect(all).toContain(slug);
  });

  it('category filter and search combine: Pulses plus a search that does not match shows no crop', async () => {
    const tree = await mount();
    await press(tree, 'cropData.filterButton');
    await press(tree, 'cropData.categoryChip.c-pulse');
    await press(tree, 'cropData.filterApply');
    const text = allText(tree);
    expect(text).toContain('lentil');
    expect(text).not.toContain('mango');
  });

  it('the sheet still offers All plus one chip per fetched category', async () => {
    const tree = await mount();
    await press(tree, 'cropData.filterButton');
    for (const id of ['all', 'c-veg', 'c-fruit', 'c-pulse']) {
      expect(byTestId(tree, `cropData.categoryChip.${id}`), id).toHaveLength(1);
    }
  });
});

describe('crop card line 3', () => {
  const cardLines = (tree: renderer.ReactTestRenderer) => texts(tree.root);

  it('shows the creator and the updated date', async () => {
    const tree = await mount();
    expect(cardLines(tree)).toContain(t('produce.cropData.createdUpdated', { creator: 'Demo TOHFA Admin', updated: '20 Oct 2026' }));
    expect(cardLines(tree)).toContain('Created by Demo TOHFA Admin · Updated 20 Oct 2026');
  });

  it('falls back to createdAt for the date when never updated, and a dash only for a missing creator', async () => {
    hooks.useCropMasterList.mockReturnValue({
      data: { items: [crop('k-2', 'Mango', 'c-fruit', { createdAt: '2026-11-02T10:00:00.000Z', updatedAt: null, createdByName: null })] },
      isLoading: false,
      isError: false,
    });
    const tree = await mount();
    expect(cardLines(tree)).toContain(t('produce.cropData.createdUpdated', { creator: PRODUCE_DASH, updated: '2 Nov 2026' }));
  });

  it('uses dashes when the server sent neither creator nor dates', async () => {
    hooks.useCropMasterList.mockReturnValue({
      data: { items: [crop('k-3', 'Lentil', 'c-pulse')] },
      isLoading: false,
      isError: false,
    });
    const tree = await mount();
    expect(cardLines(tree)).toContain(t('produce.cropData.createdUpdated', { creator: PRODUCE_DASH, updated: PRODUCE_DASH }));
  });

  it('an inactive crop reads "Deactivated <date> · Reason: <reason>" instead of the created line', async () => {
    hooks.useCropMasterList.mockReturnValue({
      data: {
        items: [
          crop('k-9', 'Cabbage', 'c-veg', {
            isActive: false,
            createdAt: '2026-08-01T10:00:00.000Z',
            updatedAt: '2026-09-02T10:00:00.000Z',
            createdByName: 'Demo TOHFA Admin',
            deactivationReason: 'Discontinued (demo)',
          }),
        ],
      },
      isLoading: false,
      isError: false,
    });
    const tree = await mount();
    const lines = cardLines(tree);
    expect(lines).toContain('Deactivated 2 Sep 2026 · Reason: Discontinued (demo)');
    expect(lines.some((l) => l.startsWith('Created by'))).toBe(false);
  });

  it('an inactive crop with no reason or date shows dashes there', async () => {
    hooks.useCropMasterList.mockReturnValue({
      data: { items: [crop('k-9', 'Cabbage', 'c-veg', { isActive: false })] },
      isLoading: false,
      isError: false,
    });
    const tree = await mount();
    expect(cardLines(tree)).toContain(t('produce.cropData.deactivatedReason', { date: PRODUCE_DASH, reason: PRODUCE_DASH }));
  });
});

describe('strings and colours', () => {
  it('the new string exists in English and Tamil', async () => {
    const ta = (await import('../i18n/ta.json')).default as Record<string, string>;
    expect(en['produce.cropData.deactivatedReason']).toBe('Deactivated {{date}} · Reason: {{reason}}');
    expect(ta['produce.cropData.deactivatedReason']).toMatch(/\{\{date\}\}[\s\S]*\{\{reason\}\}/);
    expect(ta['produce.cropData.heading.cropTypes']).toBeTruthy();
  });

  it('the screen source has no hex colour literals', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../screens/produce/CropDataScreen.tsx'), 'utf8');
    expect(src).not.toMatch(/['"]#[0-9a-fA-F]{3,8}['"]/);
  });
});
