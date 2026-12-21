/**
 * Add Input Applied (Crop Detail → Inputs Applied → +) used to hand a local
 * object to `onSave` and persist nothing, with invented prefilled values
 * ("4 L" / "200 ml", "17 Sep 2026, 09:20 AM"). It now POSTs
 * /farmers/me/crops/:farmCropId/inputs (BR-56) with an Idempotency-Key, and
 * nothing is saved that the farmer did not type.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';

const alert = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert },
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
  Path: 'Path',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  appAlert: alert,
  Button: 'Button',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));

const apiPost = vi.hoisted(() => vi.fn());
const apiGet = vi.hoisted(() => vi.fn());
vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, api: { post: apiPost, get: apiGet } };
});

// The farm-wide entry point (no crop) offers the farmer's active crops; the
// hook is stubbed so the only network call the screen makes is the POST.
const cropItemsState = vi.hoisted(() => ({
  items: [] as unknown[],
  loading: false,
  error: null as unknown,
  reload: vi.fn(async () => undefined),
  calls: 0,
}));
vi.mock('../screens/farm/crops/cropItems', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useActiveCropItems: () => {
    cropItemsState.calls += 1;
    return {
      items: cropItemsState.items,
      loading: cropItemsState.loading,
      error: cropItemsState.error,
      reload: cropItemsState.reload,
    };
  },
}));

import { AddInputAppliedScreen } from '../screens/farm/crops/AddInputAppliedScreen';
import type { CropItem } from '../screens/farm/crops/cropItems';
import { addDaysIso, todayInKolkata } from '../screens/certifications/certificationForm';
import { clearCatalogOptionsCache } from '../screens/farm/catalogOptions/useCatalogOptions';
import { setLocale, t } from '../../../i18n/farmer';
import { FIELD_FONT_SIZE, FIELD_MIN_HEIGHT, NOTES_MIN_HEIGHT } from '../screens/farm/formFieldSizes';

const CARROT = 'c0000000-0000-4000-8000-000000000001';
const CARROT_ITEM: CropItem = {
  id: CARROT,
  name: 'Carrot',
  variety: 'Nantes',
  cropType: 'carrot',
  zone: 'Zone 1 — Upper Field',
  zoneShort: 'Zone 1',
  area: '',
  daysOld: null,
  statusType: 'growing',
  statusDays: null,
  statusText: '',
  accentColor: '',
};

function renderedText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}

async function settle(): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function mount(
  props: Partial<React.ComponentProps<typeof AddInputAppliedScreen>> = {},
): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<AddInputAppliedScreen crop={CARROT_ITEM} onBack={() => undefined} {...props} />);
  });
  return tree;
}

function input(tree: renderer.ReactTestRenderer, label: string): renderer.ReactTestInstance {
  return tree.root.find((n) => (n.type as unknown) === 'TextInput' && n.props.accessibilityLabel === label);
}

async function type(tree: renderer.ReactTestRenderer, label: string, value: string): Promise<void> {
  await act(async () => {
    (input(tree, label).props as { onChangeText: (v: string) => void }).onChangeText(value);
  });
}

async function pressLabel(tree: renderer.ReactTestRenderer, label: string): Promise<void> {
  const node = tree.root.find((n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === label);
  await act(async () => {
    (node.props as { onPress: () => void }).onPress();
  });
  await settle();
}

async function fillValid(tree: renderer.ReactTestRenderer, date: string): Promise<void> {
  await type(tree, 'Product or Input Name', '  Vermicompost Tea ');
  await type(tree, 'Quantity', '4.5');
  await type(tree, 'Date and Time', date);
  await type(tree, 'Optional notes', 'after rain');
}

const CABBAGE = 'c0000000-0000-4000-8000-000000000002';
const CABBAGE_ITEM: CropItem = {
  ...CARROT_ITEM,
  id: CABBAGE,
  name: 'Cabbage',
  variety: 'Golden Acre',
  zone: 'Zone 2 — Lower Slope',
  zoneShort: 'Zone 2',
};

function testIds(tree: renderer.ReactTestRenderer): string[] {
  return tree.root.findAll((n) => typeof n.props.testID === 'string').map((n) => n.props.testID as string);
}

async function pressTestId(tree: renderer.ReactTestRenderer, testID: string): Promise<void> {
  const node = tree.root.find((n) => (n.type as unknown) === 'TouchableOpacity' && n.props.testID === testID);
  await act(async () => {
    (node.props as { onPress: () => void }).onPress();
  });
  await settle();
}

// The purpose list (BR-306) and the pest list (pest library) are admin-managed, so the
// screen fetches them: the fixtures below are what the server sends.
const PURPOSES = [
  { id: 'op-1', kind: 'INPUT_PURPOSE', parentId: null, code: 'GENERAL_NUTRITION', name: 'General nutrition', nameTa: 'பொது ஊட்டச்சத்து' },
  { id: 'op-2', kind: 'INPUT_PURPOSE', parentId: null, code: 'PEST_PREVENTION', name: 'Pest prevention', nameTa: null },
  { id: 'op-3', kind: 'INPUT_PURPOSE', parentId: null, code: 'DISEASE_CONTROL', name: 'Disease control', nameTa: null },
  { id: 'op-4', kind: 'INPUT_PURPOSE', parentId: null, code: 'SOIL_FERTILITY', name: 'Soil fertility', nameTa: 'மண் வளம்' },
  { id: 'op-5', kind: 'INPUT_PURPOSE', parentId: null, code: 'FLOWERING_BOOSTER', name: 'Flowering booster', nameTa: null },
];
function pest(id: string, name: string): Record<string, unknown> {
  return {
    id, name, scientificName: null, category: 'Pest', riskLevel: 'Medium', crops: [], season: null,
    symptoms: [], organicTreatments: [], prevention: [], recommendedTreatment: null,
    intervalDays: null, phiDays: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: null,
  };
}
const PESTS = [pest('pest-fruit-borer', 'Fruit Borer'), pest('pest-aphids', 'Aphids')];

beforeEach(() => {
  setLocale('en');
  clearCatalogOptionsCache();
  apiGet.mockReset();
  apiGet.mockImplementation((p: string) => {
    if (p === '/farmers/me/catalog-options?kind=INPUT_PURPOSE') return Promise.resolve({ items: PURPOSES });
    if (p === '/pest-library') return Promise.resolve({ items: PESTS });
    return Promise.reject(new Error(`unexpected path ${p}`));
  });
  cropItemsState.items = [];
  cropItemsState.loading = false;
  cropItemsState.error = null;
  cropItemsState.calls = 0;
  cropItemsState.reload.mockClear();
  apiPost.mockReset();
  alert.mockReset();
  apiPost.mockImplementation((_path: string, body: Record<string, unknown>) =>
    Promise.resolve({ id: 'new-1', farmCropId: CARROT, ...body }),
  );
});

describe('AddInputAppliedScreen (BR-56)', () => {
  it('renders the Dev header for the real crop and invents no prefilled quantity or date', async () => {
    const tree = await mount({ initialInputType: 'Fertigation' });
    const text = renderedText(tree.toJSON()).join('');
    expect(text).toContain('Add Input Applied');
    expect(text).toContain('Carrot — Nantes · Zone 1');
    expect(input(tree, 'Quantity').props.value).toBe('');
    expect(input(tree, 'Date and Time').props.value).toBe('');
    // Dev's placeholders are kept as hints only.
    expect(input(tree, 'Quantity').props.placeholder).toBe('200');
    expect(input(tree, 'Date and Time').props.placeholder).toBe('17 Sep 2026, 09:20 AM');
  });

  it('BR-56: Save posts the crop input with an Idempotency-Key, then calls onSave', async () => {
    const onSave = vi.fn();
    const tree = await mount({ initialInputType: 'Fertigation', onSave });
    await fillValid(tree, '12 Jul 2026, 07:00 AM');
    await pressLabel(tree, 'Save Input');

    expect(apiPost).toHaveBeenCalledTimes(1);
    const [p, body, key] = apiPost.mock.calls[0]!;
    expect(p).toBe(`/farmers/me/crops/${CARROT}/inputs`);
    // BR-56j: a fertigation is now its own inputType (it used to be sent as OTHER).
    expect(body).toEqual({
      inputType: 'FERTIGATION',
      inputName: 'Vermicompost Tea',
      appliedOn: '2026-07-12',
      quantity: 4.5,
      unit: 'LITRE',
      notes: 'after rain',
    });
    expect(typeof key).toBe('string');
    expect((key as string).length).toBeGreaterThan(0);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith();
  });

  it('BR-56: a pest treatment is saved as a PESTICIDE input with the chosen unit; ISO dates are accepted', async () => {
    const tree = await mount({ initialInputType: 'Pest Treatment' });
    await type(tree, 'Product or Input Name', 'Neem Oil');
    await type(tree, 'Quantity', '200');
    await type(tree, 'Date and Time', '2026-07-11');
    await pressLabel(tree, 'Save Input');
    const body = apiPost.mock.calls[0]![1] as Record<string, unknown>;
    expect(body).toEqual({
      inputType: 'PESTICIDE',
      inputName: 'Neem Oil',
      appliedOn: '2026-07-11',
      quantity: 200,
      unit: 'ML',
    });
  });

  it('BR-56: a retried save after a failure replays the same Idempotency-Key', async () => {
    apiPost.mockRejectedValueOnce(new Error('network'));
    const tree = await mount({ initialInputType: 'Fertigation' });
    await fillValid(tree, '2026-07-12');
    await pressLabel(tree, 'Save Input');
    expect(alert).toHaveBeenCalledWith(t('farmer.addInput.error.title'), t('farmer.addInput.error.saveFailed'), undefined, { tone: 'error' });
    await pressLabel(tree, 'Save Input');
    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(apiPost.mock.calls[1]![2]).toBe(apiPost.mock.calls[0]![2]);
  });

  it('BR-56a: rejects a zero, negative or non-numeric quantity without calling the API', async () => {
    const tree = await mount({ initialInputType: 'Fertigation' });
    await fillValid(tree, '2026-07-12');
    for (const bad of ['0', '-2', 'abc', '']) {
      await type(tree, 'Quantity', bad);
      await pressLabel(tree, 'Save Input');
    }
    expect(apiPost).not.toHaveBeenCalled();
    expect(alert).toHaveBeenLastCalledWith(t('farmer.addInput.error.title'), t('farmer.addInput.error.quantity'), undefined, { tone: 'error' });
  });

  it('BR-56b: rejects a future or non-calendar date without calling the API', async () => {
    const tree = await mount({ initialInputType: 'Fertigation' });
    await fillValid(tree, addDaysIso(todayInKolkata(), 1));
    await pressLabel(tree, 'Save Input');
    expect(alert).toHaveBeenLastCalledWith(t('farmer.addInput.error.title'), t('farmer.addInput.error.futureDate'), undefined, { tone: 'error' });
    for (const bad of ['30 Feb 2026', '2026-02-30', 'yesterday', '']) {
      await type(tree, 'Date and Time', bad);
      await pressLabel(tree, 'Save Input');
      expect(alert).toHaveBeenLastCalledWith(t('farmer.addInput.error.title'), t('farmer.addInput.error.date'), undefined, { tone: 'error' });
    }
    expect(apiPost).not.toHaveBeenCalled();
  });

  it('keeps the Dev required-name message and does not save', async () => {
    const tree = await mount({ initialInputType: 'Fertigation' });
    await type(tree, 'Quantity', '4');
    await type(tree, 'Date and Time', '2026-07-12');
    await pressLabel(tree, 'Save Input');
    expect(alert).toHaveBeenLastCalledWith('Required Field', 'Please enter a product or input name.', undefined, { tone: 'warning' });
    expect(apiPost).not.toHaveBeenCalled();
  });

  it('fails closed with no crop: nothing is saved against a guessed crop', async () => {
    const tree = await mount({ crop: null, initialInputType: 'Fertigation' });
    expect(renderedText(tree.toJSON()).join('')).not.toContain('Carrot');
    await fillValid(tree, '2026-07-12');
    await pressLabel(tree, 'Save Input');
    expect(apiPost).not.toHaveBeenCalled();
    expect(alert).toHaveBeenLastCalledWith(t('farmer.addInput.error.title'), t('farmer.addInput.error.noCrop'), undefined, { tone: 'error' });
  });

  it('BR-56: opened farm-wide (no crop), the farmer picks the crop and Save posts against it', async () => {
    cropItemsState.items = [CARROT_ITEM, CABBAGE_ITEM];
    const onSave = vi.fn();
    const tree = await mount({ crop: null, initialInputType: 'Fertigation', onSave });
    expect(testIds(tree)).toContain('addInput.cropPicker');

    await pressTestId(tree, 'addInput.cropPicker');
    await pressTestId(tree, `addInput.cropOption.${CABBAGE}`);
    expect(renderedText(tree.toJSON()).join('')).toContain('Cabbage — Golden Acre · Zone 2');

    await fillValid(tree, '2026-07-12');
    await pressLabel(tree, 'Save Input');
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(apiPost.mock.calls[0]![0]).toBe(`/farmers/me/crops/${CABBAGE}/inputs`);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('BR-56: farm-wide, a failed crop list turns the crop field into a retry', async () => {
    cropItemsState.error = new Error('offline');
    const tree = await mount({ crop: null, initialInputType: 'Fertigation' });
    expect(renderedText(tree.toJSON()).join('')).toContain(t('farmer.addInput.crop.loadError'));
    await pressTestId(tree, 'addInput.cropPicker');
    expect(cropItemsState.reload).toHaveBeenCalledTimes(1);
  });

  it('opened from a crop, the crop is fixed: no crop picker and no crop list is fetched', async () => {
    const tree = await mount({ initialInputType: 'Fertigation' });
    expect(testIds(tree)).not.toContain('addInput.cropPicker');
    expect(cropItemsState.calls).toBe(0);
  });

  it('BR-56a: rejects a quantity with more than 2 decimal places (numeric(10,2)) without calling the API', async () => {
    const tree = await mount({ initialInputType: 'Fertigation' });
    await fillValid(tree, '2026-07-12');
    for (const bad of ['4.555', '0.001', '1e3']) {
      await type(tree, 'Quantity', bad);
      await pressLabel(tree, 'Save Input');
      expect(alert).toHaveBeenLastCalledWith(t('farmer.addInput.error.title'), t('farmer.addInput.error.quantity'), undefined, { tone: 'error' });
    }
    expect(apiPost).not.toHaveBeenCalled();

    await type(tree, 'Quantity', '4.55');
    await pressLabel(tree, 'Save Input');
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect((apiPost.mock.calls[0]![1] as Record<string, unknown>)['quantity']).toBe(4.55);
  });

  it('renders its labels from the i18n catalogue (Tamil)', async () => {
    setLocale('ta');
    try {
      const tree = await mount({ initialInputType: 'Fertigation' });
      const text = renderedText(tree.toJSON()).join('\n');
      expect(text).toContain(t('farmer.addInput.title'));
      expect(text).toContain(t('farmer.addInput.save'));
      expect(text).not.toContain('Add Input Applied');
      expect(text).not.toContain('Save Input');
    } finally {
      setLocale('en');
    }
  });
});

describe('AddInputAppliedScreen — inputType, purpose, target pest and applied by (BR-56j, BR-56k)', () => {
  it('BR-56j: a fertigation from Add Input Applied is sent as inputType FERTIGATION, never OTHER', async () => {
    const tree = await mount({ initialInputType: 'Fertigation' });
    await fillValid(tree, '2026-07-12');
    await pressLabel(tree, 'Save Input');
    const body = apiPost.mock.calls[0]![1] as Record<string, unknown>;
    expect(body['inputType']).toBe('FERTIGATION');
  });

  it('BR-56k: AddInputApplied sends the chosen purpose (stable code) and free-text applied by for a fertigation', async () => {
    const tree = await mount({ initialInputType: 'Fertigation' });
    await fillValid(tree, '2026-07-12');
    await pressLabel(tree, t('farmer.addInput.purposeA11y'));
    await pressTestId(tree, 'addInput.purposeOption.SOIL_FERTILITY');
    await type(tree, t('farmer.addInput.appliedByA11y'), '  Lakshmi ');
    // The server's label is shown; the CODE is what is stored.
    expect(renderedText(tree.toJSON()).join('')).toContain('Soil fertility');
    await pressLabel(tree, 'Save Input');

    const body = apiPost.mock.calls[0]![1] as Record<string, unknown>;
    expect(body['purpose']).toBe('SOIL_FERTILITY');
    expect(body['appliedBy']).toBe('Lakshmi');
    // The target pest field is not shown for a fertigation, so nothing is sent for it.
    expect(body).not.toHaveProperty('targetPest');
  });

  it('BR-56k: AddInputApplied sends the chosen target pest (the library pest NAME) for a pest treatment, and no purpose', async () => {
    const tree = await mount({ initialInputType: 'Pest Treatment' });
    await type(tree, 'Product or Input Name', 'Neem Oil');
    await type(tree, 'Quantity', '200');
    await type(tree, 'Date and Time', '2026-07-11');
    await pressLabel(tree, t('farmer.addInput.targetPestA11y'));
    await pressTestId(tree, 'addInput.pestOption.pest-fruit-borer');
    await type(tree, t('farmer.addInput.appliedByA11y'), 'Contract sprayer');
    await pressLabel(tree, 'Save Input');

    expect(apiPost.mock.calls[0]![1]).toEqual({
      inputType: 'PESTICIDE',
      inputName: 'Neem Oil',
      appliedOn: '2026-07-11',
      quantity: 200,
      unit: 'ML',
      targetPest: 'Fruit Borer',
      appliedBy: 'Contract sprayer',
    });
  });

  it('BR-56k: nothing is preselected and no invented worker is offered; untouched optional fields are not sent', async () => {
    const tree = await mount({ initialInputType: 'Pest Treatment' });
    const text = renderedText(tree.toJSON()).join('\n');
    for (const invented of ['Raju', 'Mani', 'Self', 'Contractor']) {
      expect(text, invented).not.toContain(invented);
    }
    // The target pest field shows "not specified", not a preselected pest. (The mocked Modal
    // renders its option list even when closed, so the field itself is checked, not the screen.)
    const pestField = tree.root.find(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === t('farmer.addInput.targetPestA11y'),
    );
    expect(pestField.findByType('Text' as unknown as React.ElementType).props.children).toBe(
      t('farmer.addInput.optionNone'),
    );
    // Applied by is a free-text field, not a picker of made-up names.
    expect(input(tree, t('farmer.addInput.appliedByA11y')).props.value).toBe('');
    await type(tree, 'Product or Input Name', 'Neem Oil');
    await type(tree, 'Quantity', '200');
    await type(tree, 'Date and Time', '2026-07-11');
    await pressLabel(tree, 'Save Input');
    const body = apiPost.mock.calls[0]![1] as Record<string, unknown>;
    expect(body).not.toHaveProperty('purpose');
    expect(body).not.toHaveProperty('targetPest');
    expect(body).not.toHaveProperty('appliedBy');
  });

  it('BR-56k: purpose option labels come from the server (Tamil name when set)', async () => {
    setLocale('ta');
    try {
      const tree = await mount({ initialInputType: 'Fertigation' });
      await pressLabel(tree, t('farmer.addInput.purposeA11y'));
      const text = renderedText(tree.toJSON()).join('\n');
      expect(text).toContain('மண் வளம்');
      expect(text).toContain('பொது ஊட்டச்சத்து');
      expect(text).not.toContain('Soil fertility');
      // No Tamil name sent: falls back to the English name.
      expect(text).toContain('Pest prevention');
      await pressTestId(tree, 'addInput.purposeOption.SOIL_FERTILITY');
      const field = tree.root.find(
        (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === t('farmer.addInput.purposeA11y'),
      );
      expect(field.findByType('Text' as unknown as React.ElementType).props.children).toBe('மண் வளம்');
    } finally {
      setLocale('en');
    }
  });

  it('BR-56k: target pest options are the pest library entries by name, in any language', async () => {
    setLocale('ta');
    try {
      const tree = await mount({ initialInputType: 'Pest Treatment' });
      await pressLabel(tree, t('farmer.addInput.targetPestA11y'));
      const text = renderedText(tree.toJSON()).join('\n');
      expect(text).toContain('Fruit Borer');
      expect(text).toContain('Aphids');
    } finally {
      setLocale('en');
    }
  });
});

describe('AddInputAppliedScreen — field sizes (owner: inputs were too small)', () => {
  const flatten = (style: unknown): Record<string, unknown> =>
    !style ? {} : Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : (style as Record<string, unknown>);

  it('single-line boxes are at least the comfortable minimum height, and notes is ~4 lines and top-aligned', async () => {
    const tree = await mount();
    for (const label of ['Product or Input Name', 'Quantity', 'Date and Time']) {
      const box = flatten(input(tree, label).parent!.props.style);
      expect(box['minHeight'], label).toBeGreaterThanOrEqual(FIELD_MIN_HEIGHT);
      expect(box, label).not.toHaveProperty('height');
      expect(flatten(input(tree, label).props.style)['fontSize'], label).toBeGreaterThanOrEqual(FIELD_FONT_SIZE);
    }
    const unit = tree.root.find(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === t('farmer.addInput.selectUnitA11y'),
    );
    expect(flatten(unit.props.style)['minHeight']).toBeGreaterThanOrEqual(FIELD_MIN_HEIGHT);
    const notes = flatten(input(tree, 'Optional notes').props.style);
    expect(notes['minHeight']).toBeGreaterThanOrEqual(NOTES_MIN_HEIGHT);
    expect(notes['textAlignVertical']).toBe('top');
  });
});

/** Picks `day` of the month the calendar opens on (the applied date's month), through the real overlay. */
async function pickNextDay(tree: renderer.ReactTestRenderer, day: number): Promise<void> {
  const press = async (node: renderer.ReactTestInstance) => {
    await act(async () => {
      (node.props as { onPress: () => void }).onPress();
    });
  };
  const byText = (text: string) =>
    tree.root.find(
      (n) =>
        (n.type as unknown) === 'TouchableOpacity' &&
        typeof n.props.onPress === 'function' &&
        n.findAll((x) => (x.type as unknown) === 'Text').some((x) => x.children.join('') === text),
    );
  await press(tree.root.find((n) => n.props.testID === 'addInput.nextDate.pick' && typeof n.props.onPress === 'function'));
  await press(byText(String(day)));
  await press(byText(t('farmer.pestManagement.report.applyDate')));
  await settle();
}

describe('AddInputAppliedScreen — optional next application date (fertigation only)', () => {
  it('BR-38: a fertigation with no next date sends none; the field starts empty', async () => {
    const tree = await mount({ initialInputType: 'Fertigation' });
    expect(renderedText(tree.toJSON()).join('')).toContain(t('farmer.addInput.nextDate'));
    expect(renderedText(tree.toJSON()).join('')).toContain(t('farmer.nextApplicationDate.placeholder'));
    await fillValid(tree, '2026-07-12');
    await pressLabel(tree, 'Save Input');
    expect(apiPost.mock.calls[0]![1] as Record<string, unknown>).not.toHaveProperty('nextApplicationDate');
  });

  it('BR-38: a picked next date is sent as nextApplicationDate on create (YYYY-MM-DD)', async () => {
    const tree = await mount({ initialInputType: 'Fertigation' });
    await fillValid(tree, '2026-07-12');
    await pickNextDay(tree, 20);
    await pressLabel(tree, 'Save Input');
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect((apiPost.mock.calls[0]![1] as Record<string, unknown>)['nextApplicationDate']).toBe('2026-07-20');
  });

  it('a next date before the applied date is blocked with a message and nothing is saved', async () => {
    const tree = await mount({ initialInputType: 'Fertigation' });
    await fillValid(tree, '2026-07-12');
    await pickNextDay(tree, 5);
    expect(testIds(tree)).toContain('addInput.nextDate.error');
    await pressLabel(tree, 'Save Input');
    expect(apiPost).not.toHaveBeenCalled();
  });

  it('clearing a picked next date omits it again', async () => {
    const tree = await mount({ initialInputType: 'Fertigation' });
    await fillValid(tree, '2026-07-12');
    await pickNextDay(tree, 20);
    await pressTestId(tree, 'addInput.nextDate.clear');
    await pressLabel(tree, 'Save Input');
    expect(apiPost.mock.calls[0]![1] as Record<string, unknown>).not.toHaveProperty('nextApplicationDate');
  });

  it('a pest treatment has no next date field and sends none', async () => {
    const tree = await mount({ initialInputType: 'Pest Treatment' });
    expect(testIds(tree)).not.toContain('addInput.nextDate');
    await fillValid(tree, '2026-07-12');
    await pressLabel(tree, 'Save Input');
    expect(apiPost.mock.calls[0]![1] as Record<string, unknown>).not.toHaveProperty('nextApplicationDate');
  });
});
