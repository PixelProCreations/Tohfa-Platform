/**
 * BR-45: Retire on a Farm Data > Diary category card, end to end with NOTHING of the feature mocked: the real
 * CropDataScreen, DiaryCategoryCard, DiaryRetireConfirm, AdminConfirmDialog, the real produce hooks and a real
 * TanStack QueryClient. Only the transport (shell/api/client `request`) is faked, as a tiny in-memory server that
 * answers GET /admin/diary/categories and PATCH /admin/diary/categories/:key like the API does.
 *
 * Asserts the exact request (method, URL with the key encoded, body) and the UI after the refetch: the card shows
 * the Inactive badge and the dialog is gone.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: vi.fn() },
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Pressable: 'Pressable',
    SafeAreaView: 'SafeAreaView',
    ScrollView: 'ScrollView',
    StatusBar: 'StatusBar',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
    Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Ellipse: 'Ellipse',
  Line: 'Line',
  Path: 'Path',
  Polyline: 'Polyline',
  Rect: 'Rect',
}));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));

interface Cat {
  key: string;
  name: string;
  nameTa: string | null;
  isActive: boolean;
  subActivities: Array<{ key: string; name: string; isActive: boolean; cropIds: string[] }>;
}
const server = vi.hoisted(() => ({ categories: [] as unknown[], calls: [] as Array<{ method: string; path: string; body: unknown }> }));
vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    request: vi.fn(async (path: string, opts: { method?: string; body?: unknown }) => {
      const method = opts.method ?? 'GET';
      server.calls.push({ method, path, body: opts.body });
      if (method === 'GET' && path === '/admin/diary/categories') return { categories: JSON.parse(JSON.stringify(server.categories)) };
      const m = /^\/admin\/diary\/categories\/([^/]+)$/.exec(path);
      if (method === 'PATCH' && m !== null) {
        const cat = (server.categories as Cat[]).find((c) => c.key === decodeURIComponent(m[1]!));
        if (cat === undefined) throw new Error('404');
        Object.assign(cat, opts.body);
        return cat;
      }
      return {};
    }),
  };
});

import { CropDataScreen } from '../screens/produce/CropDataScreen';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';
import { makeCan } from '../permissions/can';
import { en, setLocale, t } from '../i18n';

const DIARY = 'admin.diary_taxonomy.manage';

const byTestId = (tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const textOf = (node: ReactTestInstance): string[] =>
  node.findAll((n) => (n.type as unknown) === 'Text').flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'));
const openDialog = (tree: renderer.ReactTestRenderer) => tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);

async function flush(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}
async function mount(): Promise<renderer.ReactTestRenderer> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <QueryClientProvider client={client}>
        <CropDataScreen can={makeCan([DIARY])} initialSegment="diary_activity" onBack={() => undefined} onNavigateToCreateEvent={() => undefined} />
      </QueryClientProvider>,
    );
  });
  await flush();
  return tree;
}

beforeEach(() => {
  setLocale('en');
  server.calls.length = 0;
  server.categories = [
    {
      key: 'land_prep',
      name: 'Land Prep',
      nameTa: null,
      isActive: true,
      subActivities: [{ key: 'land_prep.ploughing', name: 'Ploughing', isActive: true, cropIds: [] }],
    },
    { key: 'sowing', name: 'Sowing', nameTa: null, isActive: true, subActivities: [] },
  ] satisfies Cat[];
});

const press = async (node: ReactTestInstance | undefined): Promise<void> => {
  expect(node, 'control not found').toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
};
const confirmWith = async (tree: renderer.ReactTestRenderer): Promise<void> => {
  await act(async () => {
    openDialog(tree)!.props.onConfirm();
  });
  await flush();
};
const patches = () => server.calls.filter((c) => c.method === 'PATCH');
const header = (tree: renderer.ReactTestRenderer) => textOf(byTestId(tree, 'diaryActivity.card.land_prep.header')[0]!);

describe('BR-45: Retire and Activate on a Diary category card, real screen + real hooks', () => {
  it('no dialog is on screen until Retire is pressed; pressing it opens the confirm and sends nothing', async () => {
    const tree = await mount();
    expect(openDialog(tree)).toBeUndefined();
    await press(byTestId(tree, 'diaryActivity.retire.land_prep')[0]);
    const d = openDialog(tree);
    expect(d, 'the confirmation dialog must be on screen').toBeDefined();
    expect(d!.props.message).toBe(t('produce.diary.retireBody', { name: 'Land Prep' }));
    expect(patches()).toEqual([]);
  });

  it('Retire -> confirm PATCHes /admin/diary/categories/land_prep {isActive:false}; a success dialog shows; OK closes it and the card says Inactive', async () => {
    const tree = await mount();
    expect(header(tree)).toContain(en['produce.status.active']);
    await press(byTestId(tree, 'diaryActivity.retire.land_prep')[0]);
    await confirmWith(tree);

    expect(patches()).toEqual([{ method: 'PATCH', path: '/admin/diary/categories/land_prep', body: { isActive: false } }]);
    expect(server.calls.filter((c) => c.method === 'GET' && c.path === '/admin/diary/categories').length).toBeGreaterThanOrEqual(2);
    const done = openDialog(tree)!;
    expect(done.props.variant).toBe('success');
    expect(done.props.title).toBe(t('produce.diary.retiredDoneTitle'));
    expect(done.props.message).toBe(t('produce.diary.retiredDoneBody', { name: 'Land Prep' }));
    await act(async () => done.props.onConfirm());
    expect(openDialog(tree)).toBeUndefined();
    expect(header(tree)).toContain(en['produce.status.inactive']);
    expect(header(tree)).not.toContain(en['produce.status.active']);
  });

  it('after the retire the button turns into Activate (Edit stays); Activate -> confirm PATCHes {isActive:true}, success dialog, badge back to Active, button back to Retire', async () => {
    const tree = await mount();
    await press(byTestId(tree, 'diaryActivity.retire.land_prep')[0]);
    await confirmWith(tree);
    await act(async () => openDialog(tree)!.props.onConfirm());

    expect(byTestId(tree, 'diaryActivity.retire.land_prep')).toHaveLength(0);
    expect(byTestId(tree, 'diaryActivity.edit.land_prep')).toHaveLength(1);
    // The other, still active category keeps its Retire.
    expect(byTestId(tree, 'diaryActivity.retire.sowing')).toHaveLength(1);

    await press(byTestId(tree, 'diaryActivity.activate.land_prep')[0]);
    expect(openDialog(tree)!.props.title).toBe(t('produce.diary.activateTitle'));
    expect(patches()).toHaveLength(1);
    await confirmWith(tree);
    expect(patches()[1]).toEqual({ method: 'PATCH', path: '/admin/diary/categories/land_prep', body: { isActive: true } });
    const done = openDialog(tree)!;
    expect(done.props.variant).toBe('success');
    expect(done.props.title).toBe(t('produce.diary.activatedDoneTitle'));
    await act(async () => done.props.onConfirm());
    expect(openDialog(tree)).toBeUndefined();
    expect(header(tree)).toContain(en['produce.status.active']);
    expect(byTestId(tree, 'diaryActivity.retire.land_prep')).toHaveLength(1);
    expect(byTestId(tree, 'diaryActivity.activate.land_prep')).toHaveLength(0);
  });
});
