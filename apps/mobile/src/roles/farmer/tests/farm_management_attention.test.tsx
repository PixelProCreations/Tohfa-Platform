/**
 * Farm Management attention banner & honest module summaries:
 * - Never fabricates "3 modules need your attention today" or "2 health checks".
 * - Computes attention items from real loaded endpoints (diary, workforce,
 *   livestock withdrawal alerts, expiring/expired certifications).
 * - Tapping the attention banner navigates directly when 1 module needs
 *   attention, or opens the attention sheet listing every flagged module
 *   with direct jump actions when multiple modules need attention.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import * as fs from 'node:fs';
import * as path from 'node:path';

vi.mock('react-native', () => ({
  Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
    visible ? React.createElement('Modal', null, children) : null,
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: {
    create: (s: Record<string, unknown>) => s,
    absoluteFill: {},
  },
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
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  appAlert: vi.fn(),
}));

import type * as FarmerApi from '../api/farmer';

const apiMocks = vi.hoisted(() => ({
  listAllActiveFarmCrops: vi.fn(),
  listDiaryEntries: vi.fn(),
  listAnimals: vi.fn(),
  listProductionLogs: vi.fn(),
  getFarms: vi.fn(),
  listMyWorkers: vi.fn(),
  listMyFarmAttendanceForDate: vi.fn(),
  getMyCertifications: vi.fn(),
}));

vi.mock('../api/crops', () => ({
  listAllActiveFarmCrops: apiMocks.listAllActiveFarmCrops,
}));
vi.mock('../api/farmDiary', () => ({
  listDiaryEntries: apiMocks.listDiaryEntries,
}));
vi.mock('../api/livestock', () => ({
  listAnimals: apiMocks.listAnimals,
  listProductionLogs: apiMocks.listProductionLogs,
}));
vi.mock('../api/farms', () => ({
  getFarms: apiMocks.getFarms,
}));
vi.mock('../api/workforce', () => ({
  listMyWorkers: apiMocks.listMyWorkers,
  listMyFarmAttendanceForDate: apiMocks.listMyFarmAttendanceForDate,
}));
vi.mock('../api/farmer', async () => {
  const actual = await vi.importActual<typeof FarmerApi>('../api/farmer');
  return {
    ...actual,
    getMyCertifications: apiMocks.getMyCertifications,
  };
});

import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';
import { computeFarmAttentionModules, isWithdrawalActiveOn } from '../screens/farm/farmManagementAttention';
import { FarmManagementScreen } from '../screens/farm/FarmManagementScreen';

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

function allText(tree: renderer.ReactTestRenderer): string {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => textOf(n))
    .join('|');
}

function byTestId(tree: renderer.ReactTestRenderer, testID: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props['testID'] === testID);
}

async function renderScreen(props: React.ComponentProps<typeof FarmManagementScreen>) {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<FarmManagementScreen {...props} />);
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  return tree;
}

function localTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

describe('computeFarmAttentionModules', () => {
  it('returns empty while states are null or all modules are up to date', () => {
    expect(
      computeFarmAttentionModules({
        todayDiaryCount: null,
        workforceToday: null,
        livestockSummary: null,
        certAlertCount: null,
      }),
    ).toEqual([]);

    expect(
      computeFarmAttentionModules({
        todayDiaryCount: 2,
        workforceToday: { checkedIn: 3, total: 3 },
        livestockSummary: { activeCount: 4, withdrawalAlertCount: 0 },
        certAlertCount: 0,
      }),
    ).toEqual([]);
  });

  it('flags every module with real pending work', () => {
    expect(
      computeFarmAttentionModules({
        todayDiaryCount: 0,
        workforceToday: { checkedIn: 1, total: 4 },
        livestockSummary: { activeCount: 5, withdrawalAlertCount: 2 },
        certAlertCount: 1,
      }),
    ).toEqual([
      { id: 'diary', pendingCount: 1 },
      { id: 'workforce', pendingCount: 3 },
      { id: 'livestock', pendingCount: 2 },
      { id: 'certifications', pendingCount: 1 },
    ]);
  });

  it('evaluates withdrawal activity inclusively against local today', () => {
    expect(isWithdrawalActiveOn('2026-12-08', '2026-12-08')).toBe(true);
    expect(isWithdrawalActiveOn('2026-12-07', '2026-12-08')).toBe(false);
    expect(isWithdrawalActiveOn(null, '2026-12-08')).toBe(false);
  });
});

describe('FarmManagementScreen attention banner & module honesty', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMocks.listAllActiveFarmCrops.mockResolvedValue({ items: [] });
    apiMocks.listProductionLogs.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
    apiMocks.getFarms.mockResolvedValue([]);
    apiMocks.listMyWorkers.mockResolvedValue([]);
    apiMocks.listMyFarmAttendanceForDate.mockResolvedValue([]);
    apiMocks.getMyCertifications.mockResolvedValue({ items: [] });
    apiMocks.listDiaryEntries.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
    apiMocks.listAnimals.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
  });

  it('hides the attention banner when all modules are clear and avoids hardcoded 2 health checks', async () => {
    apiMocks.listDiaryEntries.mockResolvedValue({
      items: [{ id: 'd1' }],
      page: { nextCursor: null, hasMore: false },
    });
    apiMocks.listAnimals.mockResolvedValue({
      items: [{ id: 'a1', withdrawalUntil: null }],
      page: { nextCursor: null, hasMore: false },
    });

    const tree = await renderScreen({});
    expect(byTestId(tree, 'farmManagement.attentionBanner')).toHaveLength(0);
    const text = allText(tree);
    expect(text).toContain('1 diary entry logged today.');
    expect(text).toContain('1 active animal · All clear');
    expect(text).not.toContain('health checks due');
  });

  it('jumps directly to FarmDiary when exactly 1 module needs attention', async () => {
    const onNavigateToDiary = vi.fn();
    const tree = await renderScreen({ onNavigateToDiary });

    const banners = byTestId(tree, 'farmManagement.attentionBanner');
    expect(banners).toHaveLength(1);
    expect(textOf(banners[0]!)).toContain('1 module needs your attention today');

    await act(async () => {
      (banners[0]!.props['onPress'] as () => void)();
    });
    expect(onNavigateToDiary).toHaveBeenCalledTimes(1);
    expect(byTestId(tree, 'farmManagement.attentionModal')).toHaveLength(0);
  });

  it('opens the attention sheet when multiple modules need attention and navigates to whichever row is tapped', async () => {
    const onNavigateToDiary = vi.fn();
    const onNavigateToAttendance = vi.fn();
    const onNavigateToLivestock = vi.fn();

    apiMocks.getFarms.mockResolvedValue([{ id: 'farm-1', name: 'Great Earth Farm' }]);
    apiMocks.listMyWorkers.mockResolvedValue([
      { id: 'w1', name: 'Ravi' },
      { id: 'w2', name: 'Mala' },
    ]);
    apiMocks.listMyFarmAttendanceForDate.mockResolvedValue([{ workerId: 'w1', present: true }]);
    apiMocks.listAnimals.mockResolvedValue({
      items: [{ id: 'a1', withdrawalUntil: localTodayIso() }],
      page: { nextCursor: null, hasMore: false },
    });

    const tree = await renderScreen({
      onNavigateToDiary,
      onNavigateToAttendance,
      onNavigateToLivestock,
    });

    const banner = byTestId(tree, 'farmManagement.attentionBanner')[0]!;
    expect(textOf(banner)).toContain('3 modules need your attention today');

    await act(async () => {
      (banner.props['onPress'] as () => void)();
    });

    expect(byTestId(tree, 'farmManagement.attentionModal')).toHaveLength(1);
    const workforceRow = byTestId(tree, 'farmManagement.attentionItem.workforce')[0]!;
    await act(async () => {
      (workforceRow.props['onPress'] as () => void)();
    });
    expect(onNavigateToAttendance).toHaveBeenCalledTimes(1);

    // Reopen and use "Jump to first one" -> goes to Farm Diary
    await act(async () => {
      (banner.props['onPress'] as () => void)();
    });
    const jumpFirst = byTestId(tree, 'farmManagement.attentionJumpFirst')[0]!;
    await act(async () => {
      (jumpFirst.props['onPress'] as () => void)();
    });
    expect(onNavigateToDiary).toHaveBeenCalledTimes(1);
  });

  it('owner 2026-12-15: the Crop Management card opens the popup; picking Pest closes it and opens Pest Management', async () => {
    const onNavigateToInputManagement = vi.fn();
    const onNavigateToSoilManagement = vi.fn();
    const onNavigateToPestManagement = vi.fn();
    const tree = await renderScreen({
      onNavigateToInputManagement,
      onNavigateToSoilManagement,
      onNavigateToPestManagement,
    });
    // This file's Modal mock renders nothing while hidden.
    expect(byTestId(tree, 'farm.cropManagementSheet.row.pest')).toHaveLength(0);
    const card = tree.root.find(
      (n) =>
        (n.type as unknown) === 'TouchableOpacity' &&
        n.props['accessibilityLabel'] === (farmerEn as Record<string, string>)['farmer.farmManagement.module.cropManagement.title'],
    );
    await act(async () => {
      (card.props['onPress'] as () => void)();
    });
    expect(byTestId(tree, 'farm.cropManagementSheet.row.input')).toHaveLength(1);
    expect(byTestId(tree, 'farm.cropManagementSheet.row.soil')).toHaveLength(1);
    const pest = byTestId(tree, 'farm.cropManagementSheet.row.pest');
    expect(pest).toHaveLength(1);
    await act(async () => {
      (pest[0]!.props['onPress'] as () => void)();
    });
    expect(byTestId(tree, 'farm.cropManagementSheet.row.pest')).toHaveLength(0);
    expect(onNavigateToPestManagement).toHaveBeenCalledTimes(1);
    expect(onNavigateToInputManagement).not.toHaveBeenCalled();
    expect(onNavigateToSoilManagement).not.toHaveBeenCalled();
  });

  it('defines every literal FarmManagementScreen i18n key in both EN and TA', () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, '../screens/farm/FarmManagementScreen.tsx'),
      'utf8',
    );
    const keys = [...new Set([...src.matchAll(/\bt\(\s*(['"])([A-Za-z0-9_.-]+)\1/g)].map((m) => m[2]!))];
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect((farmerEn as Record<string, string>)[key], `en ${key}`).toBeTruthy();
      expect((farmerTa as Record<string, string>)[key], `ta ${key}`).toBeTruthy();
    }
  });
});
