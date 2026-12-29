/**
 * Review 23 Dec 2026, C2 and C10: a payout opened from the batch list or the
 * transactions list shows what GET /admin/payouts/{id} holds, a failed one
 * included, and neither page offers a money action.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act, type ReactTestRenderer } from 'react-test-renderer';

vi.mock('react-native', async () => ({ ...(await import('./r14_mocks')).rnMock(), Clipboard: { setString: () => undefined } }));
vi.mock('react-native-svg', async () => (await import('./r14_mocks')).svgMock());
vi.mock('@tohfa/mobile-ui', async () => (await import('./r14_mocks')).uiMock());
const http = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../../shell/api/client', async (orig) => ({ ...(await orig<object>()), request: http.request }));

import { t } from '../i18n';
import { PayoutBatchListScreen } from '../screens/finance/PayoutBatchListScreen';
import { PayoutTransactionsListScreen } from '../screens/finance/PayoutTransactionsListScreen';
import { hardwareBack } from './r14_mocks';
import { allText, flush, mount } from './w1_harness';

const ID = '66666666-6666-4666-8666-666666666666';
const base = { id: ID, payoutNumber: 'PAY-0031', farmerId: 'f1', farmerName: 'Selvi R', amount: '1840.00', requestedAt: '2026-12-20T05:00:00Z', requestedBy: 'Asha K' };
let status = 'FAILED';
const detail = () => ({
  ...base,
  status,
  farmerCode: 'TOHFA-F-2026-0042',
  farmerContact: null,
  verifiedPayoutAccount: '•••• 4821',
  purchaseOrderId: 'po1',
  purchaseOrderNumber: 'PO-118',
  goodsReceiptId: 'gr1',
  goodsReceiptNumber: 'GRN-52',
  items: [{ id: 'i1', purchaseOrderId: 'po1', purchaseOrderNumber: 'PO-118', goodsReceiptId: 'gr1', goodsReceiptNumber: 'GRN-52', produce: 'Carrot', acceptedQuantity: '46.000', acceptedGrade: 'GRADE_2', unitPrice: '40.00', purchaseValue: '1840.00', amount: '1840.00' }],
  approver: null,
  // BR-31: the server sends a failure reason only while FAILED, apart from the rejection reason.
  failureReason: status === 'FAILED' ? 'Account closed' : null,
  rejectionReason: null,
  auditTrail: [{ id: 'a1', actionCode: 'payout.farmer.initiate', actorId: 'u1', actorName: 'Asha K', outcome: 'SUCCESS', createdAt: '2026-12-20T05:00:00Z', details: {} }],
});
const page = { nextCursor: null, hasMore: false };
const batch = { id: 'b1', batchNumber: 'BATCH-9', date: '2026-12-20', farmerCount: 1, totalAmount: '1840.00', status: 'FAILED', createdBy: 'Asha K', createdAt: '2026-12-20T05:00:00Z' };
const INVENTED = ['successfully completed', 'reconciled', 'Reconciled', '12,600', 'Super Admin', 'Grade 1, Grade 2', '₹0.00', 'sent to bank'];

async function pressText(tree: ReactTestRenderer, text: string) {
  const hits = tree.root.findAll(
    (n) => typeof n.type === 'string' && typeof n.props.onPress === 'function' && n.findAll((c) => c.children.includes(text)).length > 0,
  );
  expect(hits.length, text).toBeGreaterThan(0);
  await act(async () => (hits[0]!.props.onPress as () => void)());
  await flush();
}

beforeEach(() => {
  status = 'FAILED';
  http.request.mockReset();
  http.request.mockImplementation(async (path: string, init: { method: string }) => {
    if (init.method !== 'GET') throw new Error('no write expected');
    if (path.startsWith(`/admin/payouts/${ID}`)) return detail();
    if (path.startsWith('/admin/payouts')) return { items: [{ ...base, status }], summary: { total: 1, requested: 0, pendingApproval: 0, approved: 0, processing: 0, paid: 0, failed: 1, reversed: 0 }, page };
    if (path.startsWith('/admin/payout-batches/b1')) return { ...batch, payouts: [{ ...base, mode: 'BANK_TRANSFER', status, createdAt: base.requestedAt }] };
    return { items: [batch], page };
  });
});

const OPEN: [string, () => Promise<ReactTestRenderer>][] = [
  ['batch list', async () => {
    const tree = await mount(<PayoutBatchListScreen onBack={() => undefined} />);
    expect(allText(tree)).not.toContain('Super Admin');
    await pressText(tree, 'BATCH-9');
    expect(allText(tree)).not.toContain('Super Admin');
    await pressText(tree, 'Selvi R');
    return tree;
  }],
  ['transactions list', async () => {
    const tree = await mount(<PayoutTransactionsListScreen onBack={() => undefined} />);
    expect(allText(tree)).not.toContain('Super Admin');
    await pressText(tree, 'PAY-0031');
    return tree;
  }],
];

describe.each(OPEN)('payout opened from the %s', (_name, open) => {
  it('BR-31: shows the real, failed payout with its failure reason and nothing invented', async () => {
    const text = allText(await open());
    expect(text).toContain(t('moduleWiring.payout.failureReason', { reason: 'Account closed' }));
    for (const s of [t('moduleWiring.payout.status.FAILED'), 'Account closed', 'Carrot', '46', 'PO-118', 'GRN-52', '•••• 4821', 'TOHFA-F-2026-0042', '₹1,840', t('moduleWiring.payout.event.requested')]) {
      expect(text, s).toContain(s);
    }
    for (const s of INVENTED) expect(text, s).not.toContain(s);
  });
  it('a paid payout reads as paid', async () => {
    status = 'PAID';
    expect(allText(await open())).toContain(t('moduleWiring.payout.status.PAID'));
  });
  it('only reads: no approve, create or mark-paid action', async () => {
    const tree = await open();
    // The header's back button is the only thing to press.
    const pressable = tree.root.findAll((n) => typeof n.type === 'string' && typeof n.props.onPress === 'function');
    expect(pressable.map((n) => n.props.accessibilityLabel)).toEqual(['Go back']);
    expect(http.request.mock.calls.every((c) => (c[1] as { method: string }).method === 'GET')).toBe(true);
  });
  it('Android back returns to the list it was opened from', async () => {
    const tree = await open();
    expect(await hardwareBack()).toBe(true);
    expect(allText(tree)).not.toContain('Account closed');
    expect(allText(tree)).toContain('Selvi R');
  });
});
