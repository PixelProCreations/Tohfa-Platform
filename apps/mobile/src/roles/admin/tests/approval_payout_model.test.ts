/**
 * approvalPayoutModel: the pure decisions behind the Super Admin payout
 * approval detail. BR-31: whether a second Super Admin approval is needed is
 * the server's `requiresDualApproval`, never a client-side threshold.
 */
import { describe, expect, it } from 'vitest';
import type { PayoutDetailDto } from '../api/payouts';
import {
  dualApprovalText,
  isPayoutId,
  payoutDecisionState,
  payoutRowValues,
} from '../screens/dashboard/approvalPayoutModel';
import { t } from '../i18n';

const DASH = '—';
const base: PayoutDetailDto = {
  id: '3c4d5e6f-7081-4923-8a45-6b7c8d9e0f12',
  payoutNumber: 'PO-1',
  farmerId: '00000000-0000-4000-8000-0000000000f1',
  farmerName: 'Meena',
  amount: '18400.00' as PayoutDetailDto['amount'],
  status: 'PENDING_APPROVAL',
  requestedAt: '2026-12-20T05:00:00.000Z',
  requestedBy: 'Ravi',
};
const all = { approve: true, reject: true };

describe('approvalPayoutModel', () => {
  it('BR-31: the dual-approval line follows the server flag, not the amount', () => {
    // A huge amount the server says needs no second approval is shown as single approval.
    expect(dualApprovalText({ ...base, amount: '999999.00' as PayoutDetailDto['amount'], requiresDualApproval: false })).toBe(
      t('approvalDetail.payout.dual.notRequired'),
    );
    expect(dualApprovalText({ ...base, requiresDualApproval: true, approvals: [] })).toBe(t('approvalDetail.payout.dual.awaiting'));
    expect(
      dualApprovalText({
        ...base,
        status: 'APPROVED',
        requiresDualApproval: true,
        approvals: [{ approverId: 'a', approverRoleCode: 'SUPER_ADMIN', approvedAt: base.requestedAt }],
      }),
    ).toBe(t('approvalDetail.payout.dual.recorded', { count: 1 }));
    // An older server that does not send the flag: the dash, never a guess.
    expect(dualApprovalText(base)).toBe(DASH);
  });

  it('Approve only for PENDING_APPROVAL; Reject for REQUESTED or PENDING_APPROVAL; nothing while busy or without the code', () => {
    expect(payoutDecisionState({ ...base, status: 'PENDING_APPROVAL' }, all, false)).toEqual({ approve: true, reject: true });
    expect(payoutDecisionState({ ...base, status: 'REQUESTED' }, all, false)).toEqual({ approve: false, reject: true });
    for (const status of ['APPROVED', 'PROCESSING', 'PAID', 'FAILED', 'REJECTED']) {
      expect(payoutDecisionState({ ...base, status }, all, false), status).toEqual({ approve: false, reject: false });
    }
    expect(payoutDecisionState(base, all, true)).toEqual({ approve: false, reject: false });
    expect(payoutDecisionState(base, { approve: false, reject: false }, false)).toEqual({ approve: false, reject: false });
    expect(payoutDecisionState(undefined, all, false)).toEqual({ approve: false, reject: false });
  });

  it('rows: money through paise, the farmer code (never the uuid), dashes for what the API did not send', () => {
    const v = payoutRowValues({ ...base, netPayableAmount: '18400.10', items: [{ id: 'i', amount: '0.10' as PayoutDetailDto['amount'] }, { id: 'j', amount: '18400.00' as PayoutDetailDto['amount'] }] }, new Date());
    expect(v['net']).toBe('₹18,400.10');
    expect(v['produceValue']).toBe('₹18,400.10');
    expect(v['farmerId']).toBe(DASH);
    expect(Object.values(v).join('|')).not.toContain(base.farmerId);
    expect(v['po']).toBe(DASH);
    expect(v['requestedBy']).toContain('Ravi');
  });

  it('BR-31: a FAILED payout fills the failure row from failureReason; the rejection row stays its own', () => {
    const failed = payoutRowValues({ ...base, status: 'FAILED', failureReason: 'Gateway settlement failed', rejectionReason: null }, new Date());
    expect(failed['failure']).toBe('Gateway settlement failed');
    expect(failed['rejection']).toBe(DASH);
    const rejected = payoutRowValues({ ...base, status: 'REJECTED', failureReason: null, rejectionReason: 'Duplicate claim' }, new Date());
    expect(rejected['failure']).toBe(DASH);
    expect(rejected['rejection']).toBe('Duplicate claim');
  });

  it('only a uuid is fetched', () => {
    expect(isPayoutId(base.id)).toBe(true);
    expect(isPayoutId('PY-1')).toBe(false);
    expect(isPayoutId(undefined)).toBe(false);
  });
});
