/**
 * Pure logic behind Accounts & Finance → Expenses (design 69), the Add Expense modal (31) and
 * Expense Detail (70). No Angular imports, so it is unit-tested directly
 * (apps/admin-web/test/expenses.logic.test.ts).
 *
 * The form's amount is parsed straight into integer paise from the typed text (never through a
 * float), and validated against BR-62 §3: greater than 0, at most 10 integer digits and 2
 * decimals, and a real calendar date.
 */
import type { Paise } from '@tohfa/shared-types';

export type ExpenseCategory = 'TRANSPORT' | 'LOADING' | 'UNLOADING' | 'LOADING_UNLOADING' | 'UTILITIES' | 'MAINTENANCE' | 'OTHER';
/**
 * PENDING / APPROVED / CANCELLED are drawn by the designs but have no API workflow (BR-62 §5: an
 * expense is only ever RECORDED). The mock carries them; see expenses.service.ts.
 */
export type ExpenseStatus = 'RECORDED' | 'PENDING' | 'APPROVED' | 'CANCELLED';
export type PaymentMethod = 'CASH' | 'UPI' | 'BANK';
/** The five totals of the "Expense Categories Summary" card. */
export type SummaryBucket = 'TRANSPORT' | 'LOADING' | 'UNLOADING' | 'UTILITIES' | 'OTHER';

export const CATEGORIES: readonly ExpenseCategory[] = ['TRANSPORT', 'LOADING', 'UNLOADING', 'LOADING_UNLOADING', 'UTILITIES', 'MAINTENANCE', 'OTHER'];
export const STATUSES: readonly ExpenseStatus[] = ['RECORDED', 'PENDING', 'APPROVED', 'CANCELLED'];
export const PAYMENT_METHODS: readonly PaymentMethod[] = ['CASH', 'UPI', 'BANK'];
export const SUMMARY_BUCKETS: readonly SummaryBucket[] = ['TRANSPORT', 'LOADING', 'UNLOADING', 'UTILITIES', 'OTHER'];

/** Theme badge class per status (69 / 70: Recorded and Pending amber, Approved green). */
export const EXPENSE_STATUS_BADGE: Readonly<Record<ExpenseStatus, string>> = {
  RECORDED: 'tohfa-badge-amber-tint',
  PENDING: 'tohfa-badge-warning',
  APPROVED: 'tohfa-badge-success',
  CANCELLED: 'tohfa-badge-danger',
};

export type TimelineKind = 'CREATED' | 'RECORDED' | 'EDITED' | 'CANCELLED';

export type Expense = {
  id: string;
  /** Expense date + time, Asia/Kolkata wall clock `YYYY-MM-DDTHH:mm`. */
  at: string;
  category: ExpenseCategory;
  /** The list's "Description / Vendor" line. */
  title: string;
  description: string;
  vendor: string;
  warehouseId: string;
  warehouseName: string;
  /** The detail page's short warehouse name ("Coonoor"). */
  warehouseShort: string;
  paymentMethod: PaymentMethod;
  amount: Paise;
  status: ExpenseStatus;
  createdBy: string;
  /** File name of the supporting document, null when none was attached. */
  receiptName: string | null;
  timeline: ReadonlyArray<{ kind: TimelineKind; at: string }>;
};

export type ExpenseSummary = {
  today: Paise;
  month: Paise;
  pending: number;
  approved: number;
  categories: Readonly<Record<SummaryBucket, Paise>>;
};

// ---------------------------------------------------------------------------
// Amount parsing (BR-62 §3)
// ---------------------------------------------------------------------------

const AMOUNT_RE = /^(\d{1,10})(?:\.(\d{1,2}))?$/;

/**
 * Typed rupees → integer paise. Accepts `2400`, `2,400`, `₹ 2,400.5`; rejects anything else
 * (negative, more than 2 decimals, more than 10 integer digits, letters). Returns null when invalid.
 */
export function parseRupeesToPaise(text: string): Paise | null {
  const cleaned = text.replace(/[₹,\s]/g, '');
  const m = AMOUNT_RE.exec(cleaned);
  if (!m) return null;
  const rupees = Number(m[1]);
  const fraction = Number((m[2] ?? '').padEnd(2, '0'));
  return rupees * 100 + fraction;
}

/** Integer paise → the editable text form (`2400`, `2400.50`). */
export function paiseToInput(paise: Paise): string {
  const rupees = Math.trunc(paise / 100);
  const rest = paise % 100;
  return rest === 0 ? String(rupees) : `${rupees}.${String(rest).padStart(2, '0')}`;
}

/** True for a real `YYYY-MM-DD` calendar date (2026-02-30 is not one). */
export function isCalendarDate(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

// ---------------------------------------------------------------------------
// Form validation
// ---------------------------------------------------------------------------

export type ExpenseDraft = {
  category: ExpenseCategory | '';
  /** `YYYY-MM-DD`. */
  date: string;
  /** Rupees as typed. */
  amount: string;
  description: string;
  paymentMethod: PaymentMethod | '';
  vendor: string;
  receiptName: string | null;
};

export type DraftField = 'category' | 'date' | 'amount' | 'description' | 'paymentMethod' | 'vendor';
export type DraftError = 'REQUIRED' | 'INVALID_DATE' | 'FUTURE_DATE' | 'INVALID_AMOUNT' | 'NOT_POSITIVE' | 'TOO_LONG';

/** openapi `ExpenseCreate` limits. */
export const DESCRIPTION_MAX = 1000;
export const VENDOR_MAX = 200;

export function emptyDraft(date: string): ExpenseDraft {
  return { category: '', date, amount: '', description: '', paymentMethod: '', vendor: '', receiptName: null };
}

/** Field → error; empty when the draft can be saved. `today` bounds the date (`YYYY-MM-DD`). */
export function validateDraft(d: ExpenseDraft, today: string): Partial<Record<DraftField, DraftError>> {
  const errors: Partial<Record<DraftField, DraftError>> = {};
  if (d.category === '') errors.category = 'REQUIRED';
  if (d.date.trim() === '') errors.date = 'REQUIRED';
  else if (!isCalendarDate(d.date)) errors.date = 'INVALID_DATE';
  else if (d.date > today) errors.date = 'FUTURE_DATE';
  if (d.amount.trim() === '') errors.amount = 'REQUIRED';
  else {
    const paise = parseRupeesToPaise(d.amount);
    if (paise === null) errors.amount = 'INVALID_AMOUNT';
    else if (paise <= 0) errors.amount = 'NOT_POSITIVE';
  }
  if (d.description.trim() === '') errors.description = 'REQUIRED';
  else if (d.description.trim().length > DESCRIPTION_MAX) errors.description = 'TOO_LONG';
  if (d.paymentMethod === '') errors.paymentMethod = 'REQUIRED';
  if (d.vendor.trim().length > VENDOR_MAX) errors.vendor = 'TOO_LONG';
  return errors;
}

export function isValidDraft(d: ExpenseDraft, today: string): boolean {
  return Object.keys(validateDraft(d, today)).length === 0;
}

/** The modal prefilled from an existing expense (Edit). */
export function draftFromExpense(e: Expense): ExpenseDraft {
  return {
    category: e.category,
    date: e.at.slice(0, 10),
    amount: paiseToInput(e.amount),
    description: e.description,
    paymentMethod: e.paymentMethod,
    vendor: e.vendor,
    receiptName: e.receiptName,
  };
}

// ---------------------------------------------------------------------------
// Creating, editing, cancelling
// ---------------------------------------------------------------------------

/** Next `EXP-nnnnnn` after the highest existing number. */
export function nextExpenseId(ids: readonly string[]): string {
  let max = 0;
  for (const id of ids) {
    const m = /^EXP-(\d+)$/.exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `EXP-${String(max + 1).padStart(6, '0')}`;
}

/** `now` is the wall-clock `YYYY-MM-DDTHH:mm`; the expense keeps the chosen date with now's time. */
export function buildExpense(
  d: ExpenseDraft,
  ctx: { id: string; now: string; warehouseId: string; warehouseName: string; warehouseShort: string; createdBy: string },
): Expense {
  const amount = parseRupeesToPaise(d.amount);
  if (d.category === '' || d.paymentMethod === '' || amount === null) throw new Error('invalid expense draft');
  const description = d.description.trim();
  return {
    id: ctx.id,
    at: `${d.date}T${ctx.now.slice(11, 16)}`,
    category: d.category,
    title: description,
    description,
    vendor: d.vendor.trim(),
    warehouseId: ctx.warehouseId,
    warehouseName: ctx.warehouseName,
    warehouseShort: ctx.warehouseShort,
    paymentMethod: d.paymentMethod,
    amount,
    status: 'RECORDED',
    createdBy: ctx.createdBy,
    receiptName: d.receiptName,
    timeline: [
      { kind: 'CREATED', at: ctx.now },
      { kind: 'RECORDED', at: ctx.now },
    ],
  };
}

/** Applies an edit; the id, warehouse, creator and status are kept, the time of day too. */
export function applyEdit(e: Expense, d: ExpenseDraft, now: string): Expense {
  const amount = parseRupeesToPaise(d.amount);
  if (d.category === '' || d.paymentMethod === '' || amount === null) throw new Error('invalid expense draft');
  const description = d.description.trim();
  return {
    ...e,
    at: `${d.date}T${e.at.slice(11, 16)}`,
    category: d.category,
    title: description === e.description ? e.title : description,
    description,
    vendor: d.vendor.trim(),
    paymentMethod: d.paymentMethod,
    amount,
    receiptName: d.receiptName,
    timeline: [...e.timeline, { kind: 'EDITED', at: now }],
  };
}

export function cancelExpense(e: Expense, now: string): Expense {
  if (e.status === 'CANCELLED') return e;
  return { ...e, status: 'CANCELLED', timeline: [...e.timeline, { kind: 'CANCELLED', at: now }] };
}

// ---------------------------------------------------------------------------
// Summary (KPI tiles and category card)
// ---------------------------------------------------------------------------

/** Loading / Unloading counts as Loading; Maintenance as Other (the card has five buckets only). */
export function summaryBucket(c: ExpenseCategory): SummaryBucket {
  switch (c) {
    case 'TRANSPORT':
      return 'TRANSPORT';
    case 'LOADING':
    case 'LOADING_UNLOADING':
      return 'LOADING';
    case 'UNLOADING':
      return 'UNLOADING';
    case 'UTILITIES':
      return 'UTILITIES';
    case 'MAINTENANCE':
    case 'OTHER':
      return 'OTHER';
  }
}

/**
 * Adds (`sign` 1) or removes (`sign` -1) one expense's effect on the summary. Amounts count toward
 * "today" when dated `today` and toward "this month" when in today's month; a cancelled expense
 * counts toward nothing.
 */
export function applyToSummary(s: ExpenseSummary, e: Expense, sign: 1 | -1, today: string): ExpenseSummary {
  if (e.status === 'CANCELLED') return s;
  const day = e.at.slice(0, 10);
  const inMonth = day.slice(0, 7) === today.slice(0, 7);
  const bucket = summaryBucket(e.category);
  return {
    today: s.today + (day === today ? sign * e.amount : 0),
    month: s.month + (inMonth ? sign * e.amount : 0),
    pending: s.pending + (e.status === 'PENDING' ? sign : 0),
    approved: s.approved + (e.status === 'APPROVED' ? sign : 0),
    categories: { ...s.categories, [bucket]: s.categories[bucket] + (inMonth ? sign * e.amount : 0) },
  };
}

/** Replaces `before` by `after` in the summary (an edit or a cancellation). */
export function replaceInSummary(s: ExpenseSummary, before: Expense, after: Expense, today: string): ExpenseSummary {
  return applyToSummary(applyToSummary(s, before, -1, today), after, 1, today);
}

// ---------------------------------------------------------------------------
// List filtering
// ---------------------------------------------------------------------------

export type ExpenseFilter = {
  query: string;
  category: ExpenseCategory | '';
  status: ExpenseStatus | '';
  /** Inclusive `YYYY-MM-DD` bounds; '' = open. */
  from: string;
  to: string;
};

export function filterExpenses(rows: readonly Expense[], f: ExpenseFilter): Expense[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter((e) => {
    const day = e.at.slice(0, 10);
    return (
      (f.category === '' || e.category === f.category) &&
      (f.status === '' || e.status === f.status) &&
      (f.from === '' || day >= f.from) &&
      (f.to === '' || day <= f.to) &&
      (q === '' ||
        e.id.toLowerCase().includes(q) ||
        e.title.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.vendor.toLowerCase().includes(q))
    );
  });
}

/** Newest first; ties keep insertion order. */
export function sortNewestFirst(rows: readonly Expense[]): Expense[] {
  return [...rows].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/** `YYYY-MM-DDTHH:mm` of a Date on the Asia/Kolkata wall clock. */
export function istNow(date: Date): string {
  const ist = new Date(date.getTime() + 330 * 60_000);
  return ist.toISOString().slice(0, 16);
}
