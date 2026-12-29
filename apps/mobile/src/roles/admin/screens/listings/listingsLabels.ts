/**
 * i18n labels and success toasts of the listing approval flow. Each enum maps
 * to a literal key so the source guard can see every key the flow uses.
 *
 * The toast builders are called only from a write's onDone, which fires after
 * the server answered, so a toast is never optimistic.
 */
import { ApiError } from '../../../../shell/api/client';
import { adminErrorKey } from '../../api/errors';
import type { ToastData } from '../../components/TohfaToast';
import type { ListingGrade, RejectReasonCode } from '../../api/listings';
import { t, type TranslationKey } from '../../i18n';
import type { GradeTab, ListingView, OfferTurn } from './listingsLogic';

const GRADE_KEYS: Readonly<Record<ListingGrade | GradeTab, TranslationKey>> = {
  ALL: 'listingsAdmin.grade.ALL',
  GRADE_1: 'listingsAdmin.grade.GRADE_1',
  GRADE_2: 'listingsAdmin.grade.GRADE_2',
  GRADE_3: 'listingsAdmin.grade.GRADE_3',
  REJECT: 'listingsAdmin.grade.REJECT',
};

const REJECT_CODE_KEYS: Readonly<Record<RejectReasonCode, TranslationKey>> = {
  QUALITY_CONCERN: 'listingsAdmin.reject.code.QUALITY_CONCERN',
  PRICE_UNACCEPTABLE: 'listingsAdmin.reject.code.PRICE_UNACCEPTABLE',
  NO_DEMAND: 'listingsAdmin.reject.code.NO_DEMAND',
  CERT_ISSUE: 'listingsAdmin.reject.code.CERT_ISSUE',
  DUPLICATE: 'listingsAdmin.reject.code.DUPLICATE',
  OTHER: 'listingsAdmin.reject.code.OTHER',
};

/**
 * What a refused listing write means for the admin, shown under the shared
 * admin error text (which says WHAT failed): who handles it now or what to do.
 * BR-29: an own listing is routed to another admin. BR-332: an out-of-zone
 * listing is a 404, and a zone with no active warehouse cannot be approved.
 */
const ERROR_HINT_KEYS: Readonly<Record<string, TranslationKey>> = {
  SELF_APPROVAL_FORBIDDEN: 'listingsAdmin.error.SELF_APPROVAL_FORBIDDEN',
  NOT_FOUND: 'listingsAdmin.error.NOT_FOUND',
  LISTING_NOT_PENDING: 'listingsAdmin.error.LISTING_NOT_PENDING',
  CONFLICT: 'listingsAdmin.error.CONFLICT',
  WAREHOUSE_REQUIRED: 'listingsAdmin.error.WAREHOUSE_REQUIRED',
  PRICE_ABOVE_CEILING: 'listingsAdmin.error.PRICE_ABOVE_CEILING',
};

/** Codes that mean the listing changed on the server (routed away, gone, already decided): the list is re-read. */
const REFRESH_CODES: readonly string[] = ['SELF_APPROVAL_FORBIDDEN', 'NOT_FOUND', 'LISTING_NOT_PENDING', 'CONFLICT'];

function problemCode(err: unknown): string | null {
  return err instanceof ApiError && typeof err.problem.code === 'string' ? err.problem.code : null;
}

export function listingErrorHintKey(err: unknown): TranslationKey | null {
  const code = problemCode(err);
  return code === null ? null : (ERROR_HINT_KEYS[code] ?? null);
}

export function listingErrorNeedsRefresh(err: unknown): boolean {
  const code = problemCode(err);
  return code !== null && REFRESH_CODES.includes(code);
}

/** The shared admin error text, or null when there is no error. */
export function listingErrorText(err: unknown): string | null {
  return err === null || err === undefined ? null : t(adminErrorKey(err));
}

/** The listing-specific explanation under it, or null. */
export function listingErrorHint(err: unknown): string | null {
  const key = listingErrorHintKey(err);
  return key === null ? null : t(key);
}

const VIEW_KEYS: Readonly<Record<ListingView, TranslationKey>> = {
  pending: 'listingsAdmin.view.pending',
  countered: 'listingsAdmin.view.countered',
};

export function viewLabel(view: ListingView): string {
  return t(VIEW_KEYS[view]);
}

const TURN_KEYS: Readonly<Record<OfferTurn, TranslationKey>> = {
  adminToAnswer: 'listingsAdmin.offer.adminTurn',
  waitingForFarmer: 'listingsAdmin.offer.waitingForFarmer',
};

export function turnLabel(turn: OfferTurn): string {
  return t(TURN_KEYS[turn]);
}

export function gradeLabel(grade: ListingGrade | GradeTab): string {
  return t(GRADE_KEYS[grade]);
}

export function rejectCodeLabel(code: RejectReasonCode): string {
  return t(REJECT_CODE_KEYS[code]);
}

export function approvedToast(crop: string | null): ToastData {
  return {
    type: 'approve',
    title: t('listingsAdmin.toast.approved.title'),
    message: crop === null ? t('listingsAdmin.toast.approved.messageNoName') : t('listingsAdmin.toast.approved.message', { crop }),
  };
}

export function rejectedToast(crop: string | null): ToastData {
  return {
    type: 'reject',
    title: t('listingsAdmin.toast.rejected.title'),
    message: crop === null ? t('listingsAdmin.toast.rejected.messageNoName') : t('listingsAdmin.toast.rejected.message', { crop }),
  };
}

export function counterSentToast(crop: string | null): ToastData {
  return {
    type: 'info_request',
    title: t('listingsAdmin.toast.counter.title'),
    message: crop === null ? t('listingsAdmin.toast.counter.messageNoName') : t('listingsAdmin.toast.counter.message', { crop }),
  };
}
