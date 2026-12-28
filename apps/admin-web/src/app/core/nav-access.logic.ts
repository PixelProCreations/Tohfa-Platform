/** Any-of permission checks for routes and nav items (no Angular, so plain-Node tests cover it). */

export interface NavAccess {
  permission: string;
  /** Codes that open the same screen on their own, for a screen with two independent halves. */
  orPermissions?: readonly string[];
}

export function navPermissions(route: NavAccess): readonly string[] {
  return [route.permission, ...(route.orPermissions ?? [])];
}

export function canAny(codes: readonly string[], can: (code: string) => boolean): boolean {
  return codes.some((code) => can(code));
}

/** Inventory ledger entry points: the mobile Ledger tab opens for either code (own- or all-warehouse). */
export const LEDGER_ACCESS = {
  permission: 'inventory.stock_ledger.view_own',
  orPermissions: ['inventory.stock_ledger.view_all'],
} as const satisfies NavAccess;

/** Purchase & Sales: purchase orders (`purchase.order.view`) and sales orders (`order.list.view_all`) are separate halves. */
export const PURCHASES_ACCESS = {
  permission: 'purchase.order.view',
  orPermissions: ['order.list.view_all'],
} as const satisfies NavAccess;

/** Warehouse capacity reads: all-warehouse admins (`all`) or a Sub Warehouse Admin on their own warehouse (`own`). */
export const WAREHOUSE_READ_ACCESS = {
  permission: 'warehouse.all.view',
  orPermissions: ['warehouse.own.view'],
} as const satisfies NavAccess;
