/**
 * AdminAccountsFlow back stack after a successful write (PR #206 review).
 *
 * CreateAdminAccountScreen used to call onSuccess (the flow's toDirectory) AND
 * then onBack (the flow's back). `back` read the stack length from its render
 * closure, so it popped one more entry than was left and emptied the stack:
 *   A. create from the directory, then open a detail and press Back -> the
 *      whole module closed (the host's onBack ran);
 *   B. Staff list admin row (module opened at a detail), edit zones, save ->
 *      the empty stack fell back to a detail with no account: "Not available".
 *
 * The real CreateAdminAccountScreen runs here (it is the screen that drives the
 * navigation); the other module screens are stubs exposing their nav props.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  BackHandler: { addEventListener: vi.fn(() => ({ remove: () => undefined })) },
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o['ios'] ?? o['default'] },
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  buildThemeForRole: () => ({}),
  EmptyState: 'EmptyState',
  SkeletonScreen: 'SkeletonScreen',
  ThemeProvider: 'ThemeProvider',
}));

const api = vi.hoisted(() => ({
  createAdminAccount: vi.fn(),
  setFarmerAdminZones: vi.fn(),
}));
vi.mock('../api/adminAccounts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createAdminAccount: api.createAdminAccount,
  setFarmerAdminZones: api.setFarmerAdminZones,
}));

const ZONE_OOTY = '55555555-5555-4555-8555-555555555555';
const ZONE_KOTA = '66666666-6666-4666-8666-666666666666';
vi.mock('../api/zonesHooks', () => ({
  useAdminZones: () => ({
    zones: [
      { id: ZONE_OOTY, code: 'ZONE-OOTY', shortCode: 'OOT', name: 'Ooty', isActive: true },
      { id: ZONE_KOTA, code: 'ZONE-KOTA', shortCode: 'KOT', name: 'Kotagiri', isActive: true },
    ],
    isLoading: false,
    error: null,
    refresh: vi.fn(),
    isRefreshing: false,
  }),
}));
vi.mock('../screens/warehouse/shared/useWarehouseOptions', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useWarehouseOptions: () => ({ options: [], isLoading: false, error: null, refresh: vi.fn() }),
}));
vi.mock('../screens/dashboard/admin-accounts/useAccountActor', () => ({
  useAccountActor: () => ({ me: undefined, roles: [], rolesLoading: false, rolesAvailable: false }),
}));

// Stub screens: a TouchableOpacity per navigation prop, labelled `stub:<prop>`.
type NavProps = Record<string, unknown> & { admin?: { id?: string; fullName?: string } };
function stubScreen(name: string) {
  return function Stub(props: NavProps) {
    const buttons = Object.entries(props)
      .filter(([, value]) => typeof value === 'function')
      .map(([prop, fn]) =>
        React.createElement(
          'TouchableOpacity',
          // A detail hands back the account it shows; the directory hands back a stub row.
          { key: prop, onPress: () => (fn as (arg?: unknown) => void)(props.admin ?? STUB_ADMIN) },
          React.createElement('Text', null, `stub:${prop}`),
        ),
      );
    return React.createElement('View', null, React.createElement('Text', null, `screen:${name}`), ...buttons);
  };
}
const STUB_ADMIN = vi.hoisted(() => ({
  id: '88888888-8888-4888-8888-888888888888',
  fullName: 'Ravi P',
  mobile: '',
  role: 'SW' as const,
  status: 'ACTIVE' as const,
}));
vi.mock('../screens/dashboard/ManageAdminsScreen', () => ({ ManageAdminsScreen: stubScreen('directory') }));
vi.mock('../screens/dashboard/AdminDetailProfileScreen', () => ({ AdminDetailProfileScreen: stubScreen('detail') }));
vi.mock('../screens/dashboard/AdminPermissionsMatrixScreen', () => ({ AdminPermissionsMatrixScreen: stubScreen('matrix') }));
vi.mock('../screens/dashboard/AdminActivityLogsScreen', () => ({ AdminActivityLogsScreen: stubScreen('activity') }));
vi.mock('../screens/dashboard/AdminRequestsApprovalScreen', () => ({ AdminRequestsApprovalScreen: stubScreen('requests') }));

import { AdminAccountsFlow } from '../screens/dashboard/admin-accounts/AdminAccountsFlow';
import type { AdminAccountData } from '../screens/dashboard/CreateAdminAccountScreen';
import { makeCan } from '../permissions/can';
import { t } from '../i18n';

const USER_ID = '33333333-3333-4333-8333-333333333333';
const TARGET_ID = '44444444-4444-4444-8444-444444444444';
const SUPER = makeCan([
  'admin.staff.list_view',
  'admin.super_admin.create',
  'admin.tohfa_admin.create',
  'admin.farmer_admin.create',
  'admin.main_wh_admin.create',
  'admin.sub_wh_admin.create',
  'admin.farmer_admin.assign_zones',
  'admin.account.disable',
  'warehouse.all.view',
  'zone.view',
]);

const FARMER_ADMIN: AdminAccountData = {
  id: TARGET_ID,
  fullName: 'Selvi K',
  mobile: '',
  role: 'FA',
  status: 'ACTIVE',
  roleCodes: ['FARMER_ADMIN'],
  zoneIds: [ZONE_OOTY],
};

function textOf(node: ReactTestInstance): string[] {
  return node.findAll((n) => String(n.type) === 'Text').flatMap((n) => {
    const c = n.props['children'] as unknown;
    return typeof c === 'string' ? [c] : Array.isArray(c) ? [c.filter((x) => typeof x === 'string').join('')] : [];
  });
}

function allText(tree: renderer.ReactTestRenderer): string {
  return textOf(tree.root).join(' | ');
}

function button(tree: renderer.ReactTestRenderer, label: string): ReactTestInstance {
  const hit = tree.root
    .findAll((n) => String(n.type) === 'TouchableOpacity' && textOf(n).includes(label))
    .filter((n) => n.findAll((c) => c !== n && String(c.type) === 'TouchableOpacity').length === 0)[0];
  expect(hit, `button "${label}"`).toBeDefined();
  return hit!;
}

async function press(tree: renderer.ReactTestRenderer, label: string): Promise<void> {
  const btn = button(tree, label);
  await act(async () => {
    (btn.props['onPress'] as () => void)();
  });
  // TanStack batches observer notifications on a timer; let it fire.
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  });
}

function typeInto(tree: renderer.ReactTestRenderer, index: number, value: string) {
  const inputs = tree.root.findAll((n) => String(n.type) === 'TextInput');
  act(() => (inputs[index]!.props['onChangeText'] as (v: string) => void)(value));
}

function mountFlow(props: Partial<React.ComponentProps<typeof AdminAccountsFlow>> & { onBack: () => void }) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } });
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <QueryClientProvider client={client}>
        <AdminAccountsFlow can={SUPER} {...props} />
      </QueryClientProvider>,
    );
  });
  return tree;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('AdminAccountsFlow: a successful write takes exactly one navigation step', () => {
  it('A: after creating an admin from the directory, Back from a detail returns to the directory, not out of the module', async () => {
    api.createAdminAccount.mockResolvedValue({ userId: USER_ID, adminCode: 'ADM-007', fullName: 'Meena V', role: 'TOHFA_ADMIN', status: 'ACTIVE', zoneIds: [], assignedAt: 'x' });
    const hostBack = vi.fn();
    const tree = mountFlow({ onBack: hostBack, initialScreen: 'directory' });

    await press(tree, 'stub:onCreateNew');
    await press(tree, t('adminAccountCreate.role.TA'));
    typeInto(tree, 0, 'Meena V');
    typeInto(tree, 1, '9876543210');
    await press(tree, t('adminAccountCreate.action.create'));
    await press(tree, t('adminAccountCreate.created.done'));
    expect(allText(tree)).toContain('screen:directory');

    await press(tree, 'stub:onViewAdminDetail');
    expect(allText(tree)).toContain('screen:detail');
    await press(tree, 'stub:onBack');

    expect(hostBack).not.toHaveBeenCalled();
    expect(allText(tree)).toContain('screen:directory');
  });

  it('B: opened at an account (Staff list admin row), saving zones returns to that detail, never "Not available"', async () => {
    api.setFarmerAdminZones.mockResolvedValue({ userId: TARGET_ID, zoneIds: [ZONE_OOTY, ZONE_KOTA] });
    const hostBack = vi.fn();
    const tree = mountFlow({ onBack: hostBack, initialScreen: 'detail', initialAdmin: FARMER_ADMIN, ownsHardwareBack: true });

    expect(allText(tree)).toContain('screen:detail');
    await press(tree, 'stub:onEdit');
    await press(tree, 'Kotagiri');
    await press(tree, t('adminAccountCreate.action.save'));
    expect(api.setFarmerAdminZones).toHaveBeenCalledWith(TARGET_ID, [ZONE_OOTY, ZONE_KOTA]);

    const unavailable = tree.root.findAll((n) => n.props['title'] === t('adminAccounts.flow.unavailable.title'));
    expect(unavailable).toHaveLength(0);
    expect(allText(tree)).toContain('screen:detail');
    expect(hostBack).not.toHaveBeenCalled();
  });
});
