/**
 * Log Pest Treatment saves against the farm and zone of the crop the farmer chose.
 *
 * It used to fall back to the farmer's FIRST farm and FIRST zone, so on a farmer with two
 * farms a treatment (with its interval and pre-harvest wait, which feed pre-harvest safety)
 * could land on a zone the crop is not on. The crop's own zone is now used, its farm is the
 * farm that owns that zone, and the crop id is sent so the server checks it is on that zone.
 * When the crop's zone is not known the farmer is made to choose a crop from the picker.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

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
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const appAlert = vi.hoisted(() => vi.fn());
vi.mock('@tohfa/mobile-ui', () => ({
  appAlert,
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
const apiPost = vi.hoisted(() => vi.fn());
vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, api: { get: apiGet, post: apiPost, patch: vi.fn(), delete: vi.fn() } };
});

const cropItemsState = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock('../screens/farm/crops/cropItems', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useActiveCropItems: () => ({
    items: cropItemsState.items,
    loading: false,
    error: null,
    reload: async () => undefined,
  }),
}));

import { LogPestTreatmentScreen } from '../screens/farm/pest/LogPestTreatmentScreen';
import { PickerModals } from '../screens/farm/pest/logPestTreatment/PickerModals';
import { SaveButton } from '../screens/farm/pest/logPestTreatment/TreatmentFields';
import type { CropItem } from '../screens/farm/crops/cropItems';
import { setLocale, t } from '../../../i18n/farmer';

function crop(id: string, name: string, plotId: string | undefined): CropItem {
  return {
    id,
    name,
    variety: '',
    cropType: 'custom',
    zone: 'Zone',
    zoneShort: 'Zone',
    plotId,
    area: '',
    daysOld: null,
    statusType: 'growing',
    statusDays: null,
    statusText: '',
    accentColor: '',
  };
}

const PEST = {
  id: 'pest-1',
  name: 'Aphids',
  scientificName: null,
  category: 'Pest',
  riskLevel: 'Medium',
  crops: [],
  season: null,
  symptoms: [],
  organicTreatments: [],
  prevention: [],
  recommendedTreatment: 'Neem oil',
  intervalDays: 7,
  phiDays: 3,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: null,
};

// Two farms; the second farm owns plot-2.
const FARMS = [{ id: 'farm-1' }, { id: 'farm-2' }];
const PLOTS: Record<string, { id: string; farmId: string }[]> = {
  'farm-1': [{ id: 'plot-1', farmId: 'farm-1' }],
  'farm-2': [{ id: 'plot-2', farmId: 'farm-2' }],
};

beforeEach(() => {
  setLocale('en');
  appAlert.mockReset();
  apiPost.mockReset();
  apiPost.mockImplementation((p: string, body: unknown) => Promise.resolve({ id: 'log-1', path: p, ...(body as object) }));
  apiGet.mockReset();
  apiGet.mockImplementation((p: string) => {
    if (p === '/farms') return Promise.resolve({ items: FARMS });
    const m = /^\/farms\/([^/]+)\/plots$/.exec(p);
    if (m) return Promise.resolve({ items: PLOTS[m[1] as string] ?? [] });
    if (p.startsWith('/pest-library/') && p.endsWith('/treatment-guides')) return Promise.resolve({ items: [] });
    if (p === '/pest-library' || p.startsWith('/pest-library?')) return Promise.resolve({ items: [PEST] });
    return Promise.reject(new Error(`unexpected path ${p}`));
  });
});

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function mount(props: React.ComponentProps<typeof LogPestTreatmentScreen>): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<LogPestTreatmentScreen {...props} />);
  });
  await settle();
  return tree;
}

async function tapSave(tree: renderer.ReactTestRenderer): Promise<void> {
  await act(async () => {
    (tree.root.findByType(SaveButton).props as { onPress: () => void }).onPress();
  });
  await settle();
}

async function chooseCrop(tree: renderer.ReactTestRenderer, c: CropItem): Promise<void> {
  await act(async () => {
    (tree.root.findByType(PickerModals).props as { onSelectCrop: (c: CropItem) => void }).onSelectCrop(c);
  });
  await settle();
}

const postedPath = (): string => apiPost.mock.calls[0]?.[0] as string;
const postedBody = (): Record<string, unknown> => apiPost.mock.calls[0]?.[1] as Record<string, unknown>;

describe('Log Pest Treatment: saved against the chosen crop\'s farm and zone', () => {
  it('a crop on the second farm is saved on that farm and zone, with its interval and pre-harvest wait', async () => {
    const tomato = crop('c-2', 'Tomato', 'plot-2');
    cropItemsState.items = [crop('c-1', 'Carrot', 'plot-1'), tomato];
    const tree = await mount({});
    await chooseCrop(tree, tomato);
    await tapSave(tree);

    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(postedPath()).toBe('/farms/farm-2/plots/plot-2/pest-treatment-logs');
    expect(postedBody()).toMatchObject({ farmCropId: 'c-2', intervalDays: 7, phiDays: 3 });
  });

  it('the default crop is saved on its own zone, not the first farm\'s first zone', async () => {
    cropItemsState.items = [crop('c-2', 'Tomato', 'plot-2')];
    const tree = await mount({});
    await tapSave(tree);

    expect(postedPath()).toBe('/farms/farm-2/plots/plot-2/pest-treatment-logs');
    expect(postedBody()['farmCropId']).toBe('c-2');
  });

  it('a reminder opened for zone plot-2 preselects the crop on that zone', async () => {
    cropItemsState.items = [crop('c-1', 'Carrot', 'plot-1'), crop('c-2', 'Tomato', 'plot-2')];
    const tree = await mount({ farmId: 'farm-2', plotId: 'plot-2' });
    await tapSave(tree);

    expect(postedPath()).toBe('/farms/farm-2/plots/plot-2/pest-treatment-logs');
    expect(postedBody()['farmCropId']).toBe('c-2');
  });

  it('a reminder zone with no growing crop on it is saved on that zone with no crop, never moved to another zone', async () => {
    cropItemsState.items = [crop('c-1', 'Carrot', 'plot-1')];
    const tree = await mount({ farmId: 'farm-2', plotId: 'plot-2' });
    await tapSave(tree);

    expect(postedPath()).toBe('/farms/farm-2/plots/plot-2/pest-treatment-logs');
    expect(postedBody()['farmCropId']).toBeUndefined();
  });

  it('a crop whose zone is not known is never saved on a guessed zone: the farmer is asked to choose a crop', async () => {
    cropItemsState.items = [crop('c-2', 'Tomato', 'plot-2')];
    const tree = await mount({ crop: crop('c-9', 'Beans', undefined) });
    await tapSave(tree);

    expect(apiPost).not.toHaveBeenCalled();
    expect(appAlert).toHaveBeenCalledWith(
      t('farmer.logPestTreatment.alert.requiredTitle'),
      t('farmer.logPestTreatment.alert.selectCropZone'),
      undefined,
      { tone: 'error' },
    );
    expect((tree.root.findByType(PickerModals).props as { openModal: string | null }).openModal).toBe('crop');

    // Choosing a crop from the picker then saves on that crop's zone.
    await chooseCrop(tree, crop('c-2', 'Tomato', 'plot-2'));
    await tapSave(tree);
    expect(postedPath()).toBe('/farms/farm-2/plots/plot-2/pest-treatment-logs');
  });

  it('a crop whose zone belongs to none of the farmer\'s farms is refused with the no-zone message', async () => {
    cropItemsState.items = [crop('c-3', 'Beans', 'plot-gone')];
    const tree = await mount({});
    await tapSave(tree);

    expect(apiPost).not.toHaveBeenCalled();
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain(t('farmer.logPestTreatment.error.cropZoneNotFound'));
  });

  it('Tamil has the two new messages', () => {
    setLocale('ta');
    for (const key of ['farmer.logPestTreatment.alert.selectCropZone', 'farmer.logPestTreatment.error.cropZoneNotFound'] as const) {
      expect(t(key)).not.toBe(key);
    }
    setLocale('en');
    for (const key of ['farmer.logPestTreatment.alert.selectCropZone', 'farmer.logPestTreatment.error.cropZoneNotFound'] as const) {
      expect(t(key)).not.toBe(key);
    }
  });
});
