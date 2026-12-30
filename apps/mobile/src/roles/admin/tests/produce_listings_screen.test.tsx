/**
 * ProduceListingsScreen (TOHFA Home "Produce list" -> every produce listing,
 * any status), rendered with react-test-renderer and a real TanStack
 * QueryClient over a mocked shared HTTP client (shell/api/client `request`).
 * Pins:
 *   - no `listing.queue.view_pending`: the no-access state and NOT ONE request;
 *   - All sends GET /admin/listings with no status and renders the rows;
 *   - a status chip refetches with ?status=;
 *   - tapping a card calls onOpenListing(id); without onOpenListing the card is
 *     not pressable;
 *   - a failed load shows the error with Retry, which refetches;
 *   - Load more asks for the next cursor;
 *   - the on-screen back and the Android hardware back call onBack;
 *   - read-only: no approve / reject / counter control and no write request.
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
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, hairlineWidth: 1 },
  Text: 'Text',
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
import { ProduceListingsScreen } from '../screens/produce-listings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '33333333-3333-4333-8333-333333333333';
const ID_3 = '44444444-4444-4444-8444-444444444444';
const CAN = makeCan(['listing.queue.view_pending']);

function listing(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    listingNumber: id === ID_1 ? 'LST-2026-0040' : id === ID_2 ? 'LST-2026-0041' : 'LST-2026-0042',
    cropId: '22222222-2222-4222-8222-222222222222',
    cropName: id === ID_1 ? 'Carrot' : id === ID_2 ? 'Beans' : 'Cabbage',
    grade: 'GRADE_1',
    quantityKg: '80.000',
    askingPricePerKg: '40.00',
    ceilingPricePerKg: '45.00',
    finalPricePerKg: null,
    status: 'PENDING_APPROVAL',
    createdAt: '2026-12-01T05:30:00.000Z',
    farmerName: 'Lakshmi Devi',
    tohfaFarmerId: 'TF-001',
    ...over,
  };
}

const SUMMARY = { total: 3, pending: 1, counterOffered: 0, approved: 1, rejected: 0, expired: 0 };

interface Call {
  path: string;
  method: string;
}
let calls: Call[];

function route(path: string, options: { method?: string }) {
  const method = options.method ?? 'GET';
  calls.push({ path, method });
  if (method === 'GET' && path.startsWith('/admin/listings')) {
    if (path.includes('cursor=c2')) {
      return Promise.resolve({ items: [listing(ID_3, { status: 'EXPIRED' })], summary: SUMMARY, page: { nextCursor: null, hasMore: false } });
    }
    return Promise.resolve({
      items: [listing(ID_1), listing(ID_2, { status: 'ACCEPTED', finalPricePerKg: '38.50' })],
      summary: SUMMARY,
      page: { nextCursor: 'c2', hasMore: true },
    });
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

interface MountOpts {
  can?: ReturnType<typeof makeCan>;
  onBack?: () => void;
  onOpenListing?: ((id: string) => void) | undefined;
}

async function mount(opts: MountOpts = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  let tree!: renderer.ReactTestRenderer;
  const props = { can: opts.can ?? CAN, onBack: opts.onBack ?? vi.fn(), onOpenListing: opts.onOpenListing };
  await act(async () => {
    tree = renderer.create(
      <QueryClientProvider client={qc}>
        <ProduceListingsScreen {...props} />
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
  expect(typeof node!.props.onPress, `${id} is not pressable`).toBe('function');
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
  await flush();
}
async function hardwareBack(): Promise<boolean> {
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
  back.listeners = [];
  client.request.mockReset();
  client.request.mockImplementation(route);
});

describe('permission', () => {
  it('without listing.queue.view_pending: the no-access state, and nothing is fetched', async () => {
    const tree = await mount({ can: makeCan(['listing.approve', 'listing.reject']) });
    expect(allText(tree)).toContain(t('produceListings.state.noAccess'));
    expect(byId(tree, `produceListings.card.${ID_1}`)).toHaveLength(0);
    expect(byId(tree, 'produceListings.filter.ALL')).toHaveLength(0);
    expect(client.request).not.toHaveBeenCalled();
  });
});

describe('list', () => {
  it('All: GET /admin/listings with no status, and the rows the API returned', async () => {
    const tree = await mount();
    const text = allText(tree);
    expect(text).toContain(t('produceListings.title'));
    expect(text).toContain(t('produceListings.subtitle.other', { count: 3 }));
    expect(text).toContain('LST-2026-0040');
    expect(text).toContain('Carrot');
    expect(text).toContain('LST-2026-0041');
    expect(text).toContain('Beans');
    expect(text).toContain(t('produceListings.grade.GRADE_1'));
    expect(text).toContain(t('produceListings.card.qtyValue', { qty: '80' }));
    expect(text).toContain(t('produceListings.card.perKg', { price: '₹40' }));
    expect(text).toContain(t('produceListings.card.perKg', { price: '₹38.50' }));
    expect(text).toContain(t('produceListings.status.PENDING_APPROVAL'));
    expect(text).toContain(t('produceListings.status.ACCEPTED'));
    expect(text).toContain(t('produceListings.card.listedOn', { date: '1 Dec 2026' }));
    // Read-only and farm-identity free on the card.
    expect(text).not.toContain('Lakshmi Devi');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.path.startsWith('/admin/listings')).toBe(true);
    expect(calls[0]!.path).not.toContain('status=');
  });

  it('a status chip refetches with ?status=', async () => {
    const tree = await mount();
    await press(tree, 'produceListings.filter.ACCEPTED');
    expect(calls.some((c) => c.method === 'GET' && c.path.startsWith('/admin/listings') && c.path.includes('status=ACCEPTED'))).toBe(true);
    await press(tree, 'produceListings.filter.FULFILLED');
    expect(calls.some((c) => c.path.includes('status=FULFILLED'))).toBe(true);
  });

  it('Load more asks for the next cursor and appends its rows', async () => {
    const tree = await mount();
    await press(tree, 'produceListings.loadMore');
    expect(calls.some((c) => c.path.includes('cursor=c2'))).toBe(true);
    expect(allText(tree)).toContain('LST-2026-0042');
    expect(allText(tree)).toContain(t('produceListings.status.EXPIRED'));
    expect(byId(tree, 'produceListings.loadMore')).toHaveLength(0);
  });

  it('a failed load shows the error with Retry, which refetches', async () => {
    client.request.mockImplementation(() =>
      Promise.reject(new ApiError({ type: 'about:blank', title: 'x', status: 500, code: 'INTERNAL', correlationId: 'c' } as never)),
    );
    const tree = await mount();
    expect(allText(tree)).toContain(t('async.error.title'));
    const before = client.request.mock.calls.length;
    const retry = tree.root.findAll(
      (n) =>
        (n.type as unknown) === 'TouchableOpacity' &&
        flat(n.findAll((c) => (c.type as unknown) === 'Text')[0]?.props.children) === t('async.retry'),
    );
    expect(retry.length).toBeGreaterThan(0);
    await act(async () => {
      (retry[0]!.props.onPress as () => void)();
    });
    await flush();
    expect(client.request.mock.calls.length).toBeGreaterThan(before);
  });

  it('an empty page shows the empty state', async () => {
    client.request.mockImplementation(() => Promise.resolve({ items: [], summary: { ...SUMMARY, total: 0 }, page: { nextCursor: null, hasMore: false } }));
    const tree = await mount();
    expect(byId(tree, 'produceListings.empty')).toHaveLength(1);
  });
});

describe('open', () => {
  it('tapping a card calls onOpenListing with the listing id', async () => {
    const onOpenListing = vi.fn();
    const tree = await mount({ onOpenListing });
    await press(tree, `produceListings.card.${ID_2}`);
    expect(onOpenListing).toHaveBeenCalledTimes(1);
    expect(onOpenListing).toHaveBeenCalledWith(ID_2);
  });

  it('without onOpenListing the cards are not pressable', async () => {
    const tree = await mount();
    const [card] = byId(tree, `produceListings.card.${ID_1}`);
    expect(card).toBeDefined();
    expect(card!.props.onPress).toBeUndefined();
    expect((card!.type as unknown) === 'TouchableOpacity').toBe(false);
  });

  it('is read-only: no approve / reject / counter control, and no write is sent', async () => {
    const tree = await mount({ onOpenListing: vi.fn() });
    expect(tree.root.findAll((n) => typeof n.props.testID === 'string' && /\.(approve|reject|counter)(\.|$)/i.test(n.props.testID as string))).toHaveLength(0);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });
});

describe('back', () => {
  it('the on-screen back calls onBack', async () => {
    const onBack = vi.fn();
    const tree = await mount({ onBack });
    await press(tree, 'produceListings.back');
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('the Android hardware back calls onBack and is handled', async () => {
    const onBack = vi.fn();
    await mount({ onBack });
    expect(await hardwareBack()).toBe(true);
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
