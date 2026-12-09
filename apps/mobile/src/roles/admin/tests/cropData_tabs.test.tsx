/**
 * Farm Data (the screen formerly titled Crop Data): the six-pill tab row.
 *
 * Pins: the pills render in the owner's order with the active one marked; the
 * old combined Plant & Crops pill is split into Plants and Crops (owner: "we can
 * give separate tabs for plants and crops instead"); the default tab is Crops
 * (the old Crop Types segment, still keyed crop_types); each pill switches the
 * content; Plants, Livestock and Assets are empty placeholders with no list (this
 * mount supplies no Farm Records handler, so no CTA); the old segmented bar is gone; the screen and the
 * calendar quick-action tile read "Farm Data" (English) and the Tamil string;
 * the new keys exist in both catalogues.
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
import ta from '../i18n/ta.json';

const ALL_PERMISSIONS = ['admin.crop_taxonomy.manage', 'admin.diary_taxonomy.manage', 'platform.event.manage'];
const mutation = { mutate: vi.fn(), isPending: false };

const TABS: Array<{ segment: CropDataSegment; label: string }> = [
  { segment: 'diary_activity', label: 'Diary' },
  { segment: 'plants', label: 'Plants' },
  { segment: 'crop_types', label: 'Crops' },
  { segment: 'livestock', label: 'Livestock' },
  { segment: 'assets', label: 'Assets' },
  { segment: 'platform_events', label: 'Platform Events' },
];

const NEW_KEYS = [
  'produce.cropData.tab.diary',
  'produce.cropData.tab.plants',
  'produce.cropData.tab.crops',
  'produce.cropData.plants.empty',
  'produce.cropData.tab.livestock',
  'produce.cropData.tab.assets',
  'produce.cropData.tab.events',
  'produce.cropData.livestock.empty',
  'produce.cropData.assets.empty',
] as const;

function textOf(node: ReactTestInstance): string[] {
  return node
    .findAll((n) => (n.type as unknown) === 'Text')
    .flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'));
}
const allText = (tree: renderer.ReactTestRenderer) => textOf(tree.root).join('\n');

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
function pills(tree: renderer.ReactTestRenderer): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && typeof n.props.testID === 'string' && n.props.testID.startsWith('cropData.tab.'));
}
async function pressPill(tree: renderer.ReactTestRenderer, segment: CropDataSegment): Promise<void> {
  const [node] = byTestId(tree, `cropData.tab.${segment}`);
  expect(node, `no pill for ${segment}`).toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
}

async function mount(initialSegment?: CropDataSegment): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <CropDataScreen
        can={makeCan(ALL_PERMISSIONS)}
        {...(initialSegment === undefined ? {} : { initialSegment })}
        onBack={() => undefined}
        onNavigateToAddCropType={() => undefined}
        onNavigateToCreateEvent={() => undefined}
      />,
    );
  });
  return tree;
}

beforeEach(() => {
  setLocale('en');
  hooks.useCropMasterList.mockReturnValue({
    data: { items: [{ id: 'c1', slug: 'tomato', name: 'Tomato', nameTa: null, categoryId: 'cat1', isActive: true }] },
    isLoading: false,
    isError: false,
  });
  hooks.useCatalogCategories.mockReturnValue({
    data: { items: [{ id: 'cat1', name: 'Vegetables', slug: 'vegetables' }] },
    isLoading: false,
    isError: false,
  });
  hooks.usePlatformEventList.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useUpdateCropMaster.mockReturnValue(mutation);
  hooks.useCreateCropMaster.mockReturnValue(mutation);
  hooks.useDeletePlatformEvent.mockReturnValue(mutation);
  hooks.useDiaryCategoryList.mockReturnValue({ data: { categories: [] }, isLoading: false, isError: false });
});
afterEach(() => setLocale('en'));

describe('Farm Data tab row', () => {
  it('renders exactly the six pills in the owner order', async () => {
    const tree = await mount();
    const rendered = pills(tree);
    expect(rendered).toHaveLength(6);
    expect(rendered.map((p) => p.props.testID)).toEqual(TABS.map((x) => `cropData.tab.${x.segment}`));
    expect(rendered.map((p) => textOf(p).join(''))).toEqual([
      'Diary',
      'Plants',
      'Crops',
      'Livestock',
      'Assets',
      'Platform Events',
    ]);
  });

  it('the old combined Plant & Crops pill is gone from the row', async () => {
    const tree = await mount();
    const labels = pills(tree).map((p) => textOf(p).join(''));
    expect(labels).not.toContain('Plant & Crops');
    expect(labels.filter((l) => /&/.test(l))).toEqual([]);
  });

  it('opens on Crops by default and marks only that pill active', async () => {
    const tree = await mount();
    const selected = pills(tree).filter((p) => p.props.accessibilityState?.selected === true);
    expect(selected.map((p) => p.props.testID)).toEqual(['cropData.tab.crop_types']);
    expect(allText(tree)).toContain('Tomato');
  });

  it('still honours initialSegment', async () => {
    const tree = await mount('platform_events');
    const selected = pills(tree).filter((p) => p.props.accessibilityState?.selected === true);
    expect(selected.map((p) => p.props.testID)).toEqual(['cropData.tab.platform_events']);
  });

  it('tapping each pill selects it and switches the content', async () => {
    const tree = await mount();
    for (const { segment } of TABS) {
      await pressPill(tree, segment);
      const selected = pills(tree).filter((p) => p.props.accessibilityState?.selected === true);
      expect(selected.map((p) => p.props.testID)).toEqual([`cropData.tab.${segment}`]);
    }
    await pressPill(tree, 'diary_activity');
    // The Add Activity Category CTA was removed with its flow. This mount supplies no Farm Records handler, so the
    // Diary tab shows no bottom CTA at all (with the handler it shows only + Add Diary Entry; see diaryActivity_tab).
    expect(allText(tree)).not.toContain('Add Activity Category');
    expect(allText(tree)).not.toContain(en['produce.cta.addCropType']);
    await pressPill(tree, 'crop_types');
    expect(allText(tree)).toContain(en['produce.cta.addCropType']);
  });

  it('Livestock and Assets show only a placeholder: no list, no CTA', async () => {
    const tree = await mount();
    await pressPill(tree, 'livestock');
    expect(byTestId(tree, 'cropData.livestockPlaceholder')).toHaveLength(1);
    expect(allText(tree)).toContain('Livestock lists will be managed here.');
    for (const cta of ['produce.cta.addCropType', 'produce.cta.createEvent'] as const) {
      expect(allText(tree)).not.toContain(en[cta]);
    }
    expect(allText(tree)).not.toContain('Tomato');

    await pressPill(tree, 'assets');
    expect(byTestId(tree, 'cropData.assetsPlaceholder')).toHaveLength(1);
    expect(byTestId(tree, 'cropData.livestockPlaceholder')).toHaveLength(0);
    expect(allText(tree)).toContain('Asset lists will be managed here.');
    for (const cta of ['produce.cta.addCropType', 'produce.cta.createEvent'] as const) {
      expect(allText(tree)).not.toContain(en[cta]);
    }
  });

  it('Plants shows only the search box and its placeholder: no list, no count, no KPIs, no filter', async () => {
    const tree = await mount();
    await pressPill(tree, 'plants');
    expect(byTestId(tree, 'cropData.plantsPlaceholder')).toHaveLength(1);
    expect(allText(tree)).toContain('Plant records will be managed here.');
    expect(byTestId(tree, 'cropData.filterButton')).toHaveLength(0);
    expect(allText(tree)).not.toContain('Tomato');
    // The KPI card re-cases its title, so compare case-insensitively.
    expect(allText(tree).toLowerCase()).not.toContain(en['produce.kpi.crop.total'].toLowerCase());
    // No count line: a whole Text reading like "1 Types" / "- Categories" / "0 Events".
    for (const k of ['produce.cropData.count.types', 'produce.cropData.count.categories', 'produce.cropData.count.events'] as const) {
      const suffix = en[k].replace('{{count}}', '').trim();
      expect(textOf(tree.root).filter((s) => s.trim().endsWith(` ${suffix}`) && !s.includes('Platform'))).toEqual([]);
    }
    expect(tree.root.findAll((n) => (n.type as unknown) === 'TextInput')).toHaveLength(1);
    for (const cta of ['produce.cta.addCropType', 'produce.cta.createEvent'] as const) {
      expect(allText(tree)).not.toContain(en[cta]);
    }
    expect(byTestId(tree, 'cropData.livestockPlaceholder')).toHaveLength(0);
    expect(byTestId(tree, 'cropData.assetsPlaceholder')).toHaveLength(0);
  });

  it('Crops shows the crop types content (KPIs, list, filter) and not the Plants placeholder', async () => {
    const tree = await mount('crop_types');
    expect(allText(tree)).toContain('Tomato');
    expect(allText(tree).toLowerCase()).toContain(en['produce.kpi.crop.total'].toLowerCase());
    expect(allText(tree)).toContain(t('produce.cropData.count.types', { count: 1 }));
    expect(byTestId(tree, 'cropData.filterButton')).toHaveLength(1);
    expect(byTestId(tree, 'cropData.plantsPlaceholder')).toHaveLength(0);
  });

  it('keeps the filter button on Crops only', async () => {
    const tree = await mount();
    expect(byTestId(tree, 'cropData.filterButton')).toHaveLength(1);
    for (const { segment } of TABS.filter((x) => x.segment !== 'crop_types')) {
      await pressPill(tree, segment);
      expect(byTestId(tree, 'cropData.filterButton')).toHaveLength(0);
    }
  });

  it('the old segmented bar is gone from the screen source', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../screens/produce/CropDataScreen.tsx'), 'utf8');
    expect(src).not.toMatch(/segmentRow|segmentBtn|segmentButton/);
    expect(src).not.toContain('produce.cropData.segment.');
  });
});

describe('Farm Data naming', () => {
  it('reads Farm Data in English on the screen title and the calendar tile', () => {
    expect(t('produce.cropData.title')).toBe('Farm Data');
    expect(t('produce.quick.cropData')).toBe('Farm Data');
  });

  it('reads the Tamil string in Tamil', () => {
    setLocale('ta');
    expect(t('produce.cropData.title')).toBe('பண்ணை தரவு');
    expect(t('produce.quick.cropData')).toBe('பண்ணை தரவு');
  });

  it('no user-visible "Crop Data" text is left in the admin English catalogue', () => {
    const dir = path.resolve(__dirname, '../i18n');
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json'))) {
      const json = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Record<string, string>;
      for (const [k, v] of Object.entries(json)) expect(v, `${f} ${k}`).not.toMatch(/crop data/i);
    }
  });
});

describe('Farm Data new keys', () => {
  it.each(NEW_KEYS)('%s exists in en.json and ta.json', (key) => {
    expect((en as Record<string, string>)[key]).toBeTruthy();
    expect((ta as Record<string, string>)[key]).toBeTruthy();
  });

  it('the Plants and Crops labels and the Plants placeholder read as specified in English and Tamil', () => {
    const enMap = en as Record<string, string>;
    const taMap = ta as Record<string, string>;
    expect(enMap['produce.cropData.tab.plants']).toBe('Plants');
    expect(enMap['produce.cropData.tab.crops']).toBe('Crops');
    expect(enMap['produce.cropData.plants.empty']).toBe('Plant records will be managed here.');
    expect(taMap['produce.cropData.tab.plants']).toBe('தாவரங்கள்');
    expect(taMap['produce.cropData.tab.crops']).toBe('பயிர்கள்');
    expect(taMap['produce.cropData.plants.empty']).toBe('தாவர பதிவுகள் இங்கே நிர்வகிக்கப்படும்.');
  });

  it('the Tamil pill row shows the two new Tamil labels', async () => {
    setLocale('ta');
    const tree = await mount();
    const labels = pills(tree).map((p) => textOf(p).join(''));
    expect(labels[1]).toBe('தாவரங்கள்');
    expect(labels[2]).toBe('பயிர்கள்');
  });

  it('the old combined label key is gone from both catalogues', () => {
    expect((en as Record<string, string>)['produce.cropData.tab.plantCrops']).toBeUndefined();
    expect((ta as Record<string, string>)['produce.cropData.tab.plantCrops']).toBeUndefined();
  });
});
