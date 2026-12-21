import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import * as fs from 'node:fs';
import * as path from 'node:path';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';

/*
 * LogFertigationScreen is rendered below with react-test-renderer, so the
 * global react-native stub (which returns props, not elements) is replaced by
 * string host components. Only what the screen actually imports from
 * 'react-native' is provided. Alert is a spy so validation/success/failure
 * paths are observable. The crop picker hook is stubbed (and records the
 * `statuses` it was asked for); every other call the screen makes (approved
 * inputs, the farmer's requests, application methods, the crop's reference
 * values and the BR-56 POST) goes through a URL-routed global.fetch.
 */
const alertSpy = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: alertSpy },
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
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
vi.mock('@tohfa/mobile-ui', () => ({
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  appAlert: alertSpy,
}));
const cropItemsState = vi.hoisted(() => ({
  items: [] as unknown[],
  statuses: undefined as readonly string[] | undefined,
  loading: false,
  error: null as unknown,
  reload: vi.fn(async () => undefined),
}));
vi.mock('../screens/farm/crops/cropItems', () => ({
  IN_GROUND_CROP_STATUSES: ['GROWING'],
  useActiveCropItems: (options?: { statuses?: readonly string[] }) => {
    cropItemsState.statuses = options?.statuses;
    return {
      items: cropItemsState.items,
      loading: cropItemsState.loading,
      error: cropItemsState.error,
      reload: cropItemsState.reload,
    };
  },
}));

import {
  createCropInput,
  deleteCropInput,
  getCropInput,
  updateCropInput,
  type CreateCropInputRequest,
  type CropInputResponse,
  type UpdateCropInputRequest,
} from '../api/crops';
import { ApiError, setAccessToken } from '../../../shell/api/client';
import { parseQuantity } from '../screens/farm/crops/fertigationQuantity';
import * as fertigationCatalogue from '../screens/farm/crops/fertigationCatalogue';
import { npkBodyFor, toFertigationInputChoice } from '../screens/farm/crops/fertigationCatalogue';
import { clearCatalogOptionsCache } from '../screens/farm/catalogOptions/useCatalogOptions';
import type { ApprovedInput } from '../api/inputs';
import { LogFertigationScreen } from '../screens/farm/crops/LogFertigationScreen';
import { FIELD_FONT_SIZE, FIELD_MIN_HEIGHT } from '../screens/farm/formFieldSizes';
import { todayInKolkata } from '../screens/certifications/certificationForm';
import { formatAppliedDate } from '../screens/farm/crops/inputApplications';
import { t } from '../../../i18n/farmer';
import errorsEn from '../../../i18n/errors.en.json';
import errorsTa from '../../../i18n/errors.ta.json';
import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

function headerOf(init: RequestInit | undefined, name: string): string | null {
  const h = init?.headers;
  if (!h) return null;
  if (h instanceof Headers) return h.get(name);
  const entry = Object.entries(h as Record<string, string>).find(([k]) => k.toLowerCase() === name.toLowerCase());
  return entry ? entry[1] : null;
}

describe('Farmer Crop Inputs API Client (BR-56)', () => {
  const farmCropId = '77777777-8888-4444-9999-000000000001';
  const inputId = '55555555-4444-3333-2222-111111111111';

  const baseResponse: CropInputResponse = {
    id: inputId,
    farmerId: 'farmer-uuid',
    farmCropId,
    inputType: 'MANURE',
    inputName: 'Vermicompost',
    appliedOn: '2026-07-31',
    quantity: 60,
    unit: 'KG',
    costInr: null,
    nitrogenPct: null,
    phosphorusPct: null,
    potassiumPct: null,
    applicationMethod: 'Drench',
    notes: null,
    purpose: null,
    targetPest: null,
    appliedBy: null,
    createdAt: '2026-07-31T05:30:00.000Z',
    updatedAt: null,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    setAccessToken('token-fertigation-test');
  });

  afterEach(() => {
    setAccessToken(null);
  });

  it('BR-56: createCropInput sends POST /farmers/me/crops/:farmCropId/inputs with the body and Idempotency-Key', async () => {
    let capturedUrl = '';
    let capturedMethod = '';
    let capturedBody: unknown = null;
    let capturedKey: string | null = null;

    const requestBody: CreateCropInputRequest = {
      inputType: 'MANURE',
      inputName: 'Vermicompost',
      appliedOn: '2026-07-31',
      quantity: 60,
      unit: 'KG',
      applicationMethod: 'Drench',
    };

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedMethod = init?.method ?? 'GET';
      capturedBody = init?.body ? JSON.parse(String(init.body)) : null;
      capturedKey = headerOf(init, 'Idempotency-Key');
      return jsonResponse(baseResponse, 201);
    }) as typeof fetch;

    const result = await createCropInput(farmCropId, requestBody, 'key-123');

    expect(capturedUrl).toContain(`/v1/farmers/me/crops/${farmCropId}/inputs`);
    expect(capturedMethod).toBe('POST');
    expect(capturedBody).toEqual(requestBody);
    expect(capturedKey).toBe('key-123');
    expect(result.id).toBe(inputId);
  });

  it('BR-56: getCropInput sends GET /farmers/me/crops/:farmCropId/inputs/:id', async () => {
    let capturedUrl = '';
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return jsonResponse({ ...baseResponse, inputName: 'Jeevamrutha', unit: 'LITRE' });
    }) as typeof fetch;

    const result = await getCropInput(farmCropId, inputId);

    expect(capturedUrl).toContain(`/v1/farmers/me/crops/${farmCropId}/inputs/${inputId}`);
    expect(result.inputName).toBe('Jeevamrutha');
    expect(result.unit).toBe('LITRE');
  });

  it('BR-56: updateCropInput sends PATCH /farmers/me/crops/:farmCropId/inputs/:id', async () => {
    let capturedMethod = '';
    let capturedBody: unknown = null;
    const patchBody: UpdateCropInputRequest = { quantity: 80 };

    global.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedMethod = init?.method ?? 'GET';
      capturedBody = init?.body ? JSON.parse(String(init.body)) : null;
      return jsonResponse({ ...baseResponse, quantity: 80 });
    }) as typeof fetch;

    const result = await updateCropInput(farmCropId, inputId, patchBody);

    expect(capturedMethod).toBe('PATCH');
    expect(capturedBody).toEqual(patchBody);
    expect(result.quantity).toBe(80);
  });

  it('BR-56: deleteCropInput sends DELETE /farmers/me/crops/:farmCropId/inputs/:id', async () => {
    let capturedUrl = '';
    let capturedMethod = '';
    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedMethod = init?.method ?? 'GET';
      return new Response(null, { status: 204 });
    }) as typeof fetch;

    await deleteCropInput(farmCropId, inputId);

    expect(capturedUrl).toContain(`/v1/farmers/me/crops/${farmCropId}/inputs/${inputId}`);
    expect(capturedMethod).toBe('DELETE');
  });

  it('BR-56a: rejects with ApiError on validation failure', async () => {
    global.fetch = vi.fn(async () =>
      jsonResponse(
        { type: 'about:blank', title: 'Validation Failed', status: 422, code: 'VALIDATION_FAILED', detail: 'quantity must be greater than 0.' },
        422,
      ),
    ) as typeof fetch;

    const error = await createCropInput(farmCropId, {
      inputType: 'MANURE',
      inputName: 'Vermicompost',
      appliedOn: '2026-07-31',
      quantity: 0,
      unit: 'KG',
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).problem.status).toBe(422);
    expect((error as ApiError).problem.detail).toBe('quantity must be greater than 0.');
  });
});

describe('BR-56a: fertigation quantity validation (numeric(10,2), positive)', () => {
  it.each(['', '  ', '0', '0.00', '-1', 'abc', '1.234', '1e3', '1,5', '.', '123456789', 'Infinity', 'NaN'])(
    'BR-56a: quantity %j is rejected',
    (qty) => {
      expect(parseQuantity(qty)).toBeNull();
    },
  );

  it('BR-56a: parseQuantity accepts up to 2 decimals and trims whitespace', () => {
    expect(parseQuantity(' 0.3 ')).toBe('0.3');
    expect(parseQuantity('12.50')).toBe('12.50');
    expect(parseQuantity('.5')).toBe('.5');
    expect(parseQuantity('99999999.99')).toBe('99999999.99');
  });
});

function approvedInput(overrides: Partial<ApprovedInput> = {}): ApprovedInput {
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

describe('Approved fertigation inputs catalogue (server-driven, BR-304)', () => {
  it('BR-304: the app no longer carries a typed list of inputs or methods of its own', () => {
    expect(fertigationCatalogue).not.toHaveProperty('APPROVED_FERTIGATION_INPUTS');
    expect(fertigationCatalogue).not.toHaveProperty('APPLICATION_METHODS');
  });

  it('BR-304: an approved input maps to a choice with no price, no default quantity and nothing invented', () => {
    const choice = toFertigationInputChoice(approvedInput());
    const keys = Object.keys(choice);
    for (const banned of ['pricePerUnit', 'costInr', 'defaultQty']) {
      expect(keys, banned).not.toContain(banned);
    }
    expect(choice).toMatchObject({
      id: 'in-1',
      name: 'Neem Compost',
      backendType: 'MANURE',
      method: 'Drench',
      unit: 'KG',
      phiDays: '7',
      dosage: '2 kg per plant',
      nitrogenPct: 1.5,
      phosphorusPct: 0.5,
      potassiumPct: 1,
    });
  });

  it('BR-304: unset server values stay unset (no 0 PHI, no type, no method, no unit, no percentages)', () => {
    const choice = toFertigationInputChoice(
      approvedInput({
        inputType: null,
        applicationMethod: null,
        defaultUnit: null,
        phiDays: null,
        dosage: null,
        nitrogenPct: null,
        phosphorusPct: null,
        potassiumPct: null,
      }),
    );
    expect(choice).toMatchObject({ backendType: 'OTHER', method: '', unit: null, phiDays: '', dosage: null });
    expect(npkBodyFor(choice)).toEqual({});
  });

  it('BR-56: npkBodyFor carries only the percentages the admin set', () => {
    expect(npkBodyFor(toFertigationInputChoice(approvedInput()))).toEqual({
      nitrogenPct: 1.5,
      phosphorusPct: 0.5,
      potassiumPct: 1,
    });
    expect(
      npkBodyFor(toFertigationInputChoice(approvedInput({ nitrogenPct: 2, phosphorusPct: null, potassiumPct: null }))),
    ).toEqual({ nitrogenPct: 2 });
  });

  it('neither the screen nor the catalogue holds a price list, nutrient reference table, or fixed date', () => {
    for (const f of [
      '../screens/farm/crops/LogFertigationScreen.tsx',
      '../screens/farm/crops/fertigationCatalogue.ts',
    ]) {
      const src = fs.readFileSync(path.resolve(__dirname, f), 'utf8');
      // nitrogenPct / phosphorusPct / potassiumPct are allowed now: they are the chosen input's
      // admin-set percentages (BR-56), read from the server, never a table in the app.
      // The screen itself now sends the farmer-typed `costInr`, so only the catalogue still bans it;
      // neither file may hold a unit price.
      expect(src, f).not.toMatch(/pricePerUnit|unitPrice|UNIT_PRICE/);
      if (f.endsWith('fertigationCatalogue.ts')) expect(src, f).not.toMatch(/costInr/);
      expect(src, f).not.toMatch(/CROP_REFERENCES|CROP_NUTRIENT_REFERENCES|idealPh:\s*'/);
      expect(src, f).not.toMatch(/Math\.round|parseFloat|toFixed/);
      expect(src, f).not.toContain('31 Jul 2026');
    }
  });
});

describe('LogFertigationScreen i18n', () => {
  const en: Record<string, string> = { ...errorsEn, ...farmerEn };
  const ta: Record<string, string> = { ...errorsTa, ...farmerTa };
  it('every farmer.logFertigation.* key used by the screen and its catalogue exists in en and ta', () => {
    const keys = new Set<string>();
    for (const f of ['../screens/farm/crops/LogFertigationScreen.tsx', '../screens/farm/crops/fertigationCatalogue.ts']) {
      const src = fs.readFileSync(path.resolve(__dirname, f), 'utf8');
      for (const m of src.matchAll(/(['"])(farmer\.logFertigation\.[A-Za-z0-9_.-]+)\1/g)) keys.add(m[2]!);
    }
    expect(keys.size).toBeGreaterThan(10);
    for (const key of keys) {
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(ta[key], `ta ${key}`).toBeTruthy();
    }
  });

  it('en copy renders exactly what the Dev screen rendered', () => {
    expect(en['farmer.logFertigation.cost.badge']).toBe('AUTO · EDITABLE');
    expect(en['farmer.logFertigation.nextDate.label']).toBe('Next application date');
    expect(en['farmer.logFertigation.alert.savedTitle']).toBe('Fertigation Logged');
    expect(en['farmer.logFertigation.alert.invalidQuantityTitle']).toBe('Invalid Quantity');
    expect(en['farmer.logFertigation.alert.invalidQuantityBody']).toBe('Please enter a valid application quantity.');
    expect(en['farmer.logFertigation.field.select']).toBe('Select Field');
    expect(en['farmer.logFertigation.input.select']).toBe('Select Input name');
    expect(en['farmer.logFertigation.method.select']).toBe('Select Method');
  });
});

describe('LogFertigationScreen (rendered)', () => {
  const CROP = {
    id: '77777777-8888-4444-9999-000000000001',
    name: 'Carrot',
    variety: 'Nantes',
    cropType: 'carrot',
    zone: 'Zone 1 — Upper Field',
    zoneShort: 'Zone 1',
    area: '1 acre',
    daysOld: 20,
    statusType: 'growing',
    statusDays: 40,
    statusText: '',
    accentColor: '',
  };

  // Server fixtures. Neither name is one the app used to carry in its own typed list.
  const FULL = approvedInput({ id: 'in-full', name: 'Neem Compost' });
  const BARE = approvedInput({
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
  const METHODS = [
    { id: 'm-1', kind: 'APPLICATION_METHOD', parentId: null, code: null, name: 'Drench', nameTa: null },
    { id: 'm-2', kind: 'APPLICATION_METHOD', parentId: null, code: null, name: 'Foliar spray', nameTa: null },
  ];

  let posts: { body: Record<string, unknown>; key: string | null }[];
  /** How the crop-input POST answers; each test may replace it. */
  let answerPost: (body: Record<string, unknown>) => Promise<Response> | Response;

  beforeEach(() => {
    alertSpy.mockReset();
    posts = [];
    answerPost = (body) => jsonResponse({ id: 'new-input', ...body }, 201);
    cropItemsState.items = [CROP];
    cropItemsState.statuses = undefined;
    cropItemsState.loading = false;
    cropItemsState.error = null;
    cropItemsState.reload.mockClear();
    clearCatalogOptionsCache();
    setAccessToken('token-fertigation-test');
    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'POST' && /\/v1\/farmers\/me\/crops\/[^/]+\/inputs$/.test(url)) {
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        posts.push({ body, key: headerOf(init, 'Idempotency-Key') });
        return answerPost(body);
      }
      if (url.includes('/v1/inputs/suggestions')) return jsonResponse({ items: [] });
      if (url.includes('/v1/inputs')) {
        return jsonResponse({ items: [FULL, BARE], page: { nextCursor: null, hasMore: false } });
      }
      if (url.includes('catalog-options')) return jsonResponse({ items: METHODS });
      if (url.includes('reference-values')) {
        return jsonResponse({ farmCropId: CROP.id, cropId: 'crop-1', reference: null });
      }
      return jsonResponse({ type: 'about:blank', title: 'Not found', status: 404, code: 'NOT_FOUND' }, 404);
    }) as typeof fetch;
  });

  afterEach(() => setAccessToken(null));

  function renderedText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
    if (node === null) return [];
    if (typeof node === 'string') return [node];
    if (Array.isArray(node)) return node.flatMap(renderedText);
    return (node.children ?? []).flatMap(renderedText);
  }
  const textOf = (tree: renderer.ReactTestRenderer): string => renderedText(tree.toJSON()).join('');

  async function settle(): Promise<void> {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  async function mount(crop: Record<string, unknown> | null = CROP): Promise<renderer.ReactTestRenderer> {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        React.createElement(LogFertigationScreen, { crop: crop as never, onBack: () => undefined }),
      );
    });
    await settle();
    return tree;
  }

  async function selectInput(tree: renderer.ReactTestRenderer, id: string): Promise<void> {
    const option = tree.root.findByProps({ testID: `logFertigation.inputOption.${id}` });
    await act(async () => {
      (option.props.onPress as () => void)();
    });
  }

  async function typeQuantity(tree: renderer.ReactTestRenderer, value: string): Promise<void> {
    const input = tree.root.findByProps({ testID: 'logFertigation.quantity' });
    await act(async () => {
      (input.props.onChangeText as (v: string) => void)(value);
    });
  }

  async function save(tree: renderer.ReactTestRenderer): Promise<void> {
    const btn = tree.root.findByProps({ testID: 'logFertigation.save' });
    await act(async () => {
      await (btn.props.onPress as () => Promise<void>)();
    });
  }

  it('BR-56: saving POSTs the farmer-entered application with an Idempotency-Key and the chosen input\'s NPK percentages, but no cost', async () => {
    const tree = await mount();
    await selectInput(tree, 'in-full');
    await typeQuantity(tree, '0.35');
    await save(tree);

    expect(posts).toHaveLength(1);
    const body = posts[0]!.body;
    expect(body['inputName']).toBe('Neem Compost');
    expect(body['inputType']).toBe('MANURE');
    expect(body['quantity']).toBe(0.35);
    expect(body['unit']).toBe('KG');
    expect(body['applicationMethod']).toBe('Drench');
    expect(body['appliedOn']).toBe(todayInKolkata());
    expect(body).not.toHaveProperty('costInr');
    // Replaces the old "no NPK percentages in the body" assertion: the percentages the admin set
    // on the chosen input are now sent, so the NPK contribution reflects the real product.
    expect(body['nitrogenPct']).toBe(1.5);
    expect(body['phosphorusPct']).toBe(0.5);
    expect(body['potassiumPct']).toBe(1);
    expect(posts[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0]![0]).toBe(t('farmer.logFertigation.alert.savedTitle'));
  });

  it('BR-56: an input with no percentages set sends none (omitted, not 0 or null)', async () => {
    const tree = await mount();
    await selectInput(tree, 'in-bare');
    await typeQuantity(tree, '2');
    await save(tree);

    expect(posts).toHaveLength(1);
    const body = posts[0]!.body;
    expect(body['inputName']).toBe('Plain Mix');
    expect(body['inputType']).toBe('OTHER');
    expect(body).not.toHaveProperty('nitrogenPct');
    expect(body).not.toHaveProperty('phosphorusPct');
    expect(body).not.toHaveProperty('potassiumPct');
    expect(body).not.toHaveProperty('applicationMethod');
    expect(body).not.toHaveProperty('notes');
  });

  it('BR-56: saving with no input chosen is blocked with the input-required alert and no request', async () => {
    const tree = await mount();
    await typeQuantity(tree, '5');
    await save(tree);

    expect(posts).toHaveLength(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0]![0]).toBe(t('farmer.logFertigation.alert.inputRequiredTitle'));
  });

  it('BR-56f: the cost card is an empty optional field: no invented price, amount, formula or "AUTO" badge', async () => {
    const tree = await mount();
    const text = textOf(tree);
    // Dev's placeholder: 60 kg x Rs 12 = Rs 720.
    expect(text).not.toContain('720');
    expect(text).not.toContain('₹12');
    // The old "COST · qty UNIT × ₹price" formula line (no unit price exists) is gone.
    expect(text).not.toContain('COST ·');
    expect(text).not.toContain(t('farmer.logFertigation.cost.badge'));
    expect(text).toContain(t('farmer.logFertigation.cost.badgeOptional'));
    const cost = tree.root.findByProps({ testID: 'logFertigation.cost' });
    expect(cost.props.value).toBe('');
  });

  it('the designed "Next application date" block is present, with no fabricated date or interval', async () => {
    const tree = await mount();
    expect(tree.root.findAllByProps({ testID: 'logFertigation.nextDate' }).length).toBeGreaterThan(0);
    const text = textOf(tree);
    expect(text).toContain('Next application date');
    expect(text).not.toContain('31 Jul 2026');
    expect(text).not.toContain('+14');

    // The quantity box starts empty now (no invented default), so type one to reach the POST.
    await selectInput(tree, 'in-full');
    await typeQuantity(tree, '5');
    await save(tree);
    expect(posts).toHaveLength(1);
    expect(String(posts[0]!.body['notes'] ?? '')).not.toMatch(/next application|31 Jul 2026/i);
  });

  async function typeCost(tree: renderer.ReactTestRenderer, value: string): Promise<void> {
    const input = tree.root.findByProps({ testID: 'logFertigation.cost' });
    await act(async () => {
      (input.props.onChangeText as (v: string) => void)(value);
    });
  }

  it('BR-56: an amount typed in the cost card is sent as costInr, a decimal string (never a number)', async () => {
    const tree = await mount();
    await selectInput(tree, 'in-full');
    await typeQuantity(tree, '2');
    await typeCost(tree, '1200.50');
    await save(tree);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body['costInr']).toBe('1200.50');
    expect(typeof posts[0]!.body['costInr']).toBe('string');
  });

  it('BR-56: whole rupees and ".5" are normalised without going through a float; spaces are trimmed', async () => {
    for (const [typed, sent] of [
      ['250', '250'],
      ['  75.5 ', '75.5'],
      ['.5', '0.5'],
      ['00012', '12'],
    ] as const) {
      posts = [];
      const tree = await mount();
      await selectInput(tree, 'in-full');
      await typeQuantity(tree, '2');
      await typeCost(tree, typed);
      await save(tree);
      expect(posts[0]!.body['costInr'], typed).toBe(sent);
    }
  });

  it('BR-56: an empty (or blank) cost is omitted from the POST, not sent as "", 0 or null', async () => {
    for (const typed of ['', '   ']) {
      posts = [];
      const tree = await mount();
      await selectInput(tree, 'in-full');
      await typeQuantity(tree, '2');
      await typeCost(tree, typed);
      await save(tree);
      expect(posts).toHaveLength(1);
      expect(posts[0]!.body).not.toHaveProperty('costInr');
    }
  });

  it('BR-56: an invalid cost (not a number, zero, more than 2 decimals, too many digits) is blocked with a message and nothing is sent', async () => {
    for (const bad of ['abc', '0', '12.345', '123456789', '-5']) {
      posts = [];
      const tree = await mount();
      await selectInput(tree, 'in-full');
      await typeQuantity(tree, '2');
      await typeCost(tree, bad);
      await save(tree);
      expect(posts, bad).toHaveLength(0);
      expect(tree.root.findAllByProps({ testID: 'logFertigation.costError' }).length, bad).toBeGreaterThan(0);
    }
  });

  it('the screen sources no unit price: cost is only what the farmer typed', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../screens/farm/crops/LogFertigationScreen.tsx'), 'utf8');
    expect(src).not.toMatch(/pricePerUnit|unitPrice|UNIT_PRICE|\* *price|price *\*/i);
    expect(src).not.toMatch(/Math\.round|parseFloat|toFixed|Number\(cost/);
  });

  // --- Next application date (optional, farmer-picked) ---
  const pressNode = async (node: renderer.ReactTestInstance) => {
    await act(async () => {
      (node.props.onPress as () => void)();
    });
  };
  const byText = (tree: renderer.ReactTestRenderer, text: string): renderer.ReactTestInstance =>
    tree.root.find(
      (n) =>
        (n.type as unknown) === 'TouchableOpacity' &&
        typeof n.props.onPress === 'function' &&
        n.findAll((x) => (x.type as unknown) === 'Text').some((x) => x.children.join('') === text),
    );
  const isoOf = (y: number, m: number, d: number) =>
    `${String(y).padStart(4, '0')}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  /** Picks the 15th of the month `monthDelta` away from today's, through the real calendar overlay. */
  async function pickDate(tree: renderer.ReactTestRenderer, monthDelta: number): Promise<string> {
    const [y, m] = todayInKolkata().split('-').map(Number) as [number, number];
    await pressNode(tree.root.findByProps({ testID: 'logFertigation.nextDate.pick' }));
    const nav = monthDelta > 0 ? t('farmer.pestManagement.report.nextMonth') : t('farmer.pestManagement.report.prevMonth');
    for (let i = 0; i < Math.abs(monthDelta); i += 1) {
      await pressNode(tree.root.findByProps({ accessibilityLabel: nav }));
    }
    await pressNode(byText(tree, '15'));
    await pressNode(byText(tree, t('farmer.pestManagement.report.applyDate')));
    const target = new Date(y, m - 1 + monthDelta, 15);
    return isoOf(target.getFullYear(), target.getMonth(), 15);
  }

  it('the next application date starts empty and nothing is sent for it when none is picked', async () => {
    const tree = await mount();
    expect(textOf(tree)).toContain(t('farmer.nextApplicationDate.placeholder'));
    expect(tree.root.findAllByProps({ testID: 'logFertigation.nextDate.clear' }).length).toBe(0);
    await selectInput(tree, 'in-full');
    await typeQuantity(tree, '2');
    await save(tree);
    expect(posts[0]!.body).not.toHaveProperty('nextApplicationDate');
  });

  it('BR-38: a picked next date is shown and sent as nextApplicationDate (YYYY-MM-DD)', async () => {
    const tree = await mount();
    const iso = await pickDate(tree, 1);
    const value = renderedText(tree.root.findByProps({ testID: 'logFertigation.nextDate.value' }).children as never).join('');
    expect(value).toBe(formatAppliedDate(iso, true));
    expect(tree.root.findAllByProps({ testID: 'logFertigation.nextDate.clear' }).length).toBeGreaterThan(0);
    await selectInput(tree, 'in-full');
    await typeQuantity(tree, '2');
    await save(tree);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body['nextApplicationDate']).toBe(iso);
    expect(posts[0]!.body['appliedOn']).toBe(todayInKolkata());
  });

  it('a next date before the day applied is blocked with a message and nothing is sent', async () => {
    const tree = await mount();
    await pickDate(tree, -1);
    expect(tree.root.findAllByProps({ testID: 'logFertigation.nextDate.error' }).length).toBeGreaterThan(0);
    expect(textOf(tree)).toContain(t('farmer.nextApplicationDate.beforeApplied'));
    await selectInput(tree, 'in-full');
    await typeQuantity(tree, '2');
    await save(tree);
    expect(posts).toHaveLength(0);
  });

  it('clearing a picked next date omits it again', async () => {
    const tree = await mount();
    await pickDate(tree, 1);
    await pressNode(tree.root.findByProps({ testID: 'logFertigation.nextDate.clear' }));
    expect(textOf(tree)).toContain(t('farmer.nextApplicationDate.placeholder'));
    await selectInput(tree, 'in-full');
    await typeQuantity(tree, '2');
    await save(tree);
    expect(posts[0]!.body).not.toHaveProperty('nextApplicationDate');
  });

  it("'Log now' from a reminder pre-selects the crop and the same-named approved input (case-insensitive)", async () => {
    cropItemsState.items = [CROP, { ...CROP, id: 'other-crop-id', name: 'Cabbage' }];
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        React.createElement(LogFertigationScreen, {
          crop: null,
          initialCropId: 'other-crop-id',
          initialInputName: 'neem COMPOST',
          onBack: () => undefined,
        }),
      );
    });
    await settle();
    expect(textOf(tree)).toContain('Cabbage');
    expect(textOf(tree)).toContain('Neem Compost');
    await typeQuantity(tree, '2');
    await save(tree);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body['inputName']).toBe('Neem Compost');
  });

  it("'Log now' with an input the approved list does not have leaves the input for the farmer to choose", async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        React.createElement(LogFertigationScreen, {
          crop: null,
          initialCropId: CROP.id,
          initialInputName: 'Something not approved',
          onBack: () => undefined,
        }),
      );
    });
    await settle();
    expect(textOf(tree)).toContain(t('farmer.logFertigation.input.placeholder'));
    await typeQuantity(tree, '2');
    await save(tree);
    expect(posts).toHaveLength(0);
    expect(alertSpy.mock.calls[0]![0]).toBe(t('farmer.logFertigation.alert.inputRequiredTitle'));
  });

  it('the reference card keeps its layout but shows no invented pH/NPK targets', async () => {
    const tree = await mount();
    expect(tree.root.findAllByProps({ testID: 'logFertigation.referenceCard' }).length).toBeGreaterThan(0);
    const text = textOf(tree);
    expect(text).toContain('REFERENCE · CARROT');
    // The footer leaked an internal design number ("Screen 38") into the UI; it is no longer rendered.
    expect(text).not.toContain('Screen 38');
    expect(text).not.toMatch(/Screen \d+/);
    expect(text).not.toContain(t('farmer.logFertigation.reference.footer'));
    // The server sent no reference for this crop: every value is the neutral dash, never a made-up number.
    const values = tree.root
      .findAllByProps({ testID: 'logFertigation.referenceValue' })
      .map((n) => renderedText(n.children as never).join(''));
    for (const fake of ['5.5', '40', '30', '50']) {
      expect(values).not.toContain(fake);
    }
    expect(values).toEqual(['—', '—', '—', '—']);
  });

  it.each(['0', '1.234', 'abc', ''])('BR-56a: quantity %j blocks the save with no request', async (qty) => {
    const tree = await mount();
    await selectInput(tree, 'in-full');
    await typeQuantity(tree, qty);
    await save(tree);
    expect(posts).toHaveLength(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0]![0]).toBe(t('farmer.logFertigation.alert.invalidQuantityTitle'));
  });

  it('BR-56: with no crop to log against, nothing is sent', async () => {
    cropItemsState.items = [];
    const tree = await mount(null);
    await save(tree);
    expect(posts).toHaveLength(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('BR-56: a server rejection surfaces the problem detail, and a retry replays the same Idempotency-Key', async () => {
    const keys: (string | null)[] = [];
    answerPost = () =>
      jsonResponse(
        { type: 'about:blank', title: 'Validation Failed', status: 422, code: 'VALIDATION_FAILED', detail: 'appliedOn is in the future' },
        422,
      );
    const tree = await mount();
    // The quantity box starts empty now (no invented default), so choose an input and type one to reach the POST.
    await selectInput(tree, 'in-full');
    await typeQuantity(tree, '5');
    await save(tree);
    keys.push(posts[0]!.key);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0]![0]).toBe(t('farmer.logFertigation.alert.saveFailedTitle'));
    expect(alertSpy.mock.calls[0]![1]).toBe('appliedOn is in the future');

    await save(tree);
    keys.push(posts[1]!.key);
    expect(posts).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it('BR-56: the save button is disabled while a save is in flight (no double submit)', async () => {
    let release!: () => void;
    answerPost = () =>
      new Promise<Response>((resolve) => {
        release = () => resolve(jsonResponse({ id: 'x' }, 201));
      });
    const tree = await mount();
    await selectInput(tree, 'in-full');
    // The quantity box starts empty now (no invented default), so type one to reach the POST.
    await typeQuantity(tree, '5');
    const btn = tree.root.findByProps({ testID: 'logFertigation.save' });
    let pending!: Promise<void>;
    await act(async () => {
      pending = (btn.props.onPress as () => Promise<void>)();
    });
    expect(tree.root.findByProps({ testID: 'logFertigation.save' }).props.disabled).toBe(true);
    await act(async () => {
      release();
      await pending;
    });
    expect(tree.root.findByProps({ testID: 'logFertigation.save' }).props.disabled).toBe(false);
  });

  it('nothing is preselected and the quantity box starts empty; choosing an input fills unit, method and dosage guidance from the server', async () => {
    const tree = await mount();
    const qty = () => tree.root.findByProps({ testID: 'logFertigation.quantity' });
    expect(qty().props.value).toBe('');
    expect(textOf(tree)).toContain(t('farmer.logFertigation.input.placeholder'));
    expect(renderedText(tree.root.findByProps({ testID: 'logFertigation.dosage' }).children as never).join('')).toBe('—');

    await selectInput(tree, 'in-full');

    // Still no invented default quantity after choosing an input.
    expect(qty().props.value).toBe('');
    const text = textOf(tree);
    expect(text).toContain(t('farmer.logFertigation.unit.kg'));
    expect(text).toContain(t('farmer.logFertigation.method.drench'));
    expect(
      renderedText(tree.root.findByProps({ testID: 'logFertigation.dosage' }).children as never).join(''),
    ).toBe('2 kg per plant');
  });

  it('the field boxes are at least the comfortable minimum height (owner: inputs were too small)', async () => {
    const tree = await mount();
    const flatten = (style: unknown): Record<string, unknown> =>
      !style ? {} : Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : (style as Record<string, unknown>);
    const qty = flatten(tree.root.findByProps({ testID: 'logFertigation.quantity' }).props.style);
    expect(qty['minHeight']).toBeGreaterThanOrEqual(FIELD_MIN_HEIGHT);
    expect(qty).not.toHaveProperty('height');
    expect(qty['fontSize']).toBeGreaterThanOrEqual(FIELD_FONT_SIZE);
    const phi = flatten(tree.root.findByProps({ accessibilityLabel: t('farmer.logFertigation.phi.a11y') }).props.style);
    expect(phi['minHeight']).toBeGreaterThanOrEqual(FIELD_MIN_HEIGHT);
    for (const label of [
      t('farmer.logFertigation.field.select'),
      t('farmer.logFertigation.unit.select'),
    ]) {
      const box = flatten(tree.root.findByProps({ accessibilityLabel: label }).props.style);
      expect(box['minHeight'], label).toBeGreaterThanOrEqual(FIELD_MIN_HEIGHT);
      expect(box, label).not.toHaveProperty('height');
    }
  });

  it('crop list load failure shows a retry state in the field selector instead of an invented field', async () => {
    cropItemsState.items = [];
    cropItemsState.error = new Error('offline');
    const tree = await mount(null);
    const text = textOf(tree);
    expect(text).toContain(t('farmer.logFertigation.field.loadError'));
    expect(text).not.toContain('Zone 1 — Upper Field (Carrot)');
    const field = tree.root.findByProps({ accessibilityLabel: t('farmer.logFertigation.field.select') });
    await act(async () => {
      (field.props.onPress as () => void)();
    });
    expect(cropItemsState.reload).toHaveBeenCalledTimes(1);
  });

  it('the crop picker only offers crops that are in the ground (asks for the IN_GROUND statuses)', async () => {
    await mount();
    expect(cropItemsState.statuses).toEqual(['GROWING']);
  });
});
