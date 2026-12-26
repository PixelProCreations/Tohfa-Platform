/**
 * Item 7: animal dates could not be changed on Android. EditAnimalScreen (date of birth, purchase date) and
 * SaleTransferCullScreen (event date) opened `Alert.prompt`, which exists only on iOS — on Android the tap
 * did nothing. Typed text on iOS was also not checked: "abc" became today's date (Sale/Transfer/Cull) or
 * "NaN-NaN-NaN" (Edit Animal).
 *
 * Both screens now use the calendar Register Animal already has (animalForm/DatePickerModal), which works
 * on both platforms and can only produce real calendar dates; a date string that is not a real date is
 * refused instead of being sent.
 *
 * Runs as Android: `Alert` has no `prompt`, exactly as on an Android phone. Real api client, `fetch`
 * stubbed (same approach as catalog_animal_form.test.tsx).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  // Android: Alert.prompt does not exist.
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
import type { AnimalResponse } from '../api/livestock';
import { clearCatalogOptionsCache } from '../screens/farm/catalogOptions/useCatalogOptions';
import { EditAnimalScreen } from '../screens/farm/livestock/EditAnimalScreen';
import { SaleTransferCullScreen } from '../screens/farm/livestock/SaleTransferCullScreen';
import { formatDisplayDate, parseDisplayDateStrict } from '../screens/farm/livestock/animalForm/model';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ANIMAL_ID = '44444444-0000-4000-8000-000000000001';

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

interface Captured {
  url: string;
  method: string;
  body: unknown;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function stubServer(saved: AnimalResponse = animal()): Captured[] {
  const calls: Captured[] = [];
  global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });
    if (url.includes('/catalog-options')) return jsonResponse({ items: [] });
    if (url.includes('/lifecycle-events')) return jsonResponse({ id: ANIMAL_ID, lifecycleStatus: 'SOLD' }, 201);
    if (method === 'GET') return jsonResponse(saved);
    return jsonResponse({ ...saved, ...(body as object) });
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

/** The date box showing `value` (a TouchableOpacity whose only text is the date). */
function dateBox(tree: renderer.ReactTestRenderer, value: string): ReactTestInstance {
  return tree.root.find((n) => isType(n, 'TouchableOpacity') && textOf(n) === value);
}

function openCalendar(tree: renderer.ReactTestRenderer): ReactTestInstance | undefined {
  return tree.root.findAll((n) => isType(n, 'Modal') && n.props.visible === true)[0];
}

async function tap(node: ReactTestInstance): Promise<void> {
  await act(async () => {
    node.props.onPress();
  });
}

async function pickDay(tree: renderer.ReactTestRenderer, day: number): Promise<void> {
  const modal = openCalendar(tree);
  expect(modal, 'calendar should be open').toBeDefined();
  await tap(modal!.find((n) => isType(n, 'TouchableOpacity') && textOf(n) === String(day)));
}

async function applyCalendar(tree: renderer.ReactTestRenderer): Promise<void> {
  const modal = openCalendar(tree)!;
  await tap(
    modal.find((n) => isType(n, 'TouchableOpacity') && textOf(n) === t('farmer.farmDiary.list.applyDateButton')),
  );
}

async function pressByLabel(tree: renderer.ReactTestRenderer, label: string): Promise<void> {
  await tap(tree.root.find((n) => isType(n, 'TouchableOpacity') && n.props.accessibilityLabel === label));
  await settle();
}

beforeEach(() => {
  vi.restoreAllMocks();
  clearCatalogOptionsCache();
  setAccessToken('token-farmer-test');
  setLocale('en');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Edit animal on Android: dates are picked from a calendar', () => {
  it('tapping Date of birth opens the calendar; the picked day is shown and saved', async () => {
    const calls = stubServer();
    const tree = await mount(<EditAnimalScreen initialAnimal={{ id: ANIMAL_ID }} onSave={vi.fn()} />);

    await tap(dateBox(tree, '10 Feb 2024'));
    expect(openCalendar(tree)).toBeDefined();
    await pickDay(tree, 15);
    await applyCalendar(tree);

    expect(openCalendar(tree)).toBeUndefined();
    expect(dateBox(tree, '15 Feb 2024')).toBeDefined();

    await pressByLabel(tree, t('farmer.fmb.edit.save'));
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.body).toMatchObject({ dateOfBirth: '2024-02-15' });
  });

  it('tapping Purchase date opens the calendar; a day in another month is saved', async () => {
    const calls = stubServer(animal({ source: 'PURCHASED', purchasedOn: '2025-03-01', sourceFarm: 'Hill Farm' }));
    const tree = await mount(<EditAnimalScreen initialAnimal={{ id: ANIMAL_ID }} onSave={vi.fn()} />);

    await tap(dateBox(tree, '01 Mar 2025'));
    const modal = openCalendar(tree)!;
    expect(modal).toBeDefined();
    await tap(modal.find((n) => isType(n, 'TouchableOpacity') && n.props.accessibilityLabel === t('farmer.farmDiary.common.previousMonthLabel')));
    await pickDay(tree, 20);
    await applyCalendar(tree);
    expect(dateBox(tree, '20 Feb 2025')).toBeDefined();

    await pressByLabel(tree, t('farmer.fmb.edit.save'));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({ purchasedOn: '2025-02-20' });
  });

  it('closing the calendar without Apply keeps the old date', async () => {
    const calls = stubServer();
    const tree = await mount(<EditAnimalScreen initialAnimal={{ id: ANIMAL_ID }} onSave={vi.fn()} />);

    await tap(dateBox(tree, '10 Feb 2024'));
    await pickDay(tree, 3);
    await tap(
      openCalendar(tree)!.find((n) => isType(n, 'TouchableOpacity') && textOf(n) === t('farmer.common.cancel')),
    );
    expect(openCalendar(tree)).toBeUndefined();
    expect(dateBox(tree, '10 Feb 2024')).toBeDefined();

    await pressByLabel(tree, t('farmer.fmb.edit.save'));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({ dateOfBirth: '2024-02-10' });
  });
});

describe('Sale / Transfer / Cull on Android: the event date is picked from a calendar', () => {
  it('tapping the date opens the calendar; the picked day is the eventDate sent', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 23, 10, 0, 0));
    const calls = stubServer();
    const tree = await mount(
      <SaleTransferCullScreen animalId={ANIMAL_ID} animalName="Gauri" animalCode="C-77" onSuccess={vi.fn()} />,
    );

    await tap(dateBox(tree, '23 Dec 2026'));
    expect(openCalendar(tree)).toBeDefined();
    await pickDay(tree, 18);
    await applyCalendar(tree);
    expect(dateBox(tree, '18 Dec 2026')).toBeDefined();

    await tap(tree.root.find((n) => n.props.testID === 'saleTransferCull.submit' && isType(n, 'TouchableOpacity')));
    await settle();
    const post = calls.find((c) => c.url.includes('/lifecycle-events'));
    expect(post?.body).toMatchObject({ eventType: 'SOLD', eventDate: '2026-12-18' });
  });
});

describe('invalid dates are refused, never turned into another date', () => {
  it('parseDisplayDateStrict accepts only real calendar dates in the form format', () => {
    expect(parseDisplayDateStrict('10 Feb 2024')?.getDate()).toBe(10);
    expect(parseDisplayDateStrict('29 Feb 2024')?.getMonth()).toBe(1);
    expect(parseDisplayDateStrict('31 Feb 2026')).toBeNull();
    expect(parseDisplayDateStrict('29 Feb 2026')).toBeNull();
    expect(parseDisplayDateStrict('abc')).toBeNull();
    expect(parseDisplayDateStrict('00 Jan 2026')).toBeNull();
    expect(parseDisplayDateStrict('')).toBeNull();
    // Round trip with the calendar's own output.
    const d = new Date(2025, 5, 2);
    expect(parseDisplayDateStrict(formatDisplayDate(d))?.getTime()).toBe(d.getTime());
  });
});
