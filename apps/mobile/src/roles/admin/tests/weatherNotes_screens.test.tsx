/**
 * BR-310: the admin Weather Risk Notes screens and their hub entry, rendered with mocked hooks (plain-Node vitest
 * cannot run TanStack Query). Pins: permission gating (no request, honest no-access state, no add / edit / retire,
 * no hub entry), loading / error (Retry) / empty states, the active-first list with badges and the validity line,
 * the retire / reactivate confirm step and its PATCH bodies, and the form's create / PATCH / validation / server
 * error behaviour.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Alert: { alert: vi.fn() },
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o['ios'] ?? o['default'] },
  Pressable: 'Pressable',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {}, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg', Circle: 'Circle', Ellipse: 'Ellipse', G: 'G', Line: 'Line', Path: 'Path', Rect: 'Rect', Polyline: 'Polyline', Polygon: 'Polygon',
}));
vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  buildThemeForRole: () => ({}),
  ThemeProvider: 'ThemeProvider',
  EmptyState: 'EmptyState',
  SkeletonScreen: 'SkeletonScreen',
}));
vi.mock('../screens/warehouse/shared/AsyncStates', () => ({
  AdminLoadingState: () => React.createElement('Loading'),
  AdminErrorState: (p: { onRetry?: () => void }) => React.createElement('ErrorState', { onRetry: p.onRetry }),
  AdminEmptyState: (p: { title?: string; testID?: string }) => React.createElement('EmptyState', { testID: p.testID, title: p.title }),
}));
vi.mock('../components/OverviewDashboardCard', () => ({
  OverviewCardsGrid: ({ children }: { children: React.ReactNode }) => React.createElement('Grid', null, children),
  OverviewDashboardCard: (p: Record<string, unknown>) => React.createElement('Card', p),
}));
vi.mock('../components/AdminCalendarPickerModal', () => ({
  AdminCalendarPickerModal: (p: Record<string, unknown>) => React.createElement('CalendarModal', p),
}));
vi.mock('../components/AdminConfirmDialog', () => ({
  AdminConfirmDialog: (p: Record<string, unknown>) => React.createElement('ConfirmDialog', p),
}));

const hooks = vi.hoisted(() => ({
  useWeatherRiskNotes: vi.fn(),
  useCreateWeatherRiskNote: vi.fn(),
  useUpdateWeatherRiskNote: vi.fn(),
}));
vi.mock('../api/weatherNotesHooks', () => hooks);
// The Inputs & Pest home (BR-312) reads two summary queries; this file is about the hub entry only, so they stay idle.
vi.mock('../api/inputsPestSummaryHooks', () => {
  const idle = { data: undefined, isError: false, isLoading: false, refetch: vi.fn(), dataUpdatedAt: 0 };
  return { useAdminInputsSummary: () => idle, useAdminPestLibrarySummary: () => idle };
});

import { WeatherRiskNoteFormScreen, WeatherRiskNotesScreen } from '../screens/inputs/WeatherRiskNotesScreen';
import { InputsPestHomeScreen } from '../screens/inputs/InputsPestHomeScreen';
import type { WeatherRiskNoteView } from '../api/pestLibrary';
import { ApiError } from '../../../shell/api/client';
import { makeCan } from '../permissions/can';
import { setLocale, t } from '../i18n';
import type { Problem } from '@tohfa/shared-types';

const MANAGE = makeCan(['pest.library.manage']);
const NONE = makeCan(['pest.library.view']);

function note(over: Partial<WeatherRiskNoteView> = {}): WeatherRiskNoteView {
  return {
    id: 'n1',
    region: 'Ooty',
    note: 'Heavy rain expected',
    riskLevel: 'High',
    validFrom: '2026-12-01',
    validUntil: '2026-12-20',
    isActive: true,
    createdBy: 'u1',
    updatedBy: null,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...over,
  };
}

const create = { mutate: vi.fn(), isPending: false };
const update = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };
const refetch = vi.fn();

function textOf(node: ReactTestInstance): string[] {
  return node.findAll((n) => (n.type as unknown) === 'Text').flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'));
}
const allText = (tree: renderer.ReactTestRenderer) => textOf(tree.root).join('\n');
const byTestId = (tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const one = (tree: renderer.ReactTestRenderer, id: string): ReactTestInstance => {
  const found = byTestId(tree, id);
  expect(found, `testID ${id}`).toHaveLength(1);
  return found[0]!;
};
async function press(node: ReactTestInstance): Promise<void> {
  await act(async () => {
    (node.props.onPress as () => void)();
  });
}
async function type(node: ReactTestInstance, value: string): Promise<void> {
  await act(async () => {
    (node.props.onChangeText as (v: string) => void)(value);
  });
}
async function mount(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  return tree;
}
const dialog = (tree: renderer.ReactTestRenderer) => tree.root.findAll((n) => (n.type as unknown) === 'ConfirmDialog');

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  hooks.useWeatherRiskNotes.mockReturnValue({ data: { items: [] }, isError: false, error: null, refetch });
  hooks.useCreateWeatherRiskNote.mockReturnValue(create);
  hooks.useUpdateWeatherRiskNote.mockReturnValue(update);
  update.mutateAsync.mockReset().mockResolvedValue({});
});

describe('BR-310: Weather Risk Notes list', () => {
  it('without pest.library.manage: no request, a no-access state, no add / edit / retire', async () => {
    const tree = await mount(<WeatherRiskNotesScreen can={NONE} onBack={vi.fn()} onAddNote={vi.fn()} onEditNote={vi.fn()} />);
    expect(hooks.useWeatherRiskNotes).toHaveBeenCalledWith({ enabled: false });
    expect(byTestId(tree, 'weatherNotes.noAccess')).toHaveLength(1);
    expect(byTestId(tree, 'weatherNotes.add')).toHaveLength(0);
    expect(byTestId(tree, 'weatherNotes.empty')).toHaveLength(0);
    expect(tree.root.findAll((n) => typeof n.props.testID === 'string' && /^weatherNotes\.(edit|retire|reactivate)\./.test(n.props.testID))).toHaveLength(0);
  });

  it('no can at all also fails closed', async () => {
    const tree = await mount(<WeatherRiskNotesScreen onBack={vi.fn()} onAddNote={vi.fn()} />);
    expect(hooks.useWeatherRiskNotes).toHaveBeenCalledWith({ enabled: false });
    expect(byTestId(tree, 'weatherNotes.noAccess')).toHaveLength(1);
  });

  it('loading, then error with Retry, then the honest empty state', async () => {
    hooks.useWeatherRiskNotes.mockReturnValue({ data: undefined, isError: false, error: null, refetch });
    let tree = await mount(<WeatherRiskNotesScreen can={MANAGE} onBack={vi.fn()} />);
    expect(tree.root.findAll((n) => (n.type as unknown) === 'Loading')).toHaveLength(1);

    hooks.useWeatherRiskNotes.mockReturnValue({ data: undefined, isError: true, error: new Error('x'), refetch });
    tree = await mount(<WeatherRiskNotesScreen can={MANAGE} onBack={vi.fn()} />);
    const err = tree.root.findAll((n) => (n.type as unknown) === 'ErrorState');
    expect(err).toHaveLength(1);
    await act(async () => (err[0]!.props.onRetry as () => void)());
    expect(refetch).toHaveBeenCalled();

    hooks.useWeatherRiskNotes.mockReturnValue({ data: { items: [] }, isError: false, error: null, refetch });
    tree = await mount(<WeatherRiskNotesScreen can={MANAGE} onBack={vi.fn()} />);
    expect(byTestId(tree, 'weatherNotes.empty')).toHaveLength(1);
  });

  it('lists active first with the badge, risk level and validity (dash for an open side)', async () => {
    hooks.useWeatherRiskNotes.mockReturnValue({
      data: {
        items: [
          note({ id: 'old', region: 'Kotagiri', isActive: false, riskLevel: null, validFrom: null, validUntil: null }),
          note({ id: 'new', region: 'Ooty' }),
        ],
      },
      isError: false,
      error: null,
      refetch,
    });
    const tree = await mount(<WeatherRiskNotesScreen can={MANAGE} onBack={vi.fn()} onAddNote={vi.fn()} onEditNote={vi.fn()} />);
    expect(hooks.useWeatherRiskNotes).toHaveBeenCalledWith({ enabled: true });
    const cards = tree.root.findAll((n) => typeof n.type === 'string' && /^weatherNotes\.card\./.test(String(n.props.testID)));
    expect(cards.map((c) => c.props.testID)).toEqual(['weatherNotes.card.new', 'weatherNotes.card.old']);
    const first = textOf(cards[0]!).join('\n');
    expect(first).toContain(t('weatherNotes.status.active'));
    expect(first).toContain(t('weatherNotes.card.riskLevel', { value: 'High' }));
    expect(first).toContain(t('weatherNotes.card.validity', { from: '01-12-2026', until: '20-12-2026' }));
    const second = textOf(cards[1]!).join('\n');
    expect(second).toContain(t('weatherNotes.status.retired'));
    expect(second).toContain(t('weatherNotes.card.validity', { from: '—', until: '—' }));
    expect(byTestId(tree, 'weatherNotes.add')).toHaveLength(1);
    expect(byTestId(tree, 'weatherNotes.retire.new')).toHaveLength(1);
    expect(byTestId(tree, 'weatherNotes.reactivate.old')).toHaveLength(1);
  });

  it('Edit hands the note to the flow', async () => {
    const onEditNote = vi.fn();
    const n = note();
    hooks.useWeatherRiskNotes.mockReturnValue({ data: { items: [n] }, isError: false, error: null, refetch });
    const tree = await mount(<WeatherRiskNotesScreen can={MANAGE} onBack={vi.fn()} onEditNote={onEditNote} />);
    await press(one(tree, 'weatherNotes.edit.n1'));
    expect(onEditNote).toHaveBeenCalledWith(n);
  });

  it('Retire asks first, then PATCHes {isActive: false}; Cancel sends nothing', async () => {
    hooks.useWeatherRiskNotes.mockReturnValue({ data: { items: [note()] }, isError: false, error: null, refetch });
    const tree = await mount(<WeatherRiskNotesScreen can={MANAGE} onBack={vi.fn()} />);
    await press(one(tree, 'weatherNotes.retire.n1'));
    expect(update.mutateAsync).not.toHaveBeenCalled();
    expect(dialog(tree)[0]!.props.title).toBe(t('weatherNotes.retire.title'));
    await act(async () => (dialog(tree)[0]!.props.onCancel as () => void)());
    expect(dialog(tree)).toHaveLength(0);
    expect(update.mutateAsync).not.toHaveBeenCalled();

    await press(one(tree, 'weatherNotes.retire.n1'));
    await act(async () => (dialog(tree)[0]!.props.onConfirm as () => void)());
    expect(update.mutateAsync).toHaveBeenCalledWith({ id: 'n1', body: { isActive: false } });
    expect(dialog(tree)[0]!.props.title).toBe(t('weatherNotes.retired.doneTitle'));
  });

  it('Reactivate PATCHes {isActive: true}; a failure shows the mapped error', async () => {
    hooks.useWeatherRiskNotes.mockReturnValue({ data: { items: [note({ isActive: false })] }, isError: false, error: null, refetch });
    update.mutateAsync.mockRejectedValueOnce(new Error('network'));
    const tree = await mount(<WeatherRiskNotesScreen can={MANAGE} onBack={vi.fn()} />);
    await press(one(tree, 'weatherNotes.reactivate.n1'));
    expect(dialog(tree)[0]!.props.title).toBe(t('weatherNotes.reactivate.title'));
    await act(async () => (dialog(tree)[0]!.props.onConfirm as () => void)());
    expect(update.mutateAsync).toHaveBeenCalledWith({ id: 'n1', body: { isActive: true } });
    expect(dialog(tree)[0]!.props.title).toBe(t('weatherNotes.error.title'));
  });
});

describe('BR-310: Weather note form', () => {
  it('create sends only the filled fields, dates as YYYY-MM-DD, then onSaved', async () => {
    const onSaved = vi.fn();
    create.mutate.mockImplementation((_b: unknown, o: { onSuccess: () => void }) => o.onSuccess());
    const tree = await mount(<WeatherRiskNoteFormScreen can={MANAGE} initialNote={null} onBack={vi.fn()} onSaved={onSaved} />);
    await type(one(tree, 'weatherNoteForm.region'), ' Ooty ');
    await type(one(tree, 'weatherNoteForm.note'), 'Frost tonight');
    await type(one(tree, 'weatherNoteForm.validFrom'), '01-12-2026');
    await press(one(tree, 'weatherNoteForm.save'));
    expect(create.mutate.mock.calls[0]![0]).toEqual({ region: 'Ooty', note: 'Frost tonight', validFrom: '2026-12-01' });
    expect(onSaved).toHaveBeenCalled();
  });

  it('a date picked in the calendar lands in the box (DD-MM-YYYY)', async () => {
    const tree = await mount(<WeatherRiskNoteFormScreen can={MANAGE} initialNote={null} onBack={vi.fn()} onSaved={vi.fn()} />);
    await press(one(tree, 'weatherNoteForm.validUntil.calendar'));
    const cal = tree.root.findAll((n) => (n.type as unknown) === 'CalendarModal')[0]!;
    expect(cal.props.visible).toBe(true);
    await act(async () => (cal.props.onSelect as (d: string) => void)('20-12-2026'));
    expect(one(tree, 'weatherNoteForm.validUntil').props.value).toBe('20-12-2026');
  });

  it('from after until is refused client-side; nothing is sent', async () => {
    const tree = await mount(<WeatherRiskNoteFormScreen can={MANAGE} initialNote={null} onBack={vi.fn()} onSaved={vi.fn()} />);
    await type(one(tree, 'weatherNoteForm.region'), 'Ooty');
    await type(one(tree, 'weatherNoteForm.note'), 'Rain');
    await type(one(tree, 'weatherNoteForm.validFrom'), '21-12-2026');
    await type(one(tree, 'weatherNoteForm.validUntil'), '20-12-2026');
    await press(one(tree, 'weatherNoteForm.save'));
    expect(create.mutate).not.toHaveBeenCalled();
    expect(textOf(one(tree, 'weatherNoteForm.error')).join('')).toBe(t('weatherNotes.form.error.dateOrder'));
  });

  it('edit PATCHes only the changed fields; a cleared optional field is null', async () => {
    const tree = await mount(<WeatherRiskNoteFormScreen can={MANAGE} initialNote={note()} onBack={vi.fn()} onSaved={vi.fn()} />);
    expect(one(tree, 'weatherNoteForm.validFrom').props.value).toBe('01-12-2026');
    await type(one(tree, 'weatherNoteForm.riskLevel'), '');
    await type(one(tree, 'weatherNoteForm.validUntil'), '');
    await press(one(tree, 'weatherNoteForm.save'));
    expect(update.mutate.mock.calls[0]![0]).toEqual({ id: 'n1', body: { riskLevel: null, validUntil: null } });
  });

  it('edit with nothing changed sends nothing and goes back', async () => {
    const onBack = vi.fn();
    const tree = await mount(<WeatherRiskNoteFormScreen can={MANAGE} initialNote={note()} onBack={onBack} onSaved={vi.fn()} />);
    await press(one(tree, 'weatherNoteForm.save'));
    expect(update.mutate).not.toHaveBeenCalled();
    expect(onBack).toHaveBeenCalled();
  });

  it('a server error is shown and the form stays', async () => {
    create.mutate.mockImplementation((_b: unknown, o: { onError: (e: unknown) => void }) =>
      o.onError(new ApiError({ type: 'about:blank', title: 'x', status: 422, code: 'VALIDATION_FAILED' } as unknown as Problem)),
    );
    const onSaved = vi.fn();
    const tree = await mount(<WeatherRiskNoteFormScreen can={MANAGE} initialNote={null} onBack={vi.fn()} onSaved={onSaved} />);
    await type(one(tree, 'weatherNoteForm.region'), 'Ooty');
    await type(one(tree, 'weatherNoteForm.note'), 'Rain');
    await press(one(tree, 'weatherNoteForm.save'));
    expect(onSaved).not.toHaveBeenCalled();
    expect(byTestId(tree, 'weatherNoteForm.error')).toHaveLength(1);
    expect(one(tree, 'weatherNoteForm.region').props.value).toBe('Ooty');
  });

  it('Save is disabled without the permission, and while a save is pending', async () => {
    let tree = await mount(<WeatherRiskNoteFormScreen can={NONE} initialNote={null} onBack={vi.fn()} onSaved={vi.fn()} />);
    expect(one(tree, 'weatherNoteForm.save').props.disabled).toBe(true);
    expect(byTestId(tree, 'weatherNoteForm.noAccess')).toHaveLength(1);
    hooks.useCreateWeatherRiskNote.mockReturnValue({ ...create, isPending: true });
    tree = await mount(<WeatherRiskNoteFormScreen can={MANAGE} initialNote={null} onBack={vi.fn()} onSaved={vi.fn()} />);
    expect(one(tree, 'weatherNoteForm.save').props.disabled).toBe(true);
  });
});

describe('BR-310: the Inputs & Pest hub entry', () => {
  it('shows Weather Risk Notes only with pest.library.manage and a handler', async () => {
    const go = vi.fn();
    let tree = await mount(<InputsPestHomeScreen can={MANAGE} onNavigateApprovedInputs={vi.fn()} onNavigateWeatherNotes={go} />);
    await press(one(tree, 'inputsHome.weatherNotes'));
    expect(go).toHaveBeenCalled();
    expect(allText(tree)).toContain(t('weatherNotes.hub.entry'));

    tree = await mount(<InputsPestHomeScreen can={NONE} onNavigateApprovedInputs={vi.fn()} onNavigateWeatherNotes={go} />);
    expect(byTestId(tree, 'inputsHome.weatherNotes')).toHaveLength(0);
    tree = await mount(<InputsPestHomeScreen onNavigateApprovedInputs={vi.fn()} onNavigateWeatherNotes={go} />);
    expect(byTestId(tree, 'inputsHome.weatherNotes')).toHaveLength(0);
    tree = await mount(<InputsPestHomeScreen can={MANAGE} onNavigateApprovedInputs={vi.fn()} />);
    expect(byTestId(tree, 'inputsHome.weatherNotes')).toHaveLength(0);
  });
});
