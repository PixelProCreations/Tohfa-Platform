/**
 * Pure logic behind the Customer Wallet screens (designs 63 Deduct Money, 65 Customer Wallet,
 * 66 Transaction List). No Angular imports, so it is unit-tested directly
 * (apps/admin-web/test/customer-wallet.logic.test.ts).
 *
 * Money is integer paise (`Paise` from @tohfa/shared-types) end to end and is turned into text only
 * through the shared `format`, never through float arithmetic (root CLAUDE.md §2.2). The API holds
 * amounts as `Money` strings; `toPaise` / `fromPaise` convert at the service boundary.
 */
import { format, fromPaise, type Paise } from '@tohfa/shared-types';

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

/** The type badge of the transaction list (66.png). */
export type WalletTxnType = 'TOP_UP' | 'DEBIT' | 'REFUND' | 'REVERSAL';
export type WalletTxnStatus = 'COMPLETED' | 'PENDING' | 'FAILED';

/** One row of the platform-wide transaction list (a type alias, so it is a data-table `Row`). */
export type WalletTxnRow = {
  id: string;
  customerId: string;
  customerName: string;
  customerCode: string;
  type: WalletTxnType;
  /** Signed: credits positive, debits negative, reversals as drawn. */
  amountPaise: Paise;
  balanceAfterPaise: Paise;
  /** IST wall clock with offset, e.g. `2026-10-10T14:14:00+05:30`. */
  at: string;
  status: WalletTxnStatus;
};

/** The six KPI tiles above the list (66.png). A period summary, served as one object. */
export type WalletKpis = {
  totalLiabilityPaise: Paise;
  topUpsPaise: Paise;
  debitsPaise: Paise;
  refundsPaise: Paise;
  reversalsPaise: Paise;
  pendingOrFailed: number;
  /** "16 transactions" beside the filter button. */
  transactionCount: number;
};

/** What a single customer's wallet entry is (65.png "Transaction" column). */
export type WalletEntryKind = 'CASH_TOP_UP' | 'TOP_UP' | 'PURCHASE' | 'DEBIT' | 'DEDUCTION' | 'REFUND' | 'REVERSAL';

export type WalletEntry = {
  id: string;
  kind: WalletEntryKind;
  at: string;
  /** TXN-784921, ORD-1024, a fiscal cash tag… */
  reference: string;
  /** "Wallet top-up via UPI", "Purchase of vegetables"… */
  details: string;
  amountPaise: Paise;
  status: WalletTxnStatus;
};

export type CustomerWallet = {
  customerId: string;
  name: string;
  code: string;
  maskedMobile: string;
  balancePaise: Paise;
  /** BR-129: every completed credit. */
  totalCreditedPaise: Paise;
  /** BR-129: completed purchases only; a deduction (debit ADJUSTMENT) is not usage. */
  totalUsedPaise: Paise;
  /** Newest first. */
  entries: WalletEntry[];
};

export type ReasonCategory =
  | 'WALLET_CORRECTION'
  | 'DUPLICATE_TOPUP'
  | 'ORDER_REFUND_ADJUSTMENT'
  | 'PENALTY_RECOVERY'
  | 'OTHER';

export const REASON_CATEGORIES: readonly ReasonCategory[] = [
  'WALLET_CORRECTION',
  'DUPLICATE_TOPUP',
  'ORDER_REFUND_ADJUSTMENT',
  'PENALTY_RECOVERY',
  'OTHER',
];

/** The Deduct Money form (63.png) as typed. */
export type DeductionDraft = {
  /** Rupees as typed, e.g. "500.00". */
  amount: string;
  reasonCategory: ReasonCategory | '';
  fiscalTag: string;
  description: string;
  confirmed: boolean;
};

export type DeductionError =
  | 'AMOUNT_REQUIRED'
  | 'AMOUNT_INVALID'
  | 'AMOUNT_NOT_POSITIVE'
  | 'AMOUNT_EXCEEDS_BALANCE'
  | 'REASON_REQUIRED'
  | 'FISCAL_TAG_REQUIRED'
  | 'DESCRIPTION_REQUIRED'
  | 'DESCRIPTION_TOO_LONG'
  | 'NOT_CONFIRMED';

/**
 * Description field length (the "49 / 250" counter). A form-field limit, not a business threshold:
 * the API's `reason` is capped at 300 and carries the category and fiscal tag as well.
 */
export const DESCRIPTION_MAX = 250;

export type BalancePreview = { currentPaise: Paise; deductionPaise: Paise; newBalancePaise: Paise };

export type TxnFilter = { query: string; type: WalletTxnType | ''; status: WalletTxnStatus | '' };
export const EMPTY_TXN_FILTER: TxnFilter = { query: '', type: '', status: '' };

export const TXN_TYPES: readonly WalletTxnType[] = ['TOP_UP', 'DEBIT', 'REFUND', 'REVERSAL'];
export const TXN_STATUSES: readonly WalletTxnStatus[] = ['COMPLETED', 'PENDING', 'FAILED'];

/** Badge class per type (66.png: Top-up teal/green, Debit red, Refund amber, Reversal amber-tint). */
export const TYPE_BADGE: Readonly<Record<WalletTxnType, string>> = {
  TOP_UP: 'tohfa-badge-success',
  DEBIT: 'tohfa-badge-danger',
  REFUND: 'tohfa-badge-warning',
  REVERSAL: 'tohfa-badge-amber-tint',
};
export const TYPE_ICON: Readonly<Record<WalletTxnType, string>> = {
  TOP_UP: 'add_circle',
  DEBIT: 'do_not_disturb_on',
  REFUND: 'radio_button_unchecked',
  REVERSAL: 'swap_horiz',
};
export const STATUS_BADGE: Readonly<Record<WalletTxnStatus, string>> = {
  COMPLETED: 'tohfa-badge-success',
  PENDING: 'tohfa-badge-warning',
  FAILED: 'tohfa-badge-danger',
};
export const STATUS_ICON: Readonly<Record<WalletTxnStatus, string>> = {
  COMPLETED: 'check_circle',
  PENDING: 'hourglass_top',
  FAILED: 'cancel',
};
/** Icon per entry kind in the single-customer table (65.png: banknote for top-ups, cart for purchases). */
export const ENTRY_ICON: Readonly<Record<WalletEntryKind, string>> = {
  CASH_TOP_UP: 'payments',
  TOP_UP: 'payments',
  PURCHASE: 'shopping_cart',
  DEBIT: 'shopping_cart',
  DEDUCTION: 'do_not_disturb_on',
  REFUND: 'undo',
  REVERSAL: 'swap_horiz',
};

// ---------------------------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------------------------

/** Non-negative rupees, optional Indian/Western thousands commas, at most two decimals. */
const RUPEES_RE = /^(\d{1,3}(,\d{2,3})*|\d+)(\.\d{1,2})?$/;

/**
 * Rupee text → integer paise, or null when it is not a plain non-negative amount with at most two
 * decimals. Parsed digit by digit from the string, so no float is ever involved.
 */
export function parseRupeesToPaise(text: string): Paise | null {
  const trimmed = text.trim();
  if (!RUPEES_RE.test(trimmed)) return null;
  const [whole = '', frac = ''] = trimmed.replace(/,/g, '').split('.');
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return Number.isSafeInteger(paise) ? paise : null;
}

/**
 * Paise → "₹9,340.00". `compact` drops a ".00" (the designs draw "₹4,500" in summaries and
 * "₹4,500.00" in tables); a fractional amount always keeps its paise.
 */
export function formatRupees(paise: Paise, mode: 'fixed' | 'compact' = 'fixed'): string {
  const text = format(fromPaise(paise));
  return mode === 'compact' && text.endsWith('.00') ? text.slice(0, -3) : text;
}

/** "+₹2,000.00" / "-₹1,120.00" / "₹0.00". */
export function formatSignedRupees(paise: Paise, mode: 'fixed' | 'compact' = 'fixed'): string {
  if (paise > 0) return `+${formatRupees(paise, mode)}`;
  return formatRupees(paise, mode);
}

// ---------------------------------------------------------------------------------------------
// Deduct Money
// ---------------------------------------------------------------------------------------------

/**
 * Every reason the Review Deduction button stays disabled. The amount rule is the API's: a positive
 * Money amount that does not overdraw the wallet (BR-17 — a wallet balance is never negative).
 */
export function validateDeduction(draft: DeductionDraft, balancePaise: Paise): DeductionError[] {
  const errors: DeductionError[] = [];
  if (draft.amount.trim() === '') {
    errors.push('AMOUNT_REQUIRED');
  } else {
    const paise = parseRupeesToPaise(draft.amount);
    if (paise === null) errors.push('AMOUNT_INVALID');
    else if (paise <= 0) errors.push('AMOUNT_NOT_POSITIVE');
    else if (paise > balancePaise) errors.push('AMOUNT_EXCEEDS_BALANCE');
  }
  if (draft.reasonCategory === '') errors.push('REASON_REQUIRED');
  if (draft.fiscalTag.trim() === '') errors.push('FISCAL_TAG_REQUIRED');
  if (draft.description.trim() === '') errors.push('DESCRIPTION_REQUIRED');
  else if (draft.description.length > DESCRIPTION_MAX) errors.push('DESCRIPTION_TOO_LONG');
  if (!draft.confirmed) errors.push('NOT_CONFIRMED');
  return errors;
}

/** The Balance Preview card. An amount that does not parse previews as no deduction. */
export function balancePreview(balancePaise: Paise, amountPaise: Paise | null): BalancePreview {
  const deductionPaise = amountPaise ?? 0;
  return { currentPaise: balancePaise, deductionPaise, newBalancePaise: balancePaise - deductionPaise };
}

export type DeductionInput = { amountPaise: Paise; reference: string; details: string; at: string };
export type DeductionResult =
  | { ok: true; wallet: CustomerWallet; entry: WalletEntry }
  | { ok: false; error: 'AMOUNT_INVALID' | 'AMOUNT_NOT_POSITIVE' | 'AMOUNT_EXCEEDS_BALANCE' };

/**
 * Applies a manual deduction to a wallet, returning a new wallet (the input is not mutated).
 * The server is the authority; this is the in-memory mock's copy of its checks.
 */
export function applyDeduction(wallet: CustomerWallet, input: DeductionInput): DeductionResult {
  if (!Number.isSafeInteger(input.amountPaise)) return { ok: false, error: 'AMOUNT_INVALID' };
  if (input.amountPaise <= 0) return { ok: false, error: 'AMOUNT_NOT_POSITIVE' };
  if (input.amountPaise > wallet.balancePaise) return { ok: false, error: 'AMOUNT_EXCEEDS_BALANCE' };
  const entry: WalletEntry = {
    id: `${wallet.customerId}-${input.at}`,
    kind: 'DEDUCTION',
    at: input.at,
    reference: input.reference,
    details: input.details,
    amountPaise: -input.amountPaise,
    status: 'COMPLETED',
  };
  return {
    ok: true,
    entry,
    wallet: {
      ...wallet,
      balancePaise: wallet.balancePaise - input.amountPaise,
      // BR-129: a debit ADJUSTMENT is a correction, not usage; credits are untouched too.
      entries: [entry, ...wallet.entries],
    },
  };
}

/** The KPI tiles after a deduction: the platform owes less, debits grow, one more transaction. */
export function applyDeductionToKpis(kpis: WalletKpis, amountPaise: Paise): WalletKpis {
  return {
    ...kpis,
    totalLiabilityPaise: kpis.totalLiabilityPaise - amountPaise,
    debitsPaise: kpis.debitsPaise + amountPaise,
    transactionCount: kpis.transactionCount + 1,
  };
}

/** Kinds that count as "used" under BR-129 (the customer paying for something). */
const USAGE_KINDS: ReadonlySet<WalletEntryKind> = new Set<WalletEntryKind>(['PURCHASE', 'DEBIT']);

/**
 * Balance and BR-129 totals summed from ledger entries in integer paise. Only completed rows count:
 * a pending or failed row has not moved money (BR-93e: balance = sum of the ledger).
 */
export function summarizeLedger(entries: readonly WalletEntry[]): {
  balancePaise: Paise;
  totalCreditedPaise: Paise;
  totalUsedPaise: Paise;
} {
  let balancePaise = 0;
  let totalCreditedPaise = 0;
  let totalUsedPaise = 0;
  for (const e of entries) {
    if (e.status !== 'COMPLETED') continue;
    balancePaise += e.amountPaise;
    if (e.amountPaise > 0) totalCreditedPaise += e.amountPaise;
    else if (USAGE_KINDS.has(e.kind)) totalUsedPaise -= e.amountPaise;
  }
  return { balancePaise, totalCreditedPaise, totalUsedPaise };
}

// ---------------------------------------------------------------------------------------------
// Transaction list
// ---------------------------------------------------------------------------------------------

/** Search (id, customer name, customer code) plus type and status. Convenience only; scope is server-side. */
export function filterTransactions(rows: readonly WalletTxnRow[], filter: TxnFilter): WalletTxnRow[] {
  const q = filter.query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (filter.type === '' || r.type === filter.type) &&
      (filter.status === '' || r.status === filter.status) &&
      (q === '' ||
        r.id.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.customerCode.toLowerCase().includes(q)),
  );
}

/** WLT-0013 after WLT-0012. */
export function nextWalletTxnId(ids: readonly string[]): string {
  let max = 0;
  for (const id of ids) {
    const m = /^WLT-(\d+)$/.exec(id);
    if (m?.[1] !== undefined) max = Math.max(max, Number(m[1]));
  }
  return `WLT-${String(max + 1).padStart(4, '0')}`;
}

// ---------------------------------------------------------------------------------------------
// Dates (read from the IST wall-clock string, so the browser's time zone never shifts them)
// ---------------------------------------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const IST_OFFSET_MINUTES = 330;

type Parts = { y: number; mo: number; d: number; h: number; mi: number };

function parts(iso: string): Parts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!m) return null;
  return { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]), h: Number(m[4]), mi: Number(m[5]) };
}

function clock(p: Parts, padHour: boolean): string {
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  const hour = padHour ? String(h12).padStart(2, '0') : String(h12);
  return `${hour}:${String(p.mi).padStart(2, '0')} ${p.h < 12 ? 'AM' : 'PM'}`;
}

/** "10 Oct 2026, 02:14 PM" (66.png). */
export function formatListDateTime(iso: string): string {
  const p = parts(iso);
  if (!p) return iso;
  return `${p.d} ${MONTHS[p.mo - 1] ?? ''} ${p.y}, ${clock(p, true)}`;
}

/** Days since the epoch for a calendar date, for "today"/"yesterday" without time-zone drift. */
function dayNumber(y: number, mo: number, d: number): number {
  return Math.floor(Date.UTC(y, mo - 1, d) / 86_400_000);
}

/** "Today, 10:42 AM" / "Yesterday, 4:20 PM" / "20 Sep, 11:30 AM" (65.png). `today` is `YYYY-MM-DD`. */
export function formatEntryDateTime(iso: string, today: string, labels: { today: string; yesterday: string }): string {
  const p = parts(iso);
  const t = /^(\d{4})-(\d{2})-(\d{2})/.exec(today);
  if (!p || !t) return iso;
  const diff = dayNumber(Number(t[1]), Number(t[2]), Number(t[3])) - dayNumber(p.y, p.mo, p.d);
  const time = clock(p, false);
  if (diff === 0) return `${labels.today}, ${time}`;
  if (diff === 1) return `${labels.yesterday}, ${time}`;
  return `${String(p.d).padStart(2, '0')} ${MONTHS[p.mo - 1] ?? ''}, ${time}`;
}

/** An instant as an IST wall-clock timestamp with offset. */
export function istTimestamp(date: Date): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MINUTES * 60_000);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return (
    `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}` +
    `T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}:${pad(ist.getUTCSeconds())}+05:30`
  );
}
