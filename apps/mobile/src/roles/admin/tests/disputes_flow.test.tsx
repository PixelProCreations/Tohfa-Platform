/**
 * Phase 4, the admin disputes flow rendered with only the HTTP functions
 * mocked (api/disputes.ts): permission gating by code, the BR-331 steps per
 * status, the settlement amount, Idempotency-Key reuse on retry, each refusal
 * and its refresh, loading / error / empty, the timeline, and back.
 * BackHandler is a fake with React Native's order (last added first, stop at
 * the first `true`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type * as DisputesModule from '../api/disputes';

const h = vi.hoisted(() => {
  const listeners: (() => boolean)[] = [];
  const Toast = (_props: Record<string, unknown>) => null;
  return {
    listeners,
    Toast,
    alert: vi.fn(),
    listAdminDisputes: vi.fn(),
    getAdminDispute: vi.fn(),
    mediateDispute: vi.fn(),
    addDisputeNote: vi.fn(),
  };
});

vi.mock('react-native', () => ({
  Alert: { alert: h.alert },
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: {
    addEventListener: (_e: string, fn: () => boolean) => {
      h.listeners.push(fn);
      return { remove: () => void h.listeners.splice(h.listeners.indexOf(fn), 1) };
    },
  },
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Modal: 'Modal',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {}, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  TouchableWithoutFeedback: 'TouchableWithoutFeedback',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));
vi.mock('../components/TohfaToast', () => ({ TohfaToast: h.Toast }));
vi.mock('../api/disputes', async (importOriginal) => ({
  ...(await importOriginal<typeof DisputesModule>()),
  listAdminDisputes: h.listAdminDisputes,
  getAdminDispute: h.getAdminDispute,
  mediateDispute: h.mediateDispute,
  addDisputeNote: h.addDisputeNote,
}));

import { ApiError, NetworkError } from '../../../shell/api/client';
import { makeCan } from '../permissions/can';
import { DisputesFlow } from '../screens/disputes/DisputesFlow';
import { t } from '../i18n';

const MEDIATE = ['dispute.farmer.mediate'];
const SETTLE = ['dispute.farmer.mediate', 'dispute.farmer.settle'];
type Tree = renderer.ReactTestRenderer;

function textOf(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('\n');
  return textOf((node as { children?: unknown }).children);
}
const allText = (tree: Tree) => textOf(tree.toJSON());
const byId = (tree: Tree, id: string) => tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const has = (tree: Tree, id: string) => byId(tree, id).length > 0;

async function flush() {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}
async function pressId(tree: Tree, id: string) {
  const [node] = byId(tree, id);
  expect(node, id).toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
  await flush();
}
async function type(tree: Tree, id: string, value: string) {
  const [node] = byId(tree, id);
  expect(node, id).toBeDefined();
  await act(async () => {
    (node!.props.onChangeText as (v: string) => void)(value);
  });
}
async function hardwareBack(): Promise<boolean> {
  let handled = false;
  await act(async () => {
    for (const fn of [...h.listeners].reverse()) {
      if (fn()) {
        handled = true;
        break;
      }
    }
  });
  await flush();
  return handled;
}

const dto = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  disputeNumber: `DSP-${id}`,
  farmerId: 'f1',
  farmerName: 'Meena',
  purchaseOrderId: null,
  orderId: null,
  subject: `Subject ${id}`,
  description: 'Paid less than the purchase order',
  status: 'OPEN',
  claimAmount: '500.00',
  resolutionAmount: null,
  resolutionSummary: null,
  payoutAdjustmentTxnId: null,
  evidenceUrls: [],
  mediatedBy: null,
  mediatedAt: null as string | null,
  createdAt: '2026-12-20T04:00:00.000Z',
  updatedAt: null,
  notes: [],
  ...over,
});
const page = (items: unknown[], hasMore = false) => ({ items, page: { nextCursor: hasMore ? 'n' : null, hasMore } });
type ProblemCode = ConstructorParameters<typeof ApiError>[0]['code'];
const problem = (status: number, code: ProblemCode) => new ApiError({ type: 'about:blank', title: 'x', status, code });

let store: Record<string, ReturnType<typeof dto>>;
let onBack: ReturnType<typeof vi.fn>;

async function mount(permissions: readonly string[], disputeId?: string): Promise<Tree> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  let tree!: Tree;
  await act(async () => {
    tree = renderer.create(
      <QueryClientProvider client={client}>
        <DisputesFlow can={makeCan(permissions)} onBack={onBack} disputeId={disputeId} />
      </QueryClientProvider>,
    );
  });
  await flush();
  return tree;
}
const toastProp = (tree: Tree) => tree.root.findByType(h.Toast).props['toast'] as { title: string } | null;

beforeEach(() => {
  h.listeners.length = 0;
  onBack = vi.fn();
  store = {
    d1: dto('d1'),
    d2: dto('d2', { status: 'UNDER_MEDIATION', farmerName: 'Ravi' }),
    d3: dto('d3', { status: 'ESCALATED', claimAmount: null }),
    d4: dto('d4', { status: 'RESOLVED', resolutionSummary: 'Paid half', resolutionAmount: '250.00', payoutAdjustmentTxnId: 'tx', mediatedAt: '2026-12-21T09:00:00.000Z' }),
  };
  h.listAdminDisputes.mockImplementation((p: { status?: string }) =>
    Promise.resolve(page(Object.values(store).filter((d) => p.status === undefined || d.status === p.status))),
  );
  h.getAdminDispute.mockImplementation((id: string) => (store[id] ? Promise.resolve(store[id]) : Promise.reject(problem(404, 'NOT_FOUND'))));
  h.mediateDispute.mockImplementation((id: string, body: { action: string }) => {
    const next = { start_mediation: 'UNDER_MEDIATION', resolve: 'RESOLVED', escalate: 'ESCALATED', dismiss: 'DISMISSED' }[body.action]!;
    store[id] = { ...store[id]!, status: next, mediatedAt: '2026-12-23T05:00:00.000Z' };
    return Promise.resolve(store[id]);
  });
  h.addDisputeNote.mockResolvedValue({ id: 'n9' });
});
afterEach(() => vi.clearAllMocks());

describe('permission gating per code', () => {
  it('without dispute.farmer.mediate: no access, nothing is read', async () => {
    const tree = await mount([]);
    expect(has(tree, 'disputes.state.noAccess')).toBe(true);
    expect(h.listAdminDisputes).not.toHaveBeenCalled();
    const one = await mount([], 'd1');
    expect(has(one, 'disputeDetail.state.noAccess')).toBe(true);
    expect(h.getAdminDispute).not.toHaveBeenCalled();
  });

  it('with mediate the list shows real disputes, none invented', async () => {
    const tree = await mount(MEDIATE);
    for (const id of ['d1', 'd2', 'd3', 'd4']) expect(has(tree, `disputes.card.${id}`), id).toBe(true);
    const text = allText(tree);
    expect(text).toContain('DSP-d1');
    expect(text).toContain('Subject d2');
    expect(text).toContain('Ravi');
    for (const sample of ['Suresh Kumar', 'Ramesh', 'FMR-00124', 'Coonoor', 'PO-2026-00124', 'Oct 2026']) expect(text).not.toContain(sample);
  });

  it('BR-331d: an escalated dispute shows no decision to a mediator without settle, and both to a settle holder', async () => {
    let tree = await mount(MEDIATE, 'd3');
    expect(has(tree, 'disputeDetail.action.resolve')).toBe(false);
    expect(has(tree, 'disputeDetail.action.dismiss')).toBe(false);
    expect(allText(tree)).toContain(t('disputesAdmin.detail.escalatedNeedsSettle'));
    expect(has(tree, 'disputeDetail.addNote')).toBe(true);
    tree = await mount(SETTLE, 'd3');
    expect(has(tree, 'disputeDetail.action.resolve')).toBe(true);
    expect(has(tree, 'disputeDetail.action.dismiss')).toBe(true);
  });
});

describe('BR-331c: only the allowed steps for the current status', () => {
  it.each([
    ['d1', ['start_mediation', 'escalate', 'dismiss']],
    ['d2', ['resolve', 'escalate', 'dismiss']],
    ['d3', ['resolve', 'dismiss']],
    ['d4', []],
  ])('%s', async (id, actions) => {
    const tree = await mount(SETTLE, id);
    for (const action of ['start_mediation', 'resolve', 'escalate', 'dismiss']) {
      expect(has(tree, `disputeDetail.action.${action}`), action).toBe(actions.includes(action));
    }
  });
});

describe('start mediation', () => {
  it('asks first, sends one step with a key, and says so only after the server answered', async () => {
    let resolveCall!: (v: unknown) => void;
    h.mediateDispute.mockImplementationOnce((id: string) => new Promise((r) => (resolveCall = () => r({ ...store[id]!, status: 'UNDER_MEDIATION' }))));
    const tree = await mount(MEDIATE, 'd1');
    await pressId(tree, 'disputeDetail.action.start_mediation');
    expect(h.mediateDispute).not.toHaveBeenCalled();
    await pressId(tree, 'disputeStart.confirm');
    expect(h.mediateDispute).toHaveBeenCalledWith('d1', { action: 'start_mediation' }, expect.any(String));
    expect(toastProp(tree)).toBeNull();
    await act(async () => resolveCall(undefined));
    await flush();
    expect(toastProp(tree)?.title).toBe(t('disputesAdmin.toast.start_mediation.title'));
  });
});

describe('the decision screen', () => {
  it('a settle holder resolving a claimed dispute sees the amount and the wallet notice; confirms before sending', async () => {
    const tree = await mount(SETTLE, 'd2');
    await pressId(tree, 'disputeDetail.action.resolve');
    expect(has(tree, 'disputeDecision.amount')).toBe(true);
    expect(allText(tree)).toContain(t('disputesAdmin.decision.walletNotice'));
    await type(tree, 'disputeDecision.summary', 'Paid in full');
    await type(tree, 'disputeDecision.amount', '500');
    await pressId(tree, 'disputeDecision.review');
    expect(h.mediateDispute).not.toHaveBeenCalled();
    expect(allText(tree)).toContain(t('disputesAdmin.decision.confirmCredit', { amount: '₹500', farmer: 'Ravi' }));
    await pressId(tree, 'disputeDecision.confirm');
    expect(h.mediateDispute).toHaveBeenCalledWith('d2', { action: 'resolve', resolutionSummary: 'Paid in full', resolutionAmount: '500.00' }, expect.any(String));
    expect(has(tree, 'disputeDecision.done')).toBe(true);
  });

  it('over the claim is refused on the phone, nothing is sent', async () => {
    const tree = await mount(SETTLE, 'd2');
    await pressId(tree, 'disputeDetail.action.resolve');
    await type(tree, 'disputeDecision.summary', 'Paid in full');
    await type(tree, 'disputeDecision.amount', '500.01');
    await pressId(tree, 'disputeDecision.review');
    expect(has(tree, 'disputeDecision.fieldError.amount')).toBe(true);
    expect(has(tree, 'disputeDecision.confirm')).toBe(false);
    expect(h.mediateDispute).not.toHaveBeenCalled();
  });

  it('a mediator without settle never sees the amount; a dispute with no claim neither', async () => {
    let tree = await mount(MEDIATE, 'd2');
    await pressId(tree, 'disputeDetail.action.resolve');
    expect(has(tree, 'disputeDecision.amount')).toBe(false);
    expect(allText(tree)).not.toContain(t('disputesAdmin.decision.walletNotice'));
    store['d3'] = { ...store['d3']!, status: 'UNDER_MEDIATION' };
    tree = await mount(SETTLE, 'd3');
    await pressId(tree, 'disputeDetail.action.resolve');
    expect(has(tree, 'disputeDecision.amount')).toBe(false);
  });

  it('escalate and dismiss need a summary and send no amount', async () => {
    const tree = await mount(SETTLE, 'd2');
    await pressId(tree, 'disputeDetail.action.dismiss');
    expect(has(tree, 'disputeDecision.amount')).toBe(false);
    await pressId(tree, 'disputeDecision.review');
    expect(has(tree, 'disputeDecision.fieldError.summary')).toBe(true);
    await type(tree, 'disputeDecision.summary', 'No case');
    await pressId(tree, 'disputeDecision.review');
    await pressId(tree, 'disputeDecision.confirm');
    expect(h.mediateDispute).toHaveBeenCalledWith('d2', { action: 'dismiss', resolutionSummary: 'No case' }, expect.any(String));
  });
});

describe('Idempotency-Key: the same on retry of the same action', () => {
  it('a failed send retried sends the same key; a changed body gets a new key', async () => {
    h.mediateDispute.mockRejectedValueOnce(new NetworkError(new Error('offline'))).mockRejectedValueOnce(new NetworkError(new Error('offline')));
    const tree = await mount(SETTLE, 'd2');
    await pressId(tree, 'disputeDetail.action.dismiss');
    await type(tree, 'disputeDecision.summary', 'No case');
    await pressId(tree, 'disputeDecision.review');
    await pressId(tree, 'disputeDecision.confirm');
    expect(has(tree, 'disputeDecision.error')).toBe(true);
    expect(has(tree, 'disputeDecision.done')).toBe(false);
    await pressId(tree, 'disputeDecision.confirm');
    const [first, second] = h.mediateDispute.mock.calls.map((c) => c[2]);
    expect(second).toBe(first);

    await pressId(tree, 'disputeDecision.edit');
    await type(tree, 'disputeDecision.summary', 'No case at all');
    await pressId(tree, 'disputeDecision.review');
    await pressId(tree, 'disputeDecision.confirm');
    expect(h.mediateDispute.mock.calls[2]![2]).not.toBe(first);
    expect(has(tree, 'disputeDecision.done')).toBe(true);
  });
});

describe('refusals: clear message, and a refresh after 403, 404 and 409', () => {
  it.each([
    ['SELF_APPROVAL_FORBIDDEN', 403, 'disputesAdmin.error.ownDispute', true],
    ['FORBIDDEN', 403, 'disputesAdmin.error.forbidden', true],
    ['NOT_FOUND', 404, 'disputesAdmin.error.notFound', true],
    ['INVALID_STATE_TRANSITION', 409, 'disputesAdmin.error.invalidStep', true],
    ['VALIDATION_FAILED', 422, 'disputesAdmin.error.validation', false],
  ] as const)('%s', async (code, status, key, refresh) => {
    h.mediateDispute.mockRejectedValueOnce(problem(status, code));
    const tree = await mount(MEDIATE, 'd2');
    await pressId(tree, 'disputeDetail.action.escalate');
    await type(tree, 'disputeDecision.summary', 'To TOHFA');
    await pressId(tree, 'disputeDecision.review');
    const readsBefore = h.getAdminDispute.mock.calls.length;
    await pressId(tree, 'disputeDecision.confirm');
    expect(allText(tree)).toContain(t(key));
    expect(has(tree, 'disputeDecision.done')).toBe(false);
    expect(h.getAdminDispute.mock.calls.length > readsBefore).toBe(refresh);
  });

  it('a refused note says why and the dispute is re-read', async () => {
    h.addDisputeNote.mockRejectedValueOnce(problem(403, 'SELF_APPROVAL_FORBIDDEN'));
    const tree = await mount(MEDIATE, 'd1');
    await pressId(tree, 'disputeDetail.addNote');
    await type(tree, 'disputeNote.input', 'Called the farmer');
    const readsBefore = h.getAdminDispute.mock.calls.length;
    await pressId(tree, 'disputeNote.save');
    expect(allText(tree)).toContain(t('disputesAdmin.error.ownDispute'));
    expect(h.getAdminDispute.mock.calls.length).toBeGreaterThan(readsBefore);
  });
});

describe('notes', () => {
  it('saves with the chosen visibility and toasts after the answer', async () => {
    const tree = await mount(MEDIATE, 'd1');
    await pressId(tree, 'disputeDetail.addNote');
    await type(tree, 'disputeNote.input', 'Called the farmer');
    await pressId(tree, 'disputeNote.visibility.shared');
    await pressId(tree, 'disputeNote.save');
    expect(h.addDisputeNote).toHaveBeenCalledWith('d1', { note: 'Called the farmer', isInternal: false });
    expect(toastProp(tree)?.title).toBe(t('disputesAdmin.toast.note.title'));
    expect(has(tree, 'disputeNote.save')).toBe(false);
  });
});

describe('loading, error and empty', () => {
  it('list: loading, then error with retry, then empty', async () => {
    h.listAdminDisputes.mockReturnValue(new Promise(() => undefined));
    let tree = await mount(MEDIATE);
    expect(has(tree, 'disputes.state.loading')).toBe(true);

    h.listAdminDisputes.mockRejectedValue(new NetworkError(new Error('x')));
    tree = await mount(MEDIATE);
    expect(has(tree, 'disputes.state.error')).toBe(true);
    h.listAdminDisputes.mockResolvedValue(page([]));
    await pressId(tree, 'disputes.state.error');
    expect(has(tree, 'disputes.state.empty')).toBe(true);
    expect(allText(tree)).toContain(t('disputesAdmin.list.empty'));
  });

  it('detail: loading, then a 404 says not found', async () => {
    h.getAdminDispute.mockReturnValueOnce(new Promise(() => undefined));
    let tree = await mount(MEDIATE, 'd1');
    expect(has(tree, 'disputeDetail.state.loading')).toBe(true);
    tree = await mount(MEDIATE, 'nope');
    expect(allText(tree)).toContain(t('disputesAdmin.error.notFound'));
  });
});

describe('the filter offers only what the API filters by', () => {
  it('status and dates only; applying sends them to GET /admin/disputes', async () => {
    const tree = await mount(MEDIATE);
    await pressId(tree, 'disputes.filters');
    const ids = tree.root.findAll((n) => typeof n.type === 'string' && String(n.props.testID ?? '').startsWith('disputesFilter.')).map((n) => String(n.props.testID));
    expect(ids.some((id) => /category|search/i.test(id))).toBe(false);
    expect(allText(tree)).not.toContain('Payment & Payout');
    await pressId(tree, 'disputesFilter.status.ESCALATED');
    await type(tree, 'disputesFilter.from', '2026-12-01');
    await type(tree, 'disputesFilter.to', '2026-12-31');
    await pressId(tree, 'disputesFilter.apply');
    expect(h.listAdminDisputes).toHaveBeenLastCalledWith({ status: 'ESCALATED', from: '2026-12-01', to: '2026-12-31', cursor: undefined }, expect.anything());
    expect(has(tree, 'disputes.card.d3')).toBe(true);
    expect(has(tree, 'disputes.card.d1')).toBe(false);
  });

  it('a bad date range is refused on the filter screen', async () => {
    const tree = await mount(MEDIATE);
    await pressId(tree, 'disputes.filters');
    await type(tree, 'disputesFilter.from', '2026-12-31');
    await type(tree, 'disputesFilter.to', '2026-12-01');
    await pressId(tree, 'disputesFilter.apply');
    expect(has(tree, 'disputesFilter.error')).toBe(true);
    expect(has(tree, 'disputesFilter.apply')).toBe(true);
  });
});

describe('timeline', () => {
  it('created, notes and the latest decision only, and says it is not a full history', async () => {
    store['d4'] = {
      ...store['d4']!,
      notes: [{ id: 'n1', disputeId: 'd4', authorId: 'u', authorName: 'Ravi', authorRole: 'TOHFA_ADMIN', isInternal: true, note: 'Checked the PO', createdAt: '2026-12-20T10:00:00.000Z' }],
    } as never;
    const tree = await mount(SETTLE, 'd4');
    await pressId(tree, 'disputeDetail.timeline');
    expect(byId(tree, 'disputeTimeline.entry.created')).toHaveLength(1);
    expect(byId(tree, 'disputeTimeline.entry.note.n1')).toHaveLength(1);
    expect(byId(tree, 'disputeTimeline.entry.decision')).toHaveLength(1);
    const text = allText(tree);
    expect(text).toContain('Checked the PO');
    expect(text).toContain('Paid half');
    expect(text).toContain(t('disputesAdmin.timeline.notFullHistory'));
    for (const invented of ['Evidence added', 'Evidence Updates', 'Status Changes', 'Suresh Kumar']) expect(text).not.toContain(invented);
  });
});

describe('back', () => {
  it('opened on the list: deeper screens step back one at a time, then the flow leaves', async () => {
    const tree = await mount(SETTLE);
    await pressId(tree, 'disputes.card.d4');
    await pressId(tree, 'disputeDetail.timeline');
    expect(has(tree, 'disputeTimeline.back')).toBe(true);
    expect(await hardwareBack()).toBe(true);
    expect(has(tree, 'disputeDetail.back')).toBe(true);
    await pressId(tree, 'disputeDetail.back');
    expect(has(tree, 'disputes.back')).toBe(true);
    expect(onBack).not.toHaveBeenCalled();
    expect(await hardwareBack()).toBe(true);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('opened on one dispute: back from it leaves the flow (header and Android)', async () => {
    let tree = await mount(MEDIATE, 'd1');
    await pressId(tree, 'disputeDetail.back');
    expect(onBack).toHaveBeenCalledTimes(1);
    tree = await mount(MEDIATE, 'd1');
    expect(await hardwareBack()).toBe(true);
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('a sheet closes first, the filter screen and the decision screen each step back one', async () => {
    const tree = await mount(MEDIATE);
    await pressId(tree, 'disputes.filters');
    expect(await hardwareBack()).toBe(true);
    expect(has(tree, 'disputes.back')).toBe(true);
    await pressId(tree, 'disputes.card.d2');
    await pressId(tree, 'disputeDetail.addNote');
    expect(await hardwareBack()).toBe(true);
    expect(has(tree, 'disputeNote.save')).toBe(false);
    expect(has(tree, 'disputeDetail.back')).toBe(true);
    await pressId(tree, 'disputeDetail.action.escalate');
    await pressId(tree, 'disputeDecision.back');
    expect(has(tree, 'disputeDetail.back')).toBe(true);
    expect(onBack).not.toHaveBeenCalled();
  });
});
