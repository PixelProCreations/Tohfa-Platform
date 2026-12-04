/**
 * MOCK DATA for the Customer Wallet screens — the only file that holds it.
 *
 * Values are copied from the designs: the KPI tiles and rows WLT-0012…WLT-0003 are 66.png exactly;
 * Ravi Kumar's wallet is 65.png (and the header of 63.png); the preset chips are 63.png.
 * WLT-0002 and WLT-0001 are not drawn (the design's table stops at ten rows); they are chosen so the
 * completed rows sum to the drawn period KPIs (top-ups ₹6,000, debits ₹2,400, refunds ₹1,740,
 * reversals ₹0.00, 2 pending/failed). Total liability (₹9,340) and the "16 transactions" count are a
 * period summary and are served as drawn, not derived from these rows.
 *
 * Reconnecting to the API replaces customer-wallet.service.ts's use of this file; nothing else imports
 * it (apart from the unit test that pins it to the design).
 */
import type { Paise } from '@tohfa/shared-types';
import type { CustomerWallet, WalletEntry, WalletKpis, WalletTxnRow } from './customer-wallet.logic';

export const MOCK_WALLET_KPIS: WalletKpis = {
  totalLiabilityPaise: 934_000,
  topUpsPaise: 600_000,
  debitsPaise: 240_000,
  refundsPaise: 174_000,
  reversalsPaise: 0,
  pendingOrFailed: 2,
  transactionCount: 16,
};

type Customer = { id: string; name: string; code: string };
const C = {
  demoF: { id: 'cust-00456', name: 'Demo Customer F', code: 'CUST · 00456' },
  ramesh: { id: 'cust-00289', name: 'Ramesh Kumar', code: 'CUST · 00289' },
  priya: { id: 'cust-00421', name: 'Priya S', code: 'CUST · 00421' },
  manoj: { id: 'cust-00377', name: 'Manoj U', code: 'CUST · 00377' },
  anitha: { id: 'cust-00403', name: 'Anitha R', code: 'CUST · 00403' },
  karthik: { id: 'cust-00395', name: 'Karthik P', code: 'CUST · 00395' },
  selvi: { id: 'cust-00268', name: 'Selvi M', code: 'CUST · 00268' },
  vijay: { id: 'cust-00351', name: 'Vijay N', code: 'CUST · 00351' },
  meena: { id: 'cust-00340', name: 'Meena K', code: 'CUST · 00340' },
} satisfies Record<string, Customer>;

function txn(
  id: string,
  c: Customer,
  type: WalletTxnRow['type'],
  amountPaise: Paise,
  balanceAfterPaise: Paise,
  at: string,
  status: WalletTxnRow['status'] = 'COMPLETED',
): WalletTxnRow {
  return { id, customerId: c.id, customerName: c.name, customerCode: c.code, type, amountPaise, balanceAfterPaise, at, status };
}

/** Newest first. Rows 1–10 are 66.png. */
export const MOCK_WALLET_TRANSACTIONS: readonly WalletTxnRow[] = [
  txn('WLT-0012', C.demoF, 'TOP_UP', 200_000, 934_000, '2026-10-10T14:14:00+05:30'),
  txn('WLT-0011', C.demoF, 'DEBIT', -112_000, 734_000, '2026-10-09T11:27:00+05:30'),
  txn('WLT-0010', C.ramesh, 'TOP_UP', 300_000, 1_046_000, '2026-10-08T16:50:00+05:30'),
  txn('WLT-0009', C.priya, 'REFUND', 174_000, 746_000, '2026-10-08T12:15:00+05:30'),
  txn('WLT-0008', C.manoj, 'DEBIT', -60_000, 572_000, '2026-10-07T15:32:00+05:30'),
  txn('WLT-0007', C.anitha, 'REVERSAL', 0, 572_000, '2026-10-07T09:18:00+05:30'),
  txn('WLT-0006', C.karthik, 'TOP_UP', 100_000, 572_000, '2026-10-06T17:40:00+05:30'),
  txn('WLT-0005', C.selvi, 'DEBIT', -128_000, 472_000, '2026-10-06T11:03:00+05:30', 'PENDING'),
  txn('WLT-0004', C.vijay, 'TOP_UP', 250_000, 600_000, '2026-10-05T16:22:00+05:30', 'FAILED'),
  txn('WLT-0003', C.meena, 'DEBIT', -40_000, 350_000, '2026-10-05T10:11:00+05:30'),
  txn('WLT-0002', C.meena, 'DEBIT', -28_000, 390_000, '2026-10-04T18:05:00+05:30'),
  txn('WLT-0001', C.karthik, 'REVERSAL', 0, 472_000, '2026-10-03T15:10:00+05:30'),
];

/** Ledger detail text for a list row when a list customer's wallet is opened. */
export const MOCK_ROW_DETAILS: Readonly<Record<WalletTxnRow['type'], string>> = {
  TOP_UP: 'Wallet top-up',
  DEBIT: 'Order payment',
  REFUND: 'Refund to wallet',
  REVERSAL: 'Transaction reversal',
};

export const MOCK_RAVI_WALLET_ID = 'cus-001245';

/** Shifts a `YYYY-MM-DD` date by whole days. */
function addDays(date: string, days: number): string {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

/**
 * 65.png's wallet. Its first two rows read "Today" and "Yesterday", so they are stamped relative to
 * `today` (`YYYY-MM-DD`, IST); the rest are fixed. Totals are the server's full-ledger BR-129 sums,
 * of which the eight recent rows are only the tail.
 */
export function mockRaviWallet(today: string): CustomerWallet {
  const e = (
    id: string,
    kind: WalletEntry['kind'],
    at: string,
    reference: string,
    details: string,
    amountPaise: Paise,
  ): WalletEntry => ({ id, kind, at, reference, details, amountPaise, status: 'COMPLETED' });
  return {
    customerId: MOCK_RAVI_WALLET_ID,
    name: 'Ravi Kumar',
    code: 'CUS-001245',
    maskedMobile: '+91 XXXXX XXXXX',
    balancePaise: 450_000,
    totalCreditedPaise: 2_500_000,
    totalUsedPaise: 2_050_000,
    entries: [
      e('r8', 'CASH_TOP_UP', `${today}T10:42:00+05:30`, 'TXN-784921', 'Wallet top-up via UPI', 200_000),
      e('r7', 'PURCHASE', `${addDays(today, -1)}T16:20:00+05:30`, 'ORD-1024', 'Purchase of vegetables', -75_000),
      e('r6', 'CASH_TOP_UP', '2026-09-20T11:30:00+05:30', 'TXN-783100', 'Wallet top-up via UPI', 150_000),
      e('r5', 'PURCHASE', '2026-09-18T15:15:00+05:30', 'ORD-1018', 'Purchase of farm inputs', -240_000),
      e('r4', 'CASH_TOP_UP', '2026-09-15T10:06:00+05:30', 'TXN-781550', 'Wallet top-up via Net Banking', 500_000),
      e('r3', 'PURCHASE', '2026-09-12T17:20:00+05:30', 'ORD-1009', 'Purchase of seeds', -180_000),
      e('r2', 'CASH_TOP_UP', '2026-09-10T09:40:00+05:30', 'TXN-780092', 'Wallet top-up via Card', 300_000),
      e('r1', 'PURCHASE', '2026-09-08T11:05:00+05:30', 'ORD-1001', 'Purchase of organic inputs', -125_000),
    ],
  };
}

/** Masked mobile shown for list customers (BR-92 masking; the design draws Ravi's fully masked). */
export const MOCK_MASKED_MOBILE = '+91 XXXXX XXXXX';

/** 63.png's preset chips ("Config-driven": `system_config` in reality). */
export const MOCK_DEDUCT_PRESETS_PAISE: readonly Paise[] = [50_000, 100_000, 200_000, 500_000];

/** The form opens on the first preset and the first reason category, as drawn. */
export const MOCK_DEFAULT_AMOUNT = '500.00';
