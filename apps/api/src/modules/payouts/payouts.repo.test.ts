import { describe, expect, it } from 'vitest';
import type { Executor } from '../../db/pool.js';
import { payoutsRepo } from './payouts.repo.js';

/** Answers getPayoutDetail's five queries by the table each one reads; no database. */
function detailDb(payout: Record<string, unknown>, approvals: Array<Record<string, unknown>>): Executor {
  return {
    query: async (sql: string) => {
      if (sql.includes('FROM payouts p')) return { rows: [payout], rowCount: 1 };
      if (sql.includes('FROM payout_approvals')) return { rows: approvals, rowCount: approvals.length };
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Executor;
}

const basePayout = {
  id: 'p1', payout_number: 'PO-1', farmer_id: 'f1', farmer_code: null, farmer_name: 'F', farmer_mobile: null,
  amount: '100.00', created_at: new Date(), requested_by: 'R', bank_account_last4: null, failure_reason: null,
  rejection_reason: null, released_at: null, released_by_name: null, requires_dual_approval: false,
  initiated_by: null, mode: null, gateway_payout_id: null, paid_at: null, bank_reference: null,
};
const approvalWithNote = [
  { approver_id: 'a1', approver_name: 'Admin', approver_role_code: 'SUPER_ADMIN', approved_at: new Date(), note: 'Looks good, approving' },
];

describe('BR-31: payout detail rejection reason', () => {
  it('BR-31: an approval note is never shown as the rejection reason', async () => {
    const detail = await payoutsRepo.getPayoutDetail(
      detailDb({ ...basePayout, status: 'APPROVED' }, approvalWithNote),
      'p1',
    );
    expect(detail?.rejectionReason).toBeNull();
  });

  it('BR-31: the rejection reason comes from the rejection field', async () => {
    const detail = await payoutsRepo.getPayoutDetail(
      detailDb({ ...basePayout, status: 'REJECTED', rejection_reason: 'Bank details wrong' }, approvalWithNote),
      'p1',
    );
    expect(detail?.rejectionReason).toBe('Bank details wrong');
  });

  it('BR-31: a FAILED payout shows its failure reason to the admin, separate from the rejection reason', async () => {
    const detail = await payoutsRepo.getPayoutDetail(
      detailDb({ ...basePayout, status: 'FAILED', failure_reason: 'Gateway settlement failed' }, approvalWithNote),
      'p1',
    );
    expect(detail?.failureReason).toBe('Gateway settlement failed');
    expect(detail?.rejectionReason).toBeNull();
  });

  it('BR-31: a payout that is not FAILED has a null failure reason, even when an old one is stored', async () => {
    for (const status of ['REQUESTED', 'PENDING_APPROVAL', 'APPROVED', 'PROCESSING', 'PAID', 'REVERSED', 'REJECTED']) {
      const detail = await payoutsRepo.getPayoutDetail(
        detailDb({ ...basePayout, status, failure_reason: 'Gateway settlement failed' }, approvalWithNote),
        'p1',
      );
      expect(detail?.failureReason, status).toBeNull();
    }
  });
});
