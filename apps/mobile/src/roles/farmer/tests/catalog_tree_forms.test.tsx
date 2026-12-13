/**
 * Add / Edit tree planting with the admin-managed PLANT_TYPE list: the
 * "Species / Tree Name" field is a dropdown with "Other" typed text. The
 * planting still stores free text (`speciesName`), so each test asserts the
 * WHOLE request body: its shape is what the screens sent before the list.
 *
 * The other tree-planting behaviour (validation, idempotency, fallback input)
 * is covered by tree_plantings.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Alert: { alert: vi.fn() },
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
import { setLocale, t } from '../../../i18n/farmer';
import type { CatalogOption } from '../api/catalogOptions';
import type { TreePlantingResponse } from '../api/treePlantings';
import { clearCatalogOptionsCache } from '../screens/farm/catalogOptions/useCatalogOptions';
import { AddPlantingScreen } from '../screens/farm/crops/AddPlantingScreen';
import { EditPlantingScreen } from '../screens/farm/crops/EditPlantingScreen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PLANT_TYPES: CatalogOption[] = [
  { id: '55555555-0000-4000-8000-000000000001', kind: 'PLANT_TYPE', parentId: null, code: 'JACKFRUIT', name: 'Jackfruit', nameTa: 'பலா' },
  { id: '55555555-0000-4000-8000-000000000002', kind: 'PLANT_TYPE', parentId: null, code: 'SILVER_OAK', name: 'Silver Oak', nameTa: null },
];

const PLANTING_ID = '80000000-0000-4000-8000-0000000000bb';

function planting(overrides: Partial<TreePlantingResponse> = {}): TreePlantingResponse {
  return {
    id: PLANTING_ID,
    farmerId: '70000000-0000-4000-8000-000000000001',
    farmId: null,
    plotId: null,
    speciesName: 'Jackfruit',
    treeCount: 3,
    plantedOn: null,
    zoneName: null,
    purpose: null,
    notes: null,
    createdAt: '2022-03-05T10:00:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

interface Captured {
  url: string;
  method: string;
  body: unknown;
}

function stubServer(saved: TreePlantingResponse = planting()): Captured[] {
  const calls: Captured[] = [];
  global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.includes('/catalog-options')) return jsonResponse({ items: PLANT_TYPES });
    if (method === 'GET') return jsonResponse(saved);
    return jsonResponse(saved, method === 'POST' ? 201 : 200);
  }) as typeof fetch;
  return calls;
}

function isType(node: ReactTestInstance, name: string): boolean {
  return (node.type as unknown) === name;
}

function textOf(node: ReactTestInstance): string {
  return node
    .findAll((n) => isType(n, 'Text'))
    .map((n) => n.children.filter((c) => typeof c === 'string').join(''))
    .join('');
}

async function settle(): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function mount(element: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  await settle();
  return tree;
}

function box(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  return tree.root.find((n) => isType(n, 'TouchableOpacity') && n.props.testID === id);
}

async function choose(tree: renderer.ReactTestRenderer, id: string, label: string): Promise<void> {
  await act(async () => {
    box(tree, id).props.onPress();
  });
  const modal = tree.root.find((n) => isType(n, 'Modal') && n.props.visible === true);
  const row = modal.find((n) => isType(n, 'TouchableOpacity') && textOf(n) === label);
  await act(async () => {
    row.props.onPress();
  });
}

function input(tree: renderer.ReactTestRenderer, placeholder: string): ReactTestInstance | undefined {
  return tree.root.findAll((n) => isType(n, 'TextInput') && n.props.placeholder === placeholder)[0];
}

function button(tree: renderer.ReactTestRenderer, label: string): ReactTestInstance {
  const matches = tree.root.findAll((n) => isType(n, 'TouchableOpacity') && textOf(n) === label);
  const last = matches[matches.length - 1];
  if (!last) throw new Error(`no button "${label}"`);
  return last;
}

beforeEach(() => {
  vi.restoreAllMocks();
  clearCatalogOptionsCache();
  setAccessToken('token-farmer-test');
  setLocale('en');
});

afterEach(() => {
  setAccessToken(null);
  setLocale('en');
});

describe('Add planting: tree / plant type from the admin list', () => {
  it('lists the plant types plus Other; the chosen name is sent as speciesName in the unchanged POST body', async () => {
    const calls = stubServer();
    const tree = await mount(<AddPlantingScreen onNavigateBack={vi.fn()} />);

    expect(calls[0]?.url).toContain('/farmers/me/catalog-options?kind=PLANT_TYPE');
    expect(textOf(box(tree, 'add-planting-species'))).toBe(t('farmer.catalog.choose.plantType'));
    await choose(tree, 'add-planting-species', 'Jackfruit');
    await act(async () => {
      input(tree, 'e.g. 12')?.props.onChangeText('5');
    });
    await act(async () => {
      button(tree, 'Add planting').props.onPress();
    });
    await settle();

    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]?.url).toContain('/v1/farmers/me/tree-plantings');
    expect(posts[0]?.body).toEqual({ speciesName: 'Jackfruit', treeCount: 5 });
  });

  it('"Other" reveals the old species input (max 200) and the typed name is sent', async () => {
    const calls = stubServer();
    const tree = await mount(<AddPlantingScreen onNavigateBack={vi.fn()} />);
    expect(input(tree, 'e.g. Silver Oak / Guava')).toBeUndefined();

    await choose(tree, 'add-planting-species', t('farmer.catalog.other'));
    const typed = input(tree, 'e.g. Silver Oak / Guava');
    expect(typed?.props.maxLength).toBe(200);
    await act(async () => {
      typed?.props.onChangeText(' Teak ');
      input(tree, 'e.g. 12')?.props.onChangeText('2');
    });
    await act(async () => {
      button(tree, 'Add planting').props.onPress();
    });
    await settle();

    expect(calls.filter((c) => c.method === 'POST')[0]?.body).toEqual({ speciesName: 'Teak', treeCount: 2 });
  });
});

describe('Edit planting: saved plant type survives the list', () => {
  it('a saved name not in the list preselects Other with the text; PATCH body unchanged', async () => {
    const calls = stubServer(planting({ speciesName: 'Teak' }));
    const tree = await mount(
      <EditPlantingScreen planting={{ id: PLANTING_ID, plantedDate: '' } as never} onNavigateBack={vi.fn()} />,
    );

    // The record loads first; the list is asked for only once the form shows.
    expect(calls[0]?.url).toContain(`/v1/farmers/me/tree-plantings/${PLANTING_ID}`);
    expect(textOf(box(tree, 'edit-planting-species'))).toBe(t('farmer.catalog.other'));
    expect(input(tree, 'e.g. Silver Oak')?.props.value).toBe('Teak');

    await act(async () => {
      button(tree, 'Save changes').props.onPress();
    });
    await settle();
    const patches = calls.filter((c) => c.method === 'PATCH');
    expect(patches).toHaveLength(1);
    expect(patches[0]?.body).toEqual({ speciesName: 'Teak', treeCount: 3, plantedOn: null, zoneName: null, purpose: null });
  });

  it('a listed saved name is preselected and choosing another sends it', async () => {
    const calls = stubServer(planting({ speciesName: 'Jackfruit' }));
    const tree = await mount(
      <EditPlantingScreen planting={{ id: PLANTING_ID, plantedDate: '' } as never} onNavigateBack={vi.fn()} />,
    );
    expect(textOf(box(tree, 'edit-planting-species'))).toBe('Jackfruit');
    await choose(tree, 'edit-planting-species', 'Silver Oak');
    await act(async () => {
      button(tree, 'Save changes').props.onPress();
    });
    await settle();
    expect(calls.filter((c) => c.method === 'PATCH')[0]?.body).toEqual({
      speciesName: 'Silver Oak',
      treeCount: 3,
      plantedOn: null,
      zoneName: null,
      purpose: null,
    });
  });
});
