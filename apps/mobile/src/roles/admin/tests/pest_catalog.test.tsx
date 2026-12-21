/**
 * BR-308 / BR-309 render tests for the admin Pest Library, Treatment Guides list and the Add / Edit
 * forms: write actions only with pest.library.manage, the Retired badge with "Include retired",
 * honest empty / error (Retry) / no-access states, retire through a confirm, and none of the old
 * invented sample text. Hooks are mocked: plain-Node vitest cannot run TanStack Query.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

const alertMock = vi.hoisted(() => vi.fn());
vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    ActivityIndicator: 'ActivityIndicator',
    Alert: { alert: alertMock },
    FlatList: ({ data, renderItem }: { data: unknown[]; renderItem: (a: { item: unknown }) => React.ReactNode }) =>
      R.createElement('FlatList', null, data.map((item, i) => R.createElement(R.Fragment, { key: i }, renderItem({ item })))),
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o['ios'] ?? o['default'] },
    Pressable: 'Pressable',
    SafeAreaView: 'SafeAreaView',
    ScrollView: 'ScrollView',
    StatusBar: 'StatusBar',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, hairlineWidth: 1 },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({
  default: 'Svg', Circle: 'Circle', Ellipse: 'Ellipse', G: 'G', Line: 'Line', Path: 'Path', Polyline: 'Polyline', Polygon: 'Polygon', Rect: 'Rect',
}));
vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  buildThemeForRole: () => ({}),
  ThemeProvider: ({ children }: { children?: React.ReactNode }) => children,
  EmptyState: 'EmptyState',
  SkeletonScreen: 'SkeletonScreen',
}));

const hooks = vi.hoisted(() => ({
  useAdminQuery: vi.fn(),
  useAdminMutation: vi.fn(),
  useAdminInputs: vi.fn(),
  useCropMasterList: vi.fn(),
}));
vi.mock('../api/hooks', () => ({ useAdminQuery: hooks.useAdminQuery, useAdminMutation: hooks.useAdminMutation }));
vi.mock('../api/inputsHooks', () => ({ useAdminInputs: hooks.useAdminInputs }));
vi.mock('../api/produceHooks', () => ({ useCropMasterList: hooks.useCropMasterList }));

import { AddNewPestScreen, EditPestScreen, PestLibraryScreen, mapPestLibraryItem } from '../screens/inputs/PestLibraryScreen';
import { ApplicationTreatmentGuidesScreen, toTreatmentGuideItem } from '../screens/inputs/ApplicationTreatmentGuidesScreen';
import { AddNewGuideScreen, EditGuideScreen } from '../screens/inputs/AddNewGuideScreen';
import type { PestLibraryItem, TreatmentGuideView } from '../api/pestLibrary';
import { makeCan } from '../permissions/can';
import { t } from '../i18n';

const VIEW = 'pest.library.view';
const MANAGE = 'pest.library.manage';
const CROPS = 'admin.crop_taxonomy.manage';

const mutation = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };
const refetch = vi.fn();

function pest(over: Partial<PestLibraryItem> = {}): PestLibraryItem {
  return {
    id: 'p1', name: 'Late blight', scientificName: null, category: 'Disease', riskLevel: 'High', crops: ['Potato'], cropIds: ['c1'],
    season: null, symptoms: [], organicTreatments: [], prevention: [], recommendedTreatment: null, intervalDays: null, phiDays: null,
    isActive: true, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-11-02T00:00:00Z', ...over,
  };
}
function guide(over: Partial<TreatmentGuideView> = {}): TreatmentGuideView {
  return {
    id: 'g1', pestId: null, cropId: null, cropName: null, title: 'Blight guide', method: 'preventive', summary: 'Spray early',
    dosage: null, applicationSteps: [], phiDays: null, safetyNotes: null, inputId: null, growingStage: null, frequency: null,
    restrictions: null, isActive: true, createdBy: null, updatedBy: null, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-11-02T00:00:00Z', ...over,
  };
}

let listState: { data?: { items: unknown[] }; isLoading: boolean; isError: boolean; refetch: typeof refetch };
function setList(items: unknown[] | null, flags: { isLoading?: boolean; isError?: boolean } = {}) {
  listState = { ...(items ? { data: { items } } : {}), isLoading: flags.isLoading ?? false, isError: flags.isError ?? false, refetch };
}

beforeEach(() => {
  vi.clearAllMocks();
  setList([]);
  hooks.useAdminQuery.mockImplementation(() => listState);
  hooks.useAdminMutation.mockReturnValue(mutation);
  hooks.useAdminInputs.mockReturnValue({ items: [], isLoading: false, error: null, refresh: vi.fn(), hasMore: false, loadMore: vi.fn() });
  hooks.useCropMasterList.mockReturnValue({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() });
});

function textOf(node: ReactTestInstance): string[] {
  return node.findAll((n) => (n.type as unknown) === 'Text').flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'));
}
const allText = (tree: renderer.ReactTestRenderer) => textOf(tree.root).join('\n');
const byTestId = (tree: renderer.ReactTestRenderer, id: string) => tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
async function render(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  return tree;
}
async function press(node: ReactTestInstance) {
  await act(async () => {
    (node.props.onPress as () => void)();
  });
}
const noop = () => undefined;
/** The innermost touchable whose own text is exactly `label` (outer cards / modal overlays also contain it). */
function touchable(tree: renderer.ReactTestRenderer, label: string): ReactTestInstance {
  const found = tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).join('').trim() === label);
  expect(found.length, `touchable "${label}"`).toBeGreaterThan(0);
  return found[0]!;
}

describe('Pest Library list (BR-308)', () => {
  it('BR-308: Edit, Retire and Add are hidden without pest.library.manage', async () => {
    setList([pest()]);
    const tree = await render(<PestLibraryScreen can={makeCan([VIEW])} onBack={noop} />);
    expect(allText(tree)).toContain('Late blight');
    expect(byTestId(tree, 'pest-add')).toHaveLength(0);
    expect(byTestId(tree, 'pest-edit-p1')).toHaveLength(0);
    expect(byTestId(tree, 'pest-toggle-p1')).toHaveLength(0);
  });

  it('BR-308: Edit, Retire and Add are shown with pest.library.manage; Retire asks first, then PATCHes isActive:false', async () => {
    setList([pest()]);
    const onEdit = vi.fn();
    const tree = await render(<PestLibraryScreen can={makeCan([VIEW, MANAGE])} onBack={noop} onEditPest={onEdit} />);
    expect(byTestId(tree, 'pest-add')).toHaveLength(1);
    await press(byTestId(tree, 'pest-edit-p1')[0]!);
    expect(onEdit.mock.calls[0]![0].raw.id).toBe('p1');

    await press(byTestId(tree, 'pest-toggle-p1')[0]!);
    expect(mutation.mutate).not.toHaveBeenCalled();
    const buttons = alertMock.mock.calls.at(-1)![2] as { text: string; onPress?: () => void }[];
    buttons.find((b) => b.text === t('pestCatalog.action.retire'))!.onPress!();
    expect(mutation.mutate.mock.calls[0]![0]).toEqual({ id: 'p1', isActive: true });
  });

  it('BR-308: "Include retired" asks for inactive rows and a retired row shows the Retired badge and Reactivate', async () => {
    setList([pest({ id: 'p2', name: 'Old pest', isActive: false })]);
    const tree = await render(<PestLibraryScreen can={makeCan([VIEW, MANAGE])} onBack={noop} />);
    await press(byTestId(tree, 'pest-include-retired')[0]!);
    const lastKey = hooks.useAdminQuery.mock.calls.at(-1)![0] as unknown[];
    expect(JSON.stringify(lastKey)).toContain('"includeInactive":true');
    expect(allText(tree)).toContain(t('pestCatalog.badge.retired'));
    expect(allText(tree)).toContain(t('pestCatalog.action.reactivate'));
  });

  it('shows an empty state, and an error with Retry', async () => {
    setList([]);
    let tree = await render(<PestLibraryScreen can={makeCan([VIEW])} onBack={noop} />);
    expect(byTestId(tree, 'pest-empty')).toHaveLength(1);
    expect(tree.root.findAll((n) => (n.type as unknown) === 'EmptyState')[0]!.props.title).toBe(t('pestCatalog.list.empty.title'));

    setList(null, { isError: true });
    tree = await render(<PestLibraryScreen can={makeCan([VIEW])} onBack={noop} />);
    await press(byTestId(tree, 'pest-retry')[0]!);
    expect(refetch).toHaveBeenCalled();
  });

  it('fails closed without pest.library.view: nothing fetched, an honest no-access state', async () => {
    const tree = await render(<PestLibraryScreen onBack={noop} />);
    expect(hooks.useAdminQuery.mock.calls[0]![2]).toEqual({ enabled: false });
    expect(tree.root.findAll((n) => (n.type as unknown) === 'EmptyState')[0]!.props.title).toBe(t('pestCatalog.list.noAccess.title'));
  });

  it('History shows the real dates and no invented author', async () => {
    setList([pest()]);
    const tree = await render(<PestLibraryScreen can={makeCan([VIEW])} onBack={noop} />);
    await press(touchable(tree, 'History'));
    const message = alertMock.mock.calls.at(-1)![1] as string;
    expect(message).toContain('1 Oct 2026');
    expect(message).toContain('2 Nov 2026');
    expect(message).not.toContain('Agronomy');
  });
});

describe('Pest form (BR-308)', () => {
  it('starts empty on create: none of the old sample text', async () => {
    const tree = await render(<AddNewPestScreen can={makeCan([VIEW, MANAGE, CROPS])} onBack={noop} />);
    const values = tree.root.findAll((n) => (n.type as unknown) === 'TextInput').map((n) => n.props.value as string);
    expect(values.every((v) => v === '')).toBe(true);
    for (const old of ['Agronomy Field Survey', 'Leaves, Stems & Fruits', 'High humidity, cool nights', 'Crop rotation, balanced irrigation', 'Wear protective gear']) {
      expect(JSON.stringify(tree.toJSON())).not.toContain(old);
    }
  });

  it('BR-308: create sends cropIds picked from the crop master', async () => {
    hooks.useCropMasterList.mockReturnValue({
      data: { items: [{ id: 'c9', name: 'Tomato', isActive: true }] }, isLoading: false, isError: false, refetch: vi.fn(),
    });
    const tree = await render(<AddNewPestScreen can={makeCan([VIEW, MANAGE, CROPS])} onBack={noop} />);
    const inputs = tree.root.findAll((n) => (n.type as unknown) === 'TextInput');
    await act(async () => {
      (inputs[0]!.props.onChangeText as (v: string) => void)('Aphid');
    });
    await press(touchable(tree, 'Select...'));
    await press(touchable(tree, 'Pest'));
    await press(byTestId(tree, 'pest-crops-select')[0]!);
    await press(byTestId(tree, 'pest-crop-c9')[0]!);
    await press(byTestId(tree, 'pest-crops-done')[0]!);
    expect(allText(tree)).toContain('Tomato');
    await press(byTestId(tree, 'pest-save')[0]!);
    const body = mutation.mutate.mock.calls[0]![0];
    expect(body).toMatchObject({ name: 'Aphid', category: 'Pest', cropIds: ['c9'] });
    expect(body).not.toHaveProperty('crops');
  });

  it('BR-308: without crop master access the crops are read-only with a note', async () => {
    const tree = await render(
      <EditPestScreen can={makeCan([VIEW, MANAGE])} initialPest={mapPestLibraryItem(pest())} onBack={noop} />,
    );
    expect(byTestId(tree, 'pest-crops-readonly')).toHaveLength(1);
    expect(allText(tree)).toContain('Potato');
    expect(allText(tree)).toContain(t('pestCatalog.crops.noAccess'));
    expect(hooks.useCropMasterList.mock.calls[0]![0]).toEqual({ enabled: false });
  });

  it('BR-308: edit PATCHes only the changed fields', async () => {
    const tree = await render(
      <EditPestScreen can={makeCan([VIEW, MANAGE])} initialPest={mapPestLibraryItem(pest({ intervalDays: 7 }))} onBack={noop} />,
    );
    await act(async () => {
      (byTestId(tree, 'pest-interval-days')[0]!.props.onChangeText as (v: string) => void)('');
    });
    await press(byTestId(tree, 'pest-save')[0]!);
    expect(mutation.mutate.mock.calls[0]![0]).toEqual({ id: 'p1', body: { intervalDays: null } });
  });

  it('BR-308: Save is not offered without pest.library.manage', async () => {
    const tree = await render(<AddNewPestScreen can={makeCan([VIEW])} onBack={noop} />);
    expect(byTestId(tree, 'pest-save')).toHaveLength(0);
    expect(byTestId(tree, 'pest-no-manage')).toHaveLength(1);
  });
});

describe('Treatment Guides list (BR-309)', () => {
  it('BR-309: Edit, Retire and Add are hidden without pest.library.manage and shown with it', async () => {
    setList([guide()]);
    let tree = await render(<ApplicationTreatmentGuidesScreen can={makeCan([VIEW])} onBack={noop} onAddNewGuide={noop} />);
    expect(byTestId(tree, 'guide-add')).toHaveLength(0);
    expect(byTestId(tree, 'guide-edit-g1')).toHaveLength(0);
    expect(byTestId(tree, 'guide-toggle-g1')).toHaveLength(0);
    tree = await render(<ApplicationTreatmentGuidesScreen can={makeCan([VIEW, MANAGE])} onBack={noop} onAddNewGuide={noop} />);
    expect(byTestId(tree, 'guide-add')).toHaveLength(1);
    expect(byTestId(tree, 'guide-edit-g1')).toHaveLength(1);
    await press(byTestId(tree, 'guide-toggle-g1')[0]!);
    const buttons = alertMock.mock.calls.at(-1)![2] as { text: string; onPress?: () => void }[];
    buttons.find((b) => b.text === t('pestCatalog.action.retire'))!.onPress!();
    expect(mutation.mutate.mock.calls[0]![0]).toEqual({ id: 'g1', isActive: true });
  });

  it('BR-309: a retired guide shows the Retired badge when "Include retired" is on', async () => {
    setList([guide({ isActive: false })]);
    const tree = await render(<ApplicationTreatmentGuidesScreen can={makeCan([VIEW, MANAGE])} onBack={noop} onAddNewGuide={noop} />);
    await press(byTestId(tree, 'guide-include-retired')[0]!);
    expect(JSON.stringify(hooks.useAdminQuery.mock.calls.at(-1)![0])).toContain('"includeInactive":true');
    expect(allText(tree)).toContain(t('pestCatalog.badge.retired'));
  });

  it('shows the real pest name from one pest-list load, never the invented "Linked pest" placeholder', async () => {
    const guides = { data: { items: [guide({ id: 'g1', pestId: 'p1' }), guide({ id: 'g2', pestId: 'p1', title: 'Second' })] }, isLoading: false, isError: false, refetch };
    const pests = { data: { items: [pest({ id: 'p1', name: 'Late blight' })] }, isLoading: false, isError: false, refetch };
    hooks.useAdminQuery.mockImplementation((key: unknown) => (JSON.stringify(key).includes('pestLibrary') ? pests : guides));
    const tree = await render(<ApplicationTreatmentGuidesScreen can={makeCan([VIEW])} onBack={noop} onAddNewGuide={noop} />);
    const text = allText(tree);
    expect(text).toContain('Linked: Late blight');
    expect(text).not.toContain('Linked pest');
    // One pest-list request for both guides, not one per guide.
    const pestCalls = hooks.useAdminQuery.mock.calls.filter((c) => JSON.stringify(c[0]).includes('pestLibrary'));
    expect(pestCalls.length).toBeGreaterThan(0);
    expect(pestCalls.every((c) => JSON.stringify(c[0]) === JSON.stringify(pestCalls[0]![0]))).toBe(true);
  });

  it('omits the Linked line entirely when the guide has no pestId', async () => {
    const guides = { data: { items: [guide({ pestId: null })] }, isLoading: false, isError: false, refetch };
    const pests = { data: { items: [pest()] }, isLoading: false, isError: false, refetch };
    hooks.useAdminQuery.mockImplementation((key: unknown) => (JSON.stringify(key).includes('pestLibrary') ? pests : guides));
    const tree = await render(<ApplicationTreatmentGuidesScreen can={makeCan([VIEW])} onBack={noop} onAddNewGuide={noop} />);
    expect(allText(tree)).not.toContain('Linked');
  });

  it('toTreatmentGuideItem resolves the pest name through the supplied resolver', () => {
    expect(toTreatmentGuideItem(guide({ pestId: 'p9' }), (id) => `name-of-${id}`).linkedItem).toBe('name-of-p9');
    expect(toTreatmentGuideItem(guide({ pestId: null })).hasLinkedPest).toBe(false);
  });

  it('Version History shows real dates, never the invented v1.0 line', async () => {
    setList([guide()]);
    const tree = await render(<ApplicationTreatmentGuidesScreen can={makeCan([VIEW])} onBack={noop} onAddNewGuide={noop} />);
    await press(touchable(tree, 'Version History'));
    const message = alertMock.mock.calls.at(-1)![1] as string;
    expect(message).not.toContain('v1.0');
    expect(message).not.toContain('10 Oct 2026');
    expect(message).not.toContain('Agronomy');
    expect(message).toContain('2 Nov 2026');
  });

  it('shows the empty state, an error with Retry, and fails closed without view', async () => {
    setList([]);
    let tree = await render(<ApplicationTreatmentGuidesScreen can={makeCan([VIEW])} onBack={noop} onAddNewGuide={noop} />);
    expect(allText(tree)).toContain('No application guides found');
    setList(null, { isError: true });
    tree = await render(<ApplicationTreatmentGuidesScreen can={makeCan([VIEW])} onBack={noop} onAddNewGuide={noop} />);
    await press(byTestId(tree, 'guide-retry')[0]!);
    expect(refetch).toHaveBeenCalled();
    tree = await render(<ApplicationTreatmentGuidesScreen onBack={noop} onAddNewGuide={noop} />);
    expect(hooks.useAdminQuery.mock.calls.at(-1)![2]).toEqual({ enabled: false });
    expect(tree.root.findAll((n) => (n.type as unknown) === 'EmptyState')[0]!.props.title).toBe(t('pestCatalog.guides.noAccess.title'));
  });
});

describe('Guide form (BR-309)', () => {
  it('starts empty on create: the invented defaults are gone', async () => {
    const tree = await render(<AddNewGuideScreen can={makeCan([VIEW, MANAGE])} onBack={noop} />);
    const values = tree.root.findAll((n) => (n.type as unknown) === 'TextInput').map((n) => n.props.value as string);
    expect(values.every((v) => v === '')).toBe(true);
    const json = JSON.stringify(tree.toJSON());
    for (const old of ['Every 7-10 days, early morning', 'Foliar spray', 'Apply thoroughly', 'Wear protective mask', 'peak noon heat', 'mL/L']) {
      expect(json).not.toContain(old);
    }
  });

  it('BR-309: the linked input comes from APPROVED inputs and is sent as inputId', async () => {
    hooks.useAdminInputs.mockReturnValue({
      items: [{ id: 'in1', name: 'Neem cake' }], isLoading: false, error: null, refresh: vi.fn(), hasMore: false, loadMore: vi.fn(),
    });
    mutation.mutateAsync.mockResolvedValue(guide({ id: 'g9' }));
    const tree = await render(<AddNewGuideScreen can={makeCan([VIEW, MANAGE, 'inputs.catalog.view'])} onBack={noop} />);
    expect(hooks.useAdminInputs.mock.calls[0]![0]).toMatchObject({ status: 'APPROVED' });
    const inputs = tree.root.findAll((n) => (n.type as unknown) === 'TextInput');
    await act(async () => {
      (inputs[0]!.props.onChangeText as (v: string) => void)('Neem guide');
      (inputs[2]!.props.onChangeText as (v: string) => void)('Spray at dusk');
    });
    await press(touchable(tree, 'Select'));
    await press(touchable(tree, 'Curative'));
    await press(byTestId(tree, 'guide-input-select')[0]!);
    await press(touchable(tree, 'Neem cake'));
    expect(allText(tree)).toContain('Neem cake');
    await press(byTestId(tree, 'guide-save')[0]!);
    expect(mutation.mutateAsync.mock.calls[0]![0]).toMatchObject({ title: 'Neem guide', method: 'curative', summary: 'Spray at dusk', inputId: 'in1' });
  });

  it('BR-309: edit PATCHes only changed fields; clearing the input sends null', async () => {
    hooks.useAdminInputs.mockReturnValue({
      items: [{ id: 'in1', name: 'Neem cake' }], isLoading: false, error: null, refresh: vi.fn(), hasMore: false, loadMore: vi.fn(),
    });
    mutation.mutateAsync.mockResolvedValue(guide());
    const item = toTreatmentGuideItem(guide({ inputId: 'in1', frequency: 'Weekly' }));
    const tree = await render(<EditGuideScreen can={makeCan([VIEW, MANAGE, 'inputs.catalog.view'])} initialGuide={item} onBack={noop} />);
    expect(allText(tree)).toContain('Neem cake');
    await press(byTestId(tree, 'guide-input-select')[0]!);
    await press(touchable(tree, t('pestCatalog.picker.clear')));
    await press(byTestId(tree, 'guide-save')[0]!);
    expect(mutation.mutateAsync.mock.calls[0]![0]).toEqual({ id: 'g1', body: { inputId: null } });
  });

  it('BR-309: Save is not offered without pest.library.manage', async () => {
    const tree = await render(<AddNewGuideScreen can={makeCan([VIEW])} onBack={noop} />);
    expect(byTestId(tree, 'guide-save')).toHaveLength(0);
    expect(byTestId(tree, 'guide-no-manage')).toHaveLength(1);
  });
});
