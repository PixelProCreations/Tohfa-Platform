/**
 * Payroll "mark as paid": the Idempotency-Key the farmer's tap sends.
 *
 * The screen used to send `payout-<workerId>-<Date.now()>`. The server requires
 * a UUIDv4 (docs/openapi.yaml IdempotencyKeyHeader), so every payment was
 * refused. And because the key held the time, a retry after a dropped
 * connection carried a NEW key, so the server could not tell it was the same
 * payment. Now the key is a UUID from the app's helper, and the same payment
 * retried keeps the same key; a different payment gets a different one.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {} },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
  Modal: 'Modal',
  ActivityIndicator: 'ActivityIndicator',
  // Read at import time by the livestock calendar the advances sheet reuses.
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Path: 'Path', Rect: 'Rect' }));

type AlertButton = { text: string; style?: string; onPress?: () => void };
const appAlert = vi.hoisted(() => vi.fn());
vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: 'EmptyState',
  Skeleton: 'Skeleton',
  SafeAreaView: 'SafeAreaView',
  appAlert,
}));

const farmsApi = vi.hoisted(() => ({ getFarms: vi.fn() }));
vi.mock('../api/farms', () => farmsApi);

const workforceApi = vi.hoisted(() => ({
  createMyWorkerPayout: vi.fn(),
  getMyWorkforcePayrollSummary: vi.fn(),
  listMyWorkerAttendance: vi.fn(),
  listMyWorkerPayouts: vi.fn(),
  listMyWorkers: vi.fn(),
  listMyWorkerAdvances: vi.fn(),
  createMyWorkerAdvance: vi.fn(),
}));
vi.mock('../api/workforce', () => workforceApi);

import { PayrollScreen } from '../screens/farm/workforce/PayrollScreen';
import { setLocale } from '../../../i18n/farmer';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const WORKERS = [
  { id: 'wk-ravi', farmId: 'farm-1', name: 'Ravi Kumar', roleTitle: 'Harvester', payType: 'daily', payRatePaise: 50000 },
  { id: 'wk-meena', farmId: 'farm-1', name: 'Meena', roleTitle: 'Weeder', payType: 'daily', payRatePaise: 40000 },
];
const summary = (workerId: string, name: string, net: number): Record<string, unknown> => ({
  workerId,
  workerName: name,
  grossPaise: net,
  advancesPaise: 0,
  netPayablePaise: net,
  paidStatus: 'pending',
});

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<PayrollScreen farmId="farm-1" />);
  });
  await settle();
  return tree;
}

/** The farmer taps a worker's pay button (the only touchables with a `disabled` prop) and confirms. */
async function payAndConfirm(tree: renderer.ReactTestRenderer, index: number): Promise<void> {
  const buttons = tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && n.props.disabled !== undefined);
  const button = buttons[index];
  if (!button) throw new Error(`no pay button ${index}`);
  appAlert.mockClear();
  await act(async () => {
    (button.props.onPress as () => void)();
  });
  const confirmCall = appAlert.mock.calls.find((c) => Array.isArray(c[2]));
  if (!confirmCall) throw new Error('no confirmation shown');
  const confirm = (confirmCall[2] as AlertButton[]).find((b) => b.style !== 'cancel');
  await act(async () => {
    confirm?.onPress?.();
  });
  await settle();
}

const sentKey = (call: number): string => workforceApi.createMyWorkerPayout.mock.calls[call]?.[3] as string;

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  workforceApi.listMyWorkers.mockResolvedValue(WORKERS);
  workforceApi.listMyWorkerAttendance.mockResolvedValue([]);
  workforceApi.listMyWorkerPayouts.mockResolvedValue([]);
  workforceApi.listMyWorkerAdvances.mockResolvedValue([]);
  workforceApi.getMyWorkforcePayrollSummary.mockResolvedValue([
    summary('wk-ravi', 'Ravi Kumar', 144500),
    summary('wk-meena', 'Meena', 80000),
  ]);
});

describe('Payroll: the payment key', () => {
  it('is a UUIDv4, as the server requires', async () => {
    workforceApi.createMyWorkerPayout.mockResolvedValue({ id: 'po-1' });
    const tree = await render();
    await payAndConfirm(tree, 0);

    expect(workforceApi.createMyWorkerPayout).toHaveBeenCalledTimes(1);
    expect(sentKey(0)).toMatch(UUID_V4);
  });

  it('a retry of the same payment after it failed keeps the same key', async () => {
    workforceApi.createMyWorkerPayout.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({ id: 'po-1' });
    const tree = await render();
    await payAndConfirm(tree, 0);
    await payAndConfirm(tree, 0);

    expect(workforceApi.createMyWorkerPayout).toHaveBeenCalledTimes(2);
    expect(sentKey(0)).toMatch(UUID_V4);
    expect(sentKey(1)).toBe(sentKey(0));
  });

  it('a different worker\'s payment gets a different key', async () => {
    workforceApi.createMyWorkerPayout.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({ id: 'po-2' });
    const tree = await render();
    await payAndConfirm(tree, 0);
    await payAndConfirm(tree, 1);

    expect(sentKey(0)).toMatch(UUID_V4);
    expect(sentKey(1)).toMatch(UUID_V4);
    expect(sentKey(1)).not.toBe(sentKey(0));
  });
});
