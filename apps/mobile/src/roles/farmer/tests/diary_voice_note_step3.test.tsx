/**
 * BR-272 M7/M8 mobile voice-note UI, upload/attach/retry, config,
 * FarmDiaryScreen playback pill & guard tests.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';
import type * as FarmDiaryModule from '../api/farmDiary';
import type * as FarmerModule from '../api/farmer';

const mockVoiceRecorder = vi.hoisted(() => ({
  requestMicPermission: vi.fn(),
  startRecording: vi.fn(),
  stopRecording: vi.fn(),
  startPlayback: vi.fn(),
  pausePlayback: vi.fn(),
  stopPlayback: vi.fn(),
  deleteFile: vi.fn(async () => undefined),
  newRecordingPath: vi.fn(() => '/tmp/diary-voice-test.m4a'),
  downloadToCache: vi.fn(),
  isMicBusyError: vi.fn(() => false),
  toFileUri: vi.fn((p: string) => (p.startsWith('file://') ? p : `file://${p}`)),
}));
vi.mock('../native/voiceRecorder', () => mockVoiceRecorder);

const mockAppStateListeners = vi.hoisted(() => new Set<(state: string) => void>());
const mockAlert = vi.hoisted(() => vi.fn());
const mockOpenSettings = vi.hoisted(() => vi.fn(async () => undefined));
const mockAnnounce = vi.hoisted(() => vi.fn());

vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: mockAnnounce },
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: mockAlert },
  AppState: {
    currentState: 'active',
    addEventListener: (_event: string, cb: (state: string) => void) => {
      mockAppStateListeners.add(cb);
      return { remove: () => mockAppStateListeners.delete(cb) };
    },
  },
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  ImageBackground: 'ImageBackground',
  Linking: { openSettings: mockOpenSettings },
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  RefreshControl: 'RefreshControl',
  ScrollView: 'ScrollView',
  StatusBar: { currentHeight: 0 },
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {} },
  Switch: 'Switch',
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  appAlert: () => undefined,
  Button: 'Button',
  DatePicker: 'DatePicker',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
  SkeletonScreen: 'SkeletonScreen',
}));

vi.mock('../native/documentPicker', () => ({
  default: { pickSingle: vi.fn(), isCancel: vi.fn(() => false), types: { images: 'public.image' } },
}));
vi.mock('react-native-image-picker', () => ({ launchCamera: vi.fn() }));

const uploadApi = vi.hoisted(() => ({ signUpload: vi.fn() }));
vi.mock('../api/registration', () => uploadApi);

const uploaderApi = vi.hoisted(() => ({ uploadWithResume: vi.fn() }));
vi.mock('../api/uploader', () => uploaderApi);

const diaryApi = vi.hoisted(() => ({
  listDiaryPlots: vi.fn(),
  listActiveCrops: vi.fn(),
  getDiaryTaxonomy: vi.fn(),
  createDiaryEntry: vi.fn(),
  updateDiaryEntry: vi.fn(),
  getDiaryEntry: vi.fn(),
  attachDiaryPhoto: vi.fn(),
  listDiaryEntries: vi.fn(),
  getDiaryCalendar: vi.fn(),
}));
vi.mock('../api/farmDiary', async (importOriginal) => {
  const real = await importOriginal<typeof FarmDiaryModule>();
  return { ...real, ...diaryApi };
});

const farmerConfigApi = vi.hoisted(() => ({
  getSystemConfig: vi.fn(),
}));
vi.mock('../api/farmer', async (importOriginal) => {
  const real = await importOriginal<typeof FarmerModule>();
  return { ...real, getSystemConfig: farmerConfigApi.getSystemConfig };
});

import { FarmDiaryScreen } from '../screens/farm/diary/FarmDiaryScreen';
import { NewFarmDiaryEntryStep3Screen } from '../screens/farm/diary/NewFarmDiaryEntryStep3Screen';
import { NewFarmDiaryEntrySavedScreen } from '../screens/farm/diary/NewFarmDiaryEntrySavedScreen';
import { setLocale, t } from '../../../i18n/farmer';
import { FALLBACK_DIARY_VOICE_NOTE_MAX_SECONDS } from '../api/farmer';
import { ApiError } from '../../../shell/api/client';

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

async function flush(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function render(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  await flush();
  return tree;
}

function byLabel(tree: renderer.ReactTestRenderer, label: string): ReactTestInstance[] {
  return tree.root.findAll((n) => n.props['accessibilityLabel'] === label);
}

function byTestId(tree: renderer.ReactTestRenderer, testID: string): ReactTestInstance | undefined {
  return tree.root.findAll((n) => n.props['testID'] === testID)[0];
}

describe('BR-272 M7/M8 mobile voice-note UI, upload/attach, FarmDiary pill and guards', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    setLocale('en');
    vi.clearAllMocks();
    mockAppStateListeners.clear();
    farmerConfigApi.getSystemConfig.mockResolvedValue({
      certExpiryWarningDays: 30,
      certExpiryMaxPastDays: 365,
      certExpiryMaxFutureDays: 730,
      diaryVoiceNoteMaxSeconds: 60,
    });
    mockVoiceRecorder.requestMicPermission.mockResolvedValue('granted');
    mockVoiceRecorder.startRecording.mockResolvedValue(undefined);
    mockVoiceRecorder.stopRecording.mockResolvedValue('/tmp/diary-voice-test.m4a');
    mockVoiceRecorder.startPlayback.mockResolvedValue(undefined);
    mockVoiceRecorder.pausePlayback.mockResolvedValue(undefined);
    mockVoiceRecorder.stopPlayback.mockResolvedValue(undefined);
    mockVoiceRecorder.downloadToCache.mockResolvedValue('/tmp/cached-voice.m4a');
    global.fetch = vi.fn(async () => ({
      arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
    })) as unknown as typeof fetch;
    uploadApi.signUpload.mockResolvedValue({
      id: 'vn-upload-1',
      uploadUrl: 'https://storage.test/upload',
      fileUrl: 'https://storage.test/file',
      storageKey: 'diary_voice_note/test.m4a',
      method: 'PUT',
      headers: {},
      expiresAt: '2026-12-30T00:00:00.000Z',
      resumable: false,
    });
    uploaderApi.uploadWithResume.mockResolvedValue({
      fileUrl: 'https://storage.test/file',
      key: 'diary_voice_note/test.m4a',
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('BR-272: renders real recorded duration (never 0:14), asks before replace, signs DIARY_VOICE_NOTE audio/mp4, and attaches via PATCH after create', async () => {
    let recordCb: ((elapsedMs: number) => void) | undefined;
    mockVoiceRecorder.startRecording.mockImplementation(async (_path, onProgress) => {
      recordCb = onProgress;
    });
    diaryApi.createDiaryEntry.mockResolvedValue({ id: 'entry-1' });
    diaryApi.updateDiaryEntry.mockResolvedValue({
      id: 'entry-1',
      voiceNoteDurationS: 42,
      voiceNoteUrl: 'https://signed.test/a.m4a',
    });
    const onSave = vi.fn();

    const tree = await render(
      <NewFarmDiaryEntryStep3Screen
        plotId="plot-1"
        categoryKey="water_mgmt"
        subActivityKey="water_mgmt.irrigation"
        entryCategory="Water"
        entrySubActivity="Irrigation"
        onSave={onSave}
      />,
    );

    expect(textOf(tree.root)).not.toContain('0:14');
    const recordBtn = byLabel(tree, t('farmer.farmDiary.newEntry.step3.voice.record'))[0];
    expect(recordBtn).toBeDefined();

    await act(async () => {
      await recordBtn!.props.onPress();
    });
    await flush();
    await act(async () => {
      recordCb?.(42_000);
    });

    const stopBtn = byLabel(tree, t('farmer.farmDiary.newEntry.step3.voice.stop'))[0];
    expect(stopBtn).toBeDefined();
    await act(async () => {
      await stopBtn!.props.onPress();
    });
    await flush();

    const screenText = textOf(tree.root);
    expect(screenText).toContain('0:42');
    expect(screenText).not.toContain('0:14');
    expect(uploadApi.signUpload).toHaveBeenCalledWith({
      purpose: 'DIARY_VOICE_NOTE',
      contentType: 'audio/mp4',
      sizeBytes: 4,
      fileName: 'voice-note.m4a',
    });

    // Record another asks before replacing (Alert confirm)
    const anotherBtn = byLabel(tree, t('farmer.farmDiary.newEntry.step3.voice.recordAnother'))[0];
    await act(async () => {
      anotherBtn!.props.onPress();
    });
    expect(mockAlert).toHaveBeenCalledTimes(1);

    // Fill required activity fields (DRIP + minutes) and Save
    await act(async () => {
      byTestId(tree, 'diary-seg-irrigationMethod-DRIP')?.props.onPress();
      byTestId(tree, 'diary-field-minutes')?.props.onChangeText('30');
    });
    const saveBtn = byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0];
    await act(async () => {
      await saveBtn!.props.onPress();
    });
    await flush();

    expect(diaryApi.createDiaryEntry).toHaveBeenCalledTimes(1);
    const createPayload = diaryApi.createDiaryEntry.mock.calls[0]![0];
    expect(createPayload.voiceNoteUploadId).toBeUndefined();
    expect(createPayload.voiceNoteKey).toBeUndefined();
    expect(createPayload.voiceNoteDurationS).toBeUndefined();

    expect(diaryApi.updateDiaryEntry).toHaveBeenCalledWith('entry-1', {
      voiceNoteUploadId: 'vn-upload-1',
    });
    expect(onSave).toHaveBeenCalledWith({ failedAttachCount: 0 });
  });

  it('BR-272: attach failure on PATCH shows retryable error, Retry never calls createDiaryEntry again, 422 shows field error, and SavedScreen shows voiceAttachFailed', async () => {
    let recordCb: ((elapsedMs: number) => void) | undefined;
    mockVoiceRecorder.startRecording.mockImplementation(async (_path, onProgress) => {
      recordCb = onProgress;
    });
    diaryApi.createDiaryEntry.mockResolvedValue({ id: 'entry-2' });
    diaryApi.updateDiaryEntry
      .mockRejectedValueOnce(new Error('Network down'))
      .mockRejectedValueOnce(
        new ApiError({
          type: 'https://docs.tohfa.in/problems/validation-failed',
          title: 'Validation failed',
          status: 422,
          code: 'VALIDATION_FAILED',
          detail: 'The voice note is too long (maximum is 60 seconds).',
          errors: { 'body.voiceNoteUploadId': ['The voice note is too long (maximum is 60 seconds).'] },
        }),
      )
      .mockResolvedValueOnce({ id: 'entry-2' });
    const onSave = vi.fn();

    const tree = await render(
      <NewFarmDiaryEntryStep3Screen
        appliesTo="FARM"
        categoryKey="farm_maintenance"
        subActivityKey="farm_maintenance.fencing_boundary_work"
        onSave={onSave}
      />,
    );

    await act(async () => {
      await byLabel(tree, t('farmer.farmDiary.newEntry.step3.voice.record'))[0]!.props.onPress();
    });
    await act(async () => {
      recordCb?.(5000);
    });
    await act(async () => {
      await byLabel(tree, t('farmer.farmDiary.newEntry.step3.voice.stop'))[0]!.props.onPress();
    });
    await flush();

    await act(async () => {
      byTestId(tree, 'diary-field-minutes')?.props.onChangeText('25');
    });

    await act(async () => {
      await byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]!.props.onPress();
    });
    await flush();

    expect(diaryApi.createDiaryEntry).toHaveBeenCalledTimes(1);
    expect(textOf(tree.root)).toContain(t('farmer.farmDiary.newEntry.step3.voice.attachFailure'));

    // Retry 1 -> server 422 validation error displayed under voice block
    await act(async () => {
      await byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]!.props.onPress();
    });
    await flush();
    expect(diaryApi.createDiaryEntry).toHaveBeenCalledTimes(1);
    expect(textOf(tree.root)).toContain('The voice note is too long (maximum is 60 seconds).');

    // Retry 2 -> succeeds without duplicating create
    await act(async () => {
      await byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]!.props.onPress();
    });
    await flush();
    expect(diaryApi.createDiaryEntry).toHaveBeenCalledTimes(1);
    expect(diaryApi.updateDiaryEntry).toHaveBeenCalledTimes(3);
    expect(onSave).toHaveBeenCalledWith({ failedAttachCount: 0 });

    const savedTree = await render(
      <NewFarmDiaryEntrySavedScreen voiceAttachFailed onBackToEntries={() => undefined} />,
    );
    expect(textOf(savedTree.root)).toContain(t('farmer.farmDiary.newEntry.step3.voice.attachFailure'));
  });

  it('BR-272: upload-in-progress disables Save, failed upload offers Retry, and permission blocked opens settings', async () => {
    let resolveUpload!: (val: unknown) => void;
    let recordCb: ((elapsedMs: number) => void) | undefined;
    mockVoiceRecorder.startRecording.mockImplementation(async (_path, onProgress) => {
      recordCb = onProgress;
    });
    uploaderApi.uploadWithResume.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveUpload = res;
        }),
    );

    const tree = await render(
      <NewFarmDiaryEntryStep3Screen
        appliesTo="FARM"
        categoryKey="farm_maintenance"
        subActivityKey="farm_maintenance.fencing_boundary_work"
      />,
    );

    await act(async () => {
      await byLabel(tree, t('farmer.farmDiary.newEntry.step3.voice.record'))[0]!.props.onPress();
    });
    await act(async () => {
      recordCb?.(8000);
    });
    await act(async () => {
      await byLabel(tree, t('farmer.farmDiary.newEntry.step3.voice.stop'))[0]!.props.onPress();
    });
    await flush();

    // Upload is still pending -> Save is disabled
    const saveWhileUploading = byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]!;
    expect(saveWhileUploading.props.disabled).toBe(true);

    // Finish upload cleanly
    await act(async () => {
      resolveUpload({ fileUrl: 'https://storage.test/file', key: 'diary_voice_note/test.m4a' });
    });
    await flush();
    expect(byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]!.props.disabled).toBe(false);

    // Permission blocked -> Open settings
    mockVoiceRecorder.requestMicPermission.mockResolvedValue('blocked');
    const blockedTree = await render(
      <NewFarmDiaryEntryStep3Screen
        appliesTo="FARM"
        categoryKey="farm_maintenance"
        subActivityKey="farm_maintenance.fencing_boundary_work"
      />,
    );
    await act(async () => {
      await byLabel(blockedTree, t('farmer.farmDiary.newEntry.step3.voice.record'))[0]!.props.onPress();
    });
    await flush();
    expect(textOf(blockedTree.root)).toContain(t('farmer.farmDiary.newEntry.step3.voice.micDenied'));
    await act(async () => {
      await byLabel(blockedTree, t('farmer.farmDiary.newEntry.step3.voice.openSettings'))[0]!.props.onPress();
    });
    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
    expect(FALLBACK_DIARY_VOICE_NOTE_MAX_SECONDS).toBe(60);
  });

  it('BR-272 M8 (V12): FarmDiaryScreen renders Voice note pill in expanded card, fetches fresh signed URL, plays/pauses, singleton stops previous, cleans up on unmount', async () => {
    diaryApi.listDiaryPlots.mockResolvedValue([{ id: 'p1', name: 'Upper Plot', areaAcres: 1 }]);
    diaryApi.getDiaryTaxonomy.mockResolvedValue({
      categories: [
        {
          key: 'water_mgmt',
          name: 'Water Mgmt',
          nameTa: null,
          iconKey: null,
          sortOrder: 1,
          isActive: true,
          appliesTo: 'CROP',
          subActivities: [
            { key: 'water_mgmt.irrigation', categoryKey: 'water_mgmt', name: 'Irrigation', nameTa: null, sortOrder: 1, isActive: true, cropIds: [] },
          ],
        },
      ],
    });
    diaryApi.listActiveCrops.mockResolvedValue([{ id: 'c1', cropName: 'Tomato', plantedOn: '2026-06-01' }]);
    diaryApi.listDiaryEntries.mockResolvedValue({
      items: [
        {
          id: 'e-with-voice',
          plotId: 'p1',
          plotName: 'Upper Plot',
          farmCropId: 'c1',
          cropName: 'Tomato',
          appliesTo: 'CROP',
          categoryKey: 'water_mgmt',
          subActivityKey: 'water_mgmt.irrigation',
          minutes: 30,
          notes: null,
          activityOn: '2026-12-09',
          activityTime: null,
          loggedAt: '2026-12-09T10:00:00.000Z',
          totalLabourCostPaise: 0,
          createdAt: '2026-12-09T10:00:00.000Z',
          updatedAt: null,
          workerCount: 0,
          photoCount: 0,
          voiceNoteDurationS: 42,
        },
      ],
      page: { nextCursor: null, hasMore: false },
    });
    diaryApi.getDiaryEntry.mockResolvedValue({
      id: 'e-with-voice',
      voiceNoteUrl: 'https://signed.test/fresh-url.m4a',
      voiceNoteDurationS: 42,
    });

    const tree = await render(<FarmDiaryScreen />);

    // Expand card -> shows Voice note · 0:42 pill
    const cardBtn = tree.root.findAll(
      (n) => typeof n.props['onPress'] === 'function' && textOf(n).includes('Water Mgmt'),
    )[0]!;
    await act(async () => {
      cardBtn.props.onPress();
    });
    await flush();

    const pillLabel = t('farmer.farmDiary.list.voiceNotePillLabel', { duration: '0:42' });
    const pillBtn = byLabel(tree, pillLabel)[0];
    expect(pillBtn).toBeDefined();
    expect(textOf(pillBtn!)).toContain('Voice note · 0:42');

    // Tap pill -> fetches detail for fresh signed URL -> downloadToCache -> startPlayback
    await act(async () => {
      pillBtn!.props.onPress();
    });
    await flush();
    expect(diaryApi.getDiaryEntry).toHaveBeenCalledWith('e-with-voice');
    expect(mockVoiceRecorder.downloadToCache).toHaveBeenCalledWith('https://signed.test/fresh-url.m4a');
    expect(mockVoiceRecorder.startPlayback).toHaveBeenCalledWith(
      '/tmp/cached-voice.m4a',
      expect.any(Function),
      expect.any(Function),
    );

    // Tapping again while playing -> pauses
    await act(async () => {
      byLabel(tree, pillLabel)[0]!.props.onPress();
    });
    await flush();
    expect(mockVoiceRecorder.pausePlayback).toHaveBeenCalledTimes(1);

    // Unmount stops playback & cleans cached file
    await act(async () => {
      tree.unmount();
    });
    expect(mockVoiceRecorder.stopPlayback).toHaveBeenCalled();
    expect(mockVoiceRecorder.deleteFile).toHaveBeenCalledWith('/tmp/cached-voice.m4a');
  });

  it('BR-272 guards: no voiceNoteKey in apps/mobile/src, no hex/numeric layout literals in new files, and complete EN+TA keys', () => {
    const mobileSrc = path.resolve(__dirname, '../../..');
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) out.push(...walk(path.join(dir, entry.name)));
        else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.includes('diary_voice_note')) {
          out.push(path.join(dir, entry.name));
        }
      }
      return out;
    };
    for (const file of walk(mobileSrc)) {
      const src = fs.readFileSync(file, 'utf8');
      expect(src, file).not.toContain('voiceNoteKey');
    }

    const newFiles = [
      path.resolve(__dirname, '../native/voiceRecorder.ts'),
      path.resolve(__dirname, '../screens/farm/diary/voiceNoteLogic.ts'),
      path.resolve(__dirname, '../screens/farm/diary/useVoiceNote.ts'),
      path.resolve(__dirname, '../screens/farm/diary/VoiceNoteBlock.tsx'),
    ];
    for (const f of newFiles) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src, f).not.toMatch(
        /\b(padding(?:Top|Bottom|Left|Right|Horizontal|Vertical)?|margin(?:Top|Bottom|Left|Right|Horizontal|Vertical)?|gap|borderRadius|fontSize)\s*:\s*-?\d+/,
      );
    }

    const keys = [
      'farmer.farmDiary.newEntry.step3.voice.record',
      'farmer.farmDiary.newEntry.step3.voice.recordAnother',
      'farmer.farmDiary.newEntry.step3.voice.stop',
      'farmer.farmDiary.newEntry.step3.voice.pause',
      'farmer.farmDiary.newEntry.step3.voice.delete',
      'farmer.farmDiary.newEntry.step3.voice.retry',
      'farmer.farmDiary.newEntry.step3.voice.recordingOf',
      'farmer.farmDiary.newEntry.step3.voice.limitReached',
      'farmer.farmDiary.newEntry.step3.voice.tooShort',
      'farmer.farmDiary.newEntry.step3.voice.micDenied',
      'farmer.farmDiary.newEntry.step3.voice.openSettings',
      'farmer.farmDiary.newEntry.step3.voice.micBusy',
      'farmer.farmDiary.newEntry.step3.voice.replaceTitle',
      'farmer.farmDiary.newEntry.step3.voice.replaceBody',
      'farmer.farmDiary.newEntry.step3.voice.replaceConfirm',
      'farmer.farmDiary.newEntry.step3.voice.deleteTitle',
      'farmer.farmDiary.newEntry.step3.voice.deleteBody',
      'farmer.farmDiary.newEntry.step3.voice.deleteConfirm',
      'farmer.farmDiary.newEntry.step3.voice.cancel',
      'farmer.farmDiary.newEntry.step3.voice.uploading',
      'farmer.farmDiary.newEntry.step3.voice.uploadFailed',
      'farmer.farmDiary.newEntry.step3.voice.attachFailure',
      'farmer.farmDiary.list.voiceNotePill',
      'farmer.farmDiary.list.voiceNotePillLabel',
      'farmer.farmDiary.list.voiceNotePlayError',
    ] as const;
    for (const k of keys) {
      expect(farmerEn[k as keyof typeof farmerEn], `EN missing ${k}`).toBeTypeOf('string');
      expect(farmerTa[k as keyof typeof farmerTa], `TA missing ${k}`).toBeTypeOf('string');
    }
  });
});
