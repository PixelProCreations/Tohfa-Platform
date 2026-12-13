/**
 * Admin-managed lists on the six farm-asset forms (Add / Edit Tool, Equipment,
 * Machinery): the name (and the machinery fuel type) is now picked from the
 * admin's list (GET /farmers/me/catalog-options?kind=...), with an "Other" that
 * reveals the form's own text input, and the old text input when the list
 * cannot be loaded.
 *
 * Nothing about the request changes: the asset still stores free text. Every
 * test therefore asserts the WHOLE request body with toEqual, proving the shape
 * is exactly what the screens sent before the lists existed.
 *
 * The screens are rendered with react-test-renderer against the REAL api
 * client; only `fetch` is stubbed (same approach as tree_plantings.test.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  Dimensions: { get: () => ({ width: 400, height: 800, scale: 2, fontScale: 1 }) },
  Modal: 'Modal',
  Platform: { OS: 'ios', Version: 0, select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {}, flatten: (s: unknown) => s },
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

vi.mock('react-native-calendars', () => ({ Calendar: 'Calendar' }));

vi.mock('@tohfa/mobile-ui', () => ({
  appAlert: vi.fn(),
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));

import { setAccessToken } from '../../../shell/api/client';
import { setLocale } from '../../../i18n/farmer';
import { clearCatalogOptionsCache } from '../screens/farm/catalogOptions/useCatalogOptions';
import { AddToolScreen } from '../screens/farm/assets/AddToolScreen';
import { EditToolScreen } from '../screens/farm/assets/EditToolScreen';
import { AddEquipmentScreen } from '../screens/farm/assets/AddEquipmentScreen';
import { EditEquipmentScreen } from '../screens/farm/assets/EditEquipmentScreen';
import { AddMachineryScreen } from '../screens/farm/assets/AddMachineryScreen';
import { EditMachineryScreen } from '../screens/farm/assets/EditMachineryScreen';
import type { CatalogOption, CatalogOptionKind } from '../api/catalogOptions';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ── helpers ──────────────────────────────────────────────────────────────────

const FARM_ID = 'farm-1';
const ASSET_ID = 'asset-1';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

function option(kind: CatalogOptionKind, code: string, name: string, nameTa: string | null = null): CatalogOption {
  return { id: `id-${code}`, kind, parentId: null, code, name, nameTa };
}

const TOOL_LIST = [option('TOOL', 'PRUNING_SHEARS', 'Pruning Shears', 'கத்தரிக்கோல்')];
const EQUIPMENT_LIST = [option('EQUIPMENT', 'DRIP_KIT', 'Drip Irrigation Kit')];
const MACHINERY_LIST = [option('MACHINERY', 'MINI_TRACTOR', 'Mini Tractor'), option('MACHINERY', 'POWER_TILLER', 'Power Tiller')];
const FUEL_LIST = [option('FUEL_TYPE', 'DIESEL', 'Diesel'), option('FUEL_TYPE', 'PETROL', 'Petrol')];

interface Captured {
  url: string;
  method: string;
  body: unknown;
}

interface World {
  /** Catalog lists by kind; a kind absent from here answers 500. */
  catalog: Partial<Record<CatalogOptionKind, CatalogOption[]>>;
  /** What GET /farmers/me/farm-assets/:id returns (Edit screens). */
  asset?: Record<string, unknown>;
}

function assetResponse(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: ASSET_ID,
    farmId: FARM_ID,
    category: 'TOOL',
    name: 'x',
    makeModel: null,
    fuelType: null,
    coverageAreaAcres: null,
    purchasedOn: null,
    costPaise: null,
    serviceIntervalDays: 90,
    lastServicedOn: null,
    nextServiceDueOn: null,
    status: 'OK',
    dueNote: null,
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

/** Stubs fetch, routing by URL, and records every request. */
function stubWorld(world: World): Captured[] {
  const calls: Captured[] = [];
  global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({
      url,
      method,
      body: init?.body === undefined || init.body === null ? undefined : JSON.parse(String(init.body)),
    });

    if (url.includes('/farmers/me/catalog-options')) {
      const kind = new URL(url).searchParams.get('kind') as CatalogOptionKind;
      const items = world.catalog[kind];
      return items
        ? jsonResponse({ items })
        : jsonResponse({ type: 'about:blank', title: 'Server error', status: 500, code: 'INTERNAL' }, 500);
    }
    if (/\/farms$/.test(url)) {
      return jsonResponse({ items: [{ id: FARM_ID, name: 'Home farm', isPrimary: true }] });
    }
    if (url.includes('/farmers/me/farm-assets')) {
      if (method === 'POST') return jsonResponse(assetResponse(), 201);
      if (method === 'PATCH') return jsonResponse(assetResponse());
      return jsonResponse(world.asset ?? assetResponse());
    }
    return jsonResponse({ type: 'about:blank', title: 'Not found', status: 404 }, 404);
  }) as typeof fetch;
  return calls;
}

function isType(node: ReactTestInstance, name: string): boolean {
  return (node.type as unknown) === name;
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function mount(element: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  await settle();
  await settle();
  return tree;
}

function textsOf(node: ReactTestInstance): string[] {
  return node.findAll((n) => isType(n, 'Text')).map((n) => n.children.join(''));
}

/** The last TouchableOpacity under `scope` whose rendered text is `label`. */
function buttonWithText(scope: ReactTestInstance, label: string): ReactTestInstance {
  const match = scope.findAll(
    (node) => isType(node, 'TouchableOpacity') && textsOf(node).some((txt) => txt === label),
  );
  const last = match[match.length - 1];
  if (!last) throw new Error(`no button with text "${label}"`);
  return last;
}

function boxByTestId(tree: renderer.ReactTestRenderer, testID: string): ReactTestInstance {
  return tree.root.find((node) => isType(node, 'TouchableOpacity') && node.props.testID === testID);
}

function hasInput(tree: renderer.ReactTestRenderer, placeholder: string): boolean {
  return tree.root.findAll((node) => isType(node, 'TextInput') && node.props.placeholder === placeholder).length > 0;
}

function inputWithPlaceholder(tree: renderer.ReactTestRenderer, placeholder: string): ReactTestInstance {
  return tree.root.find((node) => isType(node, 'TextInput') && node.props.placeholder === placeholder);
}

async function press(node: ReactTestInstance): Promise<void> {
  await act(async () => {
    (node.props.onPress as () => void)();
  });
  await settle();
}

async function typeInto(tree: renderer.ReactTestRenderer, placeholder: string, text: string): Promise<void> {
  const input = inputWithPlaceholder(tree, placeholder);
  await act(async () => {
    (input.props.onChangeText as (value: string) => void)(text);
  });
}

/** Opens the dropdown with this testID and presses the option row labelled `label`. */
async function choose(tree: renderer.ReactTestRenderer, testID: string, label: string): Promise<void> {
  await press(boxByTestId(tree, testID));
  const modal = tree.root.findByType('Modal' as unknown as React.ElementType);
  await press(buttonWithText(modal, label));
}

/** The text shown inside the dropdown box with this testID. */
function boxText(tree: renderer.ReactTestRenderer, testID: string): string {
  return textsOf(boxByTestId(tree, testID)).join('');
}

function bodiesOf(calls: Captured[], method: string): unknown[] {
  return calls.filter((c) => c.method === method).map((c) => c.body);
}

function catalogCalls(calls: Captured[], kind: CatalogOptionKind): Captured[] {
  return calls.filter((c) => c.url.includes('/farmers/me/catalog-options') && c.url.includes(`kind=${kind}`));
}

const TOOL_PLACEHOLDER = 'e.g. Pruning Shears';

beforeEach(() => {
  vi.restoreAllMocks();
  setAccessToken('token');
  setLocale('en');
  clearCatalogOptionsCache();
});

afterEach(() => {
  setAccessToken(null);
  setLocale('en');
});

// ── Tool ─────────────────────────────────────────────────────────────────────

describe('Add Tool: admin-managed tool names', () => {
  it('Add Tool: choosing a listed tool sends its name in the unchanged POST body', async () => {
    const calls = stubWorld({ catalog: { TOOL: TOOL_LIST } });
    const tree = await mount(<AddToolScreen onNavigateBack={vi.fn()} />);

    expect(boxText(tree, 'tool-name')).toBe('Choose tool');
    await choose(tree, 'tool-name', 'Pruning Shears');
    expect(boxText(tree, 'tool-name')).toBe('Pruning Shears');
    await typeInto(tree, 'e.g. 90', '90');
    await press(buttonWithText(tree.root, 'Add tool'));

    expect(catalogCalls(calls, 'TOOL')).toHaveLength(1);
    expect(bodiesOf(calls, 'POST')).toEqual([
      { farmId: FARM_ID, category: 'TOOL', name: 'Pruning Shears', serviceIntervalDays: 90 },
    ]);
  });

  it('Add Tool: choosing "Other" reveals the text input and sends what was typed', async () => {
    const calls = stubWorld({ catalog: { TOOL: TOOL_LIST } });
    const tree = await mount(<AddToolScreen onNavigateBack={vi.fn()} />);

    expect(hasInput(tree, TOOL_PLACEHOLDER)).toBe(false);
    await choose(tree, 'tool-name', 'Other');
    expect(boxText(tree, 'tool-name')).toBe('Other');
    await typeInto(tree, TOOL_PLACEHOLDER, 'My sickle');
    await typeInto(tree, 'e.g. 90', '45');
    await press(buttonWithText(tree.root, 'Add tool'));

    expect(bodiesOf(calls, 'POST')).toEqual([
      { farmId: FARM_ID, category: 'TOOL', name: 'My sickle', serviceIntervalDays: 45 },
    ]);
  });

  it('Add Tool: when the list fails to load the old text input and a Retry are shown, and Retry asks again', async () => {
    const calls = stubWorld({ catalog: {} });
    const tree = await mount(<AddToolScreen onNavigateBack={vi.fn()} />);

    expect(hasInput(tree, TOOL_PLACEHOLDER)).toBe(true);
    expect(textsOf(tree.root)).toContain('Retry');
    expect(catalogCalls(calls, 'TOOL')).toHaveLength(1);

    await typeInto(tree, TOOL_PLACEHOLDER, 'Typed hoe');
    await typeInto(tree, 'e.g. 90', '30');
    await press(buttonWithText(tree.root, 'Add tool'));
    expect(bodiesOf(calls, 'POST')).toEqual([
      { farmId: FARM_ID, category: 'TOOL', name: 'Typed hoe', serviceIntervalDays: 30 },
    ]);

    await press(buttonWithText(tree.root, 'Retry'));
    await settle();
    expect(catalogCalls(calls, 'TOOL')).toHaveLength(2);
  });
});

describe('Edit Tool: admin-managed tool names', () => {
  it('Edit Tool: a saved name that is not in the list shows "Other" with the text, and saving PATCHes it unchanged', async () => {
    const calls = stubWorld({
      catalog: { TOOL: TOOL_LIST },
      asset: assetResponse({ name: 'Old hand hoe', serviceIntervalDays: 60 }),
    });
    const tree = await mount(<EditToolScreen tool={{ id: ASSET_ID }} onNavigateBack={vi.fn()} />);

    expect(boxText(tree, 'tool-name')).toBe('Other');
    expect(inputWithPlaceholder(tree, 'e.g. Knapsack Sprayer').props.value).toBe('Old hand hoe');
    await press(buttonWithText(tree.root, 'Save changes'));

    expect(bodiesOf(calls, 'PATCH')).toEqual([{ name: 'Old hand hoe', purchasedOn: null, serviceIntervalDays: 60 }]);
  });

  it('Edit Tool: choosing a listed tool PATCHes its name in the unchanged body', async () => {
    const calls = stubWorld({
      catalog: { TOOL: TOOL_LIST },
      asset: assetResponse({ name: 'Old hand hoe', serviceIntervalDays: 60 }),
    });
    const tree = await mount(<EditToolScreen tool={{ id: ASSET_ID }} onNavigateBack={vi.fn()} />);

    await choose(tree, 'tool-name', 'Pruning Shears');
    await press(buttonWithText(tree.root, 'Save changes'));

    expect(bodiesOf(calls, 'PATCH')).toEqual([{ name: 'Pruning Shears', purchasedOn: null, serviceIntervalDays: 60 }]);
  });
});

// ── Equipment ────────────────────────────────────────────────────────────────

describe('Equipment forms: admin-managed equipment names', () => {
  it('Add Equipment: choosing a listed item sends its name in the unchanged POST body', async () => {
    const calls = stubWorld({ catalog: { EQUIPMENT: EQUIPMENT_LIST } });
    const tree = await mount(<AddEquipmentScreen onNavigateBack={vi.fn()} />);

    expect(boxText(tree, 'equipment-name')).toBe('Choose equipment');
    await choose(tree, 'equipment-name', 'Drip Irrigation Kit');
    await typeInto(tree, 'e.g. 90', '90');
    await press(buttonWithText(tree.root, 'Add equipment'));

    expect(bodiesOf(calls, 'POST')).toEqual([
      { farmId: FARM_ID, category: 'EQUIPMENT', name: 'Drip Irrigation Kit', serviceIntervalDays: 90 },
    ]);
  });

  it('Add Equipment: when the list fails to load the old text input is shown and what is typed is sent', async () => {
    const calls = stubWorld({ catalog: {} });
    const tree = await mount(<AddEquipmentScreen onNavigateBack={vi.fn()} />);

    expect(textsOf(tree.root)).toContain('Retry');
    await typeInto(tree, 'e.g. Drip Irrigation Kit', 'Home made sprinkler');
    await typeInto(tree, 'e.g. 90', '20');
    await press(buttonWithText(tree.root, 'Add equipment'));

    expect(bodiesOf(calls, 'POST')).toEqual([
      { farmId: FARM_ID, category: 'EQUIPMENT', name: 'Home made sprinkler', serviceIntervalDays: 20 },
    ]);
  });

  it('Edit Equipment: choosing a listed item PATCHes its name in the unchanged body', async () => {
    const calls = stubWorld({
      catalog: { EQUIPMENT: EQUIPMENT_LIST },
      asset: assetResponse({
        category: 'EQUIPMENT',
        name: 'Old sprinkler',
        coverageAreaAcres: 2.5,
        serviceIntervalDays: 120,
      }),
    });
    const tree = await mount(<EditEquipmentScreen equipment={{ id: ASSET_ID }} onNavigateBack={vi.fn()} />);

    expect(boxText(tree, 'equipment-name')).toBe('Other');
    await choose(tree, 'equipment-name', 'Drip Irrigation Kit');
    await press(buttonWithText(tree.root, 'Save changes'));

    expect(bodiesOf(calls, 'PATCH')).toEqual([
      { name: 'Drip Irrigation Kit', purchasedOn: null, coverageAreaAcres: 2.5, serviceIntervalDays: 120 },
    ]);
  });
});

// ── Machinery ────────────────────────────────────────────────────────────────

describe('Machinery forms: admin-managed machinery names and fuel types', () => {
  const LISTS = { MACHINERY: MACHINERY_LIST, FUEL_TYPE: FUEL_LIST };

  it('Add Machinery: a listed name and a listed fuel type are sent in the unchanged POST body', async () => {
    const calls = stubWorld({ catalog: LISTS });
    const tree = await mount(<AddMachineryScreen onNavigateBack={vi.fn()} />);

    expect(boxText(tree, 'machinery-name')).toBe('Choose machinery');
    expect(boxText(tree, 'machinery-fuel-type')).toBe('Choose fuel type');
    await choose(tree, 'machinery-name', 'Mini Tractor');
    await choose(tree, 'machinery-fuel-type', 'Diesel');
    await typeInto(tree, 'e.g. 90', '90');
    await press(buttonWithText(tree.root, 'Add machinery'));

    expect(bodiesOf(calls, 'POST')).toEqual([
      { farmId: FARM_ID, category: 'MACHINERY', name: 'Mini Tractor', serviceIntervalDays: 90, fuelType: 'Diesel' },
    ]);
  });

  it('Add Machinery: fuel "Other" reveals the fuel text input and sends what was typed', async () => {
    const calls = stubWorld({ catalog: LISTS });
    const tree = await mount(<AddMachineryScreen onNavigateBack={vi.fn()} />);

    await choose(tree, 'machinery-name', 'Power Tiller');
    await choose(tree, 'machinery-fuel-type', 'Other');
    await typeInto(tree, 'e.g. Diesel', 'Biodiesel');
    await typeInto(tree, 'e.g. 90', '90');
    await press(buttonWithText(tree.root, 'Add machinery'));

    expect(bodiesOf(calls, 'POST')).toEqual([
      { farmId: FARM_ID, category: 'MACHINERY', name: 'Power Tiller', serviceIntervalDays: 90, fuelType: 'Biodiesel' },
    ]);
  });

  it('Add Machinery: when both lists fail to load the old text inputs are shown and what is typed is sent', async () => {
    const calls = stubWorld({ catalog: {} });
    const tree = await mount(<AddMachineryScreen onNavigateBack={vi.fn()} />);

    await typeInto(tree, 'e.g. Mini Tractor — Mahindra Jivo', 'Rotavator');
    await typeInto(tree, 'e.g. Diesel', 'Electric');
    await typeInto(tree, 'e.g. 90', '90');
    await press(buttonWithText(tree.root, 'Add machinery'));

    expect(bodiesOf(calls, 'POST')).toEqual([
      { farmId: FARM_ID, category: 'MACHINERY', name: 'Rotavator', serviceIntervalDays: 90, fuelType: 'Electric' },
    ]);
  });

  it('Edit Machinery: a saved name in the list is preselected and a chosen fuel type is PATCHed in the unchanged body', async () => {
    const calls = stubWorld({
      catalog: LISTS,
      asset: assetResponse({
        category: 'MACHINERY',
        name: 'Power Tiller',
        makeModel: 'VST Shakti MX 130',
        fuelType: null,
        serviceIntervalDays: 90,
      }),
    });
    const tree = await mount(<EditMachineryScreen machinery={{ id: ASSET_ID }} onNavigateBack={vi.fn()} />);

    expect(boxText(tree, 'machinery-name')).toBe('Power Tiller');
    expect(boxText(tree, 'machinery-fuel-type')).toBe('Choose fuel type');
    await choose(tree, 'machinery-fuel-type', 'Diesel');
    await press(buttonWithText(tree.root, 'Save changes'));

    expect(bodiesOf(calls, 'PATCH')).toEqual([
      {
        name: 'Power Tiller',
        makeModel: 'VST Shakti MX 130',
        fuelType: 'Diesel',
        purchasedOn: null,
        serviceIntervalDays: 90,
      },
    ]);
  });
});
