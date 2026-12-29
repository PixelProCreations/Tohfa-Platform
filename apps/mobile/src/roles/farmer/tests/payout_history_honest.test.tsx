/**
 * PayoutHistoryScreen, PayoutDetailScreen, and Profile BankModal must never render
 * fabricated data ("Murugan", "HDFC Bank 4821", "TXN-88213", "₹18,400", "5821").
 * Instead they read real wallet PAYOUT_DEBIT ledger transactions and real bank/UPI
 * destinations, with honest empty / error / not-found states.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';
import type * as WalletApi from '../api/wallet';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  DocumentPreviewButton: 'DocumentPreviewButton',
  EmptyState: ({ title, message }: { title?: string; message?: string }) =>
    React.createElement('View', null, [
      title ? React.createElement('Text', { key: 't' }, title) : null,
      message ? React.createElement('Text', { key: 'm' }, message) : null,
    ]),
  ErrorState: ({ message }: { message?: string }) =>
    React.createElement('Text', null, message ?? ''),
  Icon: 'Icon',
  ModalSafeArea: 'ModalSafeArea',
  Skeleton: 'Skeleton',
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  appAlert: vi.fn(),
  useDocumentPreview: () => ({ open: vi.fn(), viewer: null }),
}));

vi.mock('react-native-keychain', () => ({
  ACCESSIBLE: {},
  SECURITY_LEVEL: {},
  setGenericPassword: vi.fn(),
  getGenericPassword: vi.fn(),
  resetGenericPassword: vi.fn(),
}));

const walletApi = vi.hoisted(() => ({
  getMyWalletTransactions: vi.fn(),
}));
vi.mock('../api/wallet', async () => ({
  ...(await vi.importActual<typeof WalletApi>('../api/wallet')),
  getMyWalletTransactions: walletApi.getMyWalletTransactions,
}));

const destApi = vi.hoisted(() => ({
  listMyBankAccounts: vi.fn(),
  getMyUpiPreference: vi.fn(),
}));
vi.mock('../api/payoutDestinations', () => destApi);

const payoutsApi = vi.hoisted(() => ({ listMyPayouts: vi.fn() }));
vi.mock('../api/payouts', () => payoutsApi);

import { ApiError } from '../../../shell/api/client';
import { PayoutHistoryScreen } from '../screens/payment/PayoutHistoryScreen';
import { PayoutDetailScreen } from '../screens/payment/PayoutDetailScreen';
import { BankModal } from '../screens/profile/profileSections/ProfileInfoModals';
import { t } from '../../../i18n/farmer';

type Json = ReactTestRendererJSON | ReactTestRendererJSON[] | string | null;
function renderedText(node: Json): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function mount(element: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  await settle();
  return tree;
}

const FABRICATED = [
  'Murugan',
  'murugan.r@okhdfcbank',
  'HDFC',
  '4821',
  '5821',
  'TXN-88213',
  'TXN-91027',
  'TXN-79004',
  '18,400',
  '02 Sep 2026',
];

function problem(status: number, detail: string): ApiError {
  return new ApiError({ type: 'about:blank', title: 'Error', status, code: 'ERR', detail } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  payoutsApi.listMyPayouts.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
});

const payout = (over: Record<string, unknown>) => ({
  id: 'p-1',
  payoutNumber: 'PO-2026-000077',
  amount: '1840.00',
  status: 'FAILED',
  mode: 'NEFT',
  accountLast4: '9876',
  requestedAt: '2026-12-20T05:00:00Z',
  paidAt: null,
  bankReference: null,
  failureReason: 'Gateway settlement failed',
  rejectionReason: null,
  ...over,
});

async function openOnlyPayout(over: Record<string, unknown>): Promise<{ list: string; detail: string }> {
  walletApi.getMyWalletTransactions.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
  destApi.listMyBankAccounts.mockResolvedValue([]);
  destApi.getMyUpiPreference.mockRejectedValue(problem(404, 'No UPI'));
  payoutsApi.listMyPayouts.mockResolvedValue({ items: [payout(over)], page: { nextCursor: null, hasMore: false } });
  const onNavigateToDetail = vi.fn();
  const tree = await mount(<PayoutHistoryScreen onNavigateToDetail={onNavigateToDetail} />);
  const card = tree.root.find(
    (n) => n.props.accessibilityRole === 'button' && String(n.props.accessibilityLabel).includes('1,840'),
  );
  act(() => card.props.onPress());
  const detail = await mount(<PayoutDetailScreen payout={onNavigateToDetail.mock.calls[0]![0]} />);
  return { list: renderedText(tree.toJSON()).join('\n'), detail: renderedText(detail.toJSON()).join('\n') };
}

describe('BR-31: the farmer sees why a payout failed', () => {
  it('BR-31: a FAILED payout is listed and shows its failure reason in the list and the detail', async () => {
    const { list, detail } = await openOnlyPayout({});
    expect(list).toContain('PO-2026-000077');
    expect(list).toContain(t('farmer.payment.payout.status.FAILED'));
    expect(list).toContain('Gateway settlement failed');
    expect(detail).toContain(t('farmer.payment.payout.failureReason'));
    expect(detail).toContain('Gateway settlement failed');
    expect(detail).not.toContain(t('farmer.payment.payout.rejectionReason'));
  });

  it('BR-31: a payout that did not fail shows no failure reason row', async () => {
    const { detail } = await openOnlyPayout({ status: 'PAID', failureReason: null, paidAt: '2026-12-21T05:00:00Z' });
    expect(detail).toContain(t('farmer.payment.payout.status.PAID'));
    expect(detail).not.toContain(t('farmer.payment.payout.failureReason'));
  });

  it('BR-31: a REJECTED payout shows the rejection reason, not a failure reason', async () => {
    const { detail } = await openOnlyPayout({ status: 'REJECTED', failureReason: null, rejectionReason: 'Duplicate claim' });
    expect(detail).toContain(t('farmer.payment.payout.rejectionReason'));
    expect(detail).toContain('Duplicate claim');
    expect(detail).not.toContain(t('farmer.payment.payout.failureReason'));
  });
});

describe('PayoutHistoryScreen & PayoutDetailScreen: real API, zero fabricated rows', () => {
  it('loads PAYOUT_DEBIT transactions from GET /wallets/me/transactions and shows real data', async () => {
    walletApi.getMyWalletTransactions.mockResolvedValue({
      items: [
        {
          id: 'tx-pay-1',
          walletId: 'w-1',
          txnType: 'PAYOUT_DEBIT',
          amount: '-8500.00',
          balanceAfter: '1500.00',
          refType: 'PAYOUT',
          refId: 'PO-2026-0091',
          fiscalCashTag: null,
          warehouseId: null,
          performedBy: 'admin-1',
          performedAt: '2026-12-01T10:30:00Z',
          remarks: 'NEFT to SBI 9876',
        },
      ],
      page: { nextCursor: null, hasMore: false },
    });
    destApi.listMyBankAccounts.mockResolvedValue([]);
    destApi.getMyUpiPreference.mockRejectedValue(problem(404, 'No UPI'));

    const onNavigateToDetail = vi.fn();
    const tree = await mount(<PayoutHistoryScreen onNavigateToDetail={onNavigateToDetail} />);
    const text = renderedText(tree.toJSON()).join('\n');

    expect(walletApi.getMyWalletTransactions).toHaveBeenCalledWith({ type: 'PAYOUT_DEBIT' });
    expect(text).toContain('8,500');
    expect(text).toContain('PO-2026-0091');
    for (const fake of FABRICATED) expect(text).not.toContain(fake);

    const card = tree.root.find(
      (n) =>
        n.props.accessibilityRole === 'button' &&
        typeof n.props.accessibilityLabel === 'string' &&
        n.props.accessibilityLabel.includes('8,500'),
    );
    act(() => {
      card.props.onPress();
    });
    expect(onNavigateToDetail).toHaveBeenCalledTimes(1);
    expect(onNavigateToDetail.mock.calls[0]?.[0]?.refId).toBe('PO-2026-0091');
  });

  it('shows an honest empty state when server has zero payouts, and no fabricated cards', async () => {
    walletApi.getMyWalletTransactions.mockResolvedValue({
      items: [],
      page: { nextCursor: null, hasMore: false },
    });
    destApi.listMyBankAccounts.mockResolvedValue([]);
    destApi.getMyUpiPreference.mockRejectedValue(problem(404, 'No UPI'));

    const tree = await mount(<PayoutHistoryScreen />);
    const text = renderedText(tree.toJSON()).join('\n');

    expect(text).toContain(t('farmer.payment.payoutHistory.emptyTitle'));
    for (const fake of FABRICATED) expect(text).not.toContain(fake);
  });

  it('shows an error banner with retry when payout history fails to load', async () => {
    walletApi.getMyWalletTransactions.mockRejectedValue(problem(500, 'Ledger unavailable'));
    destApi.listMyBankAccounts.mockResolvedValue([]);
    destApi.getMyUpiPreference.mockRejectedValue(problem(404, 'No UPI'));

    const tree = await mount(<PayoutHistoryScreen />);
    const text = renderedText(tree.toJSON()).join('\n');

    expect(text).toContain('Ledger unavailable');
    for (const fake of FABRICATED) expect(text).not.toContain(fake);
  });

  it('PayoutDetailScreen without payout prop renders honest empty state and zero fake data', async () => {
    const tree = await mount(<PayoutDetailScreen />);
    const text = renderedText(tree.toJSON()).join('\n');

    expect(text).toContain(t('farmer.payment.payoutDetail.notFound'));
    for (const fake of FABRICATED) expect(text).not.toContain(fake);
  });
});

describe('Profile BankModal: real bank/UPI & last payout', () => {
  it('loads real bank account, UPI VPA, and latest PAYOUT_DEBIT when opened', async () => {
    destApi.listMyBankAccounts.mockResolvedValue([
      {
        id: 'acc-1',
        accountHolderName: 'Lakshmi K',
        accountNumberLast4: '9876',
        ifsc: 'SBIN0000123',
        bankName: 'State Bank of India',
        branchName: 'Coonoor',
        upiVpa: null,
        isVerified: true,
        isDefault: true,
        createdAt: '2026-11-01T00:00:00Z',
      },
    ]);
    destApi.getMyUpiPreference.mockResolvedValue({
      id: 'upi-1',
      upiVpa: 'lakshmi@oksbi',
      isVerified: true,
      isDefault: false,
    });
    walletApi.getMyWalletTransactions.mockResolvedValue({
      items: [
        {
          id: 'tx-1',
          walletId: 'w-1',
          txnType: 'PAYOUT_DEBIT',
          amount: '-6200.00',
          balanceAfter: '100.00',
          refType: 'PAYOUT',
          refId: 'PO-99',
          fiscalCashTag: null,
          warehouseId: null,
          performedBy: null,
          performedAt: '2026-12-05T10:00:00Z',
          remarks: null,
        },
      ],
      page: { nextCursor: null, hasMore: false },
    });

    const tree = await mount(<BankModal visible={true} onClose={() => undefined} />);
    const text = renderedText(tree.toJSON()).join('\n');

    expect(text).toContain('State Bank of India');
    expect(text).toContain('9876');
    expect(text).toContain('SBIN0000123');
    expect(text).toContain('Lakshmi K');
    expect(text).toContain('lakshmi@oksbi');
    expect(text).toContain('6,200');
    for (const fake of FABRICATED) expect(text).not.toContain(fake);
  });
});
