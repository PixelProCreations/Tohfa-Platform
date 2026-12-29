/**
 * Report New Detection (Pest Management) used to offer a fixed sample
 * "Crop / Zone" list ("Carrot — Nantes, Zone 1" ...) and to default the
 * detection date to a hard-coded 18 Sep 2026. It now lists the farmer's real
 * active crops with their zone, saves the detection on the picked crop's own
 * zone (on the farm that owns it) with the crop's `farmCropId`, keeps a typed
 * crop name when there is no crop to pick, and defaults the date to today in
 * India time. (pest_farm_choice.test.tsx covers the farm/zone choice in full.)
 *
 * Also guards the owner's "input boxes are too small" fix: the main fields of
 * Report Detection and Log Pest Treatment are at least FIELD_MIN_HEIGHT tall.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { useEffect } from 'react';
import * as fs from 'node:fs';
import * as path from 'node:path';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';

const alertSpy = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {} },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('@tohfa/mobile-ui', () => ({
  appAlert: alertSpy,
  EmptyState: 'EmptyState',
  ModalSafeArea: 'ModalSafeArea',
  SafeAreaView: 'SafeAreaView',
}));
vi.mock('../native/documentPicker', () => ({
  default: { pickSingle: vi.fn(), isCancel: () => true, types: { images: 'image/*' } },
}));

const pestApi = vi.hoisted(() => ({
  createPestDetection: vi.fn(),
  listPestLibrary: vi.fn(async () => [] as unknown[]),
  uploadPestPhoto: vi.fn(),
  createPestTreatmentLog: vi.fn(),
}));
vi.mock('../api/pest', () => pestApi);
// Two farms: farm-2 owns plot-2 (Leek's zone), so a report on Leek is saved there.
vi.mock('../api/farms', () => ({
  getFarms: vi.fn(async () => [{ id: 'farm-1' }, { id: 'farm-2' }]),
  getPlots: vi.fn(async (farmId: string) => (farmId === 'farm-2' ? [{ id: 'plot-2' }] : [{ id: 'plot-1' }])),
}));

const cropItemsState = vi.hoisted(() => ({ items: [] as unknown[], loading: false }));
vi.mock('../screens/farm/crops/cropItems', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useActiveCropItems: () => ({
    items: cropItemsState.items,
    loading: cropItemsState.loading,
    error: null,
    reload: async () => undefined,
  }),
}));

import { ReportDetectionModal } from '../screens/farm/pest/pestManagement/ReportDetectionModal';
import { useReportForm } from '../screens/farm/pest/pestManagement/useReportForm';
import { calendarYearOptions, todayInKolkataDate } from '../screens/farm/pest/pestManagement/dateUtils';
import { LogPestTreatmentScreen } from '../screens/farm/pest/LogPestTreatmentScreen';
import { FIELD_MIN_HEIGHT, NOTES_MIN_HEIGHT } from '../screens/farm/formFieldSizes';
import type { CropItem } from '../screens/farm/crops/cropItems';
import { MIN_TOUCH_TARGET } from '../theme';
import { t } from '../../../i18n/farmer';

function crop(id: string, name: string, variety: string, zone: string, plotId: string): CropItem {
  return {
    id,
    name,
    variety,
    cropType: 'custom',
    zone,
    zoneShort: zone,
    plotId,
    area: '',
    daysOld: null,
    statusType: 'growing',
    statusDays: null,
    statusText: '',
    accentColor: '',
  };
}

const RADISH_ID = 'c0000000-0000-4000-8000-0000000000a1';
const LEEK_ID = 'c0000000-0000-4000-8000-0000000000a2';
const RADISH = crop(RADISH_ID, 'Radish', 'Pusa Chetki', 'North Terrace', 'plot-1');
const LEEK = crop(LEEK_ID, 'Leek', '', 'River Bed', 'plot-2');

const FAKE_OPTIONS = ['Carrot — Nantes, Zone 1', 'Beetroot, Zone 2', 'Cabbage, Zone 3', 'Tomato, Zone 2', 'Beans, Zone 1'];

function renderedText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}
const textOf = (tree: renderer.ReactTestRenderer): string => renderedText(tree.toJSON()).join('\n');

/** Flattens a style prop (object, array, falsy entries) the way React Native does. */
function flatten(style: unknown): Record<string, unknown> {
  if (!style) return {};
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
  return style as Record<string, unknown>;
}

function Harness(): React.JSX.Element {
  const form = useReportForm({
    farmId: 'farm-1',
    farmPlotIds: ['plot-1'],
    onCreated: () => undefined,
  });
  const { setIsReportModalVisible } = form;
  useEffect(() => setIsReportModalVisible(true), [setIsReportModalVisible]);
  return <ReportDetectionModal form={form} />;
}

async function mountReport(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<Harness />);
  });
  return tree;
}

async function typePest(tree: renderer.ReactTestRenderer, value: string): Promise<void> {
  const input = tree.root.find(
    (n) => (n.type as unknown) === 'TextInput' && n.props.placeholder === t('farmer.pestManagement.report.pestTypePlaceholder'),
  );
  await act(async () => {
    (input.props.onChangeText as (v: string) => void)(value);
  });
}

async function pressSave(tree: renderer.ReactTestRenderer): Promise<void> {
  const save = tree.root.find(
    (n) =>
      (n.type as unknown) === 'TouchableOpacity' &&
      renderedText(n.children as never).includes(t('farmer.pestManagement.report.save')),
  );
  await act(async () => {
    (save.props.onPress as () => void)();
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  alertSpy.mockReset();
  pestApi.createPestDetection.mockReset();
  pestApi.createPestDetection.mockImplementation(async (_f: string, _p: string, body: { pestName: string }) => ({
    id: 'det-1',
    pestName: body.pestName,
  }));
  cropItemsState.items = [RADISH, LEEK];
  cropItemsState.loading = false;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Report New Detection: real crops instead of the sample list', () => {
  it('lists the farmer\'s real active crops with their zone, and never the old sample options', async () => {
    const tree = await mountReport();
    await act(async () => {
      (tree.root.findByProps({ testID: 'reportDetection.cropPicker' }).props.onPress as () => void)();
    });
    const text = textOf(tree);
    expect(text).toContain(t('farmer.pestManagement.report.cropZoneOption', { crop: 'Radish — Pusa Chetki', zone: 'North Terrace' }));
    expect(text).toContain(t('farmer.pestManagement.report.cropZoneOption', { crop: 'Leek', zone: 'River Bed' }));
    for (const fake of FAKE_OPTIONS) expect(text).not.toContain(fake);
    expect(tree.root.findAllByProps({ testID: `reportDetection.cropOption.${RADISH_ID}` }).length).toBeGreaterThan(0);
  });

  it('defaults to the first real crop and sends its farmCropId and crop name', async () => {
    const tree = await mountReport();
    await typePest(tree, 'Aphids');
    await pressSave(tree);
    expect(pestApi.createPestDetection).toHaveBeenCalledTimes(1);
    const [farmId, plotId, body] = pestApi.createPestDetection.mock.calls[0]!;
    expect(farmId).toBe('farm-1');
    expect(plotId).toBe('plot-1');
    expect(body).toMatchObject({ farmCropId: RADISH_ID, cropLabel: 'Radish', pestName: 'Aphids' });
  });

  it("a crop on another zone is saved on that crop's own zone and farm, with its farmCropId", async () => {
    const tree = await mountReport();
    await act(async () => {
      (tree.root.findByProps({ testID: 'reportDetection.cropPicker' }).props.onPress as () => void)();
    });
    await act(async () => {
      (tree.root.findByProps({ testID: `reportDetection.cropOption.${LEEK_ID}` }).props.onPress as () => void)();
    });
    await typePest(tree, 'Thrips');
    await pressSave(tree);
    expect(pestApi.createPestDetection).toHaveBeenCalledTimes(1);
    const [farmId, plotId, body] = pestApi.createPestDetection.mock.calls[0]! as [string, string, Record<string, unknown>];
    expect(farmId).toBe('farm-2');
    expect(plotId).toBe('plot-2');
    expect(body['cropLabel']).toBe('Leek');
    expect(body['farmCropId']).toBe(LEEK_ID);
  });

  it('with no active crops the field takes a typed crop name, and reporting still works', async () => {
    cropItemsState.items = [];
    const tree = await mountReport();
    expect(tree.root.findAllByProps({ testID: 'reportDetection.cropPicker' })).toHaveLength(0);
    const free = tree.root.findByProps({ testID: 'reportDetection.cropFreeText' });
    expect(free.props.value).toBe('');
    for (const fake of FAKE_OPTIONS) expect(textOf(tree)).not.toContain(fake);
    await act(async () => {
      (free.props.onChangeText as (v: string) => void)('Beans');
    });
    await typePest(tree, 'Aphids');
    await pressSave(tree);
    const body = pestApi.createPestDetection.mock.calls[0]![2] as Record<string, unknown>;
    expect(body['cropLabel']).toBe('Beans');
    expect(body).not.toHaveProperty('farmCropId');
  });
});

describe('Report New Detection: the date defaults to today (India time)', () => {
  it('shows and sends today\'s Asia/Kolkata date, not the old 18 Sep 2026', async () => {
    // 20:00 UTC on 4 Mar is already 5 Mar (01:30) in India.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-03-04T20:00:00Z'));
    const tree = await mountReport();
    const text = textOf(tree);
    expect(text).toContain('05 Mar 2027');
    expect(text).not.toContain('18 Sep 2026');
    await typePest(tree, 'Aphids');
    await pressSave(tree);
    const body = pestApi.createPestDetection.mock.calls[0]![2] as Record<string, unknown>;
    expect(body['detectedOn']).toBe('2027-03-05');
  });

  it('todayInKolkataDate reads the India calendar day', () => {
    const d = todayInKolkataDate(Date.parse('2027-03-04T20:00:00Z'));
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2027, 2, 5]);
  });

  it('the calendar year list is computed from the current year (last year to five ahead)', () => {
    expect(calendarYearOptions(2027)).toEqual([2026, 2027, 2028, 2029, 2030, 2031, 2032]);
  });
});

describe('Pest forms: input boxes are at least the comfortable minimum height', () => {
  it('the minimum is token-based and above the touch-target floor', () => {
    expect(FIELD_MIN_HEIGHT).toBe(MIN_TOUCH_TARGET + 8);
    expect(FIELD_MIN_HEIGHT).toBeGreaterThan(MIN_TOUCH_TARGET);
    expect(NOTES_MIN_HEIGHT).toBeGreaterThanOrEqual(FIELD_MIN_HEIGHT * 2);
  });

  it('Report Detection: crop/zone, pest type, date and notes boxes', async () => {
    const tree = await mountReport();
    const cropBox = flatten(tree.root.findByProps({ testID: 'reportDetection.cropPicker' }).props.style);
    expect(cropBox['minHeight']).toBeGreaterThanOrEqual(FIELD_MIN_HEIGHT);
    expect(cropBox).not.toHaveProperty('height');

    const pestInput = tree.root.find(
      (n) => (n.type as unknown) === 'TextInput' && n.props.placeholder === t('farmer.pestManagement.report.pestTypePlaceholder'),
    );
    const pestBox = flatten(pestInput.parent!.props.style);
    expect(pestBox['minHeight']).toBeGreaterThanOrEqual(FIELD_MIN_HEIGHT);

    const notes = tree.root.find((n) => (n.type as unknown) === 'TextInput' && n.props.multiline === true);
    const notesStyle = flatten(notes.props.style);
    expect(notesStyle['minHeight']).toBeGreaterThanOrEqual(NOTES_MIN_HEIGHT);
    expect(notesStyle['textAlignVertical']).toBe('top');

    // Every single-line field text is at least the body-large size.
    expect(flatten(pestInput.props.style)['fontSize']).toBeGreaterThanOrEqual(16);
  });

  it('Report Detection: the typed crop-name box (no active crops) is the same comfortable height', async () => {
    cropItemsState.items = [];
    const tree = await mountReport();
    const free = flatten(tree.root.findByProps({ testID: 'reportDetection.cropFreeText' }).props.style);
    expect(free['minHeight']).toBeGreaterThanOrEqual(FIELD_MIN_HEIGHT);
  });

  it('Log Pest Treatment: crop picker and interval-days box', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<LogPestTreatmentScreen farmId="farm-1" plotId="plot-1" />);
    });
    const cropBox = tree.root.find(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === t('farmer.logPestTreatment.crop.modalTitle'),
    );
    expect(flatten(cropBox.props.style)['minHeight']).toBeGreaterThanOrEqual(FIELD_MIN_HEIGHT);
    const interval = tree.root.find(
      (n) => (n.type as unknown) === 'TextInput' && n.props.accessibilityLabel === t('farmer.logPestTreatment.interval.a11y'),
    );
    const intervalStyle = flatten(interval.props.style);
    expect(intervalStyle['minHeight']).toBeGreaterThanOrEqual(FIELD_MIN_HEIGHT);
    expect(intervalStyle).not.toHaveProperty('height');
  });
});

describe('No fake data left in the farmer source', () => {
  it('no farmer source file carries the invented worker or sample crop/zone names', () => {
    const root = path.resolve(__dirname, '..');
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
    expect(files.length).toBeGreaterThan(50);
    const offenders = files.filter((f) => {
      const src = fs.readFileSync(f, 'utf8');
      return ['Raju', '18 Sep 2026', ...FAKE_OPTIONS].some((needle) => src.includes(needle));
    });
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });
});
