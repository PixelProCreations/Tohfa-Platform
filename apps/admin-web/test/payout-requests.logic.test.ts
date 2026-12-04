/**
 * Pure logic behind the single-payout lifecycle screens (Accounts & Finance designs 37, 38, 44–56, 64).
 * Run with `pnpm test:unit`.
 *
 * The API enforces BR-31 / BR-53 / BR-72 independently; these tests pin the client-side mirror so the
 * screens never offer an action the server is certain to refuse, never render more of an account
 * number than BR-53 allows, and never do money arithmetic in floating point (root CLAUDE.md §2.2).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PayoutRequestStore,
  REMARKS_MAX,
  canSettle,
  formatDate,
  formatRupees,
  homeStage,
  isSameActor,
  maskAccount,
  nextStatus,
  nextTxnReference,
  remarksCounter,
  requiredApprovalPermission,
  seedStatusFor,
  stageAllows,
  sumPaise,
  validateMarkPaid,
  validateRejection,
  validateSettlement,
  type MarkPaidDraft,
  type SettlementDraft,
} from '../src/app/features/payout-requests/payout-requests.logic';
import { MOCK_FARMER_PAYOUT, MOCK_PAYOUT_REQUEST, MOCK_SYSTEM_CONFIG } from '../src/app/features/payout-requests/payout-requests.mock';

const TODAY = '2026-12-02';
const THRESHOLD = 1_000_000; // Rs 10,000 in paise — the mock system_config value.

const PAID_DRAFT: MarkPaidDraft = {
  method: 'BANK_TRANSFER',
  reference: 'TXN78543021',
  paymentDate: '2026-10-14',
  remarks: 'Payout processed for produce settlement.',
};

const SETTLE_DRAFT: SettlementDraft = {
  checks: [true, true, true, true],
  confirmationDate: '2026-10-14',
  utr: 'SET-2026-00456',
  remarks: 'Bank payment confirmed.',
};

describe('BR-31: payouts above the dual-approval threshold need the Super Admin approval code', () => {
  it('BR-31: a Rs 12,600 payout needs payout.approve_above_10k', () => {
    assert.equal(requiredApprovalPermission(1_260_000, THRESHOLD), 'payout.approve_above_10k');
  });
  it('BR-31c: Rs 10,000 exactly follows the single-approval path; the boundary is > threshold', () => {
    assert.equal(requiredApprovalPermission(1_000_000, THRESHOLD), 'payout.farmer.initiate');
    assert.equal(requiredApprovalPermission(1_000_001, THRESHOLD), 'payout.approve_above_10k');
  });
  it('BR-31c: the threshold is read from system_config, not a constant', () => {
    assert.equal(requiredApprovalPermission(1_260_000, 2_000_000), 'payout.farmer.initiate');
    assert.equal(MOCK_SYSTEM_CONFIG.payoutDualApprovalThresholdPaise, THRESHOLD);
  });
  it('BR-31b: the initiator may never approve their own payout', () => {
    assert.equal(isSameActor('u-1', 'u-1'), true);
    assert.equal(isSameActor('u-1', 'u-2'), false);
  });
});

describe('status transitions', () => {
  it('approve and reject apply only to a payout awaiting approval', () => {
    assert.equal(nextStatus('AWAITING_APPROVAL', 'approve'), 'APPROVED');
    assert.equal(nextStatus('AWAITING_APPROVAL', 'reject'), 'REJECTED');
    assert.equal(nextStatus('APPROVED', 'approve'), null);
    assert.equal(nextStatus('REJECTED', 'approve'), null);
  });
  it('the finance path is APPROVED → PROCESSING → PAID → SETTLED and cannot skip a step', () => {
    assert.equal(nextStatus('APPROVED', 'process'), 'PROCESSING');
    assert.equal(nextStatus('PROCESSING', 'markPaid'), 'PAID');
    assert.equal(nextStatus('PAID', 'settle'), 'SETTLED');
    assert.equal(nextStatus('APPROVED', 'markPaid'), null);
    assert.equal(nextStatus('PROCESSING', 'settle'), null);
    assert.equal(nextStatus('SETTLED', 'settle'), null);
  });
  it('a failed payout can only be retried, which puts it back into processing', () => {
    assert.equal(nextStatus('FAILED', 'retry'), 'PROCESSING');
    assert.equal(nextStatus('FAILED', 'markPaid'), null);
    assert.equal(nextStatus('PAID', 'retry'), null);
  });
  it('each status has one home screen', () => {
    assert.equal(homeStage('AWAITING_APPROVAL'), 'review');
    assert.equal(homeStage('REJECTED'), 'review');
    assert.equal(homeStage('APPROVED'), 'details');
    assert.equal(homeStage('PROCESSING'), 'processing');
    assert.equal(homeStage('PAID'), 'settlement');
    assert.equal(homeStage('SETTLED'), 'settled');
    assert.equal(homeStage('FAILED'), 'failure');
  });
  it('a screen allows its action only in its own status', () => {
    assert.equal(stageAllows('pay', 'APPROVED'), true);
    assert.equal(stageAllows('pay', 'PROCESSING'), false);
    assert.equal(stageAllows('settlement', 'PAID'), true);
    assert.equal(stageAllows('settlement-details', 'SETTLED'), true);
  });
  it('an unseen id opens in the status its first screen was designed for', () => {
    assert.equal(seedStatusFor('review'), 'AWAITING_APPROVAL');
    assert.equal(seedStatusFor('details'), 'APPROVED');
    assert.equal(seedStatusFor('failure'), 'FAILED');
    assert.equal(seedStatusFor('settlement-details'), 'SETTLED');
  });
});

describe('money is integer paise, never a float', () => {
  it('sums the design-47 breakdown 16,800 + 700 + 1,000 to exactly 18,500', () => {
    const lines = MOCK_FARMER_PAYOUT.breakdown;
    assert.equal(sumPaise(lines.map((l) => l.amountPaise)), 1_850_000);
  });
  it('does not drift on values that break floats', () => {
    assert.equal(sumPaise([10, 20]), 30); // 0.10 + 0.20 rupees
  });
  it('refuses a non-integer paise amount', () => {
    assert.throws(() => sumPaise([1.5]));
  });
  it('formats with Indian grouping, with or without paise', () => {
    assert.equal(formatRupees(1_850_000), '₹18,500');
    assert.equal(formatRupees(1_260_000, true), '₹12,600.00');
    assert.equal(formatRupees(0, true), '₹0.00');
    assert.equal(formatRupees(4_200, true), '₹42.00');
    assert.equal(formatRupees(1_234_567_89), '₹12,34,567.89');
  });
  it('design 64: the net payable equals accepted value plus adjustments', () => {
    const { acceptedValuePaise, adjustmentsPaise, netPayablePaise } = MOCK_PAYOUT_REQUEST.calculation;
    assert.equal(sumPaise([acceptedValuePaise, adjustmentsPaise]), netPayablePaise);
    assert.equal(netPayablePaise, 1_260_000);
  });
});

describe('BR-53: an account number is never rendered beyond its last 4 digits', () => {
  it('BR-53: masks to the last 4 even when given the full number', () => {
    assert.equal(maskAccount('501234567891', 'stars'), '******7891');
    assert.equal(maskAccount('0123', 'dots'), '•••• 0123');
  });
  it('BR-53: the mock holds only last-4 values', () => {
    for (const last4 of [
      MOCK_PAYOUT_REQUEST.farmer.accountLast4,
      MOCK_FARMER_PAYOUT.bank.accountLast4,
      MOCK_FARMER_PAYOUT.bankTransaction.accountLast4,
    ]) {
      assert.match(last4, /^\d{4}$/);
    }
  });
});

describe('Process Payout form (design 47)', () => {
  it('accepts the design values', () => {
    assert.deepEqual(validateMarkPaid(PAID_DRAFT, TODAY), {});
  });
  it('requires method, reference and payment date', () => {
    const errors = validateMarkPaid({ method: '', reference: ' ', paymentDate: '', remarks: '' }, TODAY);
    assert.deepEqual(errors, { method: 'REQUIRED', reference: 'REQUIRED', paymentDate: 'REQUIRED' });
  });
  it('rejects a malformed reference, a future date and over-long remarks', () => {
    const errors = validateMarkPaid(
      { ...PAID_DRAFT, reference: 'TX 1', paymentDate: '2026-12-03', remarks: 'x'.repeat(REMARKS_MAX + 1) },
      TODAY,
    );
    assert.deepEqual(errors, { reference: 'FORMAT', paymentDate: 'FUTURE', remarks: 'TOO_LONG' });
  });
});

describe('Settlement reconciliation (designs 49–50)', () => {
  it('is complete only when all four checks and all three fields are valid', () => {
    assert.equal(canSettle(SETTLE_DRAFT, '2026-10-14', TODAY), true);
    assert.equal(canSettle({ ...SETTLE_DRAFT, checks: [true, true, false, true] }, '2026-10-14', TODAY), false);
    assert.equal(canSettle({ ...SETTLE_DRAFT, remarks: '  ' }, '2026-10-14', TODAY), false);
  });
  it('names each missing piece', () => {
    const errors = validateSettlement(
      { checks: [false, false, false, false], confirmationDate: '', utr: '', remarks: '' },
      '2026-10-14',
      TODAY,
    );
    assert.deepEqual(errors, { checks: 'INCOMPLETE', confirmationDate: 'REQUIRED', utr: 'REQUIRED', remarks: 'REQUIRED' });
  });
  it('a bank confirmation cannot predate the payment or lie in the future', () => {
    assert.deepEqual(validateSettlement({ ...SETTLE_DRAFT, confirmationDate: '2026-10-13' }, '2026-10-14', TODAY), {
      confirmationDate: 'BEFORE_PAYMENT',
    });
    assert.deepEqual(validateSettlement({ ...SETTLE_DRAFT, confirmationDate: '2026-12-05' }, '2026-10-14', TODAY), {
      confirmationDate: 'FUTURE',
    });
  });
});

describe('rejection', () => {
  it('needs review remarks, because the requester is notified with them (design 56)', () => {
    assert.equal(validateRejection(''), 'REQUIRED');
    assert.equal(validateRejection('   '), 'REQUIRED');
    assert.equal(validateRejection('Bank details mismatch'), null);
    assert.equal(validateRejection('x'.repeat(501)), 'TOO_LONG');
  });
});

describe('helpers', () => {
  it('formats dates as the designs do', () => {
    assert.equal(formatDate('2026-10-14'), '14 Oct 2026');
    assert.equal(formatDate(''), '');
  });
  it('counts remark characters against the limit', () => {
    assert.equal(remarksCounter('Payout processed for produce settlement.'), `40 / ${REMARKS_MAX}`);
  });
  it('a retry generates the next transaction reference', () => {
    assert.equal(nextTxnReference('TXN78543026'), 'TXN78543027');
    assert.equal(nextTxnReference('TXN0099'), 'TXN0100');
  });
});

describe('BR-72: the in-memory store applies a keyed transition once', () => {
  it('BR-72: a replayed approve returns the original result and moves the payout once', () => {
    const store = new PayoutRequestStore();
    store.open('PY-0002', 'review');
    const first = store.apply('PY-0002', { action: 'approve', note: '' }, 'key-1');
    const replay = store.apply('PY-0002', { action: 'approve', note: '' }, 'key-1');
    assert.equal(first.ok, true);
    assert.deepEqual(replay, first);
    assert.equal(store.open('PY-0002', 'review').status, 'APPROVED');
    assert.equal(store.history('PY-0002').length, 1);
  });
  it('BR-72: the same key with a different request is refused', () => {
    const store = new PayoutRequestStore();
    store.open('PY-0002', 'review');
    store.apply('PY-0002', { action: 'approve', note: '' }, 'key-1');
    const reused = store.apply('PY-0002', { action: 'reject', note: 'No' }, 'key-1');
    assert.deepEqual(reused, { ok: false, error: 'IDEMPOTENCY_KEY_REUSED' });
  });
  it('refuses an out-of-order transition without changing state', () => {
    const store = new PayoutRequestStore();
    store.open('X', 'review');
    const result = store.apply('X', { action: 'settle', settlement: SETTLE_DRAFT }, 'k');
    assert.deepEqual(result, { ok: false, error: 'INVALID_STATE_TRANSITION' });
    assert.equal(store.open('X', 'settled').status, 'AWAITING_APPROVAL');
  });
  it('refuses Mark as Paid with an invalid form', () => {
    const store = new PayoutRequestStore();
    store.open('X', 'processing');
    const result = store.apply('X', { action: 'markPaid', paid: { ...PAID_DRAFT, reference: '' } }, 'k', TODAY);
    assert.deepEqual(result, { ok: false, error: 'VALIDATION_FAILED' });
  });
  it('walks the whole lifecycle and keeps what the forms entered', () => {
    const store = new PayoutRequestStore();
    store.open('P', 'review');
    assert.equal(store.apply('P', { action: 'approve', note: '' }, 'a').ok, true);
    assert.equal(store.apply('P', { action: 'process', method: 'BANK_TRANSFER', remarks: '' }, 'b').ok, true);
    assert.equal(store.apply('P', { action: 'markPaid', paid: PAID_DRAFT }, 'c', TODAY).ok, true);
    assert.equal(store.apply('P', { action: 'settle', settlement: SETTLE_DRAFT }, 'd', TODAY).ok, true);
    const state = store.open('P', 'settled');
    assert.equal(state.status, 'SETTLED');
    assert.equal(state.paid?.reference, 'TXN78543021');
    assert.equal(state.settlement?.utr, 'SET-2026-00456');
    assert.deepEqual(
      store.history('P').map((h) => h.to),
      ['APPROVED', 'PROCESSING', 'PAID', 'SETTLED'],
    );
  });
  it('a retry issues a new transaction reference', () => {
    const store = new PayoutRequestStore(MOCK_PAYOUT_REQUEST.failure.originalReference);
    const failed = store.open('F', 'failure');
    assert.equal(failed.status, 'FAILED');
    store.apply('F', { action: 'retry' }, 'r');
    const state = store.open('F', 'processing');
    assert.equal(state.status, 'PROCESSING');
    assert.equal(state.retryReference, nextTxnReference(MOCK_PAYOUT_REQUEST.failure.originalReference));
  });
  it('saves a Mark as Paid draft without changing the status', () => {
    const store = new PayoutRequestStore();
    store.open('D', 'processing');
    store.saveDraft('D', { ...PAID_DRAFT, reference: '' });
    const state = store.open('D', 'processing');
    assert.equal(state.status, 'PROCESSING');
    assert.equal(state.paidDraft?.reference, '');
  });
});
