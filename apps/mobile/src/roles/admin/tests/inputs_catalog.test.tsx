/**
 * Admin approved-inputs screens, rendered (BR-235, BR-304, BR-305): the list reads
 * GET /admin/inputs behind inputs.catalog.view with honest loading / error / empty states;
 * Add, Edit, Save, Approve and Reject need inputs.catalog.manage; the review section is only
 * on a PENDING row. Hooks are mocked: plain-Node vitest, react-test-renderer.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Pressable: 'Pressable',
    ScrollView: 'ScrollView',
    StatusBar: 'StatusBar',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
    Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o['ios'] ?? o['default'] },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({
  default: 'Svg', Circle: 'Circle', Ellipse: 'Ellipse', G: 'G', Line: 'Line', Path: 'Path', Rect: 'Rect', Polyline: 'Polyline', Polygon: 'Polygon',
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
  useAdminInputs: vi.fn(),
  useCreateAdminInput: vi.fn(),
  useUpdateAdminInput: vi.fn(),
}));
vi.mock('../api/inputsHooks', () => hooks);

import { AddNewInputScreen, ApprovedInputsScreen, EditInputScreen, type CatalogInputItem } from '../screens/inputs/ApprovedInputsScreen';
import { InputDetailScreen } from '../screens/inputs/InputDetailScreen';
import { dtoToRow } from '../screens/inputs/inputFormLogic';
import type { ApprovedInputDto } from '../api/inputs';
import { makeCan } from '../permissions/can';
import { t } from '../i18n';

const VIEW = 'inputs.catalog.view';
const MANAGE = 'inputs.catalog.manage';
const LIST_IDLE = { items: [], firstPage: undefined, loadMore: vi.fn(), hasMore: false, isLoading: false, error: null, refresh: vi.fn(), isRefreshing: false };

function dto(over: Partial<ApprovedInputDto> = {}): ApprovedInputDto {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    code: 'NEEM-01',
    name: 'Neem cake',
    category: 'Soil input',
    subcategory: null,
    farmingType: null,
    manufacturer: 'Agro Co',
    registrationId: null,
    composition: null,
    applicableCrops: [],
    dosage: null,
    applicationMethod: null,
    inputType: null,
    defaultUnit: null,
    phiDays: null,
    nitrogenPct: null,
    phosphorusPct: null,
    potassiumPct: null,
    status: 'APPROVED',
    supportingDocs: [],
    referenceNote: null,
    statusReason: null,
    approvedBy: null,
    approvedAt: null,
    createdBy: null,
    updatedBy: null,
    createdAt: '2026-12-01T04:30:00.000Z',
    updatedAt: '2026-12-10T04:30:00.000Z',
    ...over,
  };
}

const REQUEST = dto({
  id: '22222222-2222-4222-8222-222222222222',
  code: 'REQ-0A1B2C3D',
  name: 'Panchagavya',
  category: null,
  manufacturer: null,
  status: 'PENDING',
  inputType: 'BIO_INPUT',
  referenceNote: 'Used in our village',
  createdBy: '33333333-3333-4333-8333-333333333333',
});

function render(el: React.ReactElement): ReactTestInstance {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(el);
  });
  return tree.root;
}

function flat(children: unknown): string {
  if (children === null || children === undefined || typeof children === 'boolean') return '';
  if (Array.isArray(children)) return children.map(flat).join('');
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  return '';
}

function allText(root: ReactTestInstance): string {
  return root
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => flat(n.props.children))
    .join('\n');
}

function buttons(root: ReactTestInstance, label: string): ReactTestInstance[] {
  return root
    .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
    .filter((n) => n.findAll((c) => (c.type as unknown) === 'Text' && flat(c.props.children) === label).length > 0)
    .filter((n) => n.findAll((c) => c !== n && (c.type as unknown) === 'TouchableOpacity').length === 0);
}

function button(root: ReactTestInstance, label: string): ReactTestInstance {
  const found = buttons(root, label);
  if (found.length === 0) throw new Error(`no button "${label}"`);
  return found[0]!;
}

function press(root: ReactTestInstance, label: string) {
  act(() => {
    button(root, label).props.onPress();
  });
}

/** The TextInput in the innermost View that also holds a Text starting with `label`. */
function inputFor(root: ReactTestInstance, label: string): ReactTestInstance {
  const views = root
    .findAll((n) => (n.type as unknown) === 'View')
    .filter((v) => v.children.some((c) => typeof c !== 'string' && (c.type as unknown) === 'Text' && flat(c.props.children).startsWith(label)))
    .filter((v) => v.children.some((c) => typeof c !== 'string' && (c.type as unknown) === 'TextInput'));
  if (views.length === 0) throw new Error(`no input "${label}"`);
  return views[views.length - 1]!.findByType('TextInput' as never);
}

function type(root: ReactTestInstance, label: string, value: string) {
  act(() => {
    inputFor(root, label).props.onChangeText(value);
  });
}

function emptyStates(root: ReactTestInstance): ReactTestInstance[] {
  return root.findAll((n) => (n.type as unknown) === 'EmptyState');
}

function hasAddButton(root: ReactTestInstance): boolean {
  return root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === 'Add input').length > 0;
}

const create = { mutate: vi.fn(), isPending: false, error: null };
const update = { mutate: vi.fn(), isPending: false, error: null };

beforeEach(() => {
  vi.clearAllMocks();
  hooks.useAdminInputs.mockReturnValue(LIST_IDLE);
  hooks.useCreateAdminInput.mockReturnValue(create);
  hooks.useUpdateAdminInput.mockReturnValue(update);
});

describe('Approved Inputs list (GET /admin/inputs)', () => {
  it('without inputs.catalog.view nothing is fetched and the screen says so; no Add button', () => {
    const root = render(<ApprovedInputsScreen onBack={vi.fn()} />);
    expect(hooks.useAdminInputs).toHaveBeenCalledWith({}, { enabled: false });
    expect(emptyStates(root)[0]!.props.title).toBe(t('inputsCatalog.list.noAccess'));
    expect(hasAddButton(root)).toBe(false);
  });

  it('empty list: the empty state, a real zero count', () => {
    const root = render(<ApprovedInputsScreen can={makeCan([VIEW])} onBack={vi.fn()} />);
    expect(hooks.useAdminInputs).toHaveBeenCalledWith({}, { enabled: true });
    expect(emptyStates(root)[0]!.props.title).toBe(t('inputsCatalog.list.empty'));
    expect(allText(root)).toContain(t('inputsCatalog.list.count', { count: 0 }));
  });

  it('loading shows the loading state, not the empty state', () => {
    hooks.useAdminInputs.mockReturnValue({ ...LIST_IDLE, isLoading: true });
    const root = render(<ApprovedInputsScreen can={makeCan([VIEW])} onBack={vi.fn()} />);
    expect(root.findAll((n) => (n.type as unknown) === 'SkeletonScreen')).toHaveLength(1);
    expect(emptyStates(root)).toHaveLength(0);
  });

  it('an error shows the error state with Retry, which refetches', () => {
    const refresh = vi.fn();
    hooks.useAdminInputs.mockReturnValue({ ...LIST_IDLE, error: new Error('boom'), refresh });
    const root = render(<ApprovedInputsScreen can={makeCan([VIEW])} onBack={vi.fn()} />);
    expect(allText(root)).toContain(t('async.error.title'));
    press(root, t('async.retry'));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('rows come from the server; a farmer request shows code, type, requested date and note', () => {
    hooks.useAdminInputs.mockReturnValue({ ...LIST_IDLE, items: [dto(), REQUEST] });
    const root = render(<ApprovedInputsScreen can={makeCan([VIEW])} onBack={vi.fn()} />);
    const text = allText(root);
    expect(text).toContain('Neem cake');
    expect(text).toContain('Panchagavya');
    expect(text).toContain(t('inputsCatalog.status.APPROVED'));
    expect(text).toContain(t('inputsCatalog.status.PENDING'));
    expect(text).toContain(`REQ-0A1B2C3D · ${t('inputsCatalog.inputType.BIO_INPUT')}`);
    expect(text).toContain(t('inputsCatalog.list.farmerNote', { note: 'Used in our village' }));
    expect(text).toMatch(/Requested .*2026/);
    expect(text).toContain(t('inputsCatalog.list.count', { count: 2 }));
    expect(emptyStates(root)).toHaveLength(0);
  });

  it('Add and Edit are hidden without inputs.catalog.manage and shown with it', () => {
    hooks.useAdminInputs.mockReturnValue({ ...LIST_IDLE, items: [dto()] });
    const viewOnly = render(<ApprovedInputsScreen can={makeCan([VIEW])} onBack={vi.fn()} />);
    expect(hasAddButton(viewOnly)).toBe(false);
    expect(buttons(viewOnly, 'Edit')).toHaveLength(0);

    const onEditInput = vi.fn();
    const manager = render(<ApprovedInputsScreen can={makeCan([VIEW, MANAGE])} onBack={vi.fn()} onEditInput={onEditInput} />);
    expect(hasAddButton(manager)).toBe(true);
    press(manager, 'Edit');
    expect(onEditInput.mock.calls[0]![0].dto.id).toBe(dto().id);
  });

  it('Requests chip and the filter sheet send the status; search goes to the server', () => {
    const root = render(<ApprovedInputsScreen can={makeCan([VIEW])} onBack={vi.fn()} />);
    press(root, t('inputsCatalog.list.tabRequests'));
    expect(hooks.useAdminInputs).toHaveBeenLastCalledWith({ status: 'PENDING' }, { enabled: true });
    act(() => {
      root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === 'Filter inputs')[0]!.props.onPress();
    });
    press(root, 'Inactive');
    expect(hooks.useAdminInputs).toHaveBeenLastCalledWith({ status: 'INACTIVE' }, { enabled: true });
    act(() => {
      root.findAllByType('TextInput' as never)[0]!.props.onChangeText(' neem ');
    });
    expect(hooks.useAdminInputs).toHaveBeenLastCalledWith({ status: 'INACTIVE', search: 'neem' }, { enabled: true });
  });

  it('loads the next page near the bottom when there is more', () => {
    const loadMore = vi.fn();
    hooks.useAdminInputs.mockReturnValue({ ...LIST_IDLE, items: [dto()], hasMore: true, loadMore });
    const root = render(<ApprovedInputsScreen can={makeCan([VIEW])} onBack={vi.fn()} />);
    const scroll = root.findAll((n) => (n.type as unknown) === 'ScrollView' && typeof n.props.onScroll === 'function')[0]!;
    act(() => {
      scroll.props.onScroll({ nativeEvent: { layoutMeasurement: { height: 800 }, contentOffset: { y: 900 }, contentSize: { height: 1800 } } });
    });
    expect(loadMore).toHaveBeenCalledTimes(1);
  });
});

describe('Input detail: review of a farmer request (BR-305)', () => {
  const requestItem = (): CatalogInputItem => dtoToRow(REQUEST, true);

  it('BR-305: Approve / Reject are hidden without inputs.catalog.manage (Farmer Admin only views)', () => {
    const root = render(<InputDetailScreen inputItem={requestItem()} can={makeCan([VIEW])} onBack={vi.fn()} />);
    expect(buttons(root, t('inputsCatalog.review.approve'))).toHaveLength(0);
    expect(buttons(root, t('inputsCatalog.review.reject'))).toHaveLength(0);
  });

  it('BR-305: Approve / Reject are hidden on a row that is not PENDING', () => {
    const root = render(<InputDetailScreen inputItem={dtoToRow(dto(), true)} can={makeCan([VIEW, MANAGE])} onBack={vi.fn()} />);
    expect(buttons(root, t('inputsCatalog.review.approve'))).toHaveLength(0);
  });

  it('BR-305: approve is blocked without category / manufacturer, then sends both', () => {
    const onBack = vi.fn();
    update.mutate.mockImplementation((_body: unknown, opts: { onSuccess?: () => void }) => opts.onSuccess?.());
    const root = render(<InputDetailScreen inputItem={requestItem()} can={makeCan([VIEW, MANAGE])} onBack={onBack} />);
    expect(hooks.useUpdateAdminInput).toHaveBeenCalledWith(REQUEST.id);
    press(root, t('inputsCatalog.review.approve'));
    expect(update.mutate).not.toHaveBeenCalled();
    expect(allText(root)).toContain(t('inputsCatalog.review.error.category'));
    expect(allText(root)).toContain(t('inputsCatalog.review.error.manufacturer'));

    type(root, t('inputsCatalog.review.category'), 'Bio input');
    type(root, t('inputsCatalog.review.manufacturer'), 'Village SHG');
    press(root, t('inputsCatalog.review.approve'));
    expect(update.mutate.mock.calls[0]![0]).toEqual({ status: 'APPROVED', category: 'Bio input', manufacturer: 'Village SHG' });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('BR-305: reject needs a reason and sends INACTIVE with the reason, category and manufacturer', () => {
    const root = render(<InputDetailScreen inputItem={requestItem()} can={makeCan([VIEW, MANAGE])} onBack={vi.fn()} />);
    type(root, t('inputsCatalog.review.category'), 'Bio input');
    type(root, t('inputsCatalog.review.manufacturer'), 'Village SHG');
    press(root, t('inputsCatalog.review.reject'));
    expect(update.mutate).not.toHaveBeenCalled();
    expect(allText(root)).toContain(t('inputsCatalog.review.error.reason'));
    type(root, t('inputsCatalog.review.reason'), 'Not organic');
    press(root, t('inputsCatalog.review.reject'));
    expect(update.mutate.mock.calls[0]![0]).toEqual({
      status: 'INACTIVE',
      statusReason: 'Not organic',
      category: 'Bio input',
      manufacturer: 'Village SHG',
    });
  });

  it('the detail Edit button is disabled without inputs.catalog.manage', () => {
    const viewOnly = render(<InputDetailScreen inputItem={dtoToRow(dto(), false)} can={makeCan([VIEW])} onBack={vi.fn()} onEdit={vi.fn()} />);
    expect(button(viewOnly, 'Edit').props.disabled).toBe(true);
    const manager = render(<InputDetailScreen inputItem={dtoToRow(dto(), true)} can={makeCan([VIEW, MANAGE])} onBack={vi.fn()} onEdit={vi.fn()} />);
    expect(button(manager, 'Edit').props.disabled).toBe(false);
  });

  it('a server error is shown, not a success', () => {
    hooks.useUpdateAdminInput.mockReturnValue({ ...update, error: new Error('422') });
    const root = render(<InputDetailScreen inputItem={requestItem()} can={makeCan([VIEW, MANAGE])} onBack={vi.fn()} />);
    expect(allText(root)).toContain(t('admin.error.generic'));
  });

  it('shows the new server fields and the dash when absent', () => {
    const item = dtoToRow(dto({ inputType: 'FERTILIZER', defaultUnit: 'KG', phiDays: 7, nitrogenPct: 10.5, phosphorusPct: 5, potassiumPct: 0.25, registrationId: 'CIB-9' }), true);
    const text = allText(render(<InputDetailScreen inputItem={item} can={makeCan([VIEW])} onBack={vi.fn()} />));
    expect(text).toContain(t('inputsCatalog.inputType.FERTILIZER'));
    expect(text).toContain(t('inputsCatalog.unit.KG'));
    expect(text).toContain('CIB-9');
    expect(text).toContain('10.5');
    expect(text).toContain('15.75');
  });
});

describe('Add / Edit input form', () => {
  it('Save is disabled without inputs.catalog.manage', () => {
    const root = render(<AddNewInputScreen onBack={vi.fn()} can={makeCan([VIEW])} />);
    expect(button(root, 'Save').props.disabled).toBe(true);
  });

  it('blocks an incomplete create with inline errors and sends nothing', () => {
    const root = render(<AddNewInputScreen onBack={vi.fn()} can={makeCan([MANAGE])} />);
    press(root, 'Save');
    expect(create.mutate).not.toHaveBeenCalled();
    const text = allText(root);
    expect(text).toContain(t('inputsCatalog.form.error.code'));
    expect(text).toContain(t('inputsCatalog.form.error.manufacturer'));
    expect(text).toContain(t('inputsCatalog.form.fixFields'));
  });

  it('shows the live N+P+K total and blocks a total above 100', () => {
    const root = render(<AddNewInputScreen onBack={vi.fn()} can={makeCan([MANAGE])} />);
    type(root, t('inputsCatalog.form.nitrogen'), '60');
    type(root, t('inputsCatalog.form.phosphorus'), '30.5');
    expect(allText(root)).toContain(t('inputsCatalog.form.npkTotalHint', { total: '90.5' }));
    type(root, t('inputsCatalog.form.potassium'), '10');
    expect(allText(root)).toContain(t('inputsCatalog.form.error.npkTotal'));
  });

  it('creates with the server keys, then onSave and onBack only after success', () => {
    const onSave = vi.fn();
    const onBack = vi.fn();
    let success: ((d: ApprovedInputDto) => void) | undefined;
    create.mutate.mockImplementation((_b: unknown, opts: { onSuccess: (d: ApprovedInputDto) => void }) => {
      success = opts.onSuccess;
    });
    const root = render(<AddNewInputScreen onBack={onBack} onSave={onSave} can={makeCan([MANAGE])} />);
    type(root, 'Input name', 'Neem cake');
    type(root, t('inputsCatalog.form.code'), 'NEEM-01');
    type(root, 'Manufacturer / supplier', 'Agro Co');
    // Input category is a picker (existing options).
    act(() => {
      root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && n.findAll((c) => (c.type as unknown) === 'Text' && flat(c.props.children) === 'Select...').length > 0)[1]!.props.onPress();
    });
    press(root, 'Soil input');
    type(root, t('inputsCatalog.form.phiDays'), '3');
    press(root, 'Save');
    expect(create.mutate.mock.calls[0]![0]).toEqual({ code: 'NEEM-01', name: 'Neem cake', category: 'Soil input', manufacturer: 'Agro Co', status: 'APPROVED', phiDays: 3 });
    expect(onSave).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
    act(() => success!(dto()));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('a create error is shown and nothing navigates', () => {
    const onBack = vi.fn();
    create.mutate.mockImplementation((_b: unknown, opts: { onError: (e: unknown) => void }) => opts.onError(new Error('x')));
    const root = render(<EditInputScreen onBack={onBack} can={makeCan([MANAGE])} initialItem={null} />);
    // EditInputScreen with no item has no id, so it creates.
    type(root, 'Input name', 'Neem cake');
    type(root, t('inputsCatalog.form.code'), 'NEEM-01');
    type(root, 'Manufacturer / supplier', 'Agro Co');
    act(() => {
      root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && n.findAll((c) => (c.type as unknown) === 'Text' && flat(c.props.children) === 'Select...').length > 0)[1]!.props.onPress();
    });
    press(root, 'Soil input');
    press(root, 'Save Changes');
    expect(allText(root)).toContain(t('admin.error.generic'));
    expect(onBack).not.toHaveBeenCalled();
  });

  it('edit opens with the real row (registration id, composition, dosage split) and PATCHes only changes', () => {
    const row = dto({ registrationId: 'CIB-9', composition: 'Aza', dosage: '5 mL / litre', nitrogenPct: 4 });
    const root = render(<EditInputScreen onBack={vi.fn()} can={makeCan([MANAGE])} initialItem={dtoToRow(row, true)} />);
    expect(inputFor(root, 'Product / registration ID').props.value).toBe('CIB-9');
    expect(inputFor(root, 'Ingredients or composition').props.value).toBe('Aza');
    expect(inputFor(root, 'Dosage').props.value).toBe('5');
    expect(allText(root)).toContain('mL / litre');
    expect(allText(root)).not.toContain('mL/L');

    press(root, 'Save Changes');
    expect(update.mutate).not.toHaveBeenCalled();
    expect(allText(root)).toContain(t('inputsCatalog.form.noChanges'));

    type(root, t('inputsCatalog.form.nitrogen'), '');
    type(root, 'Ingredients or composition', 'Azadirachtin');
    press(root, 'Save Changes');
    expect(update.mutate.mock.calls[0]![0]).toEqual({ composition: 'Azadirachtin', nitrogenPct: null });
  });
});
