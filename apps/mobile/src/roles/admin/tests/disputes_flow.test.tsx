/**
 * DisputesFlow (More menu -> Disputes), rendered with react-test-renderer and
 * a real TanStack QueryClient over a mocked shared HTTP client
 * (shell/api/client `request`, which is what turns `idempotencyKey` into the
 * Idempotency-Key header). Pins:
 *   - no `dispute.farmer.mediate`: the no-access state and NOT ONE request;
 *   - the list renders the server's rows; a status chip refetches with ?status;
 *   - tapping a row opens the detail (GET /admin/disputes/{id}) with its timeline;
 *   - Resolve needs a summary: an empty one sends nothing; a valid one POSTs
 *     /mediate once with an Idempotency-Key, and a retry after a failure
 *     replays the SAME key (root CLAUDE.md 2.4);
 *   - the on-screen back and the Android hardware back pop detail -> list ->
 *     onBack.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type * as ClientModule from '../../../shell/api/client';

const back = vi.hoisted(() => ({ listeners: [] as Array<() => boolean> }));

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: {
    addEventListener: vi.fn((_event: string, fn: () => boolean) => {
      back.listeners.push(fn);
      return {
        remove: () => {
          back.listeners = back.listeners.filter((l) => l !== fn);
        },
      };
    }),
  },
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Modal: 'Modal',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, hairlineWidth: 1 },
  Switch: 'Switch',
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', async () => {
  const R = await import('react');
  return {
    Icon: 'Icon',
    SafeAreaView: 'SafeAreaView',
    ScreenStatusBar: 'ScreenStatusBar',
    SkeletonScreen: 'SkeletonScreen',
    buildThemeForRole: () => ({}),
    ThemeProvider: ({ children }: { children: React.ReactNode }) => R.createElement(R.Fragment, null, children),
    EmptyState: ({ title, message, testID }: { title: string; message?: string; testID?: string }) =>
      R.createElement('Text', { testID }, `${title}${message === undefined ? '' : `|${message}`}`),
  };
});

const client = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../../shell/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof ClientModule>()),
  request: client.request,
}));

import { ApiError } from '../../../shell/api/client';
import { t } from '../i18n';
import { makeCan } from '../permissions/can';
import { DisputesFlow } from '../screens/disputes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '33333333-3333-4333-8333-333333333333';
const CAN = makeCan(['dispute.farmer.mediate']);

function dispute(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    disputeNumber: id === ID_1 ? 'DSP-2026-0001' : 'DSP-2026-0002',
    farmerId: '22222222-2222-4222-8222-222222222222',
    farmerName: id === ID_1 ? 'Lakshmi Devi' : 'Murugan K',
    purchaseOrderId: null,
    orderId: null,
    subject: id === ID_1 ? 'Short payment on PO' : 'Quality downgrade',
    description: 'Paid for 40 kg, delivered 50 kg.',
    status: 'OPEN',
    claimAmount: '1250.50',
    resolutionAmount: null,
    resolutionSummary: null,
    payoutAdjustmentTxnId: null,
    evidenceUrls: [],
    mediatedBy: null,
    mediatedAt: null,
    createdAt: '2026-12-01T05:30:00.000Z',
    updatedAt: null,
    ...over,
  };
}

const DETAIL = {
  ...dispute(ID_1),
  notes: [
    {
      id: 'note-1',
      disputeId: ID_1,
      authorId: 'u-1',
      authorName: 'Ravi Admin',
      authorRole: 'TOHFA_ADMIN',
      isInternal: true,
      note: 'Called the farmer about the weighbridge slip.',
      createdAt: '2026-12-02T05:30:00.000Z',
    },
  ],
};

interface Call {
  path: string;
  method: string;
  body: unknown;
  idempotencyKey: string | undefined;
}
let calls: Call[];
let mediateFailuresLeft: number;

function route(path: string, options: { method?: string; body?: unknown; idempotencyKey?: string }) {
  const method = options.method ?? 'GET';
  calls.push({ path, method, body: options.body, idempotencyKey: options.idempotencyKey });
  if (method === 'GET' && path.startsWith('/admin/disputes?') ) {
    return Promise.resolve({ items: [dispute(ID_1), dispute(ID_2, { status: 'UNDER_MEDIATION' })], page: { nextCursor: null, hasMore: false } });
  }
  if (method === 'GET' && path === `/admin/disputes/${ID_1}`) return Promise.resolve(DETAIL);
  if (method === 'POST' && path === `/admin/disputes/${ID_1}/mediate`) {
    if (mediateFailuresLeft > 0) {
      mediateFailuresLeft -= 1;
      return Promise.reject(
        new ApiError({ type: 'about:blank', title: 'Conflict', status: 409, code: 'CONFLICT', correlationId: 'c-1' } as never),
      );
    }
    return Promise.resolve({ ...DETAIL, status: 'RESOLVED' });
  }
  if (method === 'POST' && path === `/admin/disputes/${ID_1}/notes`) {
    return Promise.resolve({ ...DETAIL.notes[0], id: 'note-2', note: (options.body as { note: string }).note });
  }
  return Promise.reject(new Error(`unexpected ${method} ${path}`));
}

async function flush() {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function mount(can = CAN, onBack: () => void = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <QueryClientProvider client={qc}>
        <DisputesFlow can={can} onBack={onBack} />
      </QueryClientProvider>,
    );
  });
  await flush();
  return tree;
}

function flat(children: unknown): string {
  if (children === null || children === undefined || typeof children === 'boolean') return '';
  if (Array.isArray(children)) return children.map(flat).join('');
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  return '';
}
function allText(tree: renderer.ReactTestRenderer): string {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => flat(n.props.children as unknown))
    .join('\n');
}
function byId(tree: renderer.ReactTestRenderer, id: string) {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
async function press(tree: renderer.ReactTestRenderer, id: string) {
  const [node] = byId(tree, id);
  expect(node, `no pressable ${id}`).toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
  await flush();
}
async function typeInto(tree: renderer.ReactTestRenderer, id: string, text: string) {
  const [node] = byId(tree, id);
  expect(node, `no input ${id}`).toBeDefined();
  await act(async () => {
    (node!.props.onChangeText as (v: string) => void)(text);
  });
}
async function hardwareBack(): Promise<boolean> {
  // React Native calls the most recently added listener first.
  let handled = false;
  await act(async () => {
    for (const l of [...back.listeners].reverse()) {
      if (l()) {
        handled = true;
        break;
      }
    }
  });
  await flush();
  return handled;
}

beforeEach(() => {
  calls = [];
  mediateFailuresLeft = 0;
  back.listeners = [];
  client.request.mockReset();
  client.request.mockImplementation(route);
});

describe('permission', () => {
  it('without dispute.farmer.mediate: the no-access state, and nothing is fetched', async () => {
    const tree = await mount(makeCan(['listing.approve', 'dispute.farmer.manage_own']));
    expect(allText(tree)).toContain(t('disputes.state.noAccess'));
    expect(byId(tree, 'disputes.row.' + ID_1)).toHaveLength(0);
    expect(client.request).not.toHaveBeenCalled();
  });
});

describe('list', () => {
  it('renders the rows the API returned, with reference, subject, farmer and status', async () => {
    const tree = await mount();
    const text = allText(tree);
    expect(text).toContain(t('disputes.title'));
    expect(text).toContain('DSP-2026-0001');
    expect(text).toContain('Short payment on PO');
    expect(text).toContain(t('disputes.card.farmer', { name: 'Lakshmi Devi' }));
    expect(text).toContain('DSP-2026-0002');
    expect(text).toContain(t('disputes.status.UNDER_MEDIATION'));
    expect(calls[0]?.path.startsWith('/admin/disputes?')).toBe(true);
    expect(calls[0]?.path).not.toContain('status=');
  });

  it('a status chip refetches with that status', async () => {
    const tree = await mount();
    await press(tree, 'disputes.filter.ESCALATED');
    expect(calls.some((c) => c.method === 'GET' && c.path.includes('status=ESCALATED'))).toBe(true);
  });

  it('a failed load shows the error with Retry, which refetches', async () => {
    client.request.mockImplementation(() =>
      Promise.reject(new ApiError({ type: 'about:blank', title: 'x', status: 500, code: 'INTERNAL', correlationId: 'c' } as never)),
    );
    const tree = await mount();
    expect(allText(tree)).toContain(t('async.error.title'));
    const before = client.request.mock.calls.length;
    const retry = tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && flat(n.findAll((c) => (c.type as unknown) === 'Text')[0]?.props.children) === t('async.retry'));
    expect(retry.length).toBeGreaterThan(0);
    await act(async () => {
      (retry[0]!.props.onPress as () => void)();
    });
    await flush();
    expect(client.request.mock.calls.length).toBeGreaterThan(before);
  });
});

describe('detail and mediation', () => {
  it('tapping a row opens the detail with its fields and timeline', async () => {
    const tree = await mount();
    await press(tree, `disputes.row.${ID_1}`);
    expect(calls.some((c) => c.method === 'GET' && c.path === `/admin/disputes/${ID_1}`)).toBe(true);
    const text = allText(tree);
    expect(text).toContain('Paid for 40 kg, delivered 50 kg.');
    expect(text).toContain('Called the farmer about the weighbridge slip.');
    expect(text).toContain(t('disputes.timeline.internal'));
    // OPEN: all four actions are offered.
    for (const a of ['start_mediation', 'resolve', 'escalate', 'dismiss']) {
      expect(byId(tree, `disputes.action.${a}`)).toHaveLength(1);
    }
  });

  it('resolve requires a summary, then POSTs /mediate once with an Idempotency-Key and refreshes', async () => {
    const tree = await mount();
    await press(tree, `disputes.row.${ID_1}`);
    await press(tree, 'disputes.action.resolve');
    expect(byId(tree, 'disputes.sheet.summary')).toHaveLength(1);

    await press(tree, 'disputes.sheet.confirm');
    expect(allText(tree)).toContain(t('disputes.validation.summaryRequired'));
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    await typeInto(tree, 'disputes.sheet.summary', 'Balance of 10 kg paid to the farmer.');
    await typeInto(tree, 'disputes.sheet.amount', '12.345');
    await press(tree, 'disputes.sheet.confirm');
    expect(allText(tree)).toContain(t('disputes.validation.amountInvalid'));
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    await typeInto(tree, 'disputes.sheet.amount', '250.5');
    const getsBefore = calls.filter((c) => c.method === 'GET').length;
    await press(tree, 'disputes.sheet.confirm');

    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]!.path).toBe(`/admin/disputes/${ID_1}/mediate`);
    expect(posts[0]!.body).toEqual({ action: 'resolve', resolutionSummary: 'Balance of 10 kg paid to the farmer.', resolutionAmount: '250.50' });
    expect(typeof posts[0]!.idempotencyKey).toBe('string');
    expect(posts[0]!.idempotencyKey!.length).toBeGreaterThan(0);
    // Sheet closed and the detail + list were refetched.
    expect(byId(tree, 'disputes.sheet.summary')).toHaveLength(0);
    expect(calls.filter((c) => c.method === 'GET').length).toBeGreaterThan(getsBefore);
    expect(allText(tree)).toContain(t('disputes.success'));
  });

  it('a failed mediation shows the server error and a retry replays the same Idempotency-Key', async () => {
    mediateFailuresLeft = 1;
    const tree = await mount();
    await press(tree, `disputes.row.${ID_1}`);
    await press(tree, 'disputes.action.dismiss');
    await typeInto(tree, 'disputes.sheet.summary', 'No evidence provided.');
    await press(tree, 'disputes.sheet.confirm');
    expect(byId(tree, 'disputes.sheet.error')).toHaveLength(1);
    expect(allText(tree)).toContain(t('admin.error.CONFLICT'));

    await press(tree, 'disputes.sheet.confirm');
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(posts[1]!.idempotencyKey).toBe(posts[0]!.idempotencyKey);
    expect(posts[1]!.body).toEqual({ action: 'dismiss', resolutionSummary: 'No evidence provided.' });
  });

  it('adds a note to the timeline', async () => {
    const tree = await mount();
    await press(tree, `disputes.row.${ID_1}`);
    await press(tree, 'disputes.note.send');
    expect(allText(tree)).toContain(t('disputes.validation.noteRequired'));
    await typeInto(tree, 'disputes.note.input', 'Farmer agreed to the split.');
    await press(tree, 'disputes.note.send');
    const post = calls.find((c) => c.method === 'POST' && c.path === `/admin/disputes/${ID_1}/notes`);
    expect(post?.body).toEqual({ note: 'Farmer agreed to the split.', isInternal: true });
  });
});

describe('back', () => {
  it('the on-screen back returns from detail to the list, then leaves the flow', async () => {
    const onBack = vi.fn();
    const tree = await mount(CAN, onBack);
    await press(tree, `disputes.row.${ID_1}`);
    await press(tree, 'disputes.back');
    expect(byId(tree, `disputes.row.${ID_1}`)).toHaveLength(1);
    expect(onBack).not.toHaveBeenCalled();
    await press(tree, 'disputes.back');
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('the Android hardware back pops the detail, then calls onBack', async () => {
    const onBack = vi.fn();
    const tree = await mount(CAN, onBack);
    await press(tree, `disputes.row.${ID_1}`);
    expect(await hardwareBack()).toBe(true);
    expect(byId(tree, `disputes.row.${ID_1}`)).toHaveLength(1);
    expect(onBack).not.toHaveBeenCalled();
    expect(await hardwareBack()).toBe(true);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('the hardware back closes an open action sheet before leaving the detail', async () => {
    const tree = await mount();
    await press(tree, `disputes.row.${ID_1}`);
    await press(tree, 'disputes.action.escalate');
    expect(byId(tree, 'disputes.sheet.summary')).toHaveLength(1);
    await hardwareBack();
    expect(byId(tree, 'disputes.sheet.summary')).toHaveLength(0);
    expect(byId(tree, 'disputes.action.escalate')).toHaveLength(1);
  });
});
