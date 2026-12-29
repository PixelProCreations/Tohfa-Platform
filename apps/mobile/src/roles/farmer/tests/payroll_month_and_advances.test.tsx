/**
 * B6: Payroll and attendance for past months, and salary advances.
 *
 * Payroll was fixed to "this month": a farmer could not look back at last
 * month's pay, nor mark it as paid. The worker detail screen already listed
 * past months, but with English month names. And there was no way to see or
 * record a salary advance, although the API has both routes
 * (GET / POST /farms/{farmId}/workers/{workerId}/advances).
 *
 * Now Payroll steps back and forward a month at a time (never past this
 * month), each month reloads its own summary, attendance and payout state,
 * and a worker's advances open in a sheet where a new advance is recorded.
 * The app does not move money: it only records the advance. After a record
 * the payroll numbers come from the server again, never computed here.
 *
 * Plain Node + react-test-renderer; native modules and the API mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Image: 'Image',
  Modal: 'Modal',
  Platform: { OS: 'android', Version: 0, select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {}, flatten: (s: unknown) => s },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect' }));

const appAlert = vi.hoisted(() => vi.fn());
vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
  appAlert,
}));
vi.mock('../api/farms', () => ({ getFarms: vi.fn() }));
vi.mock('../screens/farm/crops/cropItems', () => ({
  loadFarmCropEntries: vi.fn(async () => ({ plots: [], entries: [] })),
}));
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
import { WorkerDetailScreen } from '../screens/farm/workforce/WorkerDetailScreen';
import { setLocale, t } from '../../../i18n/farmer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SENT_WORDS = /pay out|pay via|payout|payment successful|sent|transferred/i;
const MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'] as const;

const pad = (n: number): string => String(n).padStart(2, '0');
/** `YYYY-MM` of this month shifted by `offset` months. */
function ym(offset: number): string {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
function monthLabelOf(period: string): string {
  const [y, m] = period.split('-');
  return t('farmer.tohfaCalendar.crops.month.label', {
    month: t(`farmer.weather.month.${MONTH_KEYS[Number(m) - 1]!}`),
    year: y!,
  });
}
function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}
const allTexts = (tree: renderer.ReactTestRenderer): string[] =>
  tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));

/** The host element carrying `testID` (not the composite that forwarded it). */
function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  return tree.root.find((n) => typeof n.type === 'string' && n.props.testID === id);
}
const hasTestId = (tree: renderer.ReactTestRenderer, id: string): boolean =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id).length > 0;

async function settle(): Promise<void> {
  for (let i = 0; i < 12; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}
async function press(node: ReactTestInstance): Promise<void> {
  await act(async () => {
    (node.props.onPress as () => void)();
  });
  await settle();
}
async function type(node: ReactTestInstance, value: string): Promise<void> {
  await act(async () => {
    (node.props.onChangeText as (v: string) => void)(value);
  });
}

async function renderPayroll(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<PayrollScreen farmId="farm-1" />);
  });
  await settle();
  return tree;
}

const summaryRow = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  workerId: 'wk-ravi',
  workerName: 'Ravi Kumar',
  grossPaise: 144500,
  advancesPaise: 0,
  netPayablePaise: 144500,
  paidStatus: 'pending',
  ...overrides,
});

const periodsAsked = (): string[] => workforceApi.getMyWorkforcePayrollSummary.mock.calls.map((c) => c[1] as string);

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  workforceApi.listMyWorkers.mockResolvedValue([
    { id: 'wk-ravi', farmId: 'farm-1', name: 'Ravi Kumar', roleTitle: 'Harvester', payType: 'daily', payRatePaise: 50000 },
  ]);
  workforceApi.listMyWorkerAttendance.mockResolvedValue([]);
  workforceApi.listMyWorkerPayouts.mockResolvedValue([]);
  workforceApi.listMyWorkerAdvances.mockResolvedValue([]);
  workforceApi.getMyWorkforcePayrollSummary.mockResolvedValue([summaryRow()]);
  workforceApi.createMyWorkerPayout.mockResolvedValue({ id: 'po-1' });
  workforceApi.createMyWorkerAdvance.mockResolvedValue({
    id: 'adv-1',
    workerId: 'wk-ravi',
    amountPaise: 125050,
    givenOn: todayIso(),
    notes: null,
    createdAt: new Date().toISOString(),
  });
});

describe('Payroll: choosing the month', () => {
  it('opens on this month, named from i18n, and asks the server for this month', async () => {
    const tree = await renderPayroll();
    expect(periodsAsked()).toEqual([ym(0)]);
    expect(workforceApi.listMyWorkerAttendance).toHaveBeenCalledWith('farm-1', 'wk-ravi', { month: ym(0) });
    expect(textOf(byTestId(tree, 'payroll.month.label'))).toBe(monthLabelOf(ym(0)));
  });

  it('cannot go past the current month', async () => {
    const tree = await renderPayroll();
    const next = byTestId(tree, 'payroll.month.next');
    expect(next.props.accessibilityState).toEqual({ disabled: true });
    await press(next);
    expect(periodsAsked()).toEqual([ym(0)]);
    expect(textOf(byTestId(tree, 'payroll.month.label'))).toBe(monthLabelOf(ym(0)));
  });

  it('going back a month requests that month (summary and attendance), and forward again returns', async () => {
    const tree = await renderPayroll();
    await press(byTestId(tree, 'payroll.month.prev'));
    expect(periodsAsked()).toEqual([ym(0), ym(-1)]);
    expect(workforceApi.listMyWorkerAttendance).toHaveBeenLastCalledWith('farm-1', 'wk-ravi', { month: ym(-1) });
    expect(textOf(byTestId(tree, 'payroll.month.label'))).toBe(monthLabelOf(ym(-1)));
    expect(byTestId(tree, 'payroll.month.next').props.accessibilityState).toEqual({ disabled: false });

    await press(byTestId(tree, 'payroll.month.prev'));
    expect(periodsAsked()).toEqual([ym(0), ym(-1), ym(-2)]);

    await press(byTestId(tree, 'payroll.month.next'));
    expect(periodsAsked()).toEqual([ym(0), ym(-1), ym(-2), ym(-1)]);
  });

  it('"This month" jumps back to the current month', async () => {
    const tree = await renderPayroll();
    expect(hasTestId(tree, 'payroll.month.today')).toBe(false);
    await press(byTestId(tree, 'payroll.month.prev'));
    await press(byTestId(tree, 'payroll.month.prev'));
    await press(byTestId(tree, 'payroll.month.today'));
    expect(periodsAsked().at(-1)).toBe(ym(0));
  });

  it('"mark as paid" on a past month records against that month\'s first and last day', async () => {
    const tree = await renderPayroll();
    await press(byTestId(tree, 'payroll.month.prev'));
    const payButton = tree.root.find((n) => (n.type as unknown) === 'TouchableOpacity' && n.props.disabled !== undefined);
    appAlert.mockClear();
    await act(async () => {
      (payButton.props.onPress as () => void)();
    });
    const confirm = appAlert.mock.calls.find((c) => Array.isArray(c[2]))![2] as { text: string; style?: string; onPress?: () => void }[];
    await act(async () => {
      confirm[1]?.onPress?.();
    });
    await settle();

    const prev = ym(-1);
    const [y, m] = prev.split('-').map(Number) as [number, number];
    const lastDay = new Date(y, m, 0).getDate();
    expect(workforceApi.createMyWorkerPayout).toHaveBeenCalledTimes(1);
    expect(workforceApi.createMyWorkerPayout.mock.calls[0]![2]).toMatchObject({
      periodStart: `${prev}-01`,
      periodEnd: `${prev}-${pad(lastDay)}`,
    });
  });

  it('a paid worker on a past month looks up the payout for that month', async () => {
    const prev = ym(-1);
    const [y, m] = prev.split('-').map(Number) as [number, number];
    const end = `${prev}-${pad(new Date(y, m, 0).getDate())}`;
    workforceApi.getMyWorkforcePayrollSummary.mockImplementation(async (_farm: string, period: string) =>
      period === prev ? [summaryRow({ paidStatus: 'paid' })] : [summaryRow()],
    );
    workforceApi.listMyWorkerPayouts.mockResolvedValue([
      { id: 'po-1', periodStart: `${prev}-01`, periodEnd: end, paymentMethod: 'cash', paidAt: `${prev}-05T10:00:00.000Z`, amountPaise: 144500 },
    ]);
    const tree = await renderPayroll();
    await press(byTestId(tree, 'payroll.month.prev'));
    const prefix = t('farmer.workforce.payroll.paidVia', { method: t('farmer.workforce.payroll.methodName.cash'), date: '' });
    expect(allTexts(tree).some((s) => s.startsWith(prefix) && s.length > prefix.length)).toBe(true);
  });
});

describe('Payroll: salary advances', () => {
  async function openAdvances(tree: renderer.ReactTestRenderer): Promise<void> {
    await press(byTestId(tree, 'payroll.advances.open:wk-ravi'));
  }

  it('opens a worker\'s advances from the server, with amount, date and note', async () => {
    workforceApi.listMyWorkerAdvances.mockResolvedValue([
      { id: 'adv-0', workerId: 'wk-ravi', amountPaise: 50000, givenOn: '2026-11-15', notes: 'Medical', createdAt: '2026-11-15T09:00:00.000Z' },
    ]);
    const tree = await renderPayroll();
    expect(hasTestId(tree, 'advance.sheet')).toBe(false);
    expect(workforceApi.listMyWorkerAdvances).not.toHaveBeenCalled();

    await openAdvances(tree);
    expect(workforceApi.listMyWorkerAdvances).toHaveBeenCalledWith('farm-1', 'wk-ravi');
    const texts = allTexts(tree);
    expect(texts).toContain('₹500.00');
    expect(texts).toContain('Medical');
    expect(texts.some((s) => s.includes(t('farmer.audits.monthShort.nov')) && s.includes('15'))).toBe(true);
  });

  it('records an advance: integer paise, UUID key, the date and note; payroll then reloads from the server', async () => {
    const tree = await renderPayroll();
    await openAdvances(tree);
    workforceApi.getMyWorkforcePayrollSummary.mockResolvedValue([
      summaryRow({ advancesPaise: 125050, netPayablePaise: 19450 }),
    ]);
    const callsBefore = workforceApi.getMyWorkforcePayrollSummary.mock.calls.length;

    await type(byTestId(tree, 'advance.amount'), '1,250.50');
    await type(byTestId(tree, 'advance.notes'), 'Medical expense');
    appAlert.mockClear();
    await press(byTestId(tree, 'advance.save'));

    expect(workforceApi.createMyWorkerAdvance).toHaveBeenCalledTimes(1);
    const [farmId, workerId, body, key] = workforceApi.createMyWorkerAdvance.mock.calls[0]!;
    expect(farmId).toBe('farm-1');
    expect(workerId).toBe('wk-ravi');
    expect(body).toEqual({ amountPaise: 125050, givenOn: todayIso(), notes: 'Medical expense' });
    expect(Number.isSafeInteger((body as { amountPaise: number }).amountPaise)).toBe(true);
    expect(key).toMatch(UUID_V4);

    // Reloaded from the server, and the server's figures are what is shown.
    expect(workforceApi.getMyWorkforcePayrollSummary.mock.calls.length).toBe(callsBefore + 1);
    expect(workforceApi.getMyWorkforcePayrollSummary).toHaveBeenLastCalledWith('farm-1', ym(0));
    const texts = allTexts(tree);
    expect(texts).toContain(t('farmer.workforce.payroll.advanceTaken'));
    expect(texts).toContain('₹195');

    // The sheet closes and the farmer is told it was RECORDED, not sent.
    expect(hasTestId(tree, 'advance.sheet')).toBe(false);
    const success = appAlert.mock.calls.find((c) => (c[3] as { tone?: string } | undefined)?.tone === 'success');
    expect(success?.[0]).toBe(t('farmer.workforce.advances.recordedTitle'));
    expect(`${success?.[0]} ${success?.[1]}`).not.toMatch(SENT_WORDS);
  });

  it('the date comes from the existing calendar picker', async () => {
    const tree = await renderPayroll();
    await openAdvances(tree);
    await press(byTestId(tree, 'advance.date'));
    const dayOne = tree.root.find((n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n) === '1');
    await press(dayOne);
    const apply = tree.root.find(
      (n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n) === t('farmer.farmDiary.list.applyDateButton'),
    );
    await press(apply);
    await type(byTestId(tree, 'advance.amount'), '500');
    await press(byTestId(tree, 'advance.save'));
    expect(workforceApi.createMyWorkerAdvance.mock.calls[0]![2]).toEqual({ amountPaise: 50000, givenOn: `${ym(0)}-01` });
  });

  it('a refused advance shows the server\'s error and no success; the retry keeps the same key', async () => {
    workforceApi.createMyWorkerAdvance
      .mockRejectedValueOnce(new Error('Advance is more than this worker can take'))
      .mockResolvedValueOnce({ id: 'adv-1', workerId: 'wk-ravi', amountPaise: 50000, givenOn: todayIso(), notes: null, createdAt: '' });
    const tree = await renderPayroll();
    await openAdvances(tree);
    const callsBefore = workforceApi.getMyWorkforcePayrollSummary.mock.calls.length;
    await type(byTestId(tree, 'advance.amount'), '500');
    appAlert.mockClear();
    await press(byTestId(tree, 'advance.save'));

    expect(textOf(byTestId(tree, 'advance.error'))).toContain('Advance is more than this worker can take');
    expect(textOf(byTestId(tree, 'advance.error'))).toContain(t('farmer.workforce.advances.recordFailedTitle'));
    expect(appAlert.mock.calls.some((c) => (c[3] as { tone?: string } | undefined)?.tone === 'success')).toBe(false);
    expect(hasTestId(tree, 'advance.sheet')).toBe(true);
    expect(workforceApi.getMyWorkforcePayrollSummary.mock.calls.length).toBe(callsBefore);

    await press(byTestId(tree, 'advance.save'));
    expect(workforceApi.createMyWorkerAdvance).toHaveBeenCalledTimes(2);
    const firstKey = workforceApi.createMyWorkerAdvance.mock.calls[0]![3] as string;
    expect(firstKey).toMatch(UUID_V4);
    expect(workforceApi.createMyWorkerAdvance.mock.calls[1]![3]).toBe(firstKey);
    expect(hasTestId(tree, 'advance.sheet')).toBe(false);

    // After the server confirmed it, the same amount again is a NEW advance with a new key.
    await openAdvances(tree);
    await type(byTestId(tree, 'advance.amount'), '500');
    await press(byTestId(tree, 'advance.save'));
    expect(workforceApi.createMyWorkerAdvance).toHaveBeenCalledTimes(3);
    expect(workforceApi.createMyWorkerAdvance.mock.calls[2]![3]).toMatch(UUID_V4);
    expect(workforceApi.createMyWorkerAdvance.mock.calls[2]![3]).not.toBe(firstKey);
  });

  it('an amount that is not a real rupee amount is refused before anything is sent', async () => {
    const tree = await renderPayroll();
    await openAdvances(tree);
    for (const bad of ['', '0', 'abc', '12.345', '-50']) {
      await type(byTestId(tree, 'advance.amount'), bad);
      await press(byTestId(tree, 'advance.save'));
      expect(textOf(byTestId(tree, 'advance.error'))).toContain(t('farmer.workforce.advances.amountInvalid'));
    }
    expect(workforceApi.createMyWorkerAdvance).not.toHaveBeenCalled();
  });

  it('nothing in the advances sheet says money was sent', async () => {
    const tree = await renderPayroll();
    await openAdvances(tree);
    for (const text of allTexts(tree)) expect(text).not.toMatch(SENT_WORDS);
  });
});

describe('typed rupees -> integer paise, without floating point', () => {
  it.each([
    ['1,250.50', 125050],
    ['1250.5', 125050],
    ['₹ 500', 50000],
    ['0.10', 10],
    ['0.29', 29],
    ['1,00,000.07', 10000007],
  ])('"%s" -> %i paise', async (raw, paise) => {
    const { rupeesTextToPaise } = await import('../screens/farm/workforce/advanceAmount');
    expect(rupeesTextToPaise(raw)).toBe(paise);
  });
  it.each(['', '   ', '0', '0.00', '-5', 'abc', '12.345', '1.2.3', '5e3'])('"%s" is refused', async (raw) => {
    const { rupeesTextToPaise } = await import('../screens/farm/workforce/advanceAmount');
    expect(rupeesTextToPaise(raw)).toBeNull();
  });
});

describe('Worker detail: past months, named from i18n', () => {
  async function renderDetail(): Promise<renderer.ReactTestRenderer> {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<WorkerDetailScreen farmId="farm-1" workerId="wk-ravi" workerName="Ravi Kumar" />);
    });
    await settle();
    return tree;
  }

  it('lists this month and past months in Tamil, and choosing a past month reloads that month', async () => {
    setLocale('ta');
    const tree = await renderDetail();
    expect(workforceApi.listMyWorkerAttendance).toHaveBeenLastCalledWith('farm-1', 'wk-ravi', { month: ym(0) });
    const texts = allTexts(tree);
    expect(texts).toContain(monthLabelOf(ym(0)));
    expect(texts).toContain(monthLabelOf(ym(-1)));
    expect(texts).toContain(t('farmer.workforce.worker.selectPeriod'));
    expect(texts.some((s) => /January|February|March|April|June|July|August|September|October|November|December/.test(s))).toBe(false);

    const option = tree.root.find((n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n) === monthLabelOf(ym(-1)));
    await press(option);
    expect(workforceApi.listMyWorkerAttendance).toHaveBeenLastCalledWith('farm-1', 'wk-ravi', { month: ym(-1) });
    expect(workforceApi.getMyWorkforcePayrollSummary).toHaveBeenLastCalledWith('farm-1', ym(-1));
    setLocale('en');
  });

  it('never offers a month after this one', async () => {
    const tree = await renderDetail();
    expect(allTexts(tree)).not.toContain(monthLabelOf(ym(1)));
  });

  it('shows no fixed "N more days this month" caption (it was a made-up number)', async () => {
    const tree = await renderDetail();
    expect(allTexts(tree).some((s) => /more days? this month/i.test(s))).toBe(false);
  });
});

describe('the new wording exists in English and Tamil', () => {
  const KEYS = [
    'farmer.workforce.payroll.totalPayable',
    'farmer.workforce.payroll.advanceTaken',
    'farmer.workforce.payroll.loadFailed',
    'farmer.workforce.advances.open',
    'farmer.workforce.advances.title',
    'farmer.workforce.advances.hint',
    'farmer.workforce.advances.historyTitle',
    'farmer.workforce.advances.empty',
    'farmer.workforce.advances.loadFailed',
    'farmer.workforce.advances.newTitle',
    'farmer.workforce.advances.amountLabel',
    'farmer.workforce.advances.dateLabel',
    'farmer.workforce.advances.notesLabel',
    'farmer.workforce.advances.amountInvalid',
    'farmer.workforce.advances.save',
    'farmer.workforce.advances.close',
    'farmer.workforce.advances.recordedTitle',
    'farmer.workforce.advances.recordedMessage',
    'farmer.workforce.advances.recordFailedTitle',
    'farmer.workforce.advances.recordFailedMessage',
    'farmer.workforce.worker.selectPeriod',
  ];
  const en = farmerEn as Record<string, string>;
  const ta = farmerTa as Record<string, string>;
  it.each(KEYS)('%s is in both catalogues, translated, with the same placeholders', (key) => {
    expect(en[key], 'EN exists').toBeTruthy();
    expect(ta[key], 'TA exists').toBeTruthy();
    expect(ta[key], 'TA is translated').not.toBe(en[key]);
    const placeholders = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
    expect(placeholders(ta[key]!)).toEqual(placeholders(en[key]!));
  });
  it('the advance wording says it is recorded, never sent', () => {
    for (const key of KEYS.filter((k) => k.includes('.advances.'))) expect(en[key]).not.toMatch(SENT_WORDS);
  });
});
