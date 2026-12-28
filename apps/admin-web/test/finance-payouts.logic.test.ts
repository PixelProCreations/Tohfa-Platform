/** Payout transactions, the payout decisions (BR-31, BR-228, BR-229), dues and batches. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  approveBody, batchCounts, batchRow, batchSearch, duesKpis, dueRow, intimateState, isReleased, memberRow, payoutKpis, payoutRow, payoutSections, payoutStatusLabel,
  rejectBody, rejectState, searchPayouts, transactionLabel,
} from '../src/app/features/finance/finance-payouts.logic';
import type { PayoutBatchDto, PayoutDetailDto, PayoutListItemDto } from '../src/app/features/finance/finance.types';

const payout = (over: Partial<PayoutListItemDto> = {}): PayoutListItemDto => ({
  id: 'p1', payoutNumber: 'PY-1', farmerId: 'f1', farmerName: 'Selvi', amount: '35000.00', status: 'PENDING_APPROVAL', requestedAt: '2026-12-20T05:00:00Z', requestedBy: 'Admin', ...over,
});
const SUMMARY = { total: 9, requested: 1, pendingApproval: 1, approved: 2, processing: 0, paid: 2, failed: 1, reversed: 1, rejected: 1 };

describe('payout decisions', () => {
  it('BR-31: the approve note is optional, trimmed and at most 500 characters', () => {
    assert.deepEqual(approveBody(''), {});
    assert.deepEqual(approveBody('  fine '), { note: 'fine' });
    assert.deepEqual(approveBody('x'.repeat(500)), { note: 'x'.repeat(500) });
    assert.equal(approveBody('x'.repeat(501)), null);
  });

  it('BR-31: says "approved" only when the server released it; one approval is only recorded', () => {
    assert.equal(isReleased('APPROVED'), true);
    assert.equal(isReleased('PROCESSING'), true);
    assert.equal(isReleased('PAID'), true);
    assert.equal(isReleased('PENDING_APPROVAL'), false);
  });

  it('BR-228: a rejection needs a reason of 5 to 500 characters once trimmed', () => {
    assert.equal(rejectBody('    '), null);
    assert.equal(rejectBody(' abcd '), null);
    assert.deepEqual(rejectBody(' abcde '), { reason: 'abcde' });
    assert.deepEqual(rejectBody('x'.repeat(500)), { reason: 'x'.repeat(500) });
    assert.equal(rejectBody('x'.repeat(501)), null);
  });

  it('BR-228 / BR-229: each action needs its code and a status the server accepts', () => {
    const can = (code: string) => code === 'payout.reject' || code === 'payout.farmer.initiate';
    assert.equal(rejectState('PENDING_APPROVAL', can), true);
    assert.equal(rejectState('REQUESTED', can), true);
    assert.equal(rejectState('APPROVED', can), false);
    assert.equal(rejectState('PENDING_APPROVAL', () => false), false);
    assert.equal(intimateState('APPROVED', can), true);
    assert.equal(intimateState('PENDING_APPROVAL', can), false);
    assert.equal(intimateState('PAID', () => false), false);
  });
});

describe('payout transactions', () => {
  it('maps the eight statuses onto the four designed ones', () => {
    const all = ['PAID', 'REQUESTED', 'PENDING_APPROVAL', 'APPROVED', 'PROCESSING', 'FAILED', 'REVERSED', 'REJECTED'].map(transactionLabel);
    assert.deepEqual(all, ['Completed', 'Awaiting approval', 'Awaiting approval', 'Processing', 'Processing', 'Failed', 'Failed', 'Failed']);
  });

  it('counts from the server summary and totals the paid rows only once every page is in', () => {
    const items = [payout({ status: 'PAID', amount: '0.10' }), payout({ status: 'PAID', amount: '0.20' }), payout()];
    assert.deepEqual(payoutKpis(SUMMARY, items, true).map((k) => k.value), ['₹0.30', '2', '2', '3']);
    assert.deepEqual(payoutKpis(SUMMARY, items, false).map((k) => k.value), ['—', '2', '2', '3']);
    assert.deepEqual(payoutKpis(undefined, [], false).map((k) => k.value), ['—', '—', '—', '—']);
  });

  it('filters by status and searches the number and the farmer', () => {
    const items = [payout(), payout({ id: 'p2', payoutNumber: 'PY-2', farmerName: 'Mani', status: 'PAID' })].map(payoutRow);
    assert.deepEqual(searchPayouts(items, 'All', 'mani').map((r) => r.id), ['p2']);
    assert.deepEqual(searchPayouts(items, 'Awaiting approval', '').map((r) => r.id), ['p1']);
  });

  it('shows the contact and the account exactly as the server masked them', () => {
    const detail: PayoutDetailDto = {
      ...payout(), farmerContact: '+91******3210', farmerCode: 'F-1', verifiedPayoutAccount: 'XXXX1234', purchaseOrderId: null, purchaseOrderNumber: 'PO-1',
      goodsReceiptId: null, goodsReceiptNumber: null, produce: 'Carrot', acceptedQuantity: '10.000', acceptedGrade: 'GRADE_1', unitPrice: '3500.00',
      purchaseValue: '35000.00', netPayableAmount: '35000.00', approvedAdjustments: '0.00', calculationReference: 'CALC-1', approvalStatus: 'PENDING_APPROVAL',
      approver: null, rejectionReason: null, auditTrail: [],
    };
    const values = Object.fromEntries(payoutSections(detail).flatMap((s) => s.rows.map((r) => [r.id, r.value])));
    assert.equal(values['contact'], '+91******3210');
    assert.equal(values['account'], 'XXXX1234');
    assert.equal(values['grade'], 'GRADE 1');
    assert.equal(values['net'], '₹35,000');
    assert.equal(values['receipt'], '—');
    assert.equal(values['approval'], 'Awaiting approval');
    assert.equal(payoutSections(detail).length, 5);
  });
});

describe('dues and payouts', () => {
  it('keeps each server status, and a status it does not know as sent', () => {
    assert.equal(payoutStatusLabel('APPROVED'), 'Approved');
    assert.equal(payoutStatusLabel('ON_HOLD'), 'ON_HOLD');
  });

  it('counts only a complete list, and never fills the period tiles', () => {
    const items = [payout(), payout({ status: 'REQUESTED' }), payout({ status: 'FAILED' })];
    assert.deepEqual(duesKpis(items, true).map((k) => k.value), ['—', '—', '2', '—', '1', '—', '—']);
    assert.ok(duesKpis(items, false).every((k) => k.value === '—'));
  });

  it('writes an unrequested due without inventing a receipt number', () => {
    const row = dueRow({ id: 'd1', farmerId: 'f1', tohfaFarmerId: null, farmerName: 'Selvi', purchaseOrderId: 'x', goodsReceiptId: 'y', amountDue: '120.50', dueSince: '2026-12-01', ageDays: 27, ageBucket: 'D16_30' });
    assert.equal(row.title, 'Unrequested due · Selvi');
    assert.equal(row.line1, '— · ₹120.50');
    assert.equal(row.line2, 'Aged 27 days');
    assert.equal(row.status, 'Not yet a payout');
  });
});

describe('payout batches', () => {
  const batch = (over: Partial<PayoutBatchDto> = {}): PayoutBatchDto => ({ id: 'b1', batchNumber: 'PB-1', date: '2026-11-10', farmerCount: 2, totalAmount: '9800.00', status: 'PENDING', createdBy: 'Admin', createdAt: '2026-11-10T05:00:00Z', ...over });

  it('counts per designed status and dashes them until the list is in', () => {
    assert.deepEqual(batchCounts([batch(), batch({ status: 'COMPLETED' })]), { All: '2', Completed: '1', Processing: '0', 'Awaiting Approval': '1', Failed: '0' });
    assert.deepEqual(batchCounts(undefined), { All: '—', Completed: '—', Processing: '—', 'Awaiting Approval': '—', Failed: '—' });
  });

  it('reads the row from the API and searches the code and the status', () => {
    const row = batchRow(batch());
    assert.deepEqual([row.code, row.amount, row.settlement, row.status], ['PB-1', '₹9,800', '10 Nov 2026', 'Awaiting Approval']);
    assert.equal(batchSearch([row], 'All', 'pb-1').length, 1);
    assert.equal(batchSearch([row], 'Completed', '').length, 0);
  });

  it('gives a member an unknown status as the dash, never a guess', () => {
    const member = { id: 'm', payoutNumber: 'PY-9', farmerId: 'f', farmerName: null, amount: '1.00', mode: 'NEFT', status: 'MYSTERY', createdAt: '2026-11-10T05:00:00Z' };
    assert.equal(memberRow(member).status, '—');
    assert.equal(memberRow({ ...member, status: 'PAID' }).status, 'Completed');
    assert.equal(memberRow(member).farmer, '—');
  });
});
