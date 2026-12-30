/**
 * Pure navigation decisions App.tsx makes around the session: which screens
 * survive an auth failure, which screens start a fresh back stack, and where
 * "back" goes when the stack is empty. Kept out of App.tsx (which imports
 * react-native) so plain-Node vitest can pin them; see
 * ../tests/navigation_session.test.ts.
 */

/** The admin dashboards a signed-in admin lands on. */
const ADMIN_DASHBOARDS: readonly string[] = [
  'AdminMain',
  'SuperAdminDashboard',
  'TohfaAdminDashboard',
  'FarmerAdminDashboard',
  'MainWarehouseAdminDashboard',
  'SubWarehouseAdminDashboard',
];

/** Warehouse-admin routes: the same key test App.tsx uses to fetch warehouse permissions. */
export function isWarehouseAdminScreen(screen: string): boolean {
  return (
    screen.startsWith('SubWarehouse') ||
    screen.startsWith('MainWarehouse') ||
    screen.startsWith('Warehouse') ||
    screen === 'InterWarehouseTransfer' ||
    screen === 'InitiateNewTransfer'
  );
}

/** Admin roles whose AdminMain shell takes its `can` from App.tsx's warehouse permissions. */
const WAREHOUSE_SHELL_ROLES: readonly string[] = ['SUB_WH_ADMIN'];

/**
 * True when App.tsx must GET /auth/me for the warehouse permissions
 * (`warehouseCan`). That is every warehouse route AND the Sub warehouse shell,
 * which is rendered under 'AdminMain' with params.adminRole 'SUB_WH_ADMIN' and
 * gets `can={warehouseCan}`. Without the shell case the permissions were never
 * fetched while the admin stayed inside it, so `can` denied everything (bell
 * -> Notifications showed "not available"). The Main shell builds its own
 * `can` from its own useWarehousePermissions, so it is not listed. While this
 * is true App.tsx keeps retrying a failed fetch (useWarehousePermissions); a
 * failed fetch leaves `can` denying everything (dev builds aside: see
 * roles/admin/permissions/warehousePermissions.ts).
 */
export function shouldLoadWarehousePermissions(
  screen: string,
  params?: Readonly<Record<string, unknown>> | null,
): boolean {
  if (isWarehouseAdminScreen(screen)) return true;
  // The admin Returns & Refunds route gates wallet refund / reject on `warehouseCan`;
  // without this fetch `can` denies everything and both buttons stay disabled.
  if (screen === 'SalesReturnsRefunds') return true;
  const role = params?.['adminRole'];
  return screen === 'AdminMain' && typeof role === 'string' && WAREHOUSE_SHELL_ROLES.includes(role);
}

/**
 * Where App.tsx sends the user when the shared client's token refresh fails
 * (the session is dead: the client has already cleared the tokens).
 *
 * Admin dashboards and warehouse routes go to 'Login'; everything else goes to
 * 'Welcome', as it always did. These routes used to stay on screen instead
 * (commit 01a3de5), because the demo admin sign-in opened them before any
 * token existed and their first GET /auth/me 401'd mid-session. That sign-in
 * is gone: every admin login is awaited, so a failed refresh here is a real
 * expiry, and leaving the admin on a screen whose every call is refused only
 * hides it.
 */
export function authFailureTarget(screen: string): 'Login' | 'Welcome' {
  return ADMIN_DASHBOARDS.includes(screen) || isWarehouseAdminScreen(screen) ? 'Login' : 'Welcome';
}

/**
 * Screens that start a fresh back stack. 'AdminMain' (where sign-in lands) and
 * 'Login' (where sign-out lands) are here so back after signing in never pops
 * to the Login screen, and back after signing out never re-enters the session.
 */
export function resetsHistoryOn(screen: string): boolean {
  return (
    screen === 'Splash' ||
    screen === 'RoleSelection' ||
    screen === 'Welcome' ||
    screen === 'MainTabs' ||
    screen === 'AdminMain' ||
    screen === 'Login' ||
    // BR-142: reached right after a sign-in; nothing behind it may be popped
    // back into, or the user would skip creating their first password.
    screen === 'CreatePassword' ||
    // The post-login loaders (utils/postLogin.ts) and the customer app they
    // lead to: back from the dashboard never returns to a loader (which would
    // only bounce forward again) or to Login.
    screen === 'PostLoginLoading' ||
    screen === 'CustomerLoadingMarket' ||
    screen === 'CustomerMain'
  );
}

/**
 * Profile's "Farm & FMB" setup, in order: FMB Sketch -> (Save FMB) Field
 * Context -> (Save) Zones. Each step pushes the next, so Back steps through
 * them one at a time. Zones is the last step: its "Save Zones" must leave the
 * whole setup, not just pop one entry -- popping returned the farmer to Field
 * Context, whose Save sends them to Zones again (a Zones <-> Field Context
 * loop with no way forward but Back).
 */
export const FARM_SETUP_FLOW: readonly string[] = ['FMBSketch', 'FieldContext', 'Zones'];

/**
 * The farmer diary's "New Entry" flow. After saving, "Back to Diary Entries" leaves the whole flow (see
 * popPastFlow) and returns to the diary list the flow started from. Pushing the list again instead left the
 * "Entry Saved" screen in the history, so Back from the diary landed on it again.
 */
export const DIARY_ENTRY_FLOW: readonly string[] = [
  'NewFarmDiaryEntry',
  'NewFarmDiaryEntryStep2',
  'NewFarmDiaryEntryStep3',
  'NewFarmDiaryEntrySaved',
];

/**
 * Leaving a multi-screen flow: the newest history entry that is not one of
 * `flow`'s screens (where the user was before entering the flow) and the stack
 * below it. `target` is undefined when every entry belongs to the flow (or the
 * history is empty); the caller then falls back to emptyHistoryBackTarget.
 */
export function popPastFlow<T extends { screen: string }>(
  history: readonly T[],
  flow: readonly string[],
): { target: T | undefined; rest: T[] } {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const entry = history[i] as T;
    if (!flow.includes(entry.screen)) {
      return { target: entry, rest: history.slice(0, i) };
    }
  }
  return { target: undefined, rest: [] };
}

const AUTH_SCREENS: readonly string[] = [
  'Login',
  'Register',
  'Otp',
  'ForgotPassword',
  'ResetPassword',
  'PasswordChangedSuccess',
  'ApplicationStatus',
  'CustomerWelcome',
];

// CreatePassword is a root (BR-142): with an empty stack Android back leaves the
// app instead of falling through to MainTabs, which would skip the screen.
// The post-login loaders and CustomerMain start a fresh stack (resetsHistoryOn), so they are roots too: with an
// empty stack, back from CustomerMain leaves the app (as MainTabs does) instead of falling through to MainTabs.
const ROOT_SCREENS: readonly string[] = [
  'MainTabs',
  'Splash',
  'Welcome',
  'RoleSelection',
  'CreatePassword',
  'PostLoginLoading',
  'CustomerLoadingMarket',
  'CustomerMain',
  ...ADMIN_DASHBOARDS,
];

/**
 * Where back goes when the history stack is empty, or null to stay put. A
 * warehouse screen returns to its own dashboard rather than the farmer tabs.
 */
export function emptyHistoryBackTarget(screen: string): string | null {
  if (AUTH_SCREENS.includes(screen)) return 'Welcome';
  if (ROOT_SCREENS.includes(screen)) return null;
  if (screen.startsWith('MainWarehouse')) return 'MainWarehouseAdminDashboard';
  if (isWarehouseAdminScreen(screen)) return 'SubWarehouseAdminDashboard';
  return 'MainTabs';
}

/**
 * The history with its newest entry's params replaced, when that entry is
 * `screen` (otherwise unchanged). A screen that opens another uses it right
 * after navigate() to leave state for its own return (BR-294: the TOHFA
 * Calendar's month, chip and loaded lists), without changing navigate().
 */
export function withNewestEntryParams<T extends { screen: string; params?: Record<string, unknown> }>(
  history: readonly T[],
  screen: string,
  params: Record<string, unknown>,
): T[] {
  const last = history[history.length - 1];
  if (last === undefined || last.screen !== screen) return [...history];
  return [...history.slice(0, -1), { ...last, params }];
}
