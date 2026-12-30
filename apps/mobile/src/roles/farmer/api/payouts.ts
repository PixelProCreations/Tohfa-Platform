import { api } from '../../../shell/api/client';
import type { PageMeta } from './wallet';

/** `PayoutStatus` in docs/openapi.yaml. */
export type FarmerPayoutStatus =
  | 'REQUESTED'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'PROCESSING'
  | 'PAID'
  | 'FAILED'
  | 'REVERSED'
  | 'REJECTED';

/** `FarmerPayout` in docs/openapi.yaml (BR-356). */
export interface FarmerPayout {
  id: string;
  payoutNumber: string;
  amount: string;
  status: FarmerPayoutStatus;
  mode: string | null;
  accountLast4: string | null;
  requestedAt: string;
  paidAt: string | null;
  bankReference: string | null;
  /** Set only while the status is FAILED. */
  failureReason: string | null;
  rejectionReason: string | null;
}

export interface FarmerPayoutPage {
  items: FarmerPayout[];
  page: PageMeta;
}

/** The most the server returns in one page. */
const PAGE_LIMIT = 100;

/** GET /farmers/me/payouts: own payouts, newest first. No farmer id is sent (BR-36). */
export function listMyPayouts(): Promise<FarmerPayoutPage> {
  return api.get<FarmerPayoutPage>(`/farmers/me/payouts?limit=${PAGE_LIMIT}`);
}
