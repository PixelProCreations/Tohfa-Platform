/**
 * Owner decision, 2026-12-11: the admin app's Farm Records view (Farmer Management > a farmer > Farmer Records)
 * no longer shows the farmer's Assets. Only that admin view loses them: the farmer app's Assets / Tools &
 * Equipment screens, the admin Farm Data "Assets" master lists (catalog options) and every server route stay.
 *
 * Pins: the sub-tabs are Diary, Plant & Crops and Livestock only, even for an admin holding admin.assets.view_all;
 * no Assets card, count, service or retire sheet is drawn; the section never reads the farmer's farm assets
 * (GET /admin/farmers/{id}/farm-assets is no longer called by the admin client); the asset-only strings are gone
 * from the en and ta catalogues.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  Linking: { openURL: vi.fn(async () => undefined) },
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o['ios'] ?? o['default'] },
  Pressable: 'Pressable',
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {}, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg', Circle: 'Circle', Ellipse: 'Ellipse', G: 'G', Line: 'Line', Path: 'Path', Rect: 'Rect', Polyline: 'Polyline', Polygon: 'Polygon',
}));
// The admin theme builds itself through buildThemeForRole, so the mock has to provide it (see pricingCategories_screen).
vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  Icon: 'Icon',
  buildThemeForRole: () => ({}),
  ThemeProvider: 'ThemeProvider',
  EmptyState: 'EmptyState',
  SkeletonScreen: 'SkeletonScreen',
}));

const hooks = vi.hoisted(() => ({
  useProduceRecordList: vi.fn(),
  useAdminFarmerAnimals: vi.fn(),
  // Only so the section as it was before the decision still rendered; it must never be called now.
  useAdminFarmerAssets: vi.fn(),
}));
vi.mock('../api/produceHooks', () => ({ useProduceRecordList: hooks.useProduceRecordList }));
vi.mock('../api/w5FarmRecords', () => ({
  useAdminFarmerAnimals: hooks.useAdminFarmerAnimals,
  useAdminFarmerAssets: hooks.useAdminFarmerAssets,
}));

import { FarmRecordsSection } from '../screens/farmers/FarmRecordsSection';
import { makeCan } from '../permissions/can';

const FARMER_ID = '33333333-3333-4333-8333-333333333333';
const IDLE = { isLoading: false, error: null, refresh: vi.fn(), isRefreshing: false };
const LIST_IDLE = { ...IDLE, items: [], firstPage: undefined, loadMore: vi.fn(), hasMore: false };
const ASSET = {
  id: 'as-1', farmId: 'f-1', category: 'MACHINERY', name: 'Power Tiller', makeModel: null, fuelType: null,
  coverageAreaAcres: null, purchasedOn: '2025-01-10', costPaise: null, serviceIntervalDays: 90, lastServicedOn: null,
  nextServiceDueOn: null, status: 'OVERDUE', dueNote: null, notes: null, createdAt: '', updatedAt: null,
};
// Every record code an admin can hold, assets included: the Assets tab must not come back for any of them.
const ALL_RECORD_CODES = ['produce.calendar.view_consolidated', 'admin.livestock.view_all', 'admin.assets.view_all'];

function flat(children: unknown): string {
  if (children === null || children === undefined || typeof children === 'boolean') return '';
  if (Array.isArray(children)) return children.map(flat).join('');
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  return '';
}

function render(): ReactTestInstance {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<FarmRecordsSection farmerId={FARMER_ID} can={makeCan(ALL_RECORD_CODES)} farmerName="Real Farmer" farmerCode="TF-0001" />);
  });
  return tree.root;
}

/** The sub-tab pills: the touchables inside the horizontal ScrollView at the top of the section. */
function subTabLabels(root: ReactTestInstance): string[] {
  const bar = root.findAll((n) => (n.type as unknown) === 'ScrollView' && n.props.horizontal === true)[0];
  if (bar === undefined) throw new Error('no sub-tab bar');
  return bar
    .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
    .map((n) => flat(n.findByType('Text' as never).props.children));
}

const adminRoot = path.resolve(__dirname, '..');
const readJson = (file: string): Record<string, string> =>
  JSON.parse(fs.readFileSync(path.join(adminRoot, 'i18n', file), 'utf8')) as Record<string, string>;

beforeEach(() => {
  vi.clearAllMocks();
  hooks.useProduceRecordList.mockReturnValue(LIST_IDLE);
  hooks.useAdminFarmerAnimals.mockReturnValue({ animals: [], isLoading: false, error: null, refresh: vi.fn() });
  hooks.useAdminFarmerAssets.mockReturnValue({ ...LIST_IDLE, items: [ASSET], firstPage: { items: [ASSET], page: { nextCursor: null, hasMore: false } } });
});

describe('owner 2026-12-11: admin Farm Records shows no Assets section', () => {
  it('owner 2026-12-11: admin Farm Records shows no Assets section (sub-tabs are Diary, Plant & Crops, Livestock only)', () => {
    const root = render();
    expect(subTabLabels(root)).toEqual(['Diary', 'Plant & Crops', 'Livestock']);
  });

  it('draws no asset card, count, service or retire sheet, and never reads the farmer farm assets', () => {
    const root = render();
    const text = root
      .findAll((n) => (n.type as unknown) === 'Text')
      .map((n) => flat(n.props.children))
      .join('\n');
    expect(text).not.toMatch(/asset/i);
    expect(text).not.toContain('Power Tiller');
    const ids = root.findAll((n) => typeof n.props.testID === 'string').map((n) => String(n.props.testID));
    expect(ids.filter((id) => /asset|farmrec\.service|farmrec\.retire/.test(id))).toEqual([]);
    expect(hooks.useAdminFarmerAssets).not.toHaveBeenCalled();
  });

  it('the admin client no longer GETs a farmer farm-assets list (the read and its hook are gone)', () => {
    const section = fs.readFileSync(path.join(adminRoot, 'screens/farmers/FarmRecordsSection.tsx'), 'utf8');
    expect(section).not.toMatch(/useAdminFarmerAssets|FarmAssetDto|farm-assets|admin\.assets\.view_all/);
    const api = fs.readFileSync(path.join(adminRoot, 'api/w5FarmRecords.ts'), 'utf8');
    expect(api).not.toMatch(/listAdminFarmerAssets|useAdminFarmerAssets|\/farm-assets/);
  });

  // wiringFarmers has an en catalogue only (ta falls back to it); ta.json is checked so no copy lingers there either.
  it('the asset-only Farm Records strings are gone from both en and ta', () => {
    const assetOnly = /^wiringFarmers\.records\.(asset|days$)/;
    for (const cat of [readJson('wiringFarmers.en.json'), readJson('en.json'), readJson('ta.json')]) {
      expect(Object.keys(cat).filter((k) => assetOnly.test(k))).toEqual([]);
    }
  });
});
