/**
 * Register / Edit animal with the admin-managed lists:
 *  - "Animal type" is the LIVESTOCK_SPECIES list, with NO "Other"; the request
 *    carries the option's code (admin-added species included). If the list
 *    cannot be loaded the form's old fixed five-species list is used.
 *  - "Breed" is the LIVESTOCK_BREED list of the chosen species (parentId =
 *    species option id) with "Other" typed text; picking another species
 *    clears the breed.
 * The request bodies keep exactly their old shape (breed stays free text).
 *
 * Rendered with react-test-renderer against the REAL api client; only `fetch`
 * is stubbed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Modal: 'Modal',
  Platform: { OS: 'android', Version: 0, select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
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

vi.mock('@tohfa/mobile-ui', () => ({
  appAlert: vi.fn(),
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));

import { setAccessToken } from '../../../shell/api/client';
import { setLocale, t } from '../../../i18n/farmer';
import type { CatalogOption } from '../api/catalogOptions';
import type { AnimalResponse } from '../api/livestock';
import { clearCatalogOptionsCache } from '../screens/farm/catalogOptions/useCatalogOptions';
import { RegisterAnimalScreen } from '../screens/farm/livestock/RegisterAnimalScreen';
import { EditAnimalScreen } from '../screens/farm/livestock/EditAnimalScreen';
import { af } from '../screens/farm/livestock/animalForm/i18n';
import { speciesFromApi, speciesLabel, speciesToApi } from '../screens/farm/livestock/animalForm/model';
import { welfareSpeciesLabel } from '../screens/farm/livestock/animalRecordView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ── fixtures ─────────────────────────────────────────────────────────────────

const CATTLE_ID = '33333333-0000-4000-8000-000000000001';
const GOAT_ID = '33333333-0000-4000-8000-000000000002';
const RABBIT_ID = '33333333-0000-4000-8000-000000000003';
const ANIMAL_ID = '44444444-0000-4000-8000-000000000001';

function opt(id: string, kind: CatalogOption['kind'], code: string, name: string, parentId: string | null = null): CatalogOption {
  return { id, kind, parentId, code, name, nameTa: null };
}

const SPECIES = [
  opt(CATTLE_ID, 'LIVESTOCK_SPECIES', 'CATTLE', 'Cattle'),
  opt(GOAT_ID, 'LIVESTOCK_SPECIES', 'GOAT', 'Goat'),
  opt(RABBIT_ID, 'LIVESTOCK_SPECIES', 'RABBIT', 'Rabbit'),
];

const BREEDS: Record<string, CatalogOption[]> = {
  [CATTLE_ID]: [
    opt('b-1', 'LIVESTOCK_BREED', 'JERSEY', 'Jersey', CATTLE_ID),
    opt('b-2', 'LIVESTOCK_BREED', 'GIR', 'Gir', CATTLE_ID),
  ],
  [GOAT_ID]: [opt('b-3', 'LIVESTOCK_BREED', 'TELLICHERRY', 'Tellicherry', GOAT_ID)],
  [RABBIT_ID]: [opt('b-4', 'LIVESTOCK_BREED', 'NEW_ZEALAND_WHITE', 'New Zealand White', RABBIT_ID)],
};

function animal(overrides: Partial<AnimalResponse> = {}): AnimalResponse {
  return {
    id: ANIMAL_ID,
    tag: 'C-7',
    name: null,
    species: 'CATTLE',
    breed: 'Jersey',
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
    ...overrides,
  };
}

// ── helpers ──────────────────────────────────────────────────────────────────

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

/** Catalog lists, the animal GET and the create / update writes. */
function stubServer(opts: { speciesFails?: boolean; saved?: AnimalResponse } = {}): Captured[] {
  const calls: Captured[] = [];
  global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });
    if (url.includes('/catalog-options')) {
      const params = new URL(url).searchParams;
      if (params.get('kind') === 'LIVESTOCK_SPECIES') {
        return opts.speciesFails
          ? jsonResponse({ type: 'about:blank', title: 'Server error', status: 500, code: 'INTERNAL' }, 500)
          : jsonResponse({ items: SPECIES });
      }
      return jsonResponse({ items: BREEDS[params.get('parentId') ?? ''] ?? [] });
    }
    if (method === 'GET') return jsonResponse(opts.saved ?? animal());
    return jsonResponse({ ...animal(), ...(body as object) }, method === 'POST' ? 201 : 200);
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

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  return tree.root.find((n) => isType(n, 'TouchableOpacity') && n.props.testID === id);
}

function hasTestId(tree: renderer.ReactTestRenderer, id: string): boolean {
  return tree.root.findAll((n) => n.props.testID === id).length > 0;
}

async function choose(tree: renderer.ReactTestRenderer, field: string, label: string): Promise<void> {
  await act(async () => {
    byTestId(tree, field).props.onPress();
  });
  const modal = tree.root.find((n) => isType(n, 'Modal') && n.props.visible === true);
  const row = modal.find((n) => isType(n, 'TouchableOpacity') && textOf(n) === label);
  await act(async () => {
    row.props.onPress();
  });
  await settle();
}

function pickerRowsAfterOpening(tree: renderer.ReactTestRenderer, field: string): Promise<string[]> {
  return (async () => {
    await act(async () => {
      byTestId(tree, field).props.onPress();
    });
    const modal = tree.root.find((n) => isType(n, 'Modal') && n.props.visible === true);
    const rows = modal.findAll((n) => isType(n, 'TouchableOpacity')).map(textOf).filter((l) => l !== '');
    await act(async () => {
      modal.props.onRequestClose();
    });
    return rows;
  })();
}

const BREED_PLACEHOLDER = (): string => af('field.breedPlaceholder');

function breedInput(tree: renderer.ReactTestRenderer): ReactTestInstance | undefined {
  return tree.root.findAll((n) => isType(n, 'TextInput') && n.props.placeholder === BREED_PLACEHOLDER())[0];
}

async function typeTag(tree: renderer.ReactTestRenderer, tag: string): Promise<void> {
  const input = tree.root.find((n) => isType(n, 'TextInput') && n.props.placeholder === af('register.tagPlaceholder'));
  await act(async () => {
    input.props.onChangeText(tag);
  });
}

async function pressSave(tree: renderer.ReactTestRenderer, label: string): Promise<void> {
  const button = tree.root.find((n) => isType(n, 'TouchableOpacity') && n.props.accessibilityLabel === label);
  await act(async () => {
    button.props.onPress();
  });
  await settle();
}

/** A fixed register form so the expected body is exact. */
const REGISTER_INITIAL = {
  dob: '02 Jun 2025',
  purchaseDate: '01 Jan 2026',
  source: 'purchased' as const,
  organicStatus: 'Transitioning' as const,
};

const REGISTER_BODY_BASE = {
  gender: 'FEMALE',
  dateOfBirth: '2025-06-02',
  source: 'PURCHASED',
  purchasedOn: '2026-01-01',
  organicStatus: 'TRANSITIONING',
};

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

// ── Register ─────────────────────────────────────────────────────────────────

describe('Register animal: animal type and breed from the admin lists', () => {
  it('animal type lists the admin species with NO Other, and an admin-added species is sent as its code', async () => {
    const calls = stubServer();
    const onSave = vi.fn();
    const tree = await mount(<RegisterAnimalScreen initialAnimal={REGISTER_INITIAL} onSave={onSave} />);

    expect(textOf(byTestId(tree, 'animal-species'))).toBe('Cattle');
    expect(await pickerRowsAfterOpening(tree, 'animal-species')).toEqual(['Cattle', 'Goat', 'Rabbit']);

    await choose(tree, 'animal-species', 'Rabbit');
    await typeTag(tree, 'R-1');
    await pressSave(tree, af('register.submit'));

    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]?.url).toContain('/v1/farmers/me/livestock/animals');
    expect(posts[0]?.body).toEqual({ tag: 'R-1', species: 'RABBIT', ...REGISTER_BODY_BASE });
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('breed lists the chosen species\' breeds (parentId) plus Other, and the chosen name is sent', async () => {
    const calls = stubServer();
    const tree = await mount(<RegisterAnimalScreen initialAnimal={REGISTER_INITIAL} onSave={vi.fn()} />);

    expect(calls.some((c) => c.url.includes(`kind=LIVESTOCK_BREED&parentId=${CATTLE_ID}`))).toBe(true);
    expect(textOf(byTestId(tree, 'animal-breed'))).toBe(t('farmer.catalog.choose.breed'));
    expect(await pickerRowsAfterOpening(tree, 'animal-breed')).toEqual(['Jersey', 'Gir', t('farmer.catalog.other')]);

    await choose(tree, 'animal-breed', 'Gir');
    await typeTag(tree, 'C-1');
    await pressSave(tree, af('register.submit'));

    expect(calls.filter((c) => c.method === 'POST')[0]?.body).toEqual({
      tag: 'C-1',
      species: 'CATTLE',
      breed: 'Gir',
      ...REGISTER_BODY_BASE,
    });
  });

  it('changing the species clears the breed and loads the new species\' breeds', async () => {
    const calls = stubServer();
    const tree = await mount(<RegisterAnimalScreen initialAnimal={REGISTER_INITIAL} onSave={vi.fn()} />);
    await choose(tree, 'animal-breed', 'Jersey');
    expect(textOf(byTestId(tree, 'animal-breed'))).toBe('Jersey');

    await choose(tree, 'animal-species', 'Goat');
    expect(calls.some((c) => c.url.includes(`kind=LIVESTOCK_BREED&parentId=${GOAT_ID}`))).toBe(true);
    expect(textOf(byTestId(tree, 'animal-breed'))).toBe(t('farmer.catalog.choose.breed'));
    expect(await pickerRowsAfterOpening(tree, 'animal-breed')).toEqual(['Tellicherry', t('farmer.catalog.other')]);

    await typeTag(tree, 'G-1');
    await pressSave(tree, af('register.submit'));
    // No breed key at all: the old body for "no breed entered".
    expect(calls.filter((c) => c.method === 'POST')[0]?.body).toEqual({ tag: 'G-1', species: 'GOAT', ...REGISTER_BODY_BASE });
  });

  it('breed "Other" reveals the old breed input and sends the typed breed', async () => {
    const calls = stubServer();
    const tree = await mount(<RegisterAnimalScreen initialAnimal={REGISTER_INITIAL} onSave={vi.fn()} />);
    expect(breedInput(tree)).toBeUndefined();

    await choose(tree, 'animal-breed', t('farmer.catalog.other'));
    const input = breedInput(tree);
    expect(input?.props.maxLength).toBe(120);
    await act(async () => {
      input?.props.onChangeText('Jersey cross');
    });
    await typeTag(tree, 'C-2');
    await pressSave(tree, af('register.submit'));

    expect(calls.filter((c) => c.method === 'POST')[0]?.body).toEqual({
      tag: 'C-2',
      species: 'CATTLE',
      breed: 'Jersey cross',
      ...REGISTER_BODY_BASE,
    });
  });

  it('if the species list cannot load: the fixed five-species list with Retry, breed is typed text, form still saves', async () => {
    const calls = stubServer({ speciesFails: true });
    const tree = await mount(<RegisterAnimalScreen initialAnimal={REGISTER_INITIAL} onSave={vi.fn()} />);

    expect(hasTestId(tree, 'animal-species-retry')).toBe(true);
    expect(await pickerRowsAfterOpening(tree, 'animal-species')).toEqual([
      t('farmer.livestock.detail.species.CATTLE'),
      t('farmer.livestock.detail.species.BUFFALO'),
      t('farmer.livestock.detail.species.GOAT'),
      t('farmer.livestock.detail.species.POULTRY'),
      t('farmer.livestock.detail.species.SHEEP'),
    ]);
    await choose(tree, 'animal-species', t('farmer.livestock.detail.species.SHEEP'));

    // No species option -> no breed list request; the old free-text breed field.
    expect(calls.some((c) => c.url.includes('kind=LIVESTOCK_BREED'))).toBe(false);
    await act(async () => {
      breedInput(tree)?.props.onChangeText('Nilgiri');
    });
    await typeTag(tree, 'S-1');
    await pressSave(tree, af('register.submit'));

    expect(calls.filter((c) => c.method === 'POST')[0]?.body).toEqual({
      tag: 'S-1',
      species: 'SHEEP',
      breed: 'Nilgiri',
      ...REGISTER_BODY_BASE,
    });
  });
});

// ── Edit ─────────────────────────────────────────────────────────────────────

describe('Edit animal: saved values survive the lists', () => {
  it('a saved breed not in the list preselects Other with the text; the PATCH body keeps its shape', async () => {
    const calls = stubServer({ saved: animal({ breed: 'Local hill cow' }) });
    const tree = await mount(<EditAnimalScreen initialAnimal={{ id: ANIMAL_ID }} onSave={vi.fn()} />);

    expect(textOf(byTestId(tree, 'animal-species'))).toBe('Cattle');
    expect(textOf(byTestId(tree, 'animal-breed'))).toBe(t('farmer.catalog.other'));
    expect(breedInput(tree)?.props.value).toBe('Local hill cow');

    await pressSave(tree, t('farmer.fmb.edit.save'));
    const patches = calls.filter((c) => c.method === 'PATCH');
    expect(patches).toHaveLength(1);
    expect(patches[0]?.url).toContain(`/v1/farmers/me/livestock/animals/${ANIMAL_ID}`);
    expect(patches[0]?.body).toEqual({
      tag: 'C-7',
      species: 'CATTLE',
      gender: 'FEMALE',
      breed: 'Local hill cow',
      dateOfBirth: '2024-02-10',
      source: 'BORN_ON_FARM',
      purchasedOn: null,
      sourceFarm: null,
      organicStatus: 'ORGANIC',
    });
  });

  it('an animal of an admin-added species keeps its code, and its listed breed is preselected', async () => {
    const calls = stubServer({ saved: animal({ species: 'RABBIT', breed: 'New Zealand White' }) });
    const tree = await mount(<EditAnimalScreen initialAnimal={{ id: ANIMAL_ID }} onSave={vi.fn()} />);

    expect(textOf(byTestId(tree, 'animal-species'))).toBe('Rabbit');
    expect(textOf(byTestId(tree, 'animal-breed'))).toBe('New Zealand White');
    await pressSave(tree, t('farmer.fmb.edit.save'));
    const body = calls.filter((c) => c.method === 'PATCH')[0]?.body as Record<string, unknown>;
    expect(body['species']).toBe('RABBIT');
    expect(body['breed']).toBe('New Zealand White');
  });
});

// ── Species labels for admin-added codes ─────────────────────────────────────

describe('species labels keep working for admin-added species', () => {
  it('form mapping passes admin codes through and labels them in Title Case', () => {
    expect(speciesToApi('Cattle')).toBe('CATTLE');
    expect(speciesToApi('GUINEA_FOWL')).toBe('GUINEA_FOWL');
    expect(speciesToApi('Guinea Fowl')).toBe('GUINEA_FOWL');
    expect(speciesToApi('')).toBe('CATTLE');
    expect(speciesFromApi('CATTLE')).toBe('Cattle');
    expect(speciesFromApi('GUINEA_FOWL')).toBe('GUINEA_FOWL');
    expect(speciesLabel('GUINEA_FOWL')).toBe('Guinea Fowl');
    expect(speciesLabel('Cattle')).toBe(t('farmer.livestock.detail.species.CATTLE'));
    expect(speciesLabel('CATTLE')).toBe(t('farmer.livestock.detail.species.CATTLE'));
  });

  it('the housing welfare sentence falls back to Title Case for an admin species', () => {
    expect(welfareSpeciesLabel('GUINEA_FOWL')).toBe('Guinea Fowl');
    expect(welfareSpeciesLabel('GOAT')).toBe(t('farmer.livestock.detail.housing.welfareSpecies.GOAT' as never));
  });
});
