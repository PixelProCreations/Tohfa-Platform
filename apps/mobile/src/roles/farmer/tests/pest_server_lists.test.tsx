/**
 * The pest and input pick lists come from the server, not from the app.
 *
 *  - Log Pest Treatment: the treatment picker is built from the pest's treatment guides
 *    (GET /pest-library/{id}/treatment-guides, BR-309), then the library entry's organic
 *    treatments and recommended treatment. The 6 typed treatments the app used to carry are gone.
 *  - Pest Library: the crop filter is "All crops" plus the farmer's own growing crops.
 *  - Add Input Applied: the purposes are admin catalog options (BR-306, stored as the CODE) and the
 *    target pests are the pest library (stored as the NAME) (BR-56k).
 *  - BR-38: all of it is admin-written static content; nothing here is computed or invented.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import * as fs from 'node:fs';
import * as path from 'node:path';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: () => undefined },
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {} },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('@tohfa/mobile-ui', () => ({
  appAlert: () => undefined,
  Button: 'Button',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  ModalSafeArea: 'ModalSafeArea',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));
vi.mock('../native/documentPicker', () => ({
  default: { pickSingle: vi.fn(), isCancel: () => true, types: { images: 'image/*' } },
}));

const apiGet = vi.hoisted(() => vi.fn());
vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, api: { get: apiGet, post: vi.fn(), patch: vi.fn(), delete: vi.fn() } };
});

// The crop pickers are covered by in_ground_crop_pickers.test.tsx; here the farmer simply has these crops.
const cropItemsState = vi.hoisted(() => ({
  items: [] as unknown[],
  loading: false,
  error: null as unknown,
  reload: vi.fn(async () => undefined),
}));
vi.mock('../screens/farm/crops/cropItems', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useActiveCropItems: () => ({
    items: cropItemsState.items,
    loading: cropItemsState.loading,
    error: cropItemsState.error,
    reload: cropItemsState.reload,
  }),
}));

import { LogPestTreatmentScreen } from '../screens/farm/pest/LogPestTreatmentScreen';
import { PestLibraryScreen } from '../screens/farm/pest/PestLibraryScreen';
import { AddInputAppliedScreen } from '../screens/farm/crops/AddInputAppliedScreen';
import { treatmentOptionsFor } from '../screens/farm/pest/logPestTreatment/constants';
import { ALL_CROPS, cropFilterNames } from '../screens/farm/pest/pestLibrary/constants';
import { clearCatalogOptionsCache } from '../screens/farm/catalogOptions/useCatalogOptions';
import type { CropItem } from '../screens/farm/crops/cropItems';
import { setLocale, t } from '../../../i18n/farmer';

const OLD_TREATMENTS = [
  'Bordeaux mixture',
  'Neem oil spray (1500 ppm)',
  'Agniastra + Yellow Sticky Traps',
  'Wettable Sulphur / Trichoderma',
  'Dashparni kashayam',
  'Brahmastra decoction',
];
const OLD_PEST_CODES = ['APHIDS', 'FRUIT_BORER'];

function renderedText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}
const textOf = (tree: renderer.ReactTestRenderer): string => renderedText(tree.toJSON()).join('\n');
const hasTestId = (tree: renderer.ReactTestRenderer, testID: string): boolean =>
  tree.root.findAll((n) => n.props.testID === testID).length > 0;
const testIds = (tree: renderer.ReactTestRenderer, prefix: string): string[] =>
  tree.root
    .findAll((n) => typeof n.props.testID === 'string' && (n.props.testID as string).startsWith(prefix))
    .map((n) => n.props.testID as string);

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function press(node: renderer.ReactTestInstance): Promise<void> {
  await act(async () => {
    (node.props as { onPress: () => void }).onPress();
  });
  await settle();
}
const pressTestId = async (tree: renderer.ReactTestRenderer, testID: string): Promise<void> =>
  press(tree.root.find((n) => (n.type as unknown) === 'TouchableOpacity' && n.props.testID === testID));

function crop(id: string, name: string): CropItem {
  return {
    id,
    name,
    variety: '',
    cropType: 'custom',
    zone: 'Zone 1',
    zoneShort: 'Zone 1',
    plotId: 'plot-1',
    area: '',
    daysOld: null,
    statusType: 'growing',
    statusDays: null,
    statusText: '',
    accentColor: '',
  };
}

interface PestFixture {
  id: string;
  name: string;
  organicTreatments?: string[];
  recommendedTreatment?: string | null;
}
function pestEntry(p: PestFixture): Record<string, unknown> {
  return {
    id: p.id,
    name: p.name,
    scientificName: null,
    category: 'Pest',
    riskLevel: 'Medium',
    crops: [],
    season: null,
    symptoms: [],
    organicTreatments: p.organicTreatments ?? [],
    prevention: [],
    recommendedTreatment: p.recommendedTreatment ?? null,
    intervalDays: 7,
    phiDays: 3,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: null,
  };
}
const guide = (title: string): Record<string, unknown> => ({ id: `g-${title}`, pestId: 'pest-1', title });

// What the fake server answers. Each test sets what it needs; a path nobody set is an error.
const server = {
  pests: [] as Record<string, unknown>[],
  guides: [] as Record<string, unknown>[],
  guidesFail: 0,
  purposes: [] as Record<string, unknown>[],
  purposesFail: 0,
  pestsFail: 0,
};
const requested: string[] = [];

beforeEach(() => {
  setLocale('en');
  clearCatalogOptionsCache();
  requested.length = 0;
  server.pests = [];
  server.guides = [];
  server.guidesFail = 0;
  server.purposes = [];
  server.purposesFail = 0;
  server.pestsFail = 0;
  cropItemsState.items = [crop('c-1', 'Carrot')];
  cropItemsState.loading = false;
  cropItemsState.error = null;
  cropItemsState.reload.mockClear();
  apiGet.mockReset();
  apiGet.mockImplementation((p: string) => {
    requested.push(p);
    if (p === '/farms') return Promise.resolve({ items: [{ id: 'farm-1' }] });
    if (p === '/farms/farm-1/plots') return Promise.resolve({ items: [{ id: 'plot-1' }] });
    if (p === '/weather-risk-notes') return Promise.resolve({ items: [] });
    if (p.startsWith('/pest-library/') && p.endsWith('/treatment-guides')) {
      if (server.guidesFail > 0) {
        server.guidesFail -= 1;
        return Promise.reject(new Error('offline'));
      }
      return Promise.resolve({ items: server.guides });
    }
    if (p === '/pest-library' || p.startsWith('/pest-library?')) {
      if (server.pestsFail > 0) {
        server.pestsFail -= 1;
        return Promise.reject(new Error('offline'));
      }
      return Promise.resolve({ items: server.pests });
    }
    if (p === '/farmers/me/catalog-options?kind=INPUT_PURPOSE') {
      if (server.purposesFail > 0) {
        server.purposesFail -= 1;
        return Promise.reject(new Error('offline'));
      }
      return Promise.resolve({ items: server.purposes });
    }
    return Promise.reject(new Error(`unexpected path ${p}`));
  });
});

// ── treatmentOptionsFor (pure) ──────────────────────────────────────────────

describe('treatmentOptionsFor (BR-309, BR-38)', () => {
  it('BR-309: guide titles first, then organic treatments, then the recommended treatment', () => {
    expect(
      treatmentOptionsFor(
        { organicTreatments: ['Neem cake', 'Garlic spray'], recommendedTreatment: 'Spinosad' },
        [{ title: 'Guide A' }, { title: 'Guide B' }],
      ),
    ).toEqual(['Guide A', 'Guide B', 'Neem cake', 'Garlic spray', 'Spinosad']);
  });

  it('de-duplicates ignoring case and surrounding spaces, keeping the first spelling', () => {
    expect(
      treatmentOptionsFor(
        { organicTreatments: ['neem oil', ' Garlic spray '], recommendedTreatment: 'NEEM OIL ' },
        [{ title: 'Neem Oil' }, { title: 'garlic SPRAY' }],
      ),
    ).toEqual(['Neem Oil', 'garlic SPRAY']);
  });

  it('drops blank entries and trims the rest', () => {
    expect(treatmentOptionsFor({ organicTreatments: ['', '  ', ' Trichoderma '], recommendedTreatment: '   ' }, [{ title: '' }])).toEqual([
      'Trichoderma',
    ]);
  });

  it('BR-38: no pest, or a pest with nothing written for it, is an empty list (no invented treatments)', () => {
    expect(treatmentOptionsFor(null, [{ title: 'Orphan guide' }])).toEqual([]);
    const none = treatmentOptionsFor({ organicTreatments: [], recommendedTreatment: null }, []);
    expect(none).toEqual([]);
    for (const old of OLD_TREATMENTS) expect(none).not.toContain(old);
  });
});

// ── Log Pest Treatment ──────────────────────────────────────────────────────

async function mountLog(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<LogPestTreatmentScreen farmId="farm-1" plotId="plot-1" />);
  });
  await settle();
  return tree;
}
/** The option rows only (the loading / error / Retry rows carry testIDs and are not options). */
const treatmentRows = (tree: renderer.ReactTestRenderer): string[] =>
  tree.root
    .findByProps({ testID: 'logPest.treatmentList' })
    .findAll((n) => (n.type as unknown) === 'TouchableOpacity' && n.props.testID === undefined)
    .map((n) => renderedText(n.children as never).join(''));

describe('Log Pest Treatment: treatments come from the server (BR-309, BR-38)', () => {
  it('BR-309: the picker lists the guide titles, organic and recommended treatments once each', async () => {
    server.pests = [
      pestEntry({ id: 'pest-1', name: 'Aphids', organicTreatments: ['Neem cake', 'guide one'], recommendedTreatment: 'Spinosad' }),
    ];
    server.guides = [guide('Guide One'), guide('Guide Two')];
    const tree = await mountLog();

    expect(requested).toContain('/pest-library/pest-1/treatment-guides');
    expect(treatmentRows(tree)).toEqual(['Guide One', 'Guide Two', 'Neem cake', 'Spinosad']);
    for (const old of OLD_TREATMENTS) expect(textOf(tree)).not.toContain(old);
  });

  it('selecting a pest pre-fills the recommended treatment, interval and PHI from the library', async () => {
    server.pests = [pestEntry({ id: 'pest-1', name: 'Aphids', recommendedTreatment: 'Spinosad' })];
    const tree = await mountLog();
    expect(tree.root.findByProps({ testID: 'logPest.treatmentValue' }).props.children).toBe('Spinosad');
    const interval = tree.root.find(
      (n) => (n.type as unknown) === 'TextInput' && n.props.accessibilityLabel === t('farmer.logPestTreatment.interval.a11y'),
    );
    expect(interval.props.value).toBe('7');
  });

  it('BR-38: with no guides, organic or recommended treatment the picker is the empty state, never the old six', async () => {
    server.pests = [pestEntry({ id: 'pest-1', name: 'Aphids' })];
    const tree = await mountLog();
    expect(treatmentRows(tree)).toEqual([]);
    const empty = tree.root
      .findAllByType('EmptyState' as unknown as React.ElementType)
      .map((n) => n.props.title as string);
    expect(empty).toContain(t('farmer.logPestTreatment.treatment.none'));
    for (const old of OLD_TREATMENTS) expect(textOf(tree)).not.toContain(old);
    expect(hasTestId(tree, 'logPest.treatmentsLoading')).toBe(false);
    expect(hasTestId(tree, 'logPest.treatmentsError')).toBe(false);
  });

  it('BR-309: a failed guides request shows an error with Retry, then the guides after Retry', async () => {
    server.pests = [pestEntry({ id: 'pest-1', name: 'Aphids' })];
    server.guides = [guide('Guide One')];
    server.guidesFail = 1;
    const tree = await mountLog();
    expect(hasTestId(tree, 'logPest.treatmentsError')).toBe(true);
    expect(treatmentRows(tree)).toEqual([]);

    await pressTestId(tree, 'logPest.treatmentsRetry');
    expect(hasTestId(tree, 'logPest.treatmentsError')).toBe(false);
    expect(treatmentRows(tree)).toEqual(['Guide One']);
    expect(requested.filter((p) => p.endsWith('/treatment-guides'))).toHaveLength(2);
  });

  it('shows the loading row while the guides are on their way', async () => {
    server.pests = [pestEntry({ id: 'pest-1', name: 'Aphids' })];
    let release!: (v: unknown) => void;
    const base = apiGet.getMockImplementation()!;
    apiGet.mockImplementation((p: string) =>
      p.endsWith('/treatment-guides') ? new Promise((r) => { release = r; }) : base(p),
    );
    const tree = await mountLog();
    expect(hasTestId(tree, 'logPest.treatmentsLoading')).toBe(true);
    await act(async () => {
      release({ items: [guide('Late guide')] });
    });
    await settle();
    expect(hasTestId(tree, 'logPest.treatmentsLoading')).toBe(false);
    expect(treatmentRows(tree)).toEqual(['Late guide']);
  });

  it('a treatment is required: nothing from the old list is preselected', async () => {
    server.pests = [pestEntry({ id: 'pest-1', name: 'Aphids' })];
    const tree = await mountLog();
    expect(tree.root.findByProps({ testID: 'logPest.treatmentValue' }).props.children).toBe(
      t('farmer.logPestTreatment.treatment.placeholder'),
    );
  });
});

// ── Pest Library crop filter ────────────────────────────────────────────────

async function mountLibrary(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<PestLibraryScreen farmId="farm-1" />);
  });
  await settle();
  return tree;
}
const cropOptionValues = (tree: renderer.ReactTestRenderer): string[] =>
  testIds(tree, 'pestLibrary.cropOption.').map((id) => id.replace('pestLibrary.cropOption.', ''));

describe('Pest Library crop filter comes from the farmer\'s crops', () => {
  it('cropFilterNames: distinct names ignoring case and spaces, first seen order, blanks dropped', () => {
    expect(cropFilterNames([{ name: 'Carrot' }, { name: ' carrot ' }, { name: 'Leek' }, { name: '  ' }, { name: 'CARROT' }])).toEqual([
      'Carrot',
      'Leek',
    ]);
    expect(cropFilterNames([])).toEqual([]);
  });

  it('options are All crops first, then each distinct crop name', async () => {
    cropItemsState.items = [crop('c-1', 'Carrot'), crop('c-2', 'Leek'), crop('c-3', 'Carrot')];
    const tree = await mountLibrary();
    expect(cropOptionValues(tree)).toEqual([ALL_CROPS, 'Carrot', 'Leek']);
    expect(hasTestId(tree, 'pestLibrary.cropsEmpty')).toBe(false);
  });

  it('the old typed crops are not offered', async () => {
    cropItemsState.items = [crop('c-1', 'Avocado')];
    const tree = await mountLibrary();
    expect(cropOptionValues(tree)).toEqual([ALL_CROPS, 'Avocado']);
    for (const old of ['Tomato', 'Potato', 'Cabbage', 'Carrot', 'Beetroot']) {
      expect(cropOptionValues(tree)).not.toContain(old);
    }
  });

  it('with no growing crops only All crops is offered, with the empty note', async () => {
    cropItemsState.items = [];
    const tree = await mountLibrary();
    expect(cropOptionValues(tree)).toEqual([ALL_CROPS]);
    expect(hasTestId(tree, 'pestLibrary.cropsEmpty')).toBe(true);
  });

  it('shows the loading row while the crops load', async () => {
    cropItemsState.items = [];
    cropItemsState.loading = true;
    const tree = await mountLibrary();
    expect(hasTestId(tree, 'pestLibrary.cropsLoading')).toBe(true);
    expect(hasTestId(tree, 'pestLibrary.cropsEmpty')).toBe(false);
  });

  it('a failed crop load shows Retry, which reloads the crops', async () => {
    cropItemsState.items = [];
    cropItemsState.error = new Error('offline');
    const tree = await mountLibrary();
    expect(cropOptionValues(tree)).toEqual([ALL_CROPS]);
    expect(hasTestId(tree, 'pestLibrary.cropsEmpty')).toBe(false);
    await pressTestId(tree, 'pestLibrary.cropsRetry');
    expect(cropItemsState.reload).toHaveBeenCalledTimes(1);
  });

  it('choosing a crop asks the library for that crop by name; All crops asks for none', async () => {
    cropItemsState.items = [crop('c-1', 'Leek')];
    const tree = await mountLibrary();
    await pressTestId(tree, 'pestLibrary.cropOption.Leek');
    expect(requested).toContain('/pest-library?crop=Leek');
    await pressTestId(tree, `pestLibrary.cropOption.${ALL_CROPS}`);
    expect(requested.filter((p) => p === '/pest-library').length).toBeGreaterThanOrEqual(2);
  });
});

// ── Add Input Applied: purposes and target pests ────────────────────────────

const PURPOSE = (code: string, name: string, nameTa: string | null): Record<string, unknown> => ({
  id: `op-${code}`,
  kind: 'INPUT_PURPOSE',
  parentId: null,
  code,
  name,
  nameTa,
});

async function mountAdd(inputType: 'Fertigation' | 'Pest Treatment'): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <AddInputAppliedScreen crop={crop('c-1', 'Carrot')} initialInputType={inputType} onBack={() => undefined} />,
    );
  });
  await settle();
  return tree;
}

describe('Add Input Applied: purposes (BR-306) and target pests (BR-56k) come from the server', () => {
  it('BR-306: purposes are the catalog options, labelled in Tamil when the server has a Tamil name', async () => {
    server.purposes = [PURPOSE('SOIL_FERTILITY', 'Soil fertility', 'மண் வளம்'), PURPOSE('DISEASE_CONTROL', 'Disease control', null)];
    setLocale('ta');
    try {
      const tree = await mountAdd('Fertigation');
      expect(requested).toContain('/farmers/me/catalog-options?kind=INPUT_PURPOSE');
      const text = textOf(tree);
      expect(text).toContain('மண் வளம்');
      expect(text).not.toContain('Soil fertility');
      // No Tamil name: the English one.
      expect(text).toContain('Disease control');
    } finally {
      setLocale('en');
    }
  });

  it('BR-306: in English the English names show, and the option ids carry the CODE', async () => {
    server.purposes = [PURPOSE('SOIL_FERTILITY', 'Soil fertility', 'மண் வளம்')];
    const tree = await mountAdd('Fertigation');
    expect(textOf(tree)).toContain('Soil fertility');
    expect(textOf(tree)).not.toContain('மண் வளம்');
    expect(testIds(tree, 'addInput.purposeOption.')).toEqual([
      'addInput.purposeOption.none',
      'addInput.purposeOption.SOIL_FERTILITY',
    ]);
  });

  it('no purposes on the server: the empty note, no typed list', async () => {
    const tree = await mountAdd('Fertigation');
    expect(hasTestId(tree, 'addInput.purposesEmpty')).toBe(true);
    expect(testIds(tree, 'addInput.purposeOption.')).toEqual(['addInput.purposeOption.none']);
  });

  it('a failed purposes request shows the error and Retry fetches again', async () => {
    server.purposes = [PURPOSE('SOIL_FERTILITY', 'Soil fertility', null)];
    server.purposesFail = 1;
    const tree = await mountAdd('Fertigation');
    expect(hasTestId(tree, 'addInput.purposesError')).toBe(true);
    expect(hasTestId(tree, 'addInput.purposeOption.SOIL_FERTILITY')).toBe(false);
    await pressTestId(tree, 'addInput.purposesRetry');
    expect(hasTestId(tree, 'addInput.purposesError')).toBe(false);
    expect(hasTestId(tree, 'addInput.purposeOption.SOIL_FERTILITY')).toBe(true);
  });

  it('BR-56k: target pests are the library pests by id, in library order, and none of the old typed codes', async () => {
    server.pests = [pestEntry({ id: 'pest-a', name: 'Fruit Borer' }), pestEntry({ id: 'pest-b', name: 'Whitefly' })];
    const tree = await mountAdd('Pest Treatment');
    expect(requested).toContain('/pest-library');
    expect(testIds(tree, 'addInput.pestOption.')).toEqual([
      'addInput.pestOption.none',
      'addInput.pestOption.pest-a',
      'addInput.pestOption.pest-b',
    ]);
    const text = textOf(tree);
    expect(text).toContain('Fruit Borer');
    expect(text).toContain('Whitefly');
    for (const old of OLD_PEST_CODES) expect(text).not.toContain(old);
  });

  it('the pest library is not fetched while the form is on Fertigation', async () => {
    server.purposes = [PURPOSE('SOIL_FERTILITY', 'Soil fertility', null)];
    await mountAdd('Fertigation');
    expect(requested).not.toContain('/pest-library');
  });

  it('an empty pest library shows the empty note; a failed one shows the error and Retry', async () => {
    const empty = await mountAdd('Pest Treatment');
    expect(hasTestId(empty, 'addInput.pestsEmpty')).toBe(true);

    server.pests = [pestEntry({ id: 'pest-a', name: 'Fruit Borer' })];
    server.pestsFail = 1;
    const failed = await mountAdd('Pest Treatment');
    expect(hasTestId(failed, 'addInput.pestsError')).toBe(true);
    await pressTestId(failed, 'addInput.pestsRetry');
    expect(hasTestId(failed, 'addInput.pestsError')).toBe(false);
    expect(hasTestId(failed, 'addInput.pestOption.pest-a')).toBe(true);
  });
});

// ── Static guards ───────────────────────────────────────────────────────────

describe('BR-38: static content guards', () => {
  const root = path.resolve(__dirname, '..');
  const source = (rel: string): string => fs.readFileSync(path.join(root, rel), 'utf8');

  it('WeatherRiskNote in api/pest.ts has no createdBy (admin authorship is not sent to farmers)', () => {
    const src = source('api/pest.ts');
    const block = /export interface WeatherRiskNote \{[\s\S]*?\n\}/.exec(src);
    expect(block, 'WeatherRiskNote interface not found').not.toBeNull();
    expect(block![0]).not.toContain('createdBy');
  });

  it('no farmer source file carries the six typed treatments any more', () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'tests') walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
          files.push(full);
        }
      }
    };
    walk(root);
    const offenders = files.filter((f) => {
      const src = fs.readFileSync(f, 'utf8');
      return OLD_TREATMENTS.some((needle) => src.includes(needle));
    });
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });
});
