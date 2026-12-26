/**
 * Payroll screen — diary labour caption (BR-273).
 *
 * The owner decided that a diary worker row LINKED to a registered worker
 * counts in that worker's payroll. The server already folds it into
 * `grossPaise` / `netPayablePaise` and reports the share as
 * `diaryLabourPaise`. The screen only explains it: a muted
 * "Includes ₹X from diary entries" line under the worker's pay, built from
 * integer paise (root CLAUDE.md §2.2) — and nothing when it is 0 or when an
 * older server does not send the field.
 *
 * Plain Node + react-test-renderer, native modules and API modules mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';

vi.mock('react-native', () => ({
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {} },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
  // Read at import time by the livestock calendar the advances sheet reuses.
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
  Rect: 'Rect',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: 'EmptyState',
  Skeleton: 'Skeleton',
  SafeAreaView: 'SafeAreaView',
  appAlert: vi.fn(),
}));

const farmsApi = vi.hoisted(() => ({ getFarms: vi.fn() }));
vi.mock('../api/farms', () => farmsApi);

const workforceApi = vi.hoisted(() => ({
  createMyWorkerPayout: vi.fn(),
  getMyWorkforcePayrollSummary: vi.fn(),
  listMyWorkerAttendance: vi.fn(),
  listMyWorkerPayouts: vi.fn(),
  listMyWorkers: vi.fn(),
}));
vi.mock('../api/workforce', () => workforceApi);

import { PayrollScreen } from '../screens/farm/workforce/PayrollScreen';
import { setLocale, t } from '../../../i18n/farmer';

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

function allTexts(tree: renderer.ReactTestRenderer): string[] {
  return tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));
}

async function render(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
  return tree;
}

const RAVI = {
  id: 'wk-ravi',
  farmId: 'farm-1',
  name: 'Ravi Kumar',
  roleTitle: 'Harvester',
  payType: 'daily',
  payRatePaise: 50000,
};

function summaryItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    workerId: 'wk-ravi',
    workerName: 'Ravi Kumar',
    grossPaise: 144500,
    advancesPaise: 0,
    netPayablePaise: 144500,
    paidStatus: 'pending',
    diaryLabourPaise: 44500,
    ...overrides,
  };
}

const caption = (amount: string) => t('farmer.workforce.payroll.diaryLabourIncluded', { amount });

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  workforceApi.listMyWorkers.mockResolvedValue([RAVI]);
  workforceApi.listMyWorkerAttendance.mockResolvedValue([]);
  workforceApi.listMyWorkerPayouts.mockResolvedValue([]);
});

describe('BR-273: Payroll shows the diary labour already included in a worker\'s pay', () => {
  it('BR-273: shows "Includes ₹445.00 from diary entries" when diaryLabourPaise > 0 (from integer paise)', async () => {
    workforceApi.getMyWorkforcePayrollSummary.mockResolvedValue([summaryItem()]);
    const tree = await render(<PayrollScreen farmId="farm-1" />);

    expect(workforceApi.getMyWorkforcePayrollSummary).toHaveBeenCalledWith('farm-1', expect.any(String));
    expect(allTexts(tree)).toContain('Includes ₹445.00 from diary entries');
    expect(caption('₹445.00')).toBe('Includes ₹445.00 from diary entries');
    // The caption only explains -- the gross shown is the server's figure, nothing added on top.
    expect(allTexts(tree)).toContain('₹1,445');
  });

  it('BR-273: keeps paise exact and groups large amounts (₹12,345.67)', async () => {
    workforceApi.getMyWorkforcePayrollSummary.mockResolvedValue([
      summaryItem({ grossPaise: 2234567, netPayablePaise: 2234567, diaryLabourPaise: 1234567 }),
    ]);
    const tree = await render(<PayrollScreen farmId="farm-1" />);
    expect(allTexts(tree)).toContain('Includes ₹12,345.67 from diary entries');
  });

  it('BR-273: hides the caption when diaryLabourPaise is 0', async () => {
    workforceApi.getMyWorkforcePayrollSummary.mockResolvedValue([summaryItem({ diaryLabourPaise: 0 })]);
    const tree = await render(<PayrollScreen farmId="farm-1" />);
    expect(allTexts(tree).some((s) => s.includes('from diary entries'))).toBe(false);
    expect(allTexts(tree)).toContain('Ravi Kumar');
  });

  it('BR-273: hides the caption when an older server does not send diaryLabourPaise', async () => {
    const item = summaryItem();
    delete item['diaryLabourPaise'];
    workforceApi.getMyWorkforcePayrollSummary.mockResolvedValue([item]);
    const tree = await render(<PayrollScreen farmId="farm-1" />);
    expect(allTexts(tree).some((s) => s.includes('from diary entries'))).toBe(false);
    expect(allTexts(tree)).toContain('Ravi Kumar');
  });

  it('BR-273: a paid worker still shows what part of the paid amount came from diary entries', async () => {
    workforceApi.getMyWorkforcePayrollSummary.mockResolvedValue([summaryItem({ paidStatus: 'paid' })]);
    const tree = await render(<PayrollScreen farmId="farm-1" />);
    expect(allTexts(tree)).toContain('Includes ₹445.00 from diary entries');
  });
});

describe('i18n: the diary labour caption exists in English and Tamil', () => {
  it('has the key in both catalogues with the {{amount}} placeholder', () => {
    const en = farmerEn as Record<string, string>;
    const ta = farmerTa as Record<string, string>;
    const key = 'farmer.workforce.payroll.diaryLabourIncluded';
    expect(en[key]).toBe('Includes {{amount}} from diary entries');
    expect(ta[key], 'TA exists').toBeTruthy();
    expect(ta[key], 'TA is translated').not.toBe(en[key]);
    expect(ta[key]).toContain('{{amount}}');
  });
});
