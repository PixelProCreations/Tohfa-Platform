/**
 * Pure logic behind the Customer Wallet screens (designs 63, 65, 66). Run with `pnpm test:unit`.
 *
 * Money is integer paise throughout (root CLAUDE.md §2.2). The API enforces the deduction rules
 * independently (`POST /admin/wallets/{customerId}/deduct`); these tests pin the client mirror so
 * "Review Deduction" never offers a request the server is certain to refuse.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EMPTY_TXN_FILTER,
  applyDeduction,
  applyDeductionToKpis,
  balancePreview,
  filterTransactions,
  formatEntryDateTime,
  formatListDateTime,
  formatRupees,
  formatSignedRupees,
  istTimestamp,
  nextWalletTxnId,
  parseRupeesToPaise,
  summarizeLedger,
  validateDeduction,
  type CustomerWallet,
  type DeductionDraft,
  type WalletEntry,
  type WalletTxnRow,
} from '../src/app/features/customer-wallet/customer-wallet.logic';
import {
  MOCK_DEDUCT_PRESETS_PAISE,
  MOCK_RAVI_WALLET_ID,
  MOCK_WALLET_KPIS,
  MOCK_WALLET_TRANSACTIONS,
  mockRaviWallet,
} from '../src/app/features/customer-wallet/customer-wallet.mock';

const RS_4500 = 450_000;
const DRAFT: DeductionDraft = {
  amount: '500.00',
  reasonCategory: 'WALLET_CORRECTION',
  fiscalTag: 'FC-20261013-002',
  description: 'Deducting ₹500 due to Order refund adjustment.',
  confirmed: true,
};
const LABELS = { today: 'Today', yesterday: 'Yesterday' };

function wallet(partial: Partial<CustomerWallet> = {}): CustomerWallet {
  return {
    customerId: 'cus-1',
    name: 'Ravi Kumar',
    code: 'CUS-001245',
    maskedMobile: '+91 XXXXX XXXXX',
    balancePaise: RS_4500,
    totalCreditedPaise: 2_500_000,
    totalUsedPaise: 2_050_000,
    entries: [],
    ...partial,
  };
}

function row(partial: Partial<WalletTxnRow>): WalletTxnRow {
  return {
    id: 'WLT-0001',
    customerId: 'cust-1',
    customerName: 'Priya S',
    customerCode: 'CUST · 00421',
    type: 'TOP_UP',
    amountPaise: 100_000,
    balanceAfterPaise: 100_000,
    at: '2026-10-08T12:15:00+05:30',
    status: 'COMPLETED',
    ...partial,
  };
}

describe('money parsing and formatting (integer paise, CLAUDE.md §2.2)', () => {
  it('parses rupee text into integer paise without floats', () => {
    assert.equal(parseRupeesToPaise('500'), 50_000);
    assert.equal(parseRupeesToPaise('500.5'), 50_050);
    assert.equal(parseRupeesToPaise('500.00'), 50_000);
    assert.equal(parseRupeesToPaise('1,000.25'), 100_025);
    assert.equal(parseRupeesToPaise(' 0.10 '), 10);
    assert.equal(parseRupeesToPaise('19.99'), 1_999);
  });

  it('rejects text that is not a non-negative amount with at most 2 decimals', () => {
    for (const bad of ['', ' ', 'abc', '-5', '1.005', '1e3', '.5', '5.', '₹500']) {
      assert.equal(parseRupeesToPaise(bad), null, bad);
    }
  });

  it('formats paise as Indian-grouped rupees, fixed or compact', () => {
    assert.equal(formatRupees(934_000), '₹9,340.00');
    assert.equal(formatRupees(1_046_000), '₹10,460.00');
    assert.equal(formatRupees(450_000, 'compact'), '₹4,500');
    assert.equal(formatRupees(2_500_000, 'compact'), '₹25,000');
    assert.equal(formatRupees(50_050, 'compact'), '₹500.50');
    assert.equal(formatRupees(0), '₹0.00');
  });

  it('formats signed amounts the way the transaction tables draw them', () => {
    assert.equal(formatSignedRupees(200_000), '+₹2,000.00');
    assert.equal(formatSignedRupees(-112_000), '-₹1,120.00');
    assert.equal(formatSignedRupees(0), '₹0.00');
    assert.equal(formatSignedRupees(-75_000, 'compact'), '-₹750');
  });
});

describe('deduction validation (POST /admin/wallets/{customerId}/deduct)', () => {
  it('accepts the drawn deduction of ₹500.00 against ₹4,500', () => {
    assert.deepEqual(validateDeduction(DRAFT, RS_4500), []);
  });

  it('requires an amount', () => {
    assert.deepEqual(validateDeduction({ ...DRAFT, amount: '' }, RS_4500), ['AMOUNT_REQUIRED']);
  });

  it('rejects an amount that is not integer paise', () => {
    assert.deepEqual(validateDeduction({ ...DRAFT, amount: '10.005' }, RS_4500), ['AMOUNT_INVALID']);
  });

  it('rejects a zero amount', () => {
    assert.deepEqual(validateDeduction({ ...DRAFT, amount: '0.00' }, RS_4500), ['AMOUNT_NOT_POSITIVE']);
  });

  it('BR-17: refuses a deduction larger than the balance (a wallet is never overdrawn)', () => {
    assert.deepEqual(validateDeduction({ ...DRAFT, amount: '4500.01' }, RS_4500), ['AMOUNT_EXCEEDS_BALANCE']);
  });

  it('BR-17: allows deducting the whole balance down to exactly zero', () => {
    assert.deepEqual(validateDeduction({ ...DRAFT, amount: '4500' }, RS_4500), []);
  });

  it('requires a reason category, a fiscal tag, a description and the confirmation', () => {
    const errors = validateDeduction(
      { ...DRAFT, reasonCategory: '', fiscalTag: '  ', description: ' ', confirmed: false },
      RS_4500,
    );
    assert.deepEqual(errors, ['REASON_REQUIRED', 'FISCAL_TAG_REQUIRED', 'DESCRIPTION_REQUIRED', 'NOT_CONFIRMED']);
  });

  it('limits the description to 250 characters', () => {
    assert.deepEqual(validateDeduction({ ...DRAFT, description: 'x'.repeat(250) }, RS_4500), []);
    assert.deepEqual(validateDeduction({ ...DRAFT, description: 'x'.repeat(251) }, RS_4500), ['DESCRIPTION_TOO_LONG']);
  });
});

describe('balance preview', () => {
  it('shows ₹4,500 − ₹500.00 = ₹4,000 as drawn', () => {
    assert.deepEqual(balancePreview(RS_4500, 50_000), { currentPaise: RS_4500, deductionPaise: 50_000, newBalancePaise: 400_000 });
  });

  it('previews no deduction while the amount is not a valid number', () => {
    assert.deepEqual(balancePreview(RS_4500, null), { currentPaise: RS_4500, deductionPaise: 0, newBalancePaise: RS_4500 });
  });

  it('is exact in paise where floats would drift', () => {
    // 0.3 − 0.1 − 0.2 in floats is not 0; in paise it is.
    assert.equal(balancePreview(30, 10).newBalancePaise - 20, 0);
  });
});

describe('applying a deduction to a customer wallet', () => {
  const input = { amountPaise: 50_000, reference: 'FC-20261013-002', details: 'Wallet Correction', at: '2026-10-13T10:00:00+05:30' };

  it('debits the balance and prepends a completed deduction entry', () => {
    const result = applyDeduction(wallet(), input);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.wallet.balancePaise, 400_000);
    assert.equal(result.entry.kind, 'DEDUCTION');
    assert.equal(result.entry.amountPaise, -50_000);
    assert.equal(result.entry.status, 'COMPLETED');
    assert.equal(result.wallet.entries[0], result.entry);
  });

  it('BR-129: a manual deduction (debit ADJUSTMENT) is not usage — Total Used and Total Credited are unchanged', () => {
    const result = applyDeduction(wallet(), input);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.wallet.totalUsedPaise, 2_050_000);
    assert.equal(result.wallet.totalCreditedPaise, 2_500_000);
  });

  it('BR-17: refuses to overdraw and leaves the wallet untouched', () => {
    const before = wallet();
    const result = applyDeduction(before, { ...input, amountPaise: RS_4500 + 1 });
    assert.deepEqual(result, { ok: false, error: 'AMOUNT_EXCEEDS_BALANCE' });
    assert.equal(before.balancePaise, RS_4500);
  });

  it('refuses a non-positive or non-integer amount', () => {
    assert.deepEqual(applyDeduction(wallet(), { ...input, amountPaise: 0 }), { ok: false, error: 'AMOUNT_NOT_POSITIVE' });
    assert.deepEqual(applyDeduction(wallet(), { ...input, amountPaise: 10.5 }), { ok: false, error: 'AMOUNT_INVALID' });
  });
});

describe('ledger summary (BR-93e, BR-129)', () => {
  const entries: WalletEntry[] = [
    { id: 'a', kind: 'TOP_UP', at: '', reference: '', details: '', amountPaise: 200_000, status: 'COMPLETED' },
    { id: 'b', kind: 'DEBIT', at: '', reference: '', details: '', amountPaise: -112_000, status: 'COMPLETED' },
    { id: 'c', kind: 'REFUND', at: '', reference: '', details: '', amountPaise: 174_000, status: 'COMPLETED' },
    { id: 'd', kind: 'DEDUCTION', at: '', reference: '', details: '', amountPaise: -10_000, status: 'COMPLETED' },
    { id: 'e', kind: 'TOP_UP', at: '', reference: '', details: '', amountPaise: 250_000, status: 'FAILED' },
    { id: 'f', kind: 'PURCHASE', at: '', reference: '', details: '', amountPaise: -128_000, status: 'PENDING' },
  ];

  it('BR-93e: the balance equals the sum of the completed ledger rows, in integer paise', () => {
    assert.equal(summarizeLedger(entries).balancePaise, 200_000 - 112_000 + 174_000 - 10_000);
  });

  it('BR-129: total credited sums every completed credit; total used sums only purchases/debits, never a deduction', () => {
    const s = summarizeLedger(entries);
    assert.equal(s.totalCreditedPaise, 374_000);
    assert.equal(s.totalUsedPaise, 112_000);
  });

  it('BR-129: an empty ledger is all zeros', () => {
    assert.deepEqual(summarizeLedger([]), { balancePaise: 0, totalCreditedPaise: 0, totalUsedPaise: 0 });
  });
});

describe('transaction list', () => {
  const rows = [
    row({ id: 'WLT-0003', customerName: 'Meena K', customerCode: 'CUST · 00340', type: 'DEBIT' }),
    row({ id: 'WLT-0004', customerName: 'Vijay N', type: 'TOP_UP', status: 'FAILED' }),
    row({ id: 'WLT-0009', customerName: 'Priya S', type: 'REFUND' }),
  ];

  it('searches id, customer name and customer code, case-insensitively', () => {
    assert.deepEqual(filterTransactions(rows, { ...EMPTY_TXN_FILTER, query: 'wlt-0004' }).map((r) => r.id), ['WLT-0004']);
    assert.deepEqual(filterTransactions(rows, { ...EMPTY_TXN_FILTER, query: 'meena' }).map((r) => r.id), ['WLT-0003']);
    assert.deepEqual(filterTransactions(rows, { ...EMPTY_TXN_FILTER, query: '00340' }).map((r) => r.id), ['WLT-0003']);
  });

  it('filters by type and status', () => {
    assert.deepEqual(filterTransactions(rows, { ...EMPTY_TXN_FILTER, type: 'REFUND' }).map((r) => r.id), ['WLT-0009']);
    assert.deepEqual(filterTransactions(rows, { ...EMPTY_TXN_FILTER, status: 'FAILED' }).map((r) => r.id), ['WLT-0004']);
  });

  it('an empty filter keeps every row in order', () => {
    assert.deepEqual(filterTransactions(rows, EMPTY_TXN_FILTER), rows);
  });

  it('numbers the next transaction after the highest existing id', () => {
    assert.equal(nextWalletTxnId(['WLT-0012', 'WLT-0003', 'junk']), 'WLT-0013');
    assert.equal(nextWalletTxnId([]), 'WLT-0001');
  });

  it('a deduction moves the KPI tiles: liability down, debits up, one more transaction', () => {
    const next = applyDeductionToKpis(MOCK_WALLET_KPIS, 50_000);
    assert.equal(next.totalLiabilityPaise, MOCK_WALLET_KPIS.totalLiabilityPaise - 50_000);
    assert.equal(next.debitsPaise, MOCK_WALLET_KPIS.debitsPaise + 50_000);
    assert.equal(next.transactionCount, MOCK_WALLET_KPIS.transactionCount + 1);
    assert.equal(next.topUpsPaise, MOCK_WALLET_KPIS.topUpsPaise);
  });
});

describe('date formatting (IST wall clock)', () => {
  it('formats list timestamps as "10 Oct 2026, 02:14 PM"', () => {
    assert.equal(formatListDateTime('2026-10-10T14:14:00+05:30'), '10 Oct 2026, 02:14 PM');
    assert.equal(formatListDateTime('2026-10-07T09:18:00+05:30'), '7 Oct 2026, 09:18 AM');
    assert.equal(formatListDateTime('2026-10-08T12:15:00+05:30'), '8 Oct 2026, 12:15 PM');
  });

  it('formats wallet entries relative to today', () => {
    assert.equal(formatEntryDateTime('2026-09-22T10:42:00+05:30', '2026-09-22', LABELS), 'Today, 10:42 AM');
    assert.equal(formatEntryDateTime('2026-09-21T16:20:00+05:30', '2026-09-22', LABELS), 'Yesterday, 4:20 PM');
    assert.equal(formatEntryDateTime('2026-09-20T11:30:00+05:30', '2026-09-22', LABELS), '20 Sep, 11:30 AM');
    assert.equal(formatEntryDateTime('2026-09-08T11:05:00+05:30', '2026-09-22', LABELS), '08 Sep, 11:05 AM');
    assert.equal(formatEntryDateTime('2026-03-01T00:05:00+05:30', '2026-03-02', LABELS), 'Yesterday, 12:05 AM');
  });

  it('stamps an instant in IST', () => {
    assert.equal(istTimestamp(new Date('2026-10-13T04:30:00Z')), '2026-10-13T10:00:00+05:30');
    assert.equal(istTimestamp(new Date('2026-12-31T20:00:00Z')), '2027-01-01T01:30:00+05:30');
  });
});

describe('mock data matches the designs', () => {
  it('66.png: KPI tiles and the first and last drawn rows', () => {
    assert.equal(formatRupees(MOCK_WALLET_KPIS.totalLiabilityPaise), '₹9,340.00');
    assert.equal(formatRupees(MOCK_WALLET_KPIS.topUpsPaise), '₹6,000.00');
    assert.equal(formatRupees(MOCK_WALLET_KPIS.debitsPaise), '₹2,400.00');
    assert.equal(formatRupees(MOCK_WALLET_KPIS.refundsPaise), '₹1,740.00');
    assert.equal(formatRupees(MOCK_WALLET_KPIS.reversalsPaise), '₹0.00');
    assert.equal(MOCK_WALLET_KPIS.pendingOrFailed, 2);
    assert.equal(MOCK_WALLET_KPIS.transactionCount, 16);
    assert.equal(MOCK_WALLET_TRANSACTIONS[0]?.id, 'WLT-0012');
    assert.equal(MOCK_WALLET_TRANSACTIONS[9]?.id, 'WLT-0003');
    assert.equal(formatSignedRupees(MOCK_WALLET_TRANSACTIONS[2]?.amountPaise ?? 0), '+₹3,000.00');
  });

  it('65.png: Ravi Kumar holds ₹4,500 of ₹25,000 credited and ₹20,500 used, with 8 recent entries', () => {
    const ravi = mockRaviWallet('2026-09-22');
    assert.equal(ravi.customerId, MOCK_RAVI_WALLET_ID);
    assert.equal(ravi.code, 'CUS-001245');
    assert.equal(formatRupees(ravi.balancePaise), '₹4,500.00');
    assert.equal(formatRupees(ravi.totalCreditedPaise, 'compact'), '₹25,000');
    assert.equal(formatRupees(ravi.totalUsedPaise, 'compact'), '₹20,500');
    assert.equal(ravi.entries.length, 8);
    assert.equal(formatEntryDateTime(ravi.entries[0]?.at ?? '', '2026-09-22', LABELS), 'Today, 10:42 AM');
    assert.equal(formatEntryDateTime(ravi.entries[1]?.at ?? '', '2026-09-22', LABELS), 'Yesterday, 4:20 PM');
  });

  it('63.png: the config-driven presets are ₹500 / ₹1,000 / ₹2,000 / ₹5,000', () => {
    assert.deepEqual(MOCK_DEDUCT_PRESETS_PAISE.map((p) => formatRupees(p, 'compact')), ['₹500', '₹1,000', '₹2,000', '₹5,000']);
  });
});
