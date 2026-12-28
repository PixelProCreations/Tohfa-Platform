/**
 * Which Accounts & Finance view the URL asks for, where Back goes and who may open it. The web keeps the state of the
 * mobile FinanceManagementFlow (origin/Dev) in the `/payouts` query params, so a reload reopens the same view.
 *
 * The codes are docs/rbac.json's and only hide what the server would refuse (root CLAUDE.md 2.1).
 */
import { canAny, navPermissions, PURCHASES_ACCESS } from '../../core/nav-access.logic';

export const PERM = {
  /** Gates the whole module and GET /admin/payout-dues. */
  dues: 'payout.dues.view',
  payouts: 'payout.view',
  approve: 'payout.approve_above_10k',
  reject: 'payout.reject',
  intimate: 'payout.farmer.initiate',
  revenue: 'finance.sales_income.view',
  expenses: 'finance.expense.log',
  summary: 'finance.dashboard.view',
  cashClose: 'finance.cash_close.manage',
  invoices: 'invoice.view_own',
  returns: 'rma.request.process',
  orders: 'order.list.view_all',
  customerWallet: 'customer.wallet.view',
  /** Also the code of GET /admin/wallets/transactions and /flagged. */
  cashTopUp: 'wallet.cash_topup.process',
  paymentMethods: 'payment.method.configure',
  exportFile: 'report.export.file',
  warehouses: 'warehouse.all.view',
} as const;

export type Can = (code: string) => boolean;

/** The `tab` values. No tab is the overview. */
export const FINANCE_VIEWS = [
  'overview',
  'business',
  'profit-loss',
  'sales-income',
  'sale',
  'expenses',
  'expense-new',
  'expense',
  'vouchers',
  'voucher',
  'expense-categories',
  'dues',
  'wallet',
  'wallet-history',
  'wallet-attention',
  'daily-cash',
  'invoices',
  'invoice',
  'returns',
  'return',
  'payouts',
  'payout',
  'payout-processing',
  'batches',
  'batch',
  'batch-payout',
  'history',
  'reports',
  'payment-methods',
] as const;
export type FinanceView = (typeof FINANCE_VIEWS)[number];

const ORIGINS = ['history', 'expense', 'expenses', 'business', 'reports'] as const;
/** Where a record was opened from, when Back depends on it. */
export type FinanceOrigin = (typeof ORIGINS)[number];

export interface FinanceTarget {
  view: FinanceView;
  id?: string | undefined;
  /** The payout inside the batch `id`. */
  item?: string | undefined;
  from?: FinanceOrigin | undefined;
}

/** An unknown or removed tab opens the overview. */
export function parseFinanceView(raw: string | null | undefined): FinanceView {
  return FINANCE_VIEWS.find((v) => v === raw) ?? 'overview';
}

export function parseFinanceOrigin(raw: string | null | undefined): FinanceOrigin | undefined {
  return ORIGINS.find((o) => o === raw);
}

export function financeQueryParams(target: FinanceTarget): Record<string, string> {
  return {
    ...(target.view === 'overview' ? {} : { tab: target.view }),
    ...(target.id ? { id: target.id } : {}),
    ...(target.item ? { item: target.item } : {}),
    ...(target.from ? { from: target.from } : {}),
  };
}

/** The view Back opens; null leaves the module. */
export function parentTarget({ view, id, from }: FinanceTarget): FinanceTarget | null {
  switch (view) {
    case 'overview':
      return null;
    case 'voucher':
      return from === 'expense' ? { view: 'expense', id } : { view: 'vouchers' };
    case 'expense-new':
    case 'expense-categories':
    case 'vouchers':
      return { view: 'expenses' };
    case 'batch-payout':
      return { view: 'batch', id };
    case 'wallet-history':
    case 'wallet-attention':
    case 'daily-cash':
      return { view: 'wallet' };
    case 'sale':
      return { view: from === 'history' ? 'history' : 'sales-income' };
    case 'expense':
      return { view: from === 'history' ? 'history' : 'expenses' };
    case 'invoice':
      return { view: from === 'history' ? 'history' : 'invoices' };
    case 'return':
      return { view: 'returns' };
    case 'payout':
    case 'payout-processing':
      return { view: from === 'business' ? 'business' : 'payouts' };
    case 'batch':
      return { view: 'batches' };
    case 'profit-loss':
      return from === 'reports' ? null : { view: 'overview' };
    default:
      return { view: 'overview' };
  }
}

/** Every code a view cannot work without: the codes of the endpoints it reads first. */
export function viewPermissions(view: FinanceView): readonly string[] {
  switch (view) {
    case 'overview':
    case 'business':
      // Each figure is gated on its own; a missing code is a dash, as on mobile.
      return [];
    case 'profit-loss':
      return [PERM.revenue, PERM.expenses];
    case 'sales-income':
    case 'sale':
      return [PERM.revenue];
    case 'expenses':
    case 'expense-new':
    case 'expense':
    case 'vouchers':
    case 'voucher':
    case 'expense-categories':
      return [PERM.expenses];
    case 'dues':
      return [PERM.dues, PERM.payouts];
    case 'wallet':
    case 'wallet-history':
    case 'wallet-attention':
      return [PERM.cashTopUp];
    case 'daily-cash':
      return [PERM.cashClose];
    case 'invoices':
    case 'invoice':
      return [PERM.invoices];
    case 'returns':
    case 'return':
      return [PERM.returns];
    case 'payouts':
    case 'payout':
    case 'batches':
    case 'batch':
    case 'batch-payout':
      return [PERM.payouts];
    case 'payout-processing':
      return [PERM.approve];
    case 'history':
      return [PERM.invoices, PERM.revenue, PERM.expenses];
    case 'reports':
      // The button inside explains the missing code, as on mobile.
      return [];
    case 'payment-methods':
      return [PERM.paymentMethods];
  }
}

export function canOpen(view: FinanceView, can: Can): boolean {
  return viewPermissions(view).every(can);
}

/** The Purchase & Sales tile leaves the module, so it opens for whoever the /purchases route lets in. */
export function canOpenPurchases(can: Can): boolean {
  return canAny(navPermissions(PURCHASES_ACCESS), can);
}
