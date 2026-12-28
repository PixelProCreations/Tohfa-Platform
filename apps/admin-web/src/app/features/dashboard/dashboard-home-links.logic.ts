/**
 * Where the dashboard Home's KPI tiles, "View all" links and Quick Access shortcuts go, and who may
 * follow them (no Angular, so test/dashboard-home-links.logic.test.ts runs it in plain Node). The
 * destinations mirror the Super Admin mobile Home. The gates only avoid offering a link that
 * app.routes.ts would refuse; the API re-checks every request.
 */
import { canOpenAdminAccountsRoute } from '../admin-accounts/admin-accounts-flow.logic';
import { canOpen as canOpenPricing } from '../pricing/pricing-views.logic';
import { homeKpiValues, NO_VALUE, dht, type Can, type DashboardHomeFigures, type HomeBlock, type HomeKpiValues } from './dashboard-home.logic';

export interface HomeAccess {
  can: Can;
  /** RbacService.canMutate: `view` scope is not enough. */
  canMutate: Can;
}

export interface HomeLink {
  path: string;
  query?: Readonly<Record<string, string>>;
  /** The guard and code of `path` in app.routes.ts (the test compares them). */
  guard: 'permission' | 'mutation';
  code: string;
  /** The second gate of a route that picks its view from the query. */
  view?: (can: Can) => boolean;
}

/** Screens that read it show a "Back to Dashboard" link. */
const FROM = { from: 'dashboard' } as const;

export const HOME_LINKS = {
  farmers: { path: '/farmers', query: FROM, guard: 'permission', code: 'farmer.profile.view_all' },
  applications: { path: '/farmer-applications', guard: 'permission', code: 'farmer.application.list_pending' },
  approvals: { path: '/approvals', query: FROM, guard: 'permission', code: 'farmer.application.list_pending' },
  audits: { path: '/audits', guard: 'permission', code: 'audit.view' },
  customers: { path: '/customers', query: FROM, guard: 'permission', code: 'customer.list.view' },
  adminAccounts: { path: '/admin-accounts', guard: 'permission', code: 'role.definition.view' },
  activity: {
    path: '/admin-accounts',
    query: { view: 'activity' },
    guard: 'permission',
    code: 'role.definition.view',
    view: (can) => canOpenAdminAccountsRoute('activity', can),
  },
  createAdmin: {
    path: '/admin-accounts',
    query: { view: 'create' },
    guard: 'permission',
    code: 'role.definition.view',
    view: (can) => canOpenAdminAccountsRoute('create', can),
  },
  workQueue: { path: '/notifications/tasks', guard: 'permission', code: 'task.own.view' },
  allocation: { path: '/allocations/split', query: FROM, guard: 'mutation', code: 'allocation.channel_percentage.set' },
  transfers: { path: '/transfers', query: FROM, guard: 'permission', code: 'transfer.inter_warehouse.view' },
  alertThresholds: { path: '/reports', query: { view: 'alert-thresholds' }, guard: 'permission', code: 'report.export.file' },
  fairPrices: { path: '/pricing', query: { tab: 'fair-prices', ...FROM }, guard: 'permission', code: 'pricing.fair_price.view' },
  retailPrices: {
    path: '/pricing',
    query: { tab: 'retail-prices', ...FROM },
    guard: 'permission',
    code: 'pricing.fair_price.view',
    view: (can) => canOpenPricing('retail-prices', can),
  },
} as const satisfies Record<string, HomeLink>;

export function canFollow(link: HomeLink, access: HomeAccess): boolean {
  const held = link.guard === 'mutation' ? access.canMutate(link.code) : access.can(link.code);
  return held && (link.view?.(access.can) ?? true);
}

/** The link when it may be followed, otherwise null (nothing is offered). */
export function linkFor(link: HomeLink, access: HomeAccess): HomeLink | null {
  return canFollow(link, access) ? link : null;
}

// ─── KPI tiles ───────────────────────────────────────────────────────────────

export type HomeTone = 'default' | 'success' | 'warning' | 'danger';

export interface HomeKpiTile {
  id: keyof HomeKpiValues;
  label: string;
  value: string;
  /** False when the value is the dash. */
  known: boolean;
  state: HomeBlock<unknown>['state'];
  icon: string;
  tone: HomeTone;
  /** Null: the tile is not a link. */
  link: HomeLink | null;
}

type KpiBlock = 'farmers' | 'pendingListings' | 'totalCustomers' | 'staffAndAdmins';

/** Mobile order, icons and tones. Active Audits has no block: it has no source yet. */
const KPI_TILES: readonly { id: keyof HomeKpiValues; block: KpiBlock | null; link: HomeLink; icon: string; tone: HomeTone }[] = [
  { id: 'totalFarmers', block: 'farmers', link: HOME_LINKS.farmers, icon: 'groups', tone: 'default' },
  { id: 'pendingApplications', block: 'farmers', link: HOME_LINKS.applications, icon: 'assignment', tone: 'warning' },
  { id: 'activeFarmers', block: 'farmers', link: HOME_LINKS.farmers, icon: 'groups', tone: 'success' },
  { id: 'deactivatedFarmers', block: 'farmers', link: HOME_LINKS.farmers, icon: 'person_off', tone: 'danger' },
  { id: 'pendingListings', block: 'pendingListings', link: HOME_LINKS.approvals, icon: 'warehouse', tone: 'warning' },
  { id: 'activeAudits', block: null, link: HOME_LINKS.audits, icon: 'fact_check', tone: 'default' },
  { id: 'totalCustomers', block: 'totalCustomers', link: HOME_LINKS.customers, icon: 'storefront', tone: 'default' },
  { id: 'staffAndAdmins', block: 'staffAndAdmins', link: HOME_LINKS.adminAccounts, icon: 'badge', tone: 'default' },
];

export function homeKpiTiles(figures: DashboardHomeFigures, access: HomeAccess): HomeKpiTile[] {
  const values = homeKpiValues(figures);
  return KPI_TILES.map(({ id, block, link, icon, tone }) => {
    const state = block !== null ? figures[block].state : canFollow(link, access) ? 'ready' : 'ungated';
    return {
      id,
      label: dht(`kpi.${id}`),
      value: values[id],
      known: values[id] !== NO_VALUE,
      state,
      icon,
      tone,
      link: state === 'ungated' ? null : linkFor(link, access),
    };
  });
}

export function hasKpiError(figures: DashboardHomeFigures): boolean {
  return KPI_TILES.some(({ block }) => block !== null && figures[block].state === 'error');
}

// ─── Quick Access ────────────────────────────────────────────────────────────

const QUICK_ACTIONS = [
  { id: 'allocation', link: HOME_LINKS.allocation, icon: 'pie_chart' },
  { id: 'approvals', link: HOME_LINKS.approvals, icon: 'inbox' },
  { id: 'transfers', link: HOME_LINKS.transfers, icon: 'swap_horiz' },
  { id: 'workQueue', link: HOME_LINKS.workQueue, icon: 'assignment' },
  { id: 'createAdmin', link: HOME_LINKS.createAdmin, icon: 'person_add' },
  { id: 'alertThresholds', link: HOME_LINKS.alertThresholds, icon: 'tune' },
  { id: 'fairPrices', link: HOME_LINKS.fairPrices, icon: 'sell' },
  { id: 'retailPrices', link: HOME_LINKS.retailPrices, icon: 'payments' },
] as const;

export interface HomeQuickAction {
  id: (typeof QUICK_ACTIONS)[number]['id'];
  label: string;
  icon: string;
  link: HomeLink;
}

/** The mobile shortcuts the caller can open; the others are left out. */
export function quickActions(access: HomeAccess): HomeQuickAction[] {
  return QUICK_ACTIONS.filter(({ link }) => canFollow(link, access)).map(({ id, link, icon }) => ({ id, label: dht(`quick.${id}`), icon, link }));
}
