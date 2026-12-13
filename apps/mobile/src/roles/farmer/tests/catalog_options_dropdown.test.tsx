/**
 * Admin-managed master lists in the farmer app: the API wrapper
 * (GET /farmers/me/catalog-options), the cached load hook, the pure selection
 * rules, and the reusable CatalogDropdown field.
 *
 * The dropdown is rendered with react-test-renderer against the REAL api
 * client; only `fetch` is stubbed, so the tests prove the request it sends and
 * what it hands the form.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { useState } from 'react';
import * as fs from 'node:fs';
import * as path from 'node:path';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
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

vi.mock('@tohfa/mobile-ui', () => ({
  appAlert: vi.fn(),
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));

import { setAccessToken } from '../../../shell/api/client';
import { en, setLocale, t } from '../../../i18n/farmer';
import taCatalogue from '../../../i18n/farmer.ta.json';
import { listCatalogOptions, type CatalogOption, type CatalogOptionKind } from '../api/catalogOptions';
import { CatalogDropdown, type CatalogDropdownProps } from '../screens/farm/catalogOptions/CatalogDropdown';
import {
  catalogOptionLabel,
  findCatalogOption,
  resolveCatalogSelection,
  titleCaseCode,
} from '../screens/farm/catalogOptions/catalogDropdownModel';
import { clearCatalogOptionsCache, loadCatalogOptions } from '../screens/farm/catalogOptions/useCatalogOptions';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ── helpers ──────────────────────────────────────────────────────────────────

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

const SERVER_ERROR = { type: 'about:blank', title: 'Server error', status: 500, code: 'INTERNAL' };

function option(id: string, kind: CatalogOptionKind, code: string, name: string, nameTa: string | null = null): CatalogOption {
  return { id, kind, parentId: null, code, name, nameTa };
}

const TOOLS: CatalogOption[] = [
  option('11111111-0000-4000-8000-000000000001', 'TOOL', 'PRUNING_SHEARS', 'Pruning Shears', 'கத்தரிக்கோல்'),
  option('11111111-0000-4000-8000-000000000002', 'TOOL', 'SICKLE', 'Sickle'),
];

const SPECIES: CatalogOption[] = [
  option('22222222-0000-4000-8000-000000000001', 'LIVESTOCK_SPECIES', 'CATTLE', 'Cattle'),
  option('22222222-0000-4000-8000-000000000002', 'LIVESTOCK_SPECIES', 'RABBIT', 'Rabbit'),
];

interface Captured {
  url: string;
  method: string;
}

/** `respond` gets the request URL; every request is recorded. */
function stubFetch(respond: (url: string) => Response): Captured[] {
  const calls: Captured[] = [];
  global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? 'GET' });
    return respond(String(input));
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
  return tree;
}

const BOX = 'dd';
const TYPED_PLACEHOLDER = 'e.g. Pruning Shears';

function box(tree: renderer.ReactTestRenderer): ReactTestInstance {
  return tree.root.find((n) => isType(n, 'TouchableOpacity') && n.props.testID === BOX);
}

function boxText(tree: renderer.ReactTestRenderer): string {
  return textOf(box(tree));
}

function typedInput(tree: renderer.ReactTestRenderer): ReactTestInstance | undefined {
  return tree.root.findAll((n) => isType(n, 'TextInput') && n.props.placeholder === TYPED_PLACEHOLDER)[0];
}

/** The picker rows currently on screen (the picker renders only while open). */
function pickerRows(tree: renderer.ReactTestRenderer): string[] {
  const modal = tree.root.findAll((n) => isType(n, 'Modal'))[0];
  if (!modal) return [];
  return modal.findAll((n) => isType(n, 'TouchableOpacity')).map(textOf).filter((label) => label !== '');
}

async function openPicker(tree: renderer.ReactTestRenderer): Promise<void> {
  await act(async () => {
    box(tree).props.onPress();
  });
}

async function pickRow(tree: renderer.ReactTestRenderer, label: string): Promise<void> {
  const modal = tree.root.find((n) => isType(n, 'Modal'));
  const row = modal.find((n) => isType(n, 'TouchableOpacity') && textOf(n) === label);
  await act(async () => {
    row.props.onPress();
  });
}

/** A form holding one value, the way the farmer forms do. */
function Harness({
  initial = '',
  onValue,
  ...props
}: Partial<CatalogDropdownProps> & { initial?: string; onValue: (v: string) => void }): React.JSX.Element {
  const [value, setValue] = useState(initial);
  return (
    <CatalogDropdown
      kind="TOOL"
      title="Choose tool"
      renderInput={({ value: v, onChangeText }) => (
        <TextInputHost value={v} onChangeText={onChangeText} placeholder={TYPED_PLACEHOLDER} maxLength={160} />
      )}
      boxStyle={{}}
      valueTextStyle={{}}
      testID={BOX}
      {...props}
      value={value}
      onChange={(v) => {
        setValue(v);
        onValue(v);
      }}
    />
  );
}

function TextInputHost(props: Record<string, unknown>): React.JSX.Element {
  return React.createElement('TextInput', props);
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

// ── API wrapper ──────────────────────────────────────────────────────────────

describe('listCatalogOptions — GET /farmers/me/catalog-options', () => {
  it('sends kind and parentId as query params and returns the items', async () => {
    const calls = stubFetch(() => jsonResponse({ items: TOOLS }));
    const result = await listCatalogOptions('LIVESTOCK_BREED', 'parent-1');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.url).toContain('/v1/farmers/me/catalog-options?kind=LIVESTOCK_BREED&parentId=parent-1');
    expect(result.items.map((o) => o.name)).toEqual(['Pruning Shears', 'Sickle']);
  });

  it('omits parentId when there is none', async () => {
    const calls = stubFetch(() => jsonResponse({ items: [] }));
    await listCatalogOptions('FUEL_TYPE');
    expect(calls[0]?.url).toMatch(/\/farmers\/me\/catalog-options\?kind=FUEL_TYPE$/);
  });

  it('a body without an items array is a failed load, not an empty list', async () => {
    stubFetch(() => jsonResponse({ id: 'something-else' }));
    await expect(listCatalogOptions('TOOL')).rejects.toThrow();
  });
});

describe('loadCatalogOptions cache', () => {
  it('reuses a loaded list and shares one request between concurrent callers', async () => {
    const calls = stubFetch(() => jsonResponse({ items: TOOLS }));
    const [a, b] = await Promise.all([loadCatalogOptions('TOOL'), loadCatalogOptions('TOOL')]);
    await loadCatalogOptions('TOOL');
    expect(a).toEqual(b);
    expect(calls).toHaveLength(1);
  });

  it('never caches a failed load, and keys lists by parent', async () => {
    let fail = true;
    const calls = stubFetch(() => (fail ? jsonResponse(SERVER_ERROR, 500) : jsonResponse({ items: TOOLS })));
    await expect(loadCatalogOptions('TOOL')).rejects.toThrow();
    fail = false;
    await expect(loadCatalogOptions('TOOL')).resolves.toHaveLength(2);
    await loadCatalogOptions('LIVESTOCK_BREED', 'p1');
    await loadCatalogOptions('LIVESTOCK_BREED', 'p2');
    const urls = calls.map((c) => c.url);
    // The shell client retries a 500 itself, so count only after the failure.
    expect(urls.filter((u) => u.includes('parentId=p1'))).toHaveLength(1);
    expect(urls.filter((u) => u.includes('parentId=p2'))).toHaveLength(1);
  });
});

// ── Pure rules ───────────────────────────────────────────────────────────────

describe('catalogDropdownModel', () => {
  const [shears] = TOOLS as [CatalogOption, CatalogOption];

  it('labels an option in Tamil only when the app is Tamil and a Tamil name exists', () => {
    expect(catalogOptionLabel(shears, 'en')).toBe('Pruning Shears');
    expect(catalogOptionLabel(shears, 'ta')).toBe('கத்தரிக்கோல்');
    expect(catalogOptionLabel({ ...shears, nameTa: null }, 'ta')).toBe('Pruning Shears');
  });

  it('matches a saved name ignoring case and spaces, or by Tamil name; codes match exactly', () => {
    expect(findCatalogOption(TOOLS, '  pruning shears ', 'name')?.code).toBe('PRUNING_SHEARS');
    expect(findCatalogOption(TOOLS, 'கத்தரிக்கோல்', 'name')?.code).toBe('PRUNING_SHEARS');
    expect(findCatalogOption(SPECIES, 'RABBIT', 'code')?.name).toBe('Rabbit');
    expect(findCatalogOption(SPECIES, 'rabbit', 'code')).toBeUndefined();
    expect(findCatalogOption(TOOLS, '', 'name')).toBeUndefined();
  });

  it('a saved value not in the list preselects Other; without Other it is "unlisted"', () => {
    const base = { options: TOOLS, field: 'name' as const, otherChosen: false };
    expect(resolveCatalogSelection({ ...base, value: 'Old hoe', allowOther: true })).toEqual({ kind: 'other' });
    expect(resolveCatalogSelection({ ...base, value: 'Old hoe', allowOther: false })).toEqual({ kind: 'unlisted' });
    expect(resolveCatalogSelection({ ...base, value: '', allowOther: true })).toEqual({ kind: 'none' });
    expect(resolveCatalogSelection({ ...base, value: 'Sickle', allowOther: true }).kind).toBe('option');
    // Once Other is picked, typing a listed name keeps the input open.
    expect(resolveCatalogSelection({ ...base, value: 'Sickle', allowOther: true, otherChosen: true })).toEqual({
      kind: 'other',
    });
  });

  it('titleCaseCode turns an admin-added code into a readable label', () => {
    expect(titleCaseCode('GUINEA_FOWL')).toBe('Guinea Fowl');
    expect(titleCaseCode('RABBIT')).toBe('Rabbit');
    expect(titleCaseCode('Guinea Fowl')).toBe('Guinea Fowl');
  });
});

// ── CatalogDropdown ──────────────────────────────────────────────────────────

describe('CatalogDropdown', () => {
  it('lists the options, then Other, and hands the form the chosen option name', async () => {
    const calls = stubFetch(() => jsonResponse({ items: TOOLS }));
    const onValue = vi.fn();
    const tree = await mount(<Harness onValue={onValue} />);

    expect(calls[0]?.url).toContain('/farmers/me/catalog-options?kind=TOOL');
    expect(boxText(tree)).toBe('Choose tool');
    expect(typedInput(tree)).toBeUndefined();

    await openPicker(tree);
    expect(pickerRows(tree)).toEqual(['Pruning Shears', 'Sickle', t('farmer.catalog.other')]);
    await pickRow(tree, 'Sickle');

    expect(onValue).toHaveBeenLastCalledWith('Sickle');
    expect(boxText(tree)).toBe('Sickle');
    expect(pickerRows(tree)).toEqual([]);
  });

  it('shows the Tamil names when the app language is Tamil (English name still sent)', async () => {
    setLocale('ta');
    stubFetch(() => jsonResponse({ items: TOOLS }));
    const onValue = vi.fn();
    const tree = await mount(<Harness onValue={onValue} />);
    await openPicker(tree);
    expect(pickerRows(tree)).toEqual(['கத்தரிக்கோல்', 'Sickle', t('farmer.catalog.other')]);
    await pickRow(tree, 'கத்தரிக்கோல்');
    expect(onValue).toHaveBeenLastCalledWith('Pruning Shears');
  });

  it('"Other" reveals the form\'s text input (same max length) and sends the typed text', async () => {
    stubFetch(() => jsonResponse({ items: TOOLS }));
    const onValue = vi.fn();
    const tree = await mount(<Harness onValue={onValue} initial="Sickle" />);

    await openPicker(tree);
    await pickRow(tree, t('farmer.catalog.other'));
    // Switching from a listed option starts the typed value empty.
    expect(onValue).toHaveBeenLastCalledWith('');
    const input = typedInput(tree);
    expect(input).toBeDefined();
    expect(input?.props.maxLength).toBe(160);
    expect(boxText(tree)).toBe(t('farmer.catalog.other'));

    await act(async () => {
      input?.props.onChangeText('Sickle');
    });
    // Typing a listed name after choosing Other keeps the input on screen.
    expect(typedInput(tree)).toBeDefined();
    await act(async () => {
      typedInput(tree)?.props.onChangeText('My own sickle');
    });
    expect(onValue).toHaveBeenLastCalledWith('My own sickle');
  });

  it('editing a record whose saved text is not listed preselects Other with that text', async () => {
    stubFetch(() => jsonResponse({ items: TOOLS }));
    const onValue = vi.fn();
    const tree = await mount(<Harness onValue={onValue} initial="Grandfather's hoe" />);

    expect(boxText(tree)).toBe(t('farmer.catalog.other'));
    expect(typedInput(tree)?.props.value).toBe("Grandfather's hoe");
    expect(onValue).not.toHaveBeenCalled();
  });

  it('a list without Other (animal species) offers no Other and sends the option code', async () => {
    stubFetch(() => jsonResponse({ items: SPECIES }));
    const onValue = vi.fn();
    const tree = await mount(
      <Harness onValue={onValue} initial="CATTLE" kind="LIVESTOCK_SPECIES" allowOther={false} valueField="code" />,
    );
    expect(boxText(tree)).toBe('Cattle');
    await openPicker(tree);
    expect(pickerRows(tree)).toEqual(['Cattle', 'Rabbit']);
    await pickRow(tree, 'Rabbit');
    expect(onValue).toHaveBeenLastCalledWith('RABBIT');
  });

  it('when the list cannot be loaded it falls back to the old text input with a Retry that reloads', async () => {
    let fail = true;
    const calls = stubFetch(() => (fail ? jsonResponse(SERVER_ERROR, 500) : jsonResponse({ items: TOOLS })));
    const onValue = vi.fn();
    const tree = await mount(<Harness onValue={onValue} />);

    expect(tree.root.findAll((n) => isType(n, 'TouchableOpacity') && n.props.testID === BOX)).toHaveLength(0);
    const input = typedInput(tree);
    expect(input).toBeDefined();
    await act(async () => {
      input?.props.onChangeText('Spade');
    });
    expect(onValue).toHaveBeenLastCalledWith('Spade');
    expect(textOf(tree.root)).toContain(t('farmer.catalog.loadErrorTypeInstead'));

    const before = calls.length;
    fail = false;
    const retry = tree.root.find((n) => isType(n, 'TouchableOpacity') && n.props.testID === `${BOX}-retry`);
    expect(textOf(retry)).toBe(t('farmer.common.retry'));
    await act(async () => {
      retry.props.onPress();
    });
    await settle();
    expect(calls.length).toBe(before + 1);
    // Back as a dropdown; the typed value is not in the list, so it stays as Other.
    expect(boxText(tree)).toBe(t('farmer.catalog.other'));
    expect(typedInput(tree)?.props.value).toBe('Spade');
  });

  it('an empty list is the old text input with no error and no Retry', async () => {
    stubFetch(() => jsonResponse({ items: [] }));
    const tree = await mount(<Harness onValue={vi.fn()} />);
    expect(typedInput(tree)).toBeDefined();
    expect(tree.root.findAll((n) => n.props.testID === `${BOX}-retry`)).toHaveLength(0);
    expect(textOf(tree.root)).not.toContain(t('farmer.catalog.loadErrorTypeInstead'));
  });

  it('with a fixed fallback list (animal species) a failed load shows that list plus Retry', async () => {
    stubFetch(() => jsonResponse(SERVER_ERROR, 500));
    const onValue = vi.fn();
    const fallback = [
      option('fallback-CATTLE', 'LIVESTOCK_SPECIES', 'CATTLE', 'Cattle'),
      option('fallback-GOAT', 'LIVESTOCK_SPECIES', 'GOAT', 'Goat'),
    ];
    const tree = await mount(
      <Harness
        onValue={onValue}
        initial="CATTLE"
        kind="LIVESTOCK_SPECIES"
        allowOther={false}
        valueField="code"
        fallbackOptions={fallback}
      />,
    );
    expect(boxText(tree)).toBe('Cattle');
    expect(textOf(tree.root)).toContain(t('farmer.catalog.loadErrorFallbackList'));
    expect(tree.root.findAll((n) => isType(n, 'TouchableOpacity') && n.props.testID === `${BOX}-retry`)).toHaveLength(1);
    await openPicker(tree);
    expect(pickerRows(tree)).toEqual(['Cattle', 'Goat']);
    await pickRow(tree, 'Goat');
    expect(onValue).toHaveBeenLastCalledWith('GOAT');
  });

  it('disabled (no parent yet) is the plain text input and sends no request', async () => {
    const calls = stubFetch(() => jsonResponse({ items: TOOLS }));
    const tree = await mount(<Harness onValue={vi.fn()} kind="LIVESTOCK_BREED" enabled={false} />);
    expect(calls).toHaveLength(0);
    expect(typedInput(tree)).toBeDefined();
  });
});

// ── i18n + style guards ──────────────────────────────────────────────────────

describe('catalog dropdown guards', () => {
  const NEW_KEYS = [
    'farmer.catalog.other',
    'farmer.catalog.loading',
    'farmer.catalog.loadErrorTypeInstead',
    'farmer.catalog.loadErrorFallbackList',
    'farmer.catalog.choose.breed',
    'farmer.catalog.choose.plantType',
    'farmer.catalog.choose.tool',
    'farmer.catalog.choose.equipment',
    'farmer.catalog.choose.machinery',
    'farmer.catalog.choose.fuelType',
  ];

  it('every new string exists, non-empty, in both English and Tamil', () => {
    const ta = taCatalogue as Record<string, string>;
    for (const key of NEW_KEYS) {
      expect((en as Record<string, string>)[key], `en ${key}`).toBeTruthy();
      expect(ta[key], `ta ${key}`).toBeTruthy();
      expect(ta[key], `ta ${key} is translated`).not.toBe((en as Record<string, string>)[key]);
    }
  });

  it('the new files carry no hex colours, numeric layout literals or inline English', () => {
    const dir = path.resolve(__dirname, '../screens/farm/catalogOptions');
    const files = ['CatalogDropdown.tsx', 'catalogDropdownModel.ts', 'useCatalogOptions.ts'].map((f) => path.join(dir, f));
    files.push(path.resolve(__dirname, '../api/catalogOptions.ts'));
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src, file).not.toMatch(
        /\b(padding(?:Top|Bottom|Left|Right|Horizontal|Vertical)?|margin(?:Top|Bottom|Left|Right|Horizontal|Vertical)?|gap|rowGap|columnGap|borderRadius|fontSize)\s*:\s*-?\d+/,
      );
    }
    const component = fs.readFileSync(path.join(dir, 'CatalogDropdown.tsx'), 'utf8');
    // Every rendered <Text> child is an expression, never a literal word.
    expect(component).not.toMatch(/<Text[^>]*>\s*[A-Za-z]/);
  });
});
