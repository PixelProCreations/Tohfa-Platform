/**
 * Super Admin "Switch dashboard" (client bug: Super Admin had no way to open
 * the other admin dashboards). Which dashboards the signed-in admin may open
 * in view-as mode is decided by the docs/rbac.json codes each dashboard is
 * built on, never by a role name: an admin holding every code of a dashboard
 * can open it (Super Admin holds all of them).
 *
 * View-as is a UI convenience only. Every request still carries the signed-in
 * admin's own token and is authorized server-side against that admin's own
 * permissions and scope (root CLAUDE.md 2.1); nothing is impersonated, so no
 * new permission or route is needed.
 *
 * React-free so tests/dashboard_switch.test.ts covers it in plain Node.
 */
import type { Can } from '../../../permissions/can';
import type { TranslationKey } from '../../../i18n';

export type SwitchableDashboard = 'TOHFA' | 'FARMER_ADMIN' | 'MAIN_WH' | 'SUB_WH';

export interface DashboardOption {
  id: SwitchableDashboard;
  title: TranslationKey;
  subtitle: TranslationKey;
  /** Every code must be held. */
  codes: readonly string[];
  /** The Sub Warehouse dashboard runs inside one warehouse: the admin picks it first. */
  needsWarehouse: boolean;
}

export const DASHBOARD_OPTIONS: readonly DashboardOption[] = [
  {
    id: 'TOHFA',
    title: 'dashboardSwitch.option.TOHFA.title',
    subtitle: 'dashboardSwitch.option.TOHFA.subtitle',
    // Approves farmers and sees every warehouse.
    codes: ['farmer.application.approve', 'warehouse.all.view'],
    needsWarehouse: false,
  },
  {
    id: 'FARMER_ADMIN',
    title: 'dashboardSwitch.option.FARMER_ADMIN.title',
    subtitle: 'dashboardSwitch.option.FARMER_ADMIN.subtitle',
    codes: ['farmer.application.view', 'farmer.profile.view_all'],
    needsWarehouse: false,
  },
  {
    id: 'MAIN_WH',
    title: 'dashboardSwitch.option.MAIN_WH.title',
    subtitle: 'dashboardSwitch.option.MAIN_WH.subtitle',
    codes: ['warehouse.all.view'],
    needsWarehouse: false,
  },
  {
    id: 'SUB_WH',
    title: 'dashboardSwitch.option.SUB_WH.title',
    subtitle: 'dashboardSwitch.option.SUB_WH.subtitle',
    // warehouse.all.view lists the warehouses to pick from; warehouse.own.view is the dashboard's own read.
    codes: ['warehouse.all.view', 'warehouse.own.view'],
    needsWarehouse: true,
  },
];

/** The dashboards this admin may open, in menu order. */
export function switchableDashboards(can: Can | undefined): DashboardOption[] {
  if (can === undefined) return [];
  return DASHBOARD_OPTIONS.filter((option) => option.codes.every((code) => can(code)));
}

/** The warehouse a Sub Warehouse view runs in. */
export interface ViewAsWarehouse {
  warehouseId: string;
  warehouseName: string;
}

export type ViewAsTarget =
  | { dashboard: Exclude<SwitchableDashboard, 'SUB_WH'> }
  | { dashboard: 'SUB_WH'; warehouse: ViewAsWarehouse };

/** Only active SUB warehouses can host the Sub Warehouse dashboard. */
export function subWarehouseChoices<T extends { type: string; isActive: boolean }>(options: readonly T[]): T[] {
  return options.filter((o) => o.type === 'SUB' && o.isActive);
}

/** The banner text key of a view-as session. */
export function viewAsBannerTitle(target: ViewAsTarget): TranslationKey {
  return DASHBOARD_OPTIONS.find((o) => o.id === target.dashboard)?.title ?? 'dashboardSwitch.title';
}
