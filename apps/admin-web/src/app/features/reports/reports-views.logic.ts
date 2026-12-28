/**
 * Which Reports view the URL asks for (`/reports?view=...`), where Back goes and who may open it: the web form of the
 * mobile AdminReportsMainScreen flow and ReportsScreen (origin/Dev).
 *
 * The codes are docs/rbac.json's, one per endpoint, and only hide what the server would refuse (root CLAUDE.md 2.1).
 * The route itself is guarded by report.export.file, the code mobile's Reports row is gated by.
 */
import type { ReportPart } from './reports-api.logic';
import type { ReportsStringKey } from './reports.strings';

export const PERM = {
  sales: 'order.list.view_all',
  inventory: 'inventory.batch.view',
  receiving: 'inventory.goods_receipt.record',
  customers: 'customer.list.view',
  cashTopups: 'wallet.cash_topup.process',
  revenue: 'finance.sales_income.view',
  expenses: 'finance.expense.log',
  returns: 'rma.request.process',
  farmers: 'farmer.profile.view_all',
  warehouses: 'warehouse.all.view',
  capacity: 'warehouse.own.view',
  transfers: 'transfer.inter_warehouse.view',
  alerts: 'alert.own.view',
  announceSystem: 'announcement.system_wide.create',
  announceWarehouse: 'announcement.warehouse.create',
  /** Gates the whole Finance module, where Profit & Loss lives. */
  finance: 'payout.dues.view',
} as const;

export type Can = (code: string) => boolean;

/** The views of one operational report each, and the report they read. */
export const DATA_VIEWS = {
  sales: 'sales',
  inventory: 'inventory',
  receiving: 'receiving',
  customers: 'customers',
  revenue: 'revenue',
  expenses: 'expenses',
  'cash-topups': 'cashTopups',
  returns: 'returns',
} as const satisfies Record<string, ReportPart>;
export type DataView = keyof typeof DATA_VIEWS;

/** The `view` values. No view is the hub. */
export const REPORT_VIEWS = [
  'home',
  'operational',
  'sales',
  'inventory',
  'receiving',
  'customers',
  'revenue',
  'expenses',
  'cash-topups',
  'returns',
  'summary',
  'analytics',
  'farmers',
  'warehouse-ops',
  'recent',
  'builder',
  'builder-field',
  'alerts',
  'alert-thresholds',
  'announcements',
  'announcement-new',
] as const;
export type ReportsView = (typeof REPORT_VIEWS)[number];

export interface ReportsTarget {
  view: ReportsView;
  /** A template opened from the report builder goes back to it. */
  from?: 'builder' | undefined;
}

export function parseReportsView(raw: string | null | undefined): ReportsView {
  return REPORT_VIEWS.find((view) => view === raw) ?? 'home';
}

export function reportsQueryParams({ view, from }: ReportsTarget): Record<string, string> {
  return { ...(view === 'home' ? {} : { view }), ...(from ? { from } : {}) };
}

const isOperational = (view: ReportsView): boolean => view in DATA_VIEWS || view === 'summary';

/** The view Back opens; null leaves the module. */
export function parentTarget({ view, from }: ReportsTarget): ReportsTarget | null {
  if (view === 'home') return null;
  if (isOperational(view)) return { view: 'operational' };
  if (view === 'builder-field' || from === 'builder') return { view: 'builder' };
  if (view === 'announcement-new') return { view: 'announcements' };
  if (view === 'alert-thresholds') return { view: 'alerts' };
  return { view: 'home' };
}

export function canRead(part: ReportPart, can: Can): boolean {
  return can(PERM[part]);
}

/** The reports the summary adds up: all but the customer counts. */
export const SUMMARY_PARTS: readonly ReportPart[] = ['sales', 'inventory', 'receiving', 'revenue', 'expenses', 'cashTopups', 'returns'];

export const ANALYTICS_CATEGORIES = ['farmers', 'customers', 'warehouses', 'sales'] as const;
export type AnalyticsCategory = (typeof ANALYTICS_CATEGORIES)[number];
const ANALYTICS_PERM: Readonly<Record<AnalyticsCategory, string>> = {
  farmers: PERM.farmers,
  customers: PERM.customers,
  warehouses: PERM.inventory,
  sales: PERM.sales,
};

export function visibleAnalytics(can: Can): AnalyticsCategory[] {
  return ANALYTICS_CATEGORIES.filter((category) => can(ANALYTICS_PERM[category]));
}

export const mayAnnounce = (can: Can): boolean => can(PERM.announceSystem) || can(PERM.announceWarehouse);

export function canOpen(view: ReportsView, can: Can): boolean {
  switch (view) {
    case 'summary':
      return SUMMARY_PARTS.some((part) => canRead(part, can));
    case 'analytics':
      return visibleAnalytics(can).length > 0;
    case 'farmers':
      return can(PERM.farmers);
    case 'warehouse-ops':
      // Each figure is gated on its own; a missing code is a dash.
      return can(PERM.warehouses) || can(PERM.transfers) || can(PERM.inventory);
    case 'alerts':
      return can(PERM.alerts);
    case 'announcements':
    case 'announcement-new':
      return mayAnnounce(can);
    case 'home':
    case 'operational':
    case 'recent':
    case 'builder':
    case 'builder-field':
    case 'alert-thresholds':
      // These request nothing of their own.
      return true;
    default:
      return canRead(DATA_VIEWS[view], can);
  }
}

/** The mobile P&L statement is the Finance module's Profit & Loss tab here. */
export function canOpenProfitLoss(can: Can): boolean {
  return can(PERM.finance) && can(PERM.revenue) && can(PERM.expenses);
}

/** A card title's key is `reports.card.<card>.title`; its empty state's is `reports.<empty>.empty.*`. */
export const CARD_KEY = {
  sales: 'sales',
  inventory: 'inventory',
  receiving: 'receiving',
  customers: 'customers',
  revenue: 'revenue',
  expenses: 'expense',
  'cash-topups': 'cashTopup',
  returns: 'returns',
  summary: 'summary',
} as const satisfies Record<DataView | 'summary', string>;

export interface ReportCard {
  view: DataView | 'summary';
}

const SECTIONS: readonly { id: string; label: ReportsStringKey; cards: readonly ReportCard[] }[] = [
  { id: 'SALES', label: 'reports.category.SALES', cards: [{ view: 'sales' }] },
  { id: 'INVENTORY', label: 'reports.category.INVENTORY', cards: [{ view: 'inventory' }] },
  { id: 'WAREHOUSE', label: 'reports.category.WAREHOUSE', cards: [{ view: 'receiving' }] },
  { id: 'CUSTOMERS', label: 'reports.category.CUSTOMERS', cards: [{ view: 'customers' }] },
  { id: 'FINANCE', label: 'reports.category.FINANCE', cards: [{ view: 'revenue' }, { view: 'expenses' }, { view: 'cash-topups' }] },
  { id: 'RETURNS', label: 'reports.category.RETURNS', cards: [{ view: 'returns' }] },
  { id: 'SUMMARY', label: 'reports.category.SUMMARY', cards: [{ view: 'summary' }] },
];

export function visibleCards(can: Can): typeof SECTIONS {
  return SECTIONS.map((section) => ({ ...section, cards: section.cards.filter((card) => canOpen(card.view, can)) })).filter((section) => section.cards.length > 0);
}

/** The sidebar entry of a URL in the Notifications & Reports group; null outside it. */
export function reportsNavItem(url: string): 'notifications' | 'reports' | 'operational' | null {
  const [path = '', query = ''] = url.split('?');
  if (path === '/notifications' || path.startsWith('/notifications/')) return 'notifications';
  if (path !== '/reports') return null;
  const view = parseReportsView(new URLSearchParams(query).get('view'));
  return view === 'operational' || isOperational(view) ? 'operational' : 'reports';
}
