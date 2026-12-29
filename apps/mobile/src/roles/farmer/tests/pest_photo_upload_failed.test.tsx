/**
 * A pest photo that fails to upload used to be swallowed: the detection or
 * treatment was saved without it and the farmer was told "saved successfully",
 * so they believed the photo was on the record. The record is still saved (the
 * sighting or treatment matters on its own), but the farmer is now told the
 * photo was not saved.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React, { useEffect } from 'react';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';

const alertSpy = vi.hoisted(() => vi.fn());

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
vi.mock('@tohfa/mobile-ui', () => ({
  appAlert: alertSpy,
  Button: 'Button',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  ModalSafeArea: 'ModalSafeArea',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));
const pickSingle = vi.hoisted(() => vi.fn());
vi.mock('../native/documentPicker', () => ({
  default: { pickSingle, isCancel: () => false, types: { images: 'image/*' } },
}));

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

const pestApi = vi.hoisted(() => ({
  createPestDetection: vi.fn(),
  createPestTreatmentLog: vi.fn(),
  listPestLibrary: vi.fn(),
  listPestTreatmentGuides: vi.fn(),
  uploadPestPhoto: vi.fn(),
}));
vi.mock('../api/pest', () => pestApi);
vi.mock('../api/farms', () => ({
  getFarms: vi.fn(async () => [{ id: 'farm-1' }]),
  getPlots: vi.fn(async () => [{ id: 'plot-1' }]),
}));

const cropItemsState = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock('../screens/farm/crops/cropItems', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useActiveCropItems: () => ({ items: cropItemsState.items, loading: false, error: null, reload: async () => undefined }),
}));

import { ReportDetectionModal } from '../screens/farm/pest/pestManagement/ReportDetectionModal';
import { useReportForm } from '../screens/farm/pest/pestManagement/useReportForm';
import { LogPestTreatmentScreen } from '../screens/farm/pest/LogPestTreatmentScreen';
import { PhotoField } from '../screens/farm/pest/logPestTreatment/PestIdentificationFields';
import { SaveButton } from '../screens/farm/pest/logPestTreatment/TreatmentFields';
import type { CropItem } from '../screens/farm/crops/cropItems';
import { setLocale, t } from '../../../i18n/farmer';

const CARROT: CropItem = {
  id: 'c-1',
  name: 'Carrot',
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

function renderedText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

beforeEach(() => {
  setLocale('en');
  alertSpy.mockReset();
  cropItemsState.items = [CARROT];
  pickSingle.mockReset();
  pickSingle.mockResolvedValue({ uri: 'file:///leaf.jpg', fileCopyUri: 'file:///cache/leaf.jpg', name: 'leaf.jpg', type: 'image/jpeg' });
  pestApi.uploadPestPhoto.mockReset();
  pestApi.createPestDetection.mockReset();
  pestApi.createPestDetection.mockImplementation(async (_f: string, _p: string, body: { pestName: string }) => ({
    id: 'det-1',
    pestName: body.pestName,
  }));
  pestApi.createPestTreatmentLog.mockReset();
  pestApi.createPestTreatmentLog.mockImplementation(async () => ({ id: 'log-1' }));
  pestApi.listPestLibrary.mockReset();
  pestApi.listPestLibrary.mockResolvedValue([PEST]);
  pestApi.listPestTreatmentGuides.mockReset();
  pestApi.listPestTreatmentGuides.mockResolvedValue([]);
});

// ── Report Detection ────────────────────────────────────────────────────────

function Harness(): React.JSX.Element {
  const form = useReportForm({ farmId: 'farm-1', farmPlotIds: ['plot-1'], onCreated: () => undefined });
  const { setIsReportModalVisible } = form;
  useEffect(() => setIsReportModalVisible(true), [setIsReportModalVisible]);
  return <ReportDetectionModal form={form} />;
}

describe('Report Detection: a failed photo upload', () => {
  async function mountAndReport(): Promise<void> {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<Harness />);
    });
    await settle();
    const pestInput = tree.root.find(
      (n) => (n.type as unknown) === 'TextInput' && n.props.placeholder === t('farmer.pestManagement.report.pestTypePlaceholder'),
    );
    await act(async () => {
      (pestInput.props.onChangeText as (v: string) => void)('Aphids');
    });
    // The farmer taps the photo box (the only touchable that opens the picker).
    const touchables = tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
    for (const node of touchables) {
      const before = pickSingle.mock.calls.length;
      const label = renderedText(node.children as never).join('');
      if (!label.includes(t('farmer.pestManagement.report.addPhoto'))) continue;
      await act(async () => {
        (node.props.onPress as () => void)();
      });
      await settle();
      if (pickSingle.mock.calls.length > before) break;
    }
    expect(pickSingle).toHaveBeenCalledTimes(1);
    const save = tree.root.find(
      (n) =>
        (n.type as unknown) === 'TouchableOpacity' &&
        renderedText(n.children as never).includes(t('farmer.pestManagement.report.save')),
    );
    await act(async () => {
      (save.props.onPress as () => void)();
    });
    await settle();
  }

  it('still saves the detection, without a photo id, and tells the farmer the photo was not saved', async () => {
    pestApi.uploadPestPhoto.mockRejectedValue(new Error('offline'));
    await mountAndReport();

    expect(pestApi.createPestDetection).toHaveBeenCalledTimes(1);
    expect(pestApi.createPestDetection.mock.calls[0]![2]).not.toHaveProperty('photoUploadId');
    expect(alertSpy).toHaveBeenCalledWith(
      t('farmer.pestManagement.alert.reportedTitle'),
      t('farmer.pestManagement.alert.reportedNoPhotoMessage', { pest: 'Aphids' }),
      undefined,
      { tone: 'warning' },
    );
    expect(alertSpy).not.toHaveBeenCalledWith(
      expect.anything(),
      t('farmer.pestManagement.alert.reportedMessage', { pest: 'Aphids' }),
      expect.anything(),
      expect.anything(),
    );
  });

  it('control: a photo that uploads goes on the detection with the usual success message', async () => {
    pestApi.uploadPestPhoto.mockResolvedValue({ uploadId: 'up-1' });
    await mountAndReport();

    expect(pestApi.createPestDetection.mock.calls[0]![2]).toMatchObject({ photoUploadId: 'up-1' });
    expect(alertSpy).toHaveBeenCalledWith(
      t('farmer.pestManagement.alert.reportedTitle'),
      t('farmer.pestManagement.alert.reportedMessage', { pest: 'Aphids' }),
      undefined,
      { tone: 'success' },
    );
  });
});

// ── Log Pest Treatment ──────────────────────────────────────────────────────

describe('Log Pest Treatment: a failed photo upload', () => {
  async function logWithPhoto(): Promise<void> {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<LogPestTreatmentScreen />);
    });
    await settle();
    await act(async () => {
      (tree.root.findByType(PhotoField).props as { onPick: () => void }).onPick();
    });
    await settle();
    expect(pickSingle).toHaveBeenCalledTimes(1);
    await act(async () => {
      (tree.root.findByType(SaveButton).props as { onPress: () => void }).onPress();
    });
    await settle();
  }

  it('still saves the treatment, without a photo id, and tells the farmer the photo was not saved', async () => {
    pestApi.uploadPestPhoto.mockRejectedValue(new Error('offline'));
    await logWithPhoto();

    expect(pestApi.createPestTreatmentLog).toHaveBeenCalledTimes(1);
    expect(pestApi.createPestTreatmentLog.mock.calls[0]![2]).not.toHaveProperty('photoUploadId');
    const [title, message, , options] = alertSpy.mock.calls.at(-1)! as [string, string, unknown, { tone: string }];
    expect(title).toBe(t('farmer.logPestTreatment.alert.loggedTitle'));
    expect(message).toBe(t('farmer.logPestTreatment.alert.loggedNoPhotoMessage', { treatment: 'Neem oil', pest: 'Aphids' }));
    expect(options).toEqual({ tone: 'warning' });
  });

  it('control: a photo that uploads goes on the treatment with the usual success message', async () => {
    pestApi.uploadPestPhoto.mockResolvedValue({ uploadId: 'up-2' });
    await logWithPhoto();

    expect(pestApi.createPestTreatmentLog.mock.calls[0]![2]).toMatchObject({ photoUploadId: 'up-2' });
    const [, message, , options] = alertSpy.mock.calls.at(-1)! as [string, string, unknown, { tone: string }];
    expect(message).toBe(t('farmer.logPestTreatment.alert.loggedMessage', { treatment: 'Neem oil', pest: 'Aphids' }));
    expect(options).toEqual({ tone: 'success' });
  });
});

describe('the two new messages exist in English and Tamil', () => {
  it('neither falls back to its key', () => {
    for (const locale of ['en', 'ta'] as const) {
      setLocale(locale);
      expect(t('farmer.pestManagement.alert.reportedNoPhotoMessage', { pest: 'X' })).not.toContain('farmer.');
      expect(t('farmer.logPestTreatment.alert.loggedNoPhotoMessage', { treatment: 'Y', pest: 'X' })).not.toContain('farmer.');
    }
    setLocale('en');
  });
});
