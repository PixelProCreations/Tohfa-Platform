/**
 * The shared admin "More" menu: one row table for every admin role, and the
 * pure rule that decides which rows a given user sees.
 *
 * The design (origin/tofhafarmfin-rbac AdminMoreMenuScreen) kept two row lists
 * and picked one by role name. Here there is one list, and each row is gated
 * by a docs/rbac.json code instead, so which rows a user sees follows the
 * permissions /auth/me returns rather than a role string baked into the app.
 * This only decides what is worth rendering; every screen behind a row is
 * authorised again on the server (root CLAUDE.md 2.1).
 *
 * No React and no react-native import, so the rule is unit-testable in plain
 * Node (tests/more_menu_rows.test.ts).
 */
import type { Can } from '../../permissions/can';
import type { TranslationKey } from '../../i18n';

export type MoreRowId =
  | 'farmers'
  | 'produce'
  | 'purchase_sales'
  | 'audit'
  | 'inputs'
  | 'pricing'
  | 'disputes'
  | 'allocation'
  | 'sales_orders'
  | 'customers'
  | 'reports'
  | 'workforce'
  | 'staff'
  | 'admin_accounts'
  | 'community'
  | 'zones'
  | 'market'
  | 'approvals'
  | 'switch_role'
  | 'notifications'
  | 'settings'
  | 'logout';

/**
 * - `code`: needs `can(code)`.
 * - `noCode`: the module has no rbac.json code yet. Fails closed: the row
 *   stays hidden even when a handler is passed, until a code is added here
 *   (a row with no server permission behind it would show to every role).
 * - `switchRole`: needs the host's `canSwitchRole` (it knows from /auth/me
 *   whether the user holds more than one role).
 * - `always`: settings and logout, which every signed-in admin gets.
 */
export type MoreRowGate =
  | { kind: 'code'; code: string }
  | { kind: 'noCode' }
  | { kind: 'switchRole' }
  | { kind: 'always' };

/**
 * The Super Admin More screen's sections (dashboard/SuperAdminMoreScreen.tsx):
 * a host that asks for the grouped layout draws the rows under these headers,
 * in this order. Grouping never changes which rows are visible.
 */
export type MoreGroupId = 'farmProduce' | 'salesMoney' | 'people' | 'system';

export interface MoreGroupDef {
  id: MoreGroupId;
  titleKey: TranslationKey;
}

export const MORE_GROUPS: readonly MoreGroupDef[] = [
  { id: 'farmProduce', titleKey: 'moreMenu.group.farmProduce' },
  { id: 'salesMoney', titleKey: 'moreMenu.group.salesMoney' },
  { id: 'people', titleKey: 'moreMenu.group.people' },
  { id: 'system', titleKey: 'moreMenu.group.system' },
];

export interface MoreRowDef {
  id: MoreRowId;
  labelKey: TranslationKey;
  gate: MoreRowGate;
  group: MoreGroupId;
}

const code = (c: string): MoreRowGate => ({ kind: 'code', code: c });

/** Display order: the design's Tohfa list, with its Farmer-Admin-only rows (Disputes, Switch Role) inserted. */
export const MORE_ROWS: readonly MoreRowDef[] = [
  { id: 'farmers', labelKey: 'moreMenu.row.farmers', gate: code('farmer.profile.view_all'), group: 'farmProduce' },
  { id: 'produce', labelKey: 'moreMenu.row.produce', gate: code('produce.calendar.view_consolidated'), group: 'farmProduce' },
  { id: 'purchase_sales', labelKey: 'moreMenu.row.purchase_sales', gate: code('purchase.order.view'), group: 'farmProduce' },
  { id: 'audit', labelKey: 'moreMenu.row.audit', gate: code('audit.view'), group: 'farmProduce' },
  { id: 'inputs', labelKey: 'moreMenu.row.inputs', gate: code('inputs.catalog.manage'), group: 'farmProduce' },
  { id: 'pricing', labelKey: 'moreMenu.row.pricing', gate: code('pricing.fair_price.view'), group: 'farmProduce' },
  { id: 'disputes', labelKey: 'moreMenu.row.disputes', gate: code('dispute.farmer.mediate'), group: 'farmProduce' },
  { id: 'allocation', labelKey: 'moreMenu.row.allocation', gate: code('allocation.dashboard.view'), group: 'salesMoney' },
  { id: 'sales_orders', labelKey: 'moreMenu.row.sales_orders', gate: code('order.list.view_all'), group: 'salesMoney' },
  { id: 'customers', labelKey: 'moreMenu.row.customers', gate: code('customer.list.view'), group: 'salesMoney' },
  { id: 'reports', labelKey: 'moreMenu.row.reports', gate: code('report.export.file'), group: 'system' },
  { id: 'workforce', labelKey: 'moreMenu.row.workforce', gate: { kind: 'noCode' }, group: 'people' },
  { id: 'staff', labelKey: 'moreMenu.row.staff', gate: code('admin.staff.list_view'), group: 'people' },
  // Admin accounts directory (dashboard/admin-accounts). role.definition.view is held by every
  // admin role; GET /admin/accounts accepts it (any-of with admin.staff.list_view).
  { id: 'admin_accounts', labelKey: 'moreMenu.row.admin_accounts', gate: code('role.definition.view'), group: 'people' },
  { id: 'community', labelKey: 'moreMenu.row.community', gate: code('farmer.learning.view'), group: 'people' },
  { id: 'zones', labelKey: 'moreMenu.row.zones', gate: code('zone.view'), group: 'farmProduce' },
  { id: 'market', labelKey: 'moreMenu.row.market', gate: code('market.schedule.manage'), group: 'farmProduce' },
  { id: 'approvals', labelKey: 'moreMenu.row.approvals', gate: code('admin.approvals.view'), group: 'system' },
  { id: 'switch_role', labelKey: 'moreMenu.row.switch_role', gate: { kind: 'switchRole' }, group: 'system' },
  { id: 'notifications', labelKey: 'moreMenu.row.notifications', gate: code('notification.own.view'), group: 'system' },
  { id: 'settings', labelKey: 'moreMenu.row.settings', gate: { kind: 'always' }, group: 'system' },
  { id: 'logout', labelKey: 'moreMenu.row.logout', gate: { kind: 'always' }, group: 'system' },
];

export type MoreRowHandlers = Partial<Record<MoreRowId, () => void>>;

export interface MoreRowVisibilityInput {
  /** Missing `can` denies every code-gated row (fail closed). */
  can?: Can | undefined;
  handlers: MoreRowHandlers;
  hiddenRows?: readonly MoreRowId[] | undefined;
  canSwitchRole?: boolean | undefined;
  onLogout?: (() => void) | undefined;
}

function hasOpener(id: MoreRowId, input: MoreRowVisibilityInput): boolean {
  const opener = id === 'logout' ? input.onLogout : input.handlers[id];
  return typeof opener === 'function';
}

function gatePasses(gate: MoreRowGate, input: MoreRowVisibilityInput): boolean {
  switch (gate.kind) {
    case 'code':
      return input.can ? input.can(gate.code) : false;
    case 'switchRole':
      return input.canSwitchRole === true;
    case 'always':
      return true;
    case 'noCode':
      return false;
  }
}

/**
 * The rows to render, in display order. A row shows when its gate passes
 * and the host did not hide it. No handler → the row is still shown; the
 * screen toasts "Not available yet" on press (owner rule: never hide a
 * design element just because its destination is not built yet).
 * Settings and Logout are always shown; Switch Role needs canSwitchRole.
 */
export function visibleMoreRows(input: MoreRowVisibilityInput): MoreRowId[] {
  const hidden = new Set(input.hiddenRows ?? []);
  return MORE_ROWS.filter((row) => {
    if (row.gate.kind === 'always') return true;
    // No `can` means /auth/me has not answered: nothing but settings and
    // logout, not even Switch Role, until it has.
    if (!input.can) return false;
    if (row.gate.kind === 'switchRole') return input.canSwitchRole === true && !hidden.has(row.id);
    return gatePasses(row.gate, input) && !hidden.has(row.id);
  }).map((row) => row.id);
}

/** True when the host supplied a real opener for this row. */
export function moreRowHasOpener(id: MoreRowId, input: MoreRowVisibilityInput): boolean {
  return hasOpener(id, input);
}

export interface MoreRowGroup {
  group: MoreGroupId;
  rows: MoreRowId[];
}

/** Visible rows split into MORE_GROUPS order, keeping each row's display order; empty groups are dropped. */
export function groupMoreRows(rows: readonly MoreRowId[]): MoreRowGroup[] {
  return MORE_GROUPS.map((g) => ({
    group: g.id,
    rows: rows.filter((id) => moreRowDef(id).group === g.id),
  })).filter((g) => g.rows.length > 0);
}

export function moreRowDef(id: MoreRowId): MoreRowDef {
  const row = MORE_ROWS.find((r) => r.id === id);
  if (!row) throw new Error(`Unknown More row: ${id}`);
  return row;
}
