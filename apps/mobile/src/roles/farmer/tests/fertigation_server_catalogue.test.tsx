/**
 * Log Fertigation reads everything it offers from the server (BR-304..307):
 * approved inputs (GET /inputs), the farmer's own requests and the request
 * form (GET/POST /inputs/suggestions), application methods (catalog options),
 * and the crop's reference values. The app holds NO typed list of its own, so
 * a server with nothing to offer shows an honest empty state, never a
 * made-up input.
 *
 * The screen is rendered with react-test-renderer; only `fetch` is stubbed
 * (routed by URL), so the tests prove the requests the screen sends and what
 * it shows for each answer. The crop picker hook is the one stand-in: it
 * filters a fixture by the `statuses` it is asked for, like the real hook.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import * as fs from 'node:fs';
import * as path from 'node:path';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import type * as CropItemsModule from '../screens/farm/crops/cropItems';

const alertSpy = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: alertSpy },
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {}, flatten: (s: unknown) => s },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('@tohfa/mobile-ui', () => ({
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  appAlert: alertSpy,
}));

interface CropFixture {
  id: string;
  name: string;
  status: 'PLANNED' | 'GROWING';
  [key: string]: unknown;
}
const cropItemsState = vi.hoisted(() => ({
  fixture: [] as CropFixture[],
  statuses: undefined as readonly string[] | undefined,
}));
vi.mock('../screens/farm/crops/cropItems', async (importOriginal) => {
  const actual = await importOriginal<typeof CropItemsModule>();
  return {
    IN_GROUND_CROP_STATUSES: actual.IN_GROUND_CROP_STATUSES,
    // Same contract as the real hook: the default is PLANNED + GROWING, `statuses` narrows it.
    useActiveCropItems: (options?: { statuses?: readonly string[] }) => {
      cropItemsState.statuses = options?.statuses;
      const wanted: readonly string[] = options?.statuses ?? actual.ACTIVE_CROP_STATUSES;
      return {
        items: cropItemsState.fixture.filter((c) => wanted.includes(c.status)),
        loading: false,
        error: null,
        reload: async () => undefined,
      };
    },
  };
});

import { setAccessToken } from '../../../shell/api/client';
import { getLocale, setLocale, t } from '../../../i18n/farmer';
import { LogFertigationScreen } from '../screens/farm/crops/LogFertigationScreen';
import { clearCatalogOptionsCache } from '../screens/farm/catalogOptions/useCatalogOptions';
import type { ApprovedInput } from '../api/inputs';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ── fixtures ────────────────────────────────────────────────────────────────

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

function problem(status: number, code: string, detail?: string): Response {
  return jsonResponse({ type: 'about:blank', title: code, status, code, ...(detail ? { detail } : {}) }, status);
}

function approved(overrides: Partial<ApprovedInput> = {}): ApprovedInput {
  return {
    id: 'in-1',
    code: 'INP-1',
    name: 'Neem Compost',
    category: 'Manure',
    subcategory: null,
    farmingType: null,
    manufacturer: 'Test Maker',
    registrationId: null,
    composition: null,
    applicableCrops: [],
    dosage: '2 kg per plant',
    applicationMethod: 'Drench',
    inputType: 'MANURE',
    defaultUnit: 'KG',
    phiDays: 7,
    nitrogenPct: 1.5,
    phosphorusPct: 0.5,
    potassiumPct: 1,
    status: 'APPROVED',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const LITRE_INPUT = approved({
  id: 'in-litre',
  name: 'Seaweed Tonic',
  inputType: 'BIO_INPUT',
  applicationMethod: 'Foliar spray',
  defaultUnit: 'LITRE',
  phiDays: 14,
  dosage: '3 ml per litre',
});
const BARE_INPUT = approved({
  id: 'in-bare',
  name: 'Plain Mix',
  inputType: null,
  applicationMethod: null,
  defaultUnit: null,
  phiDays: null,
  dosage: null,
  nitrogenPct: null,
  phosphorusPct: null,
  potassiumPct: null,
});
const FULL_INPUT = approved({ id: 'in-full' });

function methodOption(id: string, name: string, nameTa: string | null = null) {
  return { id, kind: 'APPLICATION_METHOD', parentId: null, code: null, name, nameTa };
}
const METHODS = [methodOption('m-1', 'Drench', 'தெளிப்பு'), methodOption('m-2', 'Foliar spray')];

const REFERENCE = {
  soilPhMin: 6,
  soilPhMax: 7.5,
  nKgPerHa: 120,
  pKgPerHa: 60,
  kKgPerHa: 80,
  note: null,
};

const CROP_A: CropFixture = {
  id: '77777777-8888-4444-9999-000000000001',
  name: 'Carrot',
  status: 'GROWING',
  variety: 'Nantes',
  cropType: 'carrot',
  zone: 'Zone 1',
  zoneShort: 'Zone 1',
  area: '1 acre',
  daysOld: 20,
  statusType: 'growing',
  statusDays: 40,
  statusText: '',
  accentColor: '',
};
const CROP_B: CropFixture = { ...CROP_A, id: '77777777-8888-4444-9999-000000000002', name: 'Beans', zone: 'Zone 2' };
const CROP_PLANNED: CropFixture = {
  ...CROP_A,
  id: '77777777-8888-4444-9999-000000000003',
  name: 'Cabbage',
  zone: 'Zone 3',
  status: 'PLANNED',
};

// ── a URL-routed fake server ────────────────────────────────────────────────

type Answer = Response | Promise<Response>;
interface Server {
  inputs: () => Answer;
  suggestions: () => Answer;
  suggestionPost: (body: Record<string, unknown>) => Answer;
  methods: () => Answer;
  reference: (farmCropId: string) => Answer;
  cropInputPost: (body: Record<string, unknown>) => Answer;
}
interface Calls {
  inputs: number;
  suggestions: number;
  methods: number;
  references: string[];
  suggestionPosts: Record<string, unknown>[];
  cropInputPosts: Record<string, unknown>[];
}

let server: Server;
let calls: Calls;

function defaultServer(): Server {
  return {
    inputs: () => jsonResponse({ items: [FULL_INPUT, LITRE_INPUT, BARE_INPUT], page: { nextCursor: null, hasMore: false } }),
    suggestions: () => jsonResponse({ items: [] }),
    suggestionPost: (body) =>
      jsonResponse(
        { id: 'sg-1', code: 'SG-1', name: body['name'], inputType: body['inputType'] ?? null, status: 'PENDING', createdAt: '2026-01-02T00:00:00.000Z' },
        201,
      ),
    methods: () => jsonResponse({ items: METHODS }),
    reference: (farmCropId) => jsonResponse({ farmCropId, cropId: 'crop-1', reference: REFERENCE }),
    cropInputPost: (body) => jsonResponse({ id: 'new-input', ...body }, 201),
  };
}

function installFetch(): void {
  global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (method === 'POST' && /\/v1\/farmers\/me\/crops\/[^/]+\/inputs$/.test(url)) {
      calls.cropInputPosts.push(body);
      return server.cropInputPost(body);
    }
    if (url.includes('/v1/inputs/suggestions')) {
      if (method === 'POST') {
        calls.suggestionPosts.push(body);
        return server.suggestionPost(body);
      }
      calls.suggestions += 1;
      return server.suggestions();
    }
    if (url.includes('/v1/inputs')) {
      calls.inputs += 1;
      return server.inputs();
    }
    if (url.includes('catalog-options')) {
      calls.methods += 1;
      return server.methods();
    }
    const ref = /\/v1\/farmers\/me\/crops\/([^/]+)\/reference-values/.exec(url);
    if (ref) {
      calls.references.push(ref[1]!);
      return server.reference(ref[1]!);
    }
    return problem(404, 'NOT_FOUND');
  }) as typeof fetch;
}

// ── render helpers ──────────────────────────────────────────────────────────

function textOfNode(node: unknown): string {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string') return node;
  const children = (node as { children?: unknown[] }).children ?? [];
  return children.map(textOfNode).join('');
}
const textOf = (tree: renderer.ReactTestRenderer): string => textOfNode({ children: tree.root.children });

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function mount(crop: CropFixture | null = CROP_A): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(React.createElement(LogFertigationScreen, { crop: crop as never, onBack: () => undefined }));
  });
  await settle();
  return tree;
}

const byId = (tree: renderer.ReactTestRenderer, testID: string): ReactTestInstance[] =>
  tree.root.findAllByProps({ testID }).filter((n) => typeof n.type === 'string');
const one = (tree: renderer.ReactTestRenderer, testID: string): ReactTestInstance => {
  const found = byId(tree, testID);
  expect(found, testID).toHaveLength(1);
  return found[0]!;
};
const has = (tree: renderer.ReactTestRenderer, testID: string): boolean => byId(tree, testID).length > 0;

async function press(node: ReactTestInstance): Promise<void> {
  await act(async () => {
    await (node.props.onPress as () => unknown)();
  });
  await settle();
}

/** The touchable whose visible text is exactly `text`. */
function touchableWithText(tree: renderer.ReactTestRenderer, text: string): ReactTestInstance {
  const found = tree.root
    .findAll((n) => n.type === ('TouchableOpacity' as unknown) && typeof n.props.onPress === 'function')
    .filter((n) => textOfNode(n) === text);
  expect(found.length, `touchable "${text}"`).toBeGreaterThan(0);
  return found[0]!;
}

const labelled = (tree: renderer.ReactTestRenderer, label: string): ReactTestInstance =>
  tree.root.findByProps({ accessibilityLabel: label });

async function type(node: ReactTestInstance, value: string): Promise<void> {
  await act(async () => {
    (node.props.onChangeText as (v: string) => void)(value);
  });
}

const referenceValues = (tree: renderer.ReactTestRenderer): string[] =>
  byId(tree, 'logFertigation.referenceValue').map(textOfNode);
const dosageText = (tree: renderer.ReactTestRenderer): string => textOfNode(one(tree, 'logFertigation.dosage'));
const methodButtonText = (tree: renderer.ReactTestRenderer): string =>
  textOfNode(labelled(tree, t('farmer.logFertigation.method.select')));
const unitButtonText = (tree: renderer.ReactTestRenderer): string =>
  textOfNode(labelled(tree, t('farmer.logFertigation.unit.select')));
const phiValue = (tree: renderer.ReactTestRenderer): unknown =>
  labelled(tree, t('farmer.logFertigation.phi.a11y')).props.value;

/** Count of Text nodes whose whole text is exactly `text`. */
function exactTextCount(tree: renderer.ReactTestRenderer, text: string): number {
  return tree.root.findAll((n) => n.type === ('Text' as unknown) && textOfNode(n) === text).length;
}

const TYPED_NAMES = ['Vermicompost', 'Panchagavya', 'Jeevamrutha', 'Bone meal', 'Trichoderma'];

beforeEach(() => {
  alertSpy.mockReset();
  server = defaultServer();
  calls = { inputs: 0, suggestions: 0, methods: 0, references: [], suggestionPosts: [], cropInputPosts: [] };
  cropItemsState.fixture = [CROP_A];
  cropItemsState.statuses = undefined;
  clearCatalogOptionsCache();
  setAccessToken('token-fertigation-catalogue-test');
  installFetch();
});

afterEach(() => {
  setAccessToken(null);
  setLocale('en');
});

// ── BR-307: the reference card ──────────────────────────────────────────────

describe('BR-307: Log Fertigation reference card shows the crop\'s admin-set values', () => {
  it('BR-307: shows the ideal pH range, then N, P and K from the server', async () => {
    const tree = await mount();
    expect(calls.references).toEqual([CROP_A.id]);
    expect(referenceValues(tree)).toEqual(['6–7.5', '120', '60', '80']);
    expect(textOf(tree)).toContain('REFERENCE · CARROT');
  });

  it('BR-307: a crop with no reference values (null) shows "—" four times, no invented numbers', async () => {
    server.reference = (id) => jsonResponse({ farmCropId: id, cropId: 'crop-1', reference: null });
    const tree = await mount();
    expect(referenceValues(tree)).toEqual(['—', '—', '—', '—']);
  });

  it('BR-307: a single value the admin did not set reads "—" while the others stay', async () => {
    server.reference = (id) =>
      jsonResponse({ farmCropId: id, cropId: 'crop-1', reference: { ...REFERENCE, pKgPerHa: null } });
    const tree = await mount();
    expect(referenceValues(tree)).toEqual(['6–7.5', '120', '—', '80']);
  });

  it('BR-307: an unset pH range reads "—" (never half a range)', async () => {
    server.reference = (id) =>
      jsonResponse({ farmCropId: id, cropId: 'crop-1', reference: { ...REFERENCE, soilPhMin: null, soilPhMax: null } });
    const tree = await mount();
    expect(referenceValues(tree)).toEqual(['—', '120', '60', '80']);
  });

  it('BR-307: choosing another crop fetches that crop\'s values and drops the first crop\'s numbers', async () => {
    cropItemsState.fixture = [CROP_A, CROP_B];
    server.reference = (id) =>
      id === CROP_A.id
        ? jsonResponse({ farmCropId: id, cropId: 'c-a', reference: REFERENCE })
        : jsonResponse({ farmCropId: id, cropId: 'c-b', reference: { ...REFERENCE, soilPhMin: 5.5, soilPhMax: 6.5, nKgPerHa: 40, pKgPerHa: null, kKgPerHa: 20 } });
    const tree = await mount(CROP_A);
    expect(referenceValues(tree)).toEqual(['6–7.5', '120', '60', '80']);

    await press(touchableWithText(tree, t('farmer.logFertigation.field.option', { zone: 'Zone 2', crop: 'Beans' })));

    expect(calls.references).toEqual([CROP_A.id, CROP_B.id]);
    expect(referenceValues(tree)).toEqual(['5.5–6.5', '40', '—', '20']);
    expect(textOf(tree)).toContain('REFERENCE · BEANS');
  });

  it('BR-307: while the values load, every value reads "—" (no crash, no stale numbers)', async () => {
    server.reference = () => new Promise<Response>(() => undefined);
    const tree = await mount();
    expect(referenceValues(tree)).toEqual(['—', '—', '—', '—']);
  });

  it('BR-307: when the values fail to load, every value reads "—" and the screen still renders', async () => {
    server.reference = () => problem(500, 'INTERNAL');
    const tree = await mount();
    expect(referenceValues(tree)).toEqual(['—', '—', '—', '—']);
    expect(has(tree, 'logFertigation.save')).toBe(true);
  });
});

// ── BR-304: approved inputs ─────────────────────────────────────────────────

describe('BR-304: the approved input picker is the server\'s list', () => {
  it('BR-304: lists the approved inputs the server sent, with nothing preselected', async () => {
    const tree = await mount();
    expect(calls.inputs).toBe(1);
    expect(has(tree, 'logFertigation.inputOption.in-full')).toBe(true);
    expect(has(tree, 'logFertigation.inputOption.in-litre')).toBe(true);
    expect(has(tree, 'logFertigation.inputOption.in-bare')).toBe(true);
    expect(textOfNode(one(tree, 'logFertigation.inputSelect'))).toBe(t('farmer.logFertigation.input.placeholder'));
    expect(tree.root.findByProps({ testID: 'logFertigation.quantity' }).props.value).toBe('');
  });

  it('BR-304: while the list loads, the picker shows its loading state', async () => {
    server.inputs = () => new Promise<Response>(() => undefined);
    const tree = await mount();
    expect(has(tree, 'logFertigation.inputsLoading')).toBe(true);
    expect(has(tree, 'logFertigation.inputsEmpty')).toBe(false);
    expect(has(tree, 'logFertigation.inputsError')).toBe(false);
    expect(textOfNode(one(tree, 'logFertigation.inputSelect'))).toBe(t('farmer.logFertigation.input.loading'));
  });

  it('BR-304: an empty server list shows the empty state', async () => {
    server.inputs = () => jsonResponse({ items: [], page: { nextCursor: null, hasMore: false } });
    const tree = await mount();
    expect(has(tree, 'logFertigation.inputsEmpty')).toBe(true);
    expect(textOfNode(one(tree, 'logFertigation.inputsEmpty'))).toBe(t('farmer.logFertigation.input.empty'));
    expect(byId(tree, 'logFertigation.inputList')[0]!.findAll((n) => typeof n.props.testID === 'string' && n.props.testID.startsWith('logFertigation.inputOption.'))).toHaveLength(0);
  });

  it('BR-304: no typed fallback: with an empty server list none of the old built-in inputs render anywhere', async () => {
    server.inputs = () => jsonResponse({ items: [], page: { nextCursor: null, hasMore: false } });
    const tree = await mount();
    const text = textOf(tree);
    for (const name of TYPED_NAMES) expect(text, name).not.toContain(name);
  });

  it('BR-304: no typed fallback: with a failed list none of the old built-in inputs render either', async () => {
    server.inputs = () => problem(500, 'INTERNAL');
    const tree = await mount();
    const text = textOf(tree);
    for (const name of TYPED_NAMES) expect(text, name).not.toContain(name);
  });

  it('BR-304: a failed list shows an error with Retry, and Retry asks the server again (second GET /v1/inputs)', async () => {
    let attempt = 0;
    server.inputs = () => {
      attempt += 1;
      return attempt === 1
        ? problem(500, 'INTERNAL')
        : jsonResponse({ items: [FULL_INPUT], page: { nextCursor: null, hasMore: false } });
    };
    const tree = await mount();
    expect(has(tree, 'logFertigation.inputsError')).toBe(true);
    expect(calls.inputs).toBe(1);

    await press(one(tree, 'logFertigation.inputsRetry'));

    expect(calls.inputs).toBe(2);
    expect(has(tree, 'logFertigation.inputsError')).toBe(false);
    expect(has(tree, 'logFertigation.inputOption.in-full')).toBe(true);
  });

  it('BR-304: choosing an input fills its type, method, unit, PHI and dosage text from the server', async () => {
    const tree = await mount();
    const typeLabel = t('farmer.logFertigation.inputType.BIO_INPUT');
    const before = exactTextCount(tree, typeLabel);
    expect(dosageText(tree)).toBe('—');

    await press(one(tree, 'logFertigation.inputOption.in-litre'));

    // The Type box shows the chosen input's type (it reads "—" before a choice).
    expect(exactTextCount(tree, typeLabel)).toBe(before + 1);
    expect(methodButtonText(tree)).toBe('Foliar spray');
    expect(unitButtonText(tree)).toBe(t('farmer.logFertigation.unit.litre'));
    expect(phiValue(tree)).toBe('14');
    expect(dosageText(tree)).toBe('3 ml per litre');
    expect(textOfNode(one(tree, 'logFertigation.inputSelect'))).toBe('Seaweed Tonic');
    expect(tree.root.findByProps({ testID: 'logFertigation.quantity' }).props.value).toBe('');
  });

  it('BR-304: an input with no PHI leaves PHI empty (never an invented 0)', async () => {
    const tree = await mount();
    await press(one(tree, 'logFertigation.inputOption.in-full'));
    expect(phiValue(tree)).toBe('7');

    await press(one(tree, 'logFertigation.inputOption.in-bare'));
    expect(phiValue(tree)).toBe('');
    expect(dosageText(tree)).toBe('—');
    expect(methodButtonText(tree)).toBe('—');
  });

  it('BR-304: an input with no default unit uses KG, and the quantity stays empty', async () => {
    const tree = await mount();
    await press(one(tree, 'logFertigation.inputOption.in-litre'));
    expect(unitButtonText(tree)).toBe(t('farmer.logFertigation.unit.litre'));

    await press(one(tree, 'logFertigation.inputOption.in-bare'));
    expect(unitButtonText(tree)).toBe(t('farmer.logFertigation.unit.kg'));
    expect(tree.root.findByProps({ testID: 'logFertigation.quantity' }).props.value).toBe('');
  });
});

// ── BR-56: the POST ─────────────────────────────────────────────────────────

describe('BR-56: the crop-input POST carries what the server\'s input says', () => {
  async function chooseAndSave(tree: renderer.ReactTestRenderer, inputId: string): Promise<void> {
    await press(one(tree, `logFertigation.inputOption.${inputId}`));
    await type(tree.root.findByProps({ testID: 'logFertigation.quantity' }), '2.5');
    await press(one(tree, 'logFertigation.save'));
  }

  it('BR-56: the body carries the three N-P-K percentages of the chosen input, the unit and the PHI note', async () => {
    const tree = await mount();
    await chooseAndSave(tree, 'in-full');
    expect(calls.cropInputPosts).toHaveLength(1);
    const body = calls.cropInputPosts[0]!;
    expect(body).toMatchObject({
      inputName: 'Neem Compost',
      inputType: 'MANURE',
      nitrogenPct: 1.5,
      phosphorusPct: 0.5,
      potassiumPct: 1,
      quantity: 2.5,
      unit: 'KG',
      applicationMethod: 'Drench',
    });
    expect(String(body['notes'])).toContain('7');
  });

  it('BR-56: an input with no percentages sends none of the three keys', async () => {
    const tree = await mount();
    await chooseAndSave(tree, 'in-bare');
    const body = calls.cropInputPosts[0]!;
    expect(body).not.toHaveProperty('nitrogenPct');
    expect(body).not.toHaveProperty('phosphorusPct');
    expect(body).not.toHaveProperty('potassiumPct');
    expect(body['unit']).toBe('KG');
    // No admin type: sent as OTHER (the API needs a type), never shown as one.
    expect(body['inputType']).toBe('OTHER');
  });

  it('BR-304: the Type and Dosage guidance boxes fill from the chosen input and read "—" when the admin left them empty', async () => {
    const tree = await mount();
    const typeText = (): string => textOfNode(one(tree, 'logFertigation.inputTypeValue'));
    expect(typeText()).toBe('—');
    expect(dosageText(tree)).toBe('—');

    await press(one(tree, 'logFertigation.inputOption.in-litre'));
    expect(typeText()).toBe(t('farmer.logFertigation.inputType.BIO_INPUT'));
    expect(dosageText(tree)).toBe('3 ml per litre');

    await press(one(tree, 'logFertigation.inputOption.in-bare'));
    expect(typeText()).toBe('—');
    expect(typeText()).not.toBe(t('farmer.logFertigation.inputType.OTHER'));
    expect(dosageText(tree)).toBe('—');
  });

  it('BR-56: saving without choosing an input sends nothing and says an input is needed', async () => {
    const tree = await mount();
    await type(tree.root.findByProps({ testID: 'logFertigation.quantity' }), '2');
    await press(one(tree, 'logFertigation.save'));
    expect(calls.cropInputPosts).toHaveLength(0);
    expect(alertSpy.mock.calls[0]![0]).toBe(t('farmer.logFertigation.alert.inputRequiredTitle'));
  });
});

// ── BR-305: suggestions ─────────────────────────────────────────────────────

describe('BR-305: requesting a missing input', () => {
  async function openRequest(tree: renderer.ReactTestRenderer): Promise<void> {
    await press(one(tree, 'logFertigation.requestInput'));
  }

  it('BR-305: the farmer\'s own requests appear in the picker with their status, and are not offered as inputs', async () => {
    server.suggestions = () =>
      jsonResponse({
        items: [
          { id: 'sg-9', code: 'SG-9', name: 'Fish Amino', inputType: 'BIO_INPUT', status: 'PENDING', createdAt: '2026-01-02T00:00:00.000Z' },
        ],
      });
    const tree = await mount();
    expect(calls.suggestions).toBeGreaterThan(0);
    const mine = textOfNode(one(tree, 'logFertigation.myRequests'));
    expect(mine).toContain(
      t('farmer.logFertigation.request.row', { name: 'Fish Amino', status: t('farmer.logFertigation.request.status.PENDING') }),
    );
    expect(has(tree, 'logFertigation.inputOption.sg-9')).toBe(false);
  });

  it('BR-305: with no requests, the "your requests" block is not shown', async () => {
    const tree = await mount();
    expect(has(tree, 'logFertigation.myRequests')).toBe(false);
  });

  it('BR-305: sending a request POSTs {name, inputType, note} and shows "Sent for approval"', async () => {
    const tree = await mount();
    await openRequest(tree);
    await type(one(tree, 'requestInput.name'), '  Fish Amino  ');
    await press(one(tree, 'requestInput.type.BIO_INPUT'));
    await type(one(tree, 'requestInput.note'), 'from the co-op');
    await press(one(tree, 'requestInput.send'));

    expect(calls.suggestionPosts).toEqual([{ name: 'Fish Amino', inputType: 'BIO_INPUT', note: 'from the co-op' }]);
    expect(textOfNode(one(tree, 'requestInput.sent'))).toBe('Sent for approval');
    expect(textOfNode(one(tree, 'requestInput.sent'))).toBe(t('farmer.requestInput.sent'));
  });

  it('BR-305: a request with only a name sends only the name', async () => {
    const tree = await mount();
    await openRequest(tree);
    await type(one(tree, 'requestInput.name'), 'Fish Amino');
    await press(one(tree, 'requestInput.send'));
    expect(calls.suggestionPosts).toEqual([{ name: 'Fish Amino' }]);
  });

  it('BR-305: after a request is sent the farmer\'s own list is fetched again', async () => {
    const tree = await mount();
    const before = calls.suggestions;
    server.suggestions = () =>
      jsonResponse({
        items: [
          { id: 'sg-1', code: 'SG-1', name: 'Fish Amino', inputType: null, status: 'PENDING', createdAt: '2026-01-02T00:00:00.000Z' },
        ],
      });
    await openRequest(tree);
    await type(one(tree, 'requestInput.name'), 'Fish Amino');
    await press(one(tree, 'requestInput.send'));

    expect(calls.suggestions).toBe(before + 1);
    expect(textOfNode(one(tree, 'logFertigation.myRequests'))).toContain('Fish Amino');
  });

  it('BR-305: a 409 (already listed or requested) shows the duplicate message, not "Sent"', async () => {
    server.suggestionPost = () => problem(409, 'CONFLICT');
    const tree = await mount();
    await openRequest(tree);
    await type(one(tree, 'requestInput.name'), 'Neem Compost');
    await press(one(tree, 'requestInput.send'));

    expect(calls.suggestionPosts).toHaveLength(1);
    expect(textOfNode(one(tree, 'requestInput.duplicate'))).toBe(t('farmer.requestInput.duplicate'));
    expect(has(tree, 'requestInput.sent')).toBe(false);
  });

  it('BR-305: another failure shows the server detail', async () => {
    server.suggestionPost = () => problem(500, 'INTERNAL', 'Try later');
    const tree = await mount();
    await openRequest(tree);
    await type(one(tree, 'requestInput.name'), 'Fish Amino');
    await press(one(tree, 'requestInput.send'));

    expect(textOfNode(one(tree, 'requestInput.error'))).toBe('Try later');
    expect(has(tree, 'requestInput.sent')).toBe(false);
  });

  it('BR-305: a name shorter than 2 characters is blocked with a message and no request', async () => {
    const tree = await mount();
    await openRequest(tree);
    await type(one(tree, 'requestInput.name'), ' a ');
    await press(one(tree, 'requestInput.send'));

    expect(calls.suggestionPosts).toHaveLength(0);
    expect(textOfNode(one(tree, 'requestInput.nameError'))).toBe(t('farmer.requestInput.name.required'));
  });
});

// ── BR-306: application methods ─────────────────────────────────────────────

describe('BR-306: application methods come from the admin list', () => {
  it('BR-306: the method modal lists the server\'s methods (GET catalog-options?kind=APPLICATION_METHOD)', async () => {
    const tree = await mount();
    expect(calls.methods).toBe(1);
    expect(textOfNode(one(tree, 'logFertigation.methodOption.m-1'))).toBe('Drench');
    expect(textOfNode(one(tree, 'logFertigation.methodOption.m-2'))).toBe('Foliar spray');
    const url = String((global.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0])).find((u) => u.includes('catalog-options')));
    expect(url).toContain('kind=APPLICATION_METHOD');
  });

  it('BR-306: choosing a method shows it, and the log stores the method NAME', async () => {
    const tree = await mount();
    await press(one(tree, 'logFertigation.inputOption.in-bare'));
    await press(one(tree, 'logFertigation.methodOption.m-2'));
    expect(methodButtonText(tree)).toBe('Foliar spray');

    await type(tree.root.findByProps({ testID: 'logFertigation.quantity' }), '1');
    await press(one(tree, 'logFertigation.save'));
    expect(calls.cropInputPosts[0]!['applicationMethod']).toBe('Foliar spray');
  });

  it('BR-306: in Tamil a method with a Tamil name shows it; one without falls back to its name; the stored value is still the name', async () => {
    setLocale('ta');
    expect(getLocale()).toBe('ta');
    const tree = await mount();
    expect(textOfNode(one(tree, 'logFertigation.methodOption.m-1'))).toBe('தெளிப்பு');
    expect(textOfNode(one(tree, 'logFertigation.methodOption.m-2'))).toBe('Foliar spray');

    await press(one(tree, 'logFertigation.inputOption.in-bare'));
    await press(one(tree, 'logFertigation.methodOption.m-1'));
    expect(methodButtonText(tree)).toBe('தெளிப்பு');

    await type(tree.root.findByProps({ testID: 'logFertigation.quantity' }), '1');
    await press(one(tree, 'logFertigation.save'));
    expect(calls.cropInputPosts[0]!['applicationMethod']).toBe('Drench');
  });

  it('BR-306: in English the Tamil name is not used', async () => {
    const tree = await mount();
    expect(textOfNode(one(tree, 'logFertigation.methodOption.m-1'))).toBe('Drench');
  });

  it('BR-306: a stored method that is no longer in the list still displays as it was stored', async () => {
    server.inputs = () =>
      jsonResponse({
        items: [approved({ id: 'in-old', name: 'Old Mix', applicationMethod: 'Legacy method' })],
        page: { nextCursor: null, hasMore: false },
      });
    const tree = await mount();
    await press(one(tree, 'logFertigation.inputOption.in-old'));
    expect(methodButtonText(tree)).toBe('Legacy method');
  });

  it('BR-306: while the methods load the modal shows loading', async () => {
    server.methods = () => new Promise<Response>(() => undefined);
    const tree = await mount();
    expect(has(tree, 'logFertigation.methodsLoading')).toBe(true);
    expect(has(tree, 'logFertigation.methodsEmpty')).toBe(false);
  });

  it('BR-306: no methods yet shows the empty state', async () => {
    server.methods = () => jsonResponse({ items: [] });
    const tree = await mount();
    expect(textOfNode(one(tree, 'logFertigation.methodsEmpty'))).toBe(t('farmer.logFertigation.method.empty'));
  });

  it('BR-306: a failed methods list shows an error and Retry asks again', async () => {
    let attempt = 0;
    server.methods = () => {
      attempt += 1;
      return attempt === 1 ? problem(500, 'INTERNAL') : jsonResponse({ items: METHODS });
    };
    const tree = await mount();
    expect(has(tree, 'logFertigation.methodsError')).toBe(true);

    await press(one(tree, 'logFertigation.methodsRetry'));

    expect(calls.methods).toBe(2);
    expect(has(tree, 'logFertigation.methodOption.m-1')).toBe(true);
  });
});

// ── the crop picker ─────────────────────────────────────────────────────────

describe('Log Fertigation crop picker offers only crops in the ground', () => {
  it('BR-254: asks for the GROWING statuses, so a PLANNED crop is not in the field modal', async () => {
    cropItemsState.fixture = [CROP_PLANNED, CROP_A];
    const tree = await mount(null);
    expect(cropItemsState.statuses).toEqual(['GROWING']);
    const text = textOf(tree);
    expect(text).toContain(t('farmer.logFertigation.field.option', { zone: 'Zone 1', crop: 'Carrot' }));
    expect(text).not.toContain('Cabbage');
  });
});

// ── no typed list left in the farmer sources ────────────────────────────────

describe('BR-304: no typed input list is left in the farmer crop, pest or api sources', () => {
  const farmerRoot = path.resolve(__dirname, '..');
  // screens/farm/CreateSoilAmendmentScreen.tsx is the soil area (a teammate's work) and keeps its own
  // soil-amendment list; it is outside the three directories scanned here and is out of scope.
  const SCANNED = ['screens/farm/crops', 'screens/farm/pest', 'api'];

  function sourceFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(full);
      return /\.(ts|tsx|json)$/.test(entry.name) ? [full] : [];
    });
  }

  it.each(['Vermicompost', 'Panchagavya', 'Jeevamrutha'])('no file under crops, pest or api contains "%s"', (name) => {
    const files = SCANNED.flatMap((d) => sourceFiles(path.join(farmerRoot, d)));
    expect(files.length).toBeGreaterThan(10);
    const offenders = files.filter((f) => fs.readFileSync(f, 'utf8').includes(name)).map((f) => path.relative(farmerRoot, f));
    expect(offenders).toEqual([]);
  });
});
