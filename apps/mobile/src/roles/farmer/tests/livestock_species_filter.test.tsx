/**
 * Livestock list: the "All species" filter is built from the admin-managed
 * LIVESTOCK_SPECIES list (same hook / label helper as the animal form), not a
 * fixed five. Animals store the species CODE, so the filter asks the server
 * for `species=<code>`.
 *
 * Rendered with react-test-renderer against the REAL api client; only `fetch`
 * is stubbed (the stub filters animals by the `species` query like the server).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Modal: 'Modal',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {}, flatten: (s: unknown) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: ({ title }: { title: string }) => React.createElement('EmptyState', null, title),
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));

import { setAccessToken } from '../../../shell/api/client';
import { setLocale } from '../../../i18n/farmer';
import type { CatalogOption } from '../api/catalogOptions';
import type { AnimalResponse } from '../api/livestock';
import { clearCatalogOptionsCache } from '../screens/farm/catalogOptions/useCatalogOptions';
import { LivestockScreen } from '../screens/farm/livestock/LivestockScreen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ── fixtures ─────────────────────────────────────────────────────────────────

function opt(n: number, code: string, name: string, nameTa: string | null = null): CatalogOption {
  return { id: `33333333-0000-4000-8000-00000000000${n}`, kind: 'LIVESTOCK_SPECIES', parentId: null, code, name, nameTa };
}

const MASTER = [opt(1, 'CATTLE', 'Cattle', 'மாடு'), opt(2, 'GOAT', 'Goat'), opt(3, 'RABBIT', 'Rabbit', 'முயல்')];

function animal(id: string, species: string): AnimalResponse {
  return {
    id,
    tag: `T-${id}`,
    name: null,
    species,
    breed: 'Local',
    gender: 'FEMALE',
    dateOfBirth: '2024-02-10',
    source: 'BORN_ON_FARM',
    purchasedOn: null,
    sourceFarm: null,
    organicStatus: 'ORGANIC',
    lifecycleStatus: 'ACTIVE',
    withdrawalUntil: null,
    notes: null,
    createdAt: '2024-02-10T00:00:00.000Z',
    updatedAt: null,
  };
}

const ANIMALS = [animal('a1', 'CATTLE'), animal('a2', 'RABBIT'), animal('a3', 'GUINEA_FOWL')];

// ── helpers ──────────────────────────────────────────────────────────────────

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

/** Returns the `species` query value of every animals request, in order. */
function stubServer(opts: { speciesFails?: boolean; speciesItems?: CatalogOption[] } = {}): (string | null)[] {
  const animalQueries: (string | null)[] = [];
  global.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/catalog-options')) {
      return opts.speciesFails
        ? jsonResponse({ type: 'about:blank', title: 'Server error', status: 500, code: 'INTERNAL' }, 500)
        : jsonResponse({ items: opts.speciesItems ?? MASTER });
    }
    const species = new URL(url).searchParams.get('species');
    animalQueries.push(species);
    const items = species === null ? ANIMALS : ANIMALS.filter((a) => a.species === species);
    return jsonResponse({ items, page: { nextCursor: null, hasMore: false } });
  }) as typeof fetch;
  return animalQueries;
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
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function mount(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(React.createElement(LivestockScreen, {}));
  });
  await settle();
  return tree;
}

function modalOf(tree: renderer.ReactTestRenderer): ReactTestInstance {
  return tree.root.find((n) => isType(n, 'Modal'));
}

/** Labels of the species rows in the filter modal, in order. */
function optionRows(tree: renderer.ReactTestRenderer): ReactTestInstance[] {
  return modalOf(tree).findAll(
    (n) => isType(n, 'TouchableOpacity') && String(n.props.testID ?? '').startsWith('livestock-species-option-'),
  );
}

function optionLabels(tree: renderer.ReactTestRenderer): string[] {
  return optionRows(tree).map(textOf);
}

async function pickSpecies(tree: renderer.ReactTestRenderer, label: string): Promise<void> {
  const row = optionRows(tree).find((n) => textOf(n) === label);
  if (!row) throw new Error(`no species option labelled ${label}`);
  await act(async () => {
    row.props.onPress();
  });
  await settle();
}

function pillText(tree: renderer.ReactTestRenderer): string {
  return textOf(tree.root.find((n) => isType(n, 'TouchableOpacity') && n.props.testID === 'livestock-species-filter'));
}

function allText(tree: renderer.ReactTestRenderer): string {
  return textOf(tree.root);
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

describe('Livestock list species filter from the admin master list', () => {
  it('lists All species + every master species, including an admin-added one, and filters by its code', async () => {
    const queries = stubServer();
    const tree = await mount();

    // Rabbit is not one of the old fixed five. GUINEA_FOWL is on an animal but retired: it comes last.
    expect(optionLabels(tree)).toEqual(['All species', 'Cattle', 'Goat', 'Rabbit', 'Guinea Fowl']);

    await pickSpecies(tree, 'Rabbit');
    expect(queries[queries.length - 1]).toBe('RABBIT');
    expect(pillText(tree)).toBe('Rabbit');
    expect(allText(tree)).toContain('Rabbit');

    await pickSpecies(tree, 'All species');
    expect(queries[queries.length - 1]).toBeNull();
    expect(pillText(tree)).toBe('All species');
  });

  it('a retired species still on an animal stays in the list and stays filterable, even after filtering to it', async () => {
    const queries = stubServer();
    const tree = await mount();
    expect(optionLabels(tree)).toContain('Guinea Fowl');

    await pickSpecies(tree, 'Guinea Fowl');
    expect(queries[queries.length - 1]).toBe('GUINEA_FOWL');
    // Only the filtered animals are loaded now; the option must not vanish.
    expect(optionLabels(tree)).toContain('Guinea Fowl');
    expect(pillText(tree)).toBe('Guinea Fowl');
  });

  it('falls back to exactly the fixed five when the list cannot be loaded', async () => {
    const queries = stubServer({ speciesFails: true });
    const tree = await mount();
    expect(optionLabels(tree)).toEqual(['All species', 'Cattle', 'Buffalo', 'Goat', 'Poultry', 'Sheep']);

    await pickSpecies(tree, 'Poultry');
    expect(queries[queries.length - 1]).toBe('POULTRY');
  });

  it('falls back to the fixed five when the master list is empty', async () => {
    stubServer({ speciesItems: [] });
    const tree = await mount();
    expect(optionLabels(tree)).toEqual(['All species', 'Cattle', 'Buffalo', 'Goat', 'Poultry', 'Sheep']);
  });

  it('shows the Tamil name when the app is in Tamil and one exists, else the name', async () => {
    setLocale('ta');
    stubServer();
    const tree = await mount();
    const labels = optionLabels(tree);
    expect(labels).toContain('மாடு');
    expect(labels).toContain('முயல்');
    expect(labels).toContain('Goat'); // no Tamil name entered
    expect(labels).not.toContain('Cattle');
  });
});
