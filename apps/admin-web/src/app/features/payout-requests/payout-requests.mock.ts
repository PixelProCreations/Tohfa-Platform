/**
 * MOCK DATA for the single-payout lifecycle screens — the only file that holds it.
 *
 * The designs use two sample payouts and this file reproduces each screen's values verbatim:
 * - `MOCK_PAYOUT_REQUEST` is PY-0002 (farmer Kumar, FMR-00098, Rs 12,600): the approval-side
 *   screens 64 (review), 44–45 (request details), 37 (failure) and the receipt modal 38.
 * - `MOCK_FARMER_PAYOUT` is PAY-2026-00128 (farmer Ramesh Kumar, FMR-00124, Rs 18,500): the
 *   decision popup 56, Individual Payment 45–46, and the finance screens 47–55.
 * A real `GET /admin/payouts/{id}` returns one payout; reconnecting collapses both into it (see the
 * service header). Every route id shows these same values; only the status is per id (the store).
 *
 * Money is integer paise. BR-53: account numbers are held as their last 4 digits only.
 */
import type { PaymentMethodId } from './payout-requests.logic';

/** `system_config.payout_dual_approval_threshold` (BR-31c), as the API would report it. */
export const MOCK_SYSTEM_CONFIG = {
  payoutDualApprovalThresholdPaise: 1_000_000,
} as const;

export type MockDocument = {
  id: string;
  kind: 'purchase-statement' | 'quality' | 'bank-transfer' | 'settlement';
  fileName: string;
  sizeLabel: string;
  uploadedAt: string;
  uploadedBy: string;
};

export type MockTimelineEntry = { title: string; text: string; at: string };

export const MOCK_PAYOUT_REQUEST = {
  payoutNumber: 'PY-0002',
  /** The admin who raised the request (BR-31b compares this with the approver). */
  initiatorId: 'usr-demo-tohfa-admin',
  requestedBy: 'Demo TOHFA Admin',
  requestedOn: '9 Oct 2026, 10:00 AM',
  approver: 'Super Admin',
  approvedOn: '9 Oct 2026, 11:30 AM',
  farmer: {
    id: 'FMR-00098',
    name: 'Kumar',
    contactMasked: '+91 XXXXX XXXXX',
    accountLast4: '0123',
    bankName: 'Bank of India',
    farmName: 'Kumar farm house',
  },
  purchase: {
    order: 'PO-0002',
    date: '2026-10-08',
    goodsReceipt: 'GR-0002',
    produce: 'Beans',
    acceptedQtyKg: '300',
    grade: 'Grade 1',
    unitPricePaise: 4_200,
    valuePaise: 1_260_000,
  },
  calculation: {
    acceptedValuePaise: 1_260_000,
    adjustmentsPaise: 0,
    netPayablePaise: 1_260_000,
    currency: 'INR',
    reference: 'CALC-PAY-0002',
  },
  activity: [
    { at: '9 Oct 2026, 10:00 AM', text: 'Payout requested and escalated to Super Admin' },
    { at: '9 Oct 2026, 11:30 AM', text: 'Approved by Super Admin' },
  ],
  failure: {
    batchReference: 'BAT-2026-0023',
    attemptLabel: 'Attempt 1',
    attemptAt: '10 Nov 2026, 11:42 AM',
    attemptAmountPaise: 1_500_000,
    reason: 'Beneficiary account not found',
    providerReference: 'TXN78543026',
    originalReference: 'TXN78543026',
  },
  receipt: {
    number: 'RCPT-PY-0002',
    issueDate: '09 Oct 2026',
    payer: 'TOHFA',
    providerReference: 'TXN78543021',
    paymentDate: '9 Oct 2026',
  },
} as const;

export const MOCK_FARMER_PAYOUT = {
  requestId: 'PAY-2026-00128',
  farmer: { name: 'Ramesh Kumar', id: 'FMR-00124', initials: 'RK', location: 'Ooty', zone: 'Coonoor' },
  requestedBy: 'TOHFA Admin',
  submittedOn: '14 Oct 2026, 12:30 PM',
  purpose: 'Produce procurement settlement',
  decidedBy: 'Super Admin (SA-0001)',
  decisionDate: '14 Oct 2026, 06:42 PM',
  /** Design 46's single breakdown line. */
  produceAmountPaise: 1_850_000,
  /** Design 47's breakdown table; the total is summed, never stored. */
  breakdown: [
    { label: 'Produce amount', amountPaise: 1_680_000 },
    { label: 'Quality adjustment', amountPaise: 70_000 },
    { label: 'Previous balance (credit)', amountPaise: 100_000 },
  ],
  /** Design 46's Bank Account Details. */
  bank: { holder: 'Ramesh Kumar', bankName: 'Indian Bank', accountLast4: '7891', ifsc: 'IDIB0001234' },
  /** Designs 47–52: the farmer account on the processing / settlement screens. */
  payoutAccount: { accountLast4: '7891', ifsc: 'SBIN0008765' },
  /** Designs 53–55: the bank's own transaction record. */
  bankTransaction: {
    bankName: 'Bank of India',
    accountLast4: '6789',
    ifsc: 'SBIN0008765',
    utr: 'TXN78543021',
    at: '14 Oct 2026, 07:10 PM',
  },
  /** Design 47's prefilled Process Payout form. */
  processingDefaults: {
    method: 'BANK_TRANSFER' as PaymentMethodId,
    reference: 'TXN78543021',
    paymentDate: '2026-10-14',
    remarks: 'Payout processed for produce settlement.',
  },
  times: {
    approved: '14 Oct 2026, 06:42 PM',
    processing: '14 Oct 2026, 06:45 PM',
    paid: '14 Oct 2026, 07:10 PM',
    settled: '14 Oct 2026, 07:38 PM',
  },
  settlementReference: 'SET-2026-00456',
  recordedBy: 'Finance Team',
  audit: {
    createdOn: '14 Oct 2026, 12:30 PM',
    updatedBy: 'Finance Team',
    sourceModule: 'Finance / Payout Processing',
  },
  supportingDocuments: [
    {
      id: 'doc-purchase-statement',
      kind: 'purchase-statement',
      fileName: 'Purchase_Statement_Oct.pdf',
      sizeLabel: '2.4 MB',
      uploadedAt: '14 Oct 2026, 12:10 PM',
      uploadedBy: 'TOHFA Admin',
    },
    {
      id: 'doc-quality',
      kind: 'quality',
      fileName: 'Quality_Verification.pdf',
      sizeLabel: '1.8 MB',
      uploadedAt: '14 Oct 2026, 12:12 PM',
      uploadedBy: 'TOHFA Admin',
    },
  ] as readonly MockDocument[],
  settlementDocuments: [
    {
      id: 'doc-bank-transfer',
      kind: 'bank-transfer',
      fileName: 'Bank_Transfer_Confirmation.pdf',
      sizeLabel: '1.2 MB',
      uploadedAt: '14 Oct 2026, 07:12 PM',
      uploadedBy: 'Finance Team',
    },
    {
      id: 'doc-settlement',
      kind: 'settlement',
      fileName: 'Settlement_Confirmation.pdf',
      sizeLabel: '0.8 MB',
      uploadedAt: '14 Oct 2026, 07:38 PM',
      uploadedBy: 'Finance Team',
    },
  ] as readonly MockDocument[],
  /** Design 53's Settlement Timeline. */
  settlementTimeline: [
    { title: 'Submitted by TOHFA Admin', text: 'Request created and submitted for approval.', at: '14 Oct 2026, 12:30 PM', badge: 'Submitted', tone: 'info' },
    { title: 'Reviewed by Finance Team', text: 'Payout details and documents verified.', at: '14 Oct 2026, 12:45 PM', badge: 'Reviewed', tone: 'success' },
    { title: 'Escalated to Super Admin', text: 'Escalated due to high payout amount (₹18,500).', at: '14 Oct 2026, 06:30 PM', badge: 'Escalated', tone: 'danger' },
    { title: 'Approved by Super Admin', text: 'Request approved for finance processing.', at: '14 Oct 2026, 06:42 PM', badge: 'Approved', tone: 'success' },
    { title: 'Finance Processing', text: "Payment initiated to the farmer's bank account.", at: '14 Oct 2026, 07:10 PM', badge: 'Processed', tone: 'info' },
    { title: 'Payout Settled', text: 'Bank confirmation received and payout settled.', at: '14 Oct 2026, 07:38 PM', badge: 'Settled', tone: 'success' },
  ] as const,
} as const;
