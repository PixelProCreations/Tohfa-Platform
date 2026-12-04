/**
 * Presentation helpers shared by the payout batch screens: badge classes / icons per status and
 * the client-side CSV download. Kept out of payout-batches.logic.ts because they touch the DOM or
 * theme class names.
 */
import { formatRupees, toCsv, type BatchFarmer, type BatchStatus, type DueStatus, type FarmerPayoutStatus, type PayoutRoute, type TxnStatus } from './payout-batches.logic';
import { PAYOUT_BATCHES_STRINGS as S } from './payout-batches.strings';

export interface Badge {
  cls: string;
  icon: string | null;
}

export const ROUTE_BADGE: Readonly<Record<PayoutRoute, Badge>> = {
  READY_FOR_PAYMENT: { cls: 'tohfa-badge-success', icon: 'check_circle' },
  SA_APPROVAL_REQUIRED: { cls: 'tohfa-badge-warning', icon: 'hourglass_top' },
};

export const DUE_BADGE: Readonly<Record<DueStatus, Badge>> = {
  READY_FOR_PAYMENT: { cls: 'tohfa-badge-success', icon: null },
  SA_APPROVAL_REQUIRED: { cls: 'tohfa-badge-warning', icon: 'hourglass_top' },
  INDIVIDUAL_PAYMENT: { cls: 'tohfa-badge-success', icon: null },
  BULK_PROCESSING: { cls: 'tohfa-badge-danger', icon: 'sync' },
  FAILED: { cls: 'tohfa-badge-danger', icon: 'cancel' },
};

export const BATCH_BADGE: Readonly<Record<BatchStatus, Badge>> = {
  PROCESSING: { cls: 'tohfa-badge-danger', icon: 'sync' },
  COMPLETED: { cls: 'tohfa-badge-success', icon: 'check_circle' },
  SETTLED: { cls: 'tohfa-badge-success', icon: 'check_circle' },
  AWAITING_APPROVAL: { cls: 'tohfa-badge-warning', icon: 'hourglass_top' },
  FAILED: { cls: 'tohfa-badge-danger', icon: 'cancel' },
};

export const TXN_BADGE: Readonly<Record<TxnStatus, Badge>> = {
  SETTLED: { cls: 'tohfa-badge-success', icon: null },
  PROCESSING: { cls: 'tohfa-badge-danger', icon: null },
  AWAITING_APPROVAL: { cls: 'tohfa-badge-warning', icon: null },
  FAILED: { cls: 'tohfa-badge-danger', icon: null },
};

export const FARMER_BADGE: Readonly<Record<FarmerPayoutStatus, Badge>> = {
  PENDING: { cls: 'tohfa-badge-neutral', icon: null },
  PROCESSING: { cls: 'tohfa-badge-info', icon: 'sync' },
  COMPLETED: { cls: 'tohfa-badge-success', icon: 'check_circle' },
  FAILED: { cls: 'tohfa-badge-danger', icon: 'cancel' },
};

/** Saves `csv` as `filename` in the browser (mock reports; the API has no report endpoint). */
export function downloadCsv(filename: string, csv: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** CSV text of a batch report (designs 43 and 58, and the Payout list's download icon). */
export function batchReportCsv(farmers: readonly BatchFarmer[]): string {
  return toCsv([
    [...S.CSV_BATCH_HEADER],
    ...farmers.map((f) => [f.payoutId, f.farmerName, f.farmerCode, f.purchaseOrder, formatRupees(f.amount, true), S.ROUTE[f.route], S.FARMER_STATUS[f.status]]),
  ]);
}
