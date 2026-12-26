/**
 * Payroll does not move money. The farmer pays the worker themselves (cash, UPI,
 * bank transfer) and the app only RECORDS that they did. The screen used to say
 * "Pay out ₹X", "Pay via UPI" and "Payment Successful", which reads as the app
 * sending the money, and it always recorded the method as UPI whatever the
 * farmer had actually used. Now it says "Mark as paid" / "Payment recorded" in
 * English and Tamil, never that a payment was sent, and the farmer says how
 * they paid.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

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
vi.mock('../api/farms', () => ({ getFarms: vi.fn() }));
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
import { setLocale, t } from '../../../i18n/farmer';

const AMOUNT = '₹1,445';
const SENT_WORDS = /pay out|pay via|payout|payment successful|sent|transferred/i;

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}
const allTexts = (tree: renderer.ReactTestRenderer): string[] =>
  tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));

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

const payButton = (tree: renderer.ReactTestRenderer): ReactTestInstance =>
  tree.root.find((n) => (n.type as unknown) === 'TouchableOpacity' && n.props.disabled !== undefined);

async function tapPay(tree: renderer.ReactTestRenderer): Promise<[string, string, AlertButton[]]> {
  appAlert.mockClear();
  await act(async () => {
    (payButton(tree).props.onPress as () => void)();
  });
  const call = appAlert.mock.calls.find((c) => Array.isArray(c[2]));
  if (!call) throw new Error('no confirmation shown');
  return [call[0] as string, call[1] as string, call[2] as AlertButton[]];
}

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  workforceApi.listMyWorkers.mockResolvedValue([
    { id: 'wk-ravi', farmId: 'farm-1', name: 'Ravi Kumar', roleTitle: 'Harvester', payType: 'daily', payRatePaise: 50000 },
  ]);
  workforceApi.listMyWorkerAttendance.mockResolvedValue([]);
  workforceApi.listMyWorkerPayouts.mockResolvedValue([]);
  workforceApi.listMyWorkerAdvances.mockResolvedValue([]);
  workforceApi.getMyWorkforcePayrollSummary.mockResolvedValue([
    { workerId: 'wk-ravi', workerName: 'Ravi Kumar', grossPaise: 144500, advancesPaise: 0, netPayablePaise: 144500, paidStatus: 'pending' },
  ]);
  workforceApi.createMyWorkerPayout.mockResolvedValue({ id: 'po-1' });
});

describe('Payroll: records a payment, never says it sent one', () => {
  it('the button reads "Mark ₹X as paid", not "Pay out"', async () => {
    const tree = await render();
    const label = textOf(payButton(tree));
    expect(label).toBe(t('farmer.workforce.payroll.markPaid', { amount: AMOUNT }));
    expect(label).not.toMatch(SENT_WORDS);
    expect(payButton(tree).props.accessibilityLabel).toBe(t('farmer.workforce.payroll.markPaid', { amount: AMOUNT }));
  });

  it('the confirmation says it only records the payment and asks how the farmer paid', async () => {
    const tree = await render();
    const [title, message, buttons] = await tapPay(tree);
    expect(title).toBe(t('farmer.workforce.payroll.confirmTitle'));
    expect(message).toBe(t('farmer.workforce.payroll.confirmMessage', { amount: AMOUNT, name: 'Ravi Kumar' }));
    expect(buttons.map((b) => b.text)).toEqual([
      t('farmer.workforce.payroll.cancel'),
      t('farmer.workforce.payroll.method.cash'),
      t('farmer.workforce.payroll.method.upi'),
      t('farmer.workforce.payroll.method.bank_transfer'),
    ]);
    for (const text of [title, ...buttons.map((b) => b.text)]) expect(text).not.toMatch(SENT_WORDS);
  });

  it.each([
    ['cash', 1],
    ['upi', 2],
    ['bank_transfer', 3],
  ] as const)('choosing %s records that method (not always UPI)', async (method, index) => {
    const tree = await render();
    const [, , buttons] = await tapPay(tree);
    await act(async () => {
      buttons[index]?.onPress?.();
    });
    await settle();
    expect(workforceApi.createMyWorkerPayout).toHaveBeenCalledTimes(1);
    expect(workforceApi.createMyWorkerPayout.mock.calls[0]![2]).toMatchObject({ paymentMethod: method, amountPaise: 144500 });
  });

  it('after the server records it: "Payment recorded", never "successful" or "sent"', async () => {
    const tree = await render();
    const [, , buttons] = await tapPay(tree);
    appAlert.mockClear();
    await act(async () => {
      buttons[1]?.onPress?.();
    });
    await settle();
    const [title, message, , options] = appAlert.mock.calls[0]! as [string, string, unknown, { tone: string }];
    expect(title).toBe(t('farmer.workforce.payroll.recordedTitle'));
    expect(message).toBe(t('farmer.workforce.payroll.recordedMessage', { amount: AMOUNT, name: 'Ravi Kumar' }));
    expect(options).toEqual({ tone: 'success' });
    expect(`${title} ${message}`).not.toMatch(SENT_WORDS);
  });

  it('a refused record says the payment could not be recorded', async () => {
    workforceApi.createMyWorkerPayout.mockRejectedValue(new Error('boom'));
    const tree = await render();
    const [, , buttons] = await tapPay(tree);
    appAlert.mockClear();
    await act(async () => {
      buttons[1]?.onPress?.();
    });
    await settle();
    expect(appAlert.mock.calls[0]![0]).toBe(t('farmer.workforce.payroll.recordFailedTitle'));
  });

  it('a paid worker shows the method the farmer recorded, from i18n', async () => {
    workforceApi.getMyWorkforcePayrollSummary.mockResolvedValue([
      { workerId: 'wk-ravi', workerName: 'Ravi Kumar', grossPaise: 144500, advancesPaise: 0, netPayablePaise: 144500, paidStatus: 'paid' },
    ]);
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const last = String(new Date(y, now.getMonth() + 1, 0).getDate()).padStart(2, '0');
    workforceApi.listMyWorkerPayouts.mockResolvedValue([
      { id: 'po-1', periodStart: `${y}-${m}-01`, periodEnd: `${y}-${m}-${last}`, paymentMethod: 'cash', paidAt: `${y}-${m}-05T10:00:00.000Z`, amountPaise: 144500 },
    ]);
    const tree = await render();
    // "Paid by cash · 05 Dec": the method part comes from the catalogue.
    const prefix = t('farmer.workforce.payroll.paidVia', { method: t('farmer.workforce.payroll.methodName.cash'), date: '' });
    expect(allTexts(tree).some((s) => s.startsWith(prefix) && s.length > prefix.length)).toBe(true);
  });

  it('nothing on the screen says the money was sent', async () => {
    const tree = await render();
    for (const text of allTexts(tree)) expect(text).not.toMatch(SENT_WORDS);
  });
});

describe('the payment wording exists in English and Tamil', () => {
  const KEYS = [
    'farmer.workforce.payroll.markPaid',
    'farmer.workforce.payroll.saving',
    'farmer.workforce.payroll.confirmTitle',
    'farmer.workforce.payroll.confirmMessage',
    'farmer.workforce.payroll.cancel',
    'farmer.workforce.payroll.method.cash',
    'farmer.workforce.payroll.method.upi',
    'farmer.workforce.payroll.method.bank_transfer',
    'farmer.workforce.payroll.recordedTitle',
    'farmer.workforce.payroll.recordedMessage',
    'farmer.workforce.payroll.recordFailedTitle',
    'farmer.workforce.payroll.recordFailedMessage',
    'farmer.workforce.payroll.paidVia',
    'farmer.workforce.payroll.paidNoDetail',
    'farmer.workforce.payroll.methodName.cash',
    'farmer.workforce.payroll.methodName.upi',
    'farmer.workforce.payroll.methodName.bank_transfer',
  ];
  it.each(['en', 'ta'] as const)('%s has every key', (locale) => {
    setLocale(locale);
    for (const key of KEYS) expect(t(key as never, { amount: 'A', name: 'N', method: 'M', date: 'D' })).not.toContain('farmer.');
    setLocale('en');
  });
});
