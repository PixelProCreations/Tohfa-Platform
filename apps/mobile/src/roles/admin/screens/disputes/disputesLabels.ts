/**
 * i18n labels, error messages and success toasts of the disputes flow. Each
 * enum maps to a literal key so a source guard can see every key the flow
 * uses. Toasts are built only from a write's onDone, which fires after the
 * server answered, so a toast is never optimistic.
 */
import { toPaise, type Money } from '@tohfa/shared-types';
import type { DisputeStatus, MediationAction } from '../../api/disputes';
import { isDisputeStatus } from '../../api/disputes';
import { ADMIN_ERROR_GENERIC, ADMIN_ERROR_NETWORK } from '../../api/errors';
import type { ToastData } from '../../components/TohfaToast';
import { t, type TranslationKey } from '../../i18n';
import { formatPaise } from '../../money/paise';
import { adminColors } from '../../theme';
import { formatAdminDay, formatAdminTime } from '../../utils/datetime';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { disputeErrorKind, type DisputeErrorKind } from './disputesLogic';

const STATUS_KEYS: Readonly<Record<DisputeStatus, TranslationKey>> = {
  OPEN: 'disputesAdmin.status.OPEN',
  UNDER_MEDIATION: 'disputesAdmin.status.UNDER_MEDIATION',
  ESCALATED: 'disputesAdmin.status.ESCALATED',
  RESOLVED: 'disputesAdmin.status.RESOLVED',
  DISMISSED: 'disputesAdmin.status.DISMISSED',
};

/** The status in words; the dash for a status this app does not know. */
export function statusLabel(status: string): string {
  return isDisputeStatus(status) ? t(STATUS_KEYS[status]) : ADMIN_NO_VALUE;
}

/** The design's badge tones: open and escalated warn, resolved succeeds, the rest are neutral. */
export function statusTone(status: string): { bg: string; text: string } {
  switch (status) {
    case 'OPEN':
      return { bg: adminColors.warning.bg, text: adminColors.warning.text };
    case 'UNDER_MEDIATION':
      return { bg: adminColors.info.bg, text: adminColors.info.text };
    case 'ESCALATED':
      return { bg: adminColors.danger.bg, text: adminColors.danger.text };
    case 'RESOLVED':
      return { bg: adminColors.success.bg, text: adminColors.success.text };
    default:
      return { bg: adminColors.canvas, text: adminColors.muted };
  }
}

const ACTION_KEYS: Readonly<Record<MediationAction, TranslationKey>> = {
  start_mediation: 'disputesAdmin.action.start_mediation',
  resolve: 'disputesAdmin.action.resolve',
  escalate: 'disputesAdmin.action.escalate',
  dismiss: 'disputesAdmin.action.dismiss',
};

export function actionLabel(action: MediationAction): string {
  return t(ACTION_KEYS[action]);
}

/** The three steps the decision screen takes (start mediation is a confirm on the detail). */
export type DecisionAction = Exclude<MediationAction, 'start_mediation'>;

const DECISION_KEYS: Readonly<
  Record<DecisionAction, { title: TranslationKey; summary: TranslationKey; confirmTitle: TranslationKey; confirm: TranslationKey; done: TranslationKey }>
> = {
  resolve: {
    title: 'disputesAdmin.decision.title.resolve',
    summary: 'disputesAdmin.decision.summaryLabel.resolve',
    confirmTitle: 'disputesAdmin.decision.confirmTitle.resolve',
    confirm: 'disputesAdmin.decision.confirm.resolve',
    done: 'disputesAdmin.decision.done.resolve',
  },
  escalate: {
    title: 'disputesAdmin.decision.title.escalate',
    summary: 'disputesAdmin.decision.summaryLabel.escalate',
    confirmTitle: 'disputesAdmin.decision.confirmTitle.escalate',
    confirm: 'disputesAdmin.decision.confirm.escalate',
    done: 'disputesAdmin.decision.done.escalate',
  },
  dismiss: {
    title: 'disputesAdmin.decision.title.dismiss',
    summary: 'disputesAdmin.decision.summaryLabel.dismiss',
    confirmTitle: 'disputesAdmin.decision.confirmTitle.dismiss',
    confirm: 'disputesAdmin.decision.confirm.dismiss',
    done: 'disputesAdmin.decision.done.dismiss',
  },
};

export function decisionText(action: DecisionAction, part: 'title' | 'summary' | 'confirmTitle' | 'confirm' | 'done'): string {
  return t(DECISION_KEYS[action][part]);
}

const ERROR_KEYS: Readonly<Record<DisputeErrorKind, TranslationKey>> = {
  ownDispute: 'disputesAdmin.error.ownDispute',
  forbidden: 'disputesAdmin.error.forbidden',
  notFound: 'disputesAdmin.error.notFound',
  invalidStep: 'disputesAdmin.error.invalidStep',
  keyReused: 'disputesAdmin.error.keyReused',
  validation: 'disputesAdmin.error.validation',
  network: ADMIN_ERROR_NETWORK,
  other: ADMIN_ERROR_GENERIC,
};

/** What a refusal means for this dispute, worded for the admin; null without an error. */
export function disputeErrorText(err: unknown): string | null {
  const kind = disputeErrorKind(err);
  return kind === null ? null : t(ERROR_KEYS[kind]);
}

/** "₹250.50" / "₹500"; the dash for none. */
export function moneyLabel(money: Money | null): string {
  return money === null ? ADMIN_NO_VALUE : formatPaise(toPaise(money));
}

/** "20 Dec 2026"; the dash for none or a value that is not a date. */
export function dayLabel(iso: string | null): string {
  if (iso === null) return ADMIN_NO_VALUE;
  const day = formatAdminDay(iso);
  return day === '' ? ADMIN_NO_VALUE : day;
}

/** "20 Dec 2026, 09:30 AM"; the dash for none. */
export function dateTimeLabel(iso: string | null): string {
  if (iso === null) return ADMIN_NO_VALUE;
  const day = formatAdminDay(iso);
  return day === '' ? ADMIN_NO_VALUE : t('disputesAdmin.dateTime', { day, time: formatAdminTime(iso) });
}

export function orDash(value: string | null | undefined): string {
  return value === null || value === undefined || value.trim() === '' ? ADMIN_NO_VALUE : value;
}

/** The linked record: which kind of order, with the start of its id (the API sends no order number). */
export function linkedRecordLabel(purchaseOrderId: string | null, orderId: string | null): string {
  if (purchaseOrderId !== null) return t('disputesAdmin.linked.purchaseOrder', { ref: shortRef(purchaseOrderId) });
  if (orderId !== null) return t('disputesAdmin.linked.order', { ref: shortRef(orderId) });
  return t('disputesAdmin.notProvided');
}

function shortRef(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

export function startedToast(number: string | null): ToastData {
  return {
    type: 'info_request',
    title: t('disputesAdmin.toast.start_mediation.title'),
    message: t('disputesAdmin.toast.start_mediation.message', { number: orDash(number) }),
  };
}

export function noteSavedToast(number: string | null): ToastData {
  return {
    type: 'approve',
    title: t('disputesAdmin.toast.note.title'),
    message: t('disputesAdmin.toast.note.message', { number: orDash(number) }),
  };
}
