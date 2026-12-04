/**
 * MOCK DATA for Expenses (design 69), Add Expense (31) and Expense Detail (70) — the only file that
 * holds it; expenses.service.ts is its only importer (plus the unit test that pins it to the designs).
 *
 * Rows 1–10 are 69 as drawn; EXP-001245's detail fields are 70. Rows 11–42 are generated
 * deterministically so paging and filters work, with seven more PENDING rows so the list holds the
 * eight pending expenses the Pending tile shows.
 *
 * Design discrepancies kept as drawn (the KPI tiles and category card are the drawn "stated" summary,
 * then moved by every save / edit / cancel in this session):
 * - The tiles cannot come from the rows: "Approved 42" while the list holds 42 expenses of all three
 *   statuses; "Today's expenses ₹6,420" while 25 Sep's rows sum to ₹4,200; the five category totals
 *   (₹72,400) are not "This month" ₹1,48,600, and the card has no Maintenance bucket.
 * - The date-range control reads "01 Oct 2026 – 31 Oct 2026" but every drawn row is in September; a
 *   working filter on that range would empty the list, so the default range is September.
 * - EXP-001245 lists "Coonoor — Warehouse" as its description in 69 but 70 shows "Transport from
 *   Coonoor collection point to warehouse"; the list line is kept as `title`.
 */
import type { Expense, ExpenseCategory, ExpenseStatus, ExpenseSummary, PaymentMethod } from './expenses.logic';

/** The mock's "today" (Asia/Kolkata): 31's default date and 69's newest rows are 25 Sep 2026. */
export const MOCK_TODAY = '2026-09-25';
/** The list's default date range (see the header for why it is not the drawn October). */
export const MOCK_DEFAULT_RANGE = { from: '2026-09-01', to: '2026-09-30' } as const;

export const MOCK_WAREHOUSE = { id: 'wh-coonoor', name: 'Coonoor Warehouse', short: 'Coonoor' } as const;
export const MOCK_WAREHOUSES = [
  MOCK_WAREHOUSE,
  { id: 'wh-main-ooty', name: 'Main Warehouse – Ooty', short: 'Ooty' },
  { id: 'wh-kotagiri', name: 'Kotagiri Warehouse', short: 'Kotagiri' },
  { id: 'wh-gudalur', name: 'Gudalur Warehouse', short: 'Gudalur' },
] as const;
/** 70's "Created By". */
export const MOCK_ACTOR = 'SWA – Suresh';

/** Drawn tiles and category card of 69. */
export const STATED_SUMMARY: ExpenseSummary = {
  today: 642_000,
  month: 14_860_000,
  pending: 8,
  approved: 42,
  categories: { TRANSPORT: 3_250_000, LOADING: 1_840_000, UNLOADING: 1_260_000, UTILITIES: 550_000, OTHER: 340_000 },
};

function exp(
  id: string,
  at: string,
  category: ExpenseCategory,
  title: string,
  paymentMethod: PaymentMethod,
  rupees: number,
  status: ExpenseStatus,
  extra: Partial<Pick<Expense, 'description' | 'vendor' | 'receiptName'>> = {},
): Expense {
  return {
    id,
    at,
    category,
    title,
    description: extra.description ?? title,
    vendor: extra.vendor ?? '',
    warehouseId: MOCK_WAREHOUSE.id,
    warehouseName: MOCK_WAREHOUSE.name,
    warehouseShort: MOCK_WAREHOUSE.short,
    paymentMethod,
    amount: rupees * 100,
    status,
    createdBy: MOCK_ACTOR,
    receiptName: extra.receiptName ?? null,
    // 70 draws Expense Created → Recorded; approvals have no timeline event (no workflow, BR-62 §5).
    timeline: [
      { kind: 'CREATED', at },
      { kind: 'RECORDED', at },
    ],
  };
}

const DRAWN: readonly Expense[] = [
  exp('EXP-001245', '2026-09-25T09:30', 'TRANSPORT', 'Coonoor — Warehouse', 'CASH', 2_400, 'RECORDED', {
    description: 'Transport from Coonoor collection point to warehouse',
    vendor: 'Coonoor Transport Co.',
    receiptName: 'EXP-001245-receipt.jpg',
  }),
  exp('EXP-001244', '2026-09-25T08:15', 'LOADING_UNLOADING', 'Morning unloading', 'UPI', 1_800, 'PENDING'),
  exp('EXP-001243', '2026-09-24T17:20', 'TRANSPORT', 'Local transport - farmer pickup', 'UPI', 3_750, 'APPROVED'),
  exp('EXP-001242', '2026-09-24T14:40', 'MAINTENANCE', 'Cold storage service', 'BANK', 5_200, 'APPROVED'),
  exp('EXP-001241', '2026-09-24T11:15', 'UTILITIES', 'Electricity - Sep (Warehouse)', 'BANK', 5_500, 'RECORDED'),
  exp('EXP-001240', '2026-09-23T16:10', 'LOADING', 'Packing & loading labor', 'CASH', 2_600, 'APPROVED'),
  exp('EXP-001239', '2026-09-23T13:25', 'UNLOADING', 'Vegetable unloading - market', 'UPI', 2_950, 'APPROVED'),
  exp('EXP-001238', '2026-09-22T15:50', 'OTHER', 'Cleaning & sanitation', 'CASH', 1_200, 'RECORDED'),
  exp('EXP-001237', '2026-09-22T10:30', 'MAINTENANCE', 'Equipment repair - weighing scale', 'UPI', 3_000, 'APPROVED'),
  exp('EXP-001236', '2026-09-21T16:45', 'TRANSPORT', 'Goods movement - market sale', 'CASH', 4_800, 'APPROVED'),
];

const GEN: ReadonlyArray<readonly [ExpenseCategory, string, PaymentMethod]> = [
  ['TRANSPORT', 'Farmer pickup - Kotagiri route', 'CASH'],
  ['LOADING', 'Crate loading labor', 'CASH'],
  ['UNLOADING', 'Truck unloading - night shift', 'UPI'],
  ['UTILITIES', 'Water supply - tanker', 'BANK'],
  ['MAINTENANCE', 'Generator servicing', 'UPI'],
  ['OTHER', 'Stationery & printing', 'CASH'],
  ['LOADING_UNLOADING', 'Market day loading / unloading', 'UPI'],
  ['TRANSPORT', 'Diesel - delivery van', 'CASH'],
];
const GEN_AMOUNTS = [1_350, 2_100, 980, 4_250, 3_600, 750, 1_900, 2_800, 1_150] as const;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function generated(): Expense[] {
  const out: Expense[] = [];
  for (let i = 0; i < 32; i++) {
    const [category, title, method] = GEN[i % GEN.length] ?? GEN[0] ?? ['OTHER', 'Expense', 'CASH'];
    const day = 21 - Math.floor((i + 1) / 2);
    const status: ExpenseStatus = i % 4 === 1 && i < 28 ? 'PENDING' : i % 3 === 0 ? 'RECORDED' : 'APPROVED';
    out.push(
      exp(
        `EXP-${String(1235 - i).padStart(6, '0')}`,
        `2026-09-${pad(Math.max(1, day))}T${pad(i % 2 === 0 ? 15 - (i % 5) : 10 + (i % 3))}:${pad((i * 17) % 60)}`,
        category,
        title,
        method,
        GEN_AMOUNTS[i % GEN_AMOUNTS.length] ?? 1_000,
        status,
      ),
    );
  }
  return out;
}

export const MOCK_EXPENSES: readonly Expense[] = [...DRAWN, ...generated()];
