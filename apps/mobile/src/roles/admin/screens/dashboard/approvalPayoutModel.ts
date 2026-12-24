/**
 * Pure model of the Super Admin payout approval detail (ApprovalDetailPayoutScreen):
 * what each row shows, what the BR-31 dual-approval state reads as, and which
 * decision buttons may be pressed. No react-native import, so plain-Node vitest
 * runs it.
 *
 * Everything comes from GET /admin/payouts/{id} (openapi PayoutDetail):
 *   - Money stays the API decimal string and is formatted through integer paise
 *     (saOverviewFormat.moneyText), never a float (root CLAUDE.md 2.2).
 *   - Whether a second approval is needed is the server's `requiresDualApproval`
 *     (decided against system_config.payout_dual_approval_threshold when the
 *     payout was created). The app holds no copy of the threshold and never
 *     compares the amount itself (root CLAUDE.md 2.7).
 *   - A value the API did not send is the dash, never a guess.
 */
import { isMoney, parseMoney, toPaise } from '@tohfa/shared-types';
import type { PayoutDetailDto } from '../../api/payouts';
import { formatKg, parseKgToGrams } from '../../money/quantity';
import { formatPaise } from '../../money/paise';
import { hasKey, t } from '../../i18n';
import { formatAdminDate } from '../../utils/datetime';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { moneyText } from './saOverviewFormat';

/** docs/rbac.json: the (second, Super Admin) approval of a payout (BR-31, BR-72). */
export const PAYOUT_APPROVE_CODE = 'payout.approve_above_10k';
/** docs/rbac.json: rejecting a REQUESTED / PENDING_APPROVAL payout (BR-228). */
export const PAYOUT_REJECT_CODE = 'payout.reject';
/** docs/rbac.json: GET /admin/payouts/{id}. */
export const PAYOUT_VIEW_CODE = 'payout.view';

/** The only status POST .../approve accepts (payouts.service approvePayout). */
const APPROVABLE: readonly string[] = ['PENDING_APPROVAL'];
/** The statuses POST .../reject accepts (BR-228). */
const REJECTABLE: readonly string[] = ['REQUESTED', 'PENDING_APPROVAL'];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A payout id the API can be asked about; anything else is not fetched. */
export function isPayoutId(id: string | undefined): id is string {
  return typeof id === 'string' && UUID_RE.test(id);
}

function text(value: unknown): string {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : ADMIN_NO_VALUE;
}

function when(iso: unknown, now: Date): string {
  if (typeof iso !== 'string') return ADMIN_NO_VALUE;
  const out = formatAdminDate(iso, now);
  return out === '' ? ADMIN_NO_VALUE : out;
}

function kgText(value: unknown): string {
  if (typeof value !== 'string') return ADMIN_NO_VALUE;
  const grams = parseKgToGrams(value);
  return grams === null ? ADMIN_NO_VALUE : formatKg(grams);
}

function perKgText(value: unknown): string {
  const money = moneyText(value);
  return money === ADMIN_NO_VALUE ? money : t('approvalDetail.payout.perKg', { price: money });
}

function gradeText(value: unknown): string {
  if (typeof value !== 'string' || value === '') return ADMIN_NO_VALUE;
  const key = `approvalDetail.grade.${value}`;
  return hasKey(key) ? t(key) : value;
}

/** The payout's status as words; a status the app does not know is shown as sent. */
export function payoutStatusLabel(status: string | undefined): string {
  if (status === undefined || status === '') return ADMIN_NO_VALUE;
  const key = `wiringPayouts.payoutStatus.${status}`;
  return hasKey(key) ? t(key) : status;
}

/** Sum of the linked receipts' amounts, in paise; the dash when there are none or one is malformed. */
function linkedValueText(dto: PayoutDetailDto): string {
  const items = dto.items ?? [];
  if (items.length === 0) return ADMIN_NO_VALUE;
  let paise = 0;
  for (const item of items) {
    if (typeof item.amount !== 'string' || !isMoney(item.amount)) return ADMIN_NO_VALUE;
    paise += toPaise(parseMoney(item.amount));
  }
  return formatPaise(paise);
}

/**
 * BR-31 state as one line:
 *   - the server said a second Super Admin approval is needed and none is in yet,
 *   - it is needed and n approvals are recorded,
 *   - it is not needed (at or below the limit),
 *   - the server did not say (the dash).
 */
export function dualApprovalText(dto: PayoutDetailDto | undefined): string {
  if (dto === undefined || typeof dto.requiresDualApproval !== 'boolean') return ADMIN_NO_VALUE;
  if (!dto.requiresDualApproval) return t('approvalDetail.payout.dual.notRequired');
  const count = (dto.approvals ?? []).length;
  if (dto.status === 'PENDING_APPROVAL' || dto.status === 'REQUESTED') {
    return count === 0
      ? t('approvalDetail.payout.dual.awaiting')
      : t('approvalDetail.payout.dual.awaitingWith', { count });
  }
  return t('approvalDetail.payout.dual.recorded', { count });
}

/** Row id (ApprovalDetailPayoutScreen SECTIONS) -> the text it shows. */
export function payoutRowValues(dto: PayoutDetailDto | undefined, now: Date): Record<string, string> {
  if (dto === undefined) return {};
  const approvals = dto.approvals ?? [];
  const last = approvals[approvals.length - 1];
  const approverName = last?.approverName ?? dto.approver;
  return {
    // The human farmer code; a farmer uuid is never shown.
    farmerId: text(dto.farmerCode),
    farmerName: text(dto.farmerName),
    // Masked by the server (BR-92).
    contact: text(dto.farmerContact),
    account: text(dto.verifiedPayoutAccount),
    po: text(dto.purchaseOrderNumber),
    poDate: ADMIN_NO_VALUE,
    gr: text(dto.goodsReceiptNumber),
    produce: text(dto.produce),
    qty: kgText(dto.acceptedQuantity),
    grade: gradeText(dto.acceptedGrade),
    unitPrice: perKgText(dto.unitPrice),
    purchaseValue: moneyText(dto.purchaseValue),
    produceValue: linkedValueText(dto),
    adjustments: moneyText(dto.approvedAdjustments),
    net: moneyText(dto.netPayableAmount ?? dto.amount),
    currency: t('approvalDetail.payout.currency'),
    calcRef: text(dto.calculationReference),
    requestedBy:
      text(dto.requestedBy) === ADMIN_NO_VALUE
        ? ADMIN_NO_VALUE
        : t('approvalDetail.payout.byOn', { who: text(dto.requestedBy), when: when(dto.requestedAt, now) }),
    approval: `${payoutStatusLabel(dto.status)} · ${dualApprovalText(dto)}`,
    approver:
      last === undefined
        ? text(approverName)
        : t('approvalDetail.payout.byOn', { who: text(approverName), when: when(last.approvedAt, now) }),
    rejection: text(dto.rejectionReason),
    processingRef: text(dto.gatewayPayoutId),
    method: text(dto.mode),
    providerRef: text(dto.bankReference),
    initiated: when(dto.requestedAt, now),
    processed: when(dto.paidAt, now),
    failure: dto.status === 'FAILED' ? text(dto.rejectionReason) : ADMIN_NO_VALUE,
    reconciliation: ADMIN_NO_VALUE,
  };
}

/** The design's audit caption: the latest recorded approval, else the request itself; dashes without data. */
export function payoutAuditLine(dto: PayoutDetailDto | undefined, now: Date): { when: string; who: string; event: string } {
  if (dto === undefined) return { when: ADMIN_NO_VALUE, who: ADMIN_NO_VALUE, event: ADMIN_NO_VALUE };
  const approvals = dto.approvals ?? [];
  const last = approvals[approvals.length - 1];
  if (last !== undefined) {
    return { when: when(last.approvedAt, now), who: text(last.approverName), event: t('approvalDetail.payout.event.approved') };
  }
  return { when: when(dto.requestedAt, now), who: text(dto.requestedBy), event: t('approvalDetail.payout.event.requested') };
}

export interface PayoutDecisionState {
  /** Approve may be pressed: the code, a loaded PENDING_APPROVAL payout, nothing in flight. */
  approve: boolean;
  /** Reject may be pressed: the code, a loaded REQUESTED / PENDING_APPROVAL payout, nothing in flight. */
  reject: boolean;
}

/** Which decision buttons are live. The server decides again (SAME_ACTOR_APPROVAL, FORBIDDEN, 409). */
export function payoutDecisionState(
  dto: PayoutDetailDto | undefined,
  codes: { approve: boolean; reject: boolean },
  busy: boolean,
): PayoutDecisionState {
  if (dto === undefined || busy) return { approve: false, reject: false };
  return {
    approve: codes.approve && APPROVABLE.includes(dto.status),
    reject: codes.reject && REJECTABLE.includes(dto.status),
  };
}
