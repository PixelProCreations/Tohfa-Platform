/**
 * CreateAdminAccountScreen (Super Admin > Admins) is wired to the server.
 * It used to alert "Account Updated" / "Status Updated" and show a made-up
 * temporary password without calling anything. Pins, with react-test-renderer
 * against mocked API modules:
 *   - Create calls POST /admin/accounts (SA / TA) or POST /admin/sub-warehouse-admins (SW)
 *     with E.164 mobile, and shows the credentials modal only after the call resolved;
 *   - a failed create shows the error and never the success modal or onSuccess;
 *   - Disable calls POST /admin/accounts/{id}/disable after confirmation; a failure
 *     never raises "Account Disabled";
 *   - the only edit route is PUT /admin/accounts/{id}/zones for a Farmer Admin
 *     (BR-113); any other target keeps Save Changes disabled and sends nothing;
 *     there is no re-enable route (BR-110), so a disabled account shows a note,
 *     never a Reactivate action;
 *   - a role the caller has no `admin.*.create` code for is not offered; FA is
 *     created with exactly one zone from GET /admin/zones (BR-112), or not at
 *     all when the caller cannot read zones; MW goes to /admin/accounts.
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
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));

const api = vi.hoisted(() => ({
  createAdminAccount: vi.fn(),
  disableAdminAccount: vi.fn(),
  setFarmerAdminZones: vi.fn(),
  createSubAdmin: vi.fn(),
}));
vi.mock('../api/adminAccounts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createAdminAccount: api.createAdminAccount,
  disableAdminAccount: api.disableAdminAccount,
  setFarmerAdminZones: api.setFarmerAdminZones,
}));

const ZONE_OOTY = '55555555-5555-4555-8555-555555555555';
const ZONE_KOTA = '66666666-6666-4666-8666-666666666666';
const ZONE_OLD = '77777777-7777-4777-8777-777777777777';
const zonesHook = vi.hoisted(() => ({ calls: [] as { enabled?: boolean | undefined }[] }));
vi.mock('../api/zonesHooks', () => ({
  useAdminZones: (options: { enabled?: boolean | undefined } = {}) => {
    zonesHook.calls.push(options);
    return {
      zones:
        options.enabled === false
          ? undefined
          : [
              { id: ZONE_OOTY, code: 'ZONE-OOTY', shortCode: 'OOT', name: 'Ooty', isActive: true },
              { id: ZONE_KOTA, code: 'ZONE-KOTA', shortCode: 'KOT', name: 'Kotagiri', isActive: true },
              { id: ZONE_OLD, code: 'ZONE-OLD', shortCode: 'OLD', name: 'Old Zone', isActive: false },
            ],
      isLoading: false,
      error: null,
      refresh: vi.fn(),
      isRefreshing: false,
    };
  },
}));
vi.mock('../api/subAdmins', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createSubAdmin: api.createSubAdmin,
}));

const SUB_WH = '22222222-2222-4222-8222-222222222222';
vi.mock('../screens/warehouse/shared/useWarehouseOptions', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useWarehouseOptions: () => ({
    options: [
      { warehouseId: SUB_WH, warehouseName: 'Coonoor Sub', warehouseCode: 'WH-COON', type: 'SUB', city: null, isActive: true },
    ],
    isLoading: false,
    error: null,
    refresh: vi.fn(),
  }),
}));

import { Alert } from 'react-native';
import { CreateAdminAccountScreen, type AdminAccountData } from '../screens/dashboard/CreateAdminAccountScreen';
import { ApiError } from '../../../shell/api/client';
import { makeCan } from '../permissions/can';
import { t } from '../i18n';

const USER_ID = '33333333-3333-4333-8333-333333333333';
const TARGET_ID = '44444444-4444-4444-8444-444444444444';
const SUPER = makeCan([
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
// TOHFA_ADMIN-like: FA and SW only, conditional disable, may assign Farmer Admin zones.
const TOHFA = makeCan([
  'admin.farmer_admin.create',
  'admin.sub_wh_admin.create',
  'admin.farmer_admin.assign_zones',
  'admin.account.disable',
  'warehouse.all.view',
  'zone.view',
]);

const ROLE = {
  SA: t('adminAccountCreate.role.SA'),
  TA: t('adminAccountCreate.role.TA'),
  FA: t('adminAccountCreate.role.FA'),
  MW: t('adminAccountCreate.role.MW'),
  SW: t('adminAccountCreate.role.SW'),
};
const CREATE = t('adminAccountCreate.action.create');
const SAVE = t('adminAccountCreate.action.save');
const DISABLE = t('adminAccountCreate.action.disable');
const DONE = t('adminAccountCreate.created.done');

const alertMock = vi.mocked(Alert.alert);

function problem(code: string, status: number): ApiError {
  return new ApiError({ type: 'about:blank', title: code, status, code, correlationId: 'c' } as never);
}

function mount(props: Partial<React.ComponentProps<typeof CreateAdminAccountScreen>> = {}): renderer.ReactTestRenderer {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } });
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <QueryClientProvider client={client}>
        <CreateAdminAccountScreen can={SUPER} onBack={vi.fn()} {...props} />
      </QueryClientProvider>,
    );
  });
  return tree;
}

function textOf(node: ReactTestInstance): string[] {
  return node.findAll((n) => String(n.type) === 'Text').flatMap((n) => {
    const c = n.props['children'] as unknown;
    return typeof c === 'string' ? [c] : Array.isArray(c) ? [c.filter((x) => typeof x === 'string').join('')] : [];
  });
}

/** The innermost TouchableOpacity that has `label` as a Text. */
function findButton(tree: renderer.ReactTestRenderer, label: string): ReactTestInstance | undefined {
  return tree.root
    .findAll((n) => String(n.type) === 'TouchableOpacity' && textOf(n).includes(label))
    .filter((n) => n.findAll((c) => c !== n && String(c.type) === 'TouchableOpacity').length === 0)[0];
}

function button(tree: renderer.ReactTestRenderer, label: string): ReactTestInstance {
  const hit = findButton(tree, label);
  expect(hit, `button "${label}"`).toBeDefined();
  return hit!;
}

async function press(btn: ReactTestInstance): Promise<void> {
  await act(async () => {
    (btn.props['onPress'] as () => void)();
  });
  await flush();
}

/** TanStack batches observer notifications on a timer; let it fire. */
async function flush(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  });
}

function type(tree: renderer.ReactTestRenderer, index: 0 | 1, value: string) {
  const inputs = tree.root.findAll((n) => String(n.type) === 'TextInput');
  act(() => (inputs[index]!.props['onChangeText'] as (v: string) => void)(value));
}

function allText(tree: renderer.ReactTestRenderer): string {
  return textOf(tree.root).join(' | ');
}

beforeEach(() => {
  vi.clearAllMocks();
  zonesHook.calls.length = 0;
});

describe('Create: reaches the server, success only after a 2xx', () => {
  it('POSTs the role, trimmed name and E.164 mobile to /admin/accounts, then shows the real admin code', async () => {
    api.createAdminAccount.mockResolvedValue({ userId: USER_ID, adminCode: 'ADM-007', fullName: 'Meena V', role: 'TOHFA_ADMIN', status: 'ACTIVE', zoneIds: [], assignedAt: 'x' });
    const onSuccess = vi.fn();
    const tree = mount({ onSuccess });
    await press(button(tree, ROLE.TA));
    type(tree, 0, '  Meena V ');
    type(tree, 1, '98765 43210');
    await press(button(tree, CREATE));

    expect(api.createAdminAccount).toHaveBeenCalledTimes(1);
    expect(api.createAdminAccount).toHaveBeenCalledWith({ role: 'TOHFA_ADMIN', fullName: 'Meena V', mobile: '+919876543210' });
    expect(api.createSubAdmin).not.toHaveBeenCalled();
    expect(allText(tree)).toContain('ADM-007');
    const modal = tree.root.findAll((n) => String(n.type) === 'Modal').find((m) => m.props['visible'] === true);
    expect(modal).toBeDefined();
    // The host is told only when the user leaves the modal, with the server's id.
    expect(onSuccess).not.toHaveBeenCalled();
    await press(button(tree, DONE));
    expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({ id: USER_ID, role: 'TA', status: 'ACTIVE' }));
  });

  it('BR-112: the credentials modal never shows or implies a password: no temporary password, no SMS, only Forgot Password', async () => {
    api.createAdminAccount.mockResolvedValue({ userId: USER_ID, adminCode: 'ADM-007', fullName: 'Meena V', role: 'TOHFA_ADMIN', status: 'ACTIVE', zoneIds: [], assignedAt: 'x' });
    const tree = mount();
    await press(button(tree, ROLE.TA));
    type(tree, 0, 'Meena V');
    type(tree, 1, '9876543210');
    await press(button(tree, CREATE));
    const text = allText(tree);
    expect(text).toContain(t('adminAccount.created.notice'));
    expect(text).not.toMatch(/Tohfa@|temporary password|SMS sent|password sent/i);
    // The role is the translated label, not a bare code.
    expect(text).toContain(t('adminAccount.created.subtitle', { name: 'Meena V', role: ROLE.TA }));
  });

  it('BR-81: SW is created through POST /admin/sub-warehouse-admins with the chosen warehouse uuid', async () => {
    api.createSubAdmin.mockResolvedValue({ userId: USER_ID, adminCode: 'ADM-008', fullName: 'Ravi', status: 'ACTIVE', warehouseId: SUB_WH, assignedAt: 'x' });
    const tree = mount();
    await press(button(tree, ROLE.SW));
    type(tree, 0, 'Ravi');
    type(tree, 1, '9876543210');
    await press(button(tree, t('adminAccount.warehouse.placeholder')));
    await press(button(tree, 'Coonoor Sub'));
    await press(button(tree, CREATE));
    expect(api.createSubAdmin).toHaveBeenCalledWith({ fullName: 'Ravi', mobile: '+919876543210', warehouseId: SUB_WH });
    expect(api.createAdminAccount).not.toHaveBeenCalled();
    expect(allText(tree)).toContain('ADM-008');
  });

  it('BR-28: MW is offered to a Super Admin and POSTs MAIN_WH_ADMIN to /admin/accounts with no zone or warehouse', async () => {
    api.createAdminAccount.mockResolvedValue({ userId: USER_ID, adminCode: 'ADM-009', fullName: 'Kumar', role: 'MAIN_WH_ADMIN', status: 'ACTIVE', zoneIds: [], assignedAt: 'x' });
    const tree = mount();
    await press(button(tree, ROLE.MW));
    expect(allText(tree)).toContain(t('adminAccountCreate.mw.note'));
    type(tree, 0, 'Kumar');
    type(tree, 1, '9876543210');
    await press(button(tree, CREATE));
    expect(api.createAdminAccount).toHaveBeenCalledWith({ role: 'MAIN_WH_ADMIN', fullName: 'Kumar', mobile: '+919876543210' });
    expect(api.createSubAdmin).not.toHaveBeenCalled();
    expect(allText(tree)).toContain('ADM-009');
  });

  it('BR-112: FA is created with exactly the one active zone picked from GET /admin/zones', async () => {
    api.createAdminAccount.mockResolvedValue({ userId: USER_ID, adminCode: 'ADM-010', fullName: 'Selvi', role: 'FARMER_ADMIN', status: 'ACTIVE', zoneIds: [ZONE_KOTA], assignedAt: 'x' });
    const tree = mount();
    await press(button(tree, ROLE.FA));
    expect(zonesHook.calls.some((c) => c.enabled === true)).toBe(true);
    // Only active zones are offered.
    expect(findButton(tree, 'Old Zone')).toBeUndefined();
    type(tree, 0, 'Selvi');
    type(tree, 1, '9876543210');
    // Without a zone nothing is sent.
    await press(button(tree, CREATE));
    expect(api.createAdminAccount).not.toHaveBeenCalled();
    expect(alertMock).toHaveBeenCalledWith(t('adminAccount.validation.title'), t('adminAccountCreate.validation.zone'));
    await press(button(tree, 'Ooty'));
    await press(button(tree, 'Kotagiri')); // single select: the second pick replaces the first
    await press(button(tree, CREATE));
    expect(api.createAdminAccount).toHaveBeenCalledTimes(1);
    expect(api.createAdminAccount).toHaveBeenCalledWith({ role: 'FARMER_ADMIN', fullName: 'Selvi', mobile: '+919876543210', zoneId: ZONE_KOTA });
  });

  it('does NOT report success when the create fails: shows the error, no credentials modal, no onSuccess', async () => {
    api.createAdminAccount.mockRejectedValue(problem('CONFLICT', 409));
    const onSuccess = vi.fn();
    const tree = mount({ onSuccess });
    await press(button(tree, ROLE.TA));
    type(tree, 0, 'Meena V');
    type(tree, 1, '9876543210');
    await press(button(tree, CREATE));

    expect(api.createAdminAccount).toHaveBeenCalledTimes(1);
    expect(allText(tree)).toContain(t('adminAccount.error.conflict'));
    const open = tree.root.findAll((n) => String(n.type) === 'Modal' && n.props['visible'] === true);
    expect(open).toHaveLength(0);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(alertMock).not.toHaveBeenCalled();
  });

  it('a network failure also shows an error and no success', async () => {
    api.createAdminAccount.mockRejectedValue(new Error('boom'));
    const tree = mount();
    await press(button(tree, ROLE.TA));
    type(tree, 0, 'Meena V');
    type(tree, 1, '9876543210');
    await press(button(tree, CREATE));
    expect(allText(tree)).toContain(t('admin.error.generic'));
    expect(tree.root.findAll((n) => String(n.type) === 'Modal' && n.props['visible'] === true)).toHaveLength(0);
  });

  it('a short mobile number is refused locally and nothing is sent', async () => {
    const tree = mount();
    await press(button(tree, ROLE.TA));
    type(tree, 0, 'Meena V');
    type(tree, 1, '12345');
    await press(button(tree, CREATE));
    expect(api.createAdminAccount).not.toHaveBeenCalled();
    expect(alertMock).toHaveBeenCalledWith(t('adminAccount.validation.title'), t('adminAccount.validation.mobile'));
  });
});

describe('Create: only roles the caller may grant, and only what the server can accept', () => {
  it('BR-28: a caller without admin.super_admin.create cannot pick SA, TA or MW: disabled and nothing is sent', async () => {
    const tree = mount({ can: TOHFA });
    const sa = button(tree, ROLE.SA);
    expect(sa.props['accessibilityState']).toMatchObject({ disabled: true });
    await press(sa);
    expect(alertMock).toHaveBeenCalledWith(t('adminAccount.restricted.title'), t('adminAccount.restricted.body'));
    expect(button(tree, ROLE.TA).props['accessibilityState']).toMatchObject({ disabled: true });
    expect(button(tree, ROLE.MW).props['accessibilityState']).toMatchObject({ disabled: true });
    expect(button(tree, ROLE.FA).props['accessibilityState']).toMatchObject({ disabled: false });
    expect(button(tree, ROLE.SW).props['accessibilityState']).toMatchObject({ disabled: false });
  });

  it('BR-28: with no permissions at all (fail closed) no role is available and Create is disabled', () => {
    const tree = mount({ can: makeCan([]) });
    for (const r of Object.values(ROLE)) {
      expect(button(tree, r).props['accessibilityState']).toMatchObject({ disabled: true });
    }
    expect(button(tree, CREATE).props['disabled']).toBe(true);
  });

  it('BR-112: FA without zone.view cannot be sent: Create stays visible but disabled, with the reason, and sends nothing', async () => {
    const tree = mount({ can: makeCan(['admin.farmer_admin.create']) });
    await press(button(tree, ROLE.FA));
    const create = button(tree, CREATE);
    expect(create.props['disabled']).toBe(true);
    expect(allText(tree)).toContain(t('adminAccountCreate.zones.noPermission'));
    // The zone list is never requested without zone.view.
    expect(zonesHook.calls.every((c) => c.enabled === false)).toBe(true);
    type(tree, 0, 'Meena V');
    type(tree, 1, '9876543210');
    await press(create);
    expect(api.createAdminAccount).not.toHaveBeenCalled();
  });
});

const EXISTING: AdminAccountData = {
  id: TARGET_ID,
  fullName: 'Prakash Velu',
  mobile: '9843055122',
  role: 'SW',
  warehouse: 'Coonoor Sub',
  status: 'ACTIVE',
  roleCodes: ['SUB_WH_ADMIN'],
};

describe('Manage (edit): Disable reaches the server, no fabricated success', () => {
  function confirmDisable(): void {
    const call = alertMock.mock.calls.find((c) => c[0] === t('adminAccount.disable.confirmTitle'));
    expect(call, 'confirmation alert').toBeDefined();
    const buttons = call![2] as { text: string; onPress?: () => void }[];
    buttons.find((b) => b.text === t('adminAccount.disable.confirmAction'))!.onPress!();
  }

  it('BR-110: asks first, then POSTs /admin/accounts/{id}/disable and only then raises "Account Disabled"; no Reactivate follows', async () => {
    api.disableAdminAccount.mockResolvedValue({ id: TARGET_ID, fullName: 'Prakash Velu', status: 'DISABLED', roles: ['SUB_WH_ADMIN'], disabledAt: 'x', disabledBy: USER_ID, disabledReason: null });
    const tree = mount({ initialData: EXISTING, canDisableTarget: true });
    await press(button(tree, DISABLE));
    expect(api.disableAdminAccount).not.toHaveBeenCalled(); // cancel must be possible
    expect(alertMock).not.toHaveBeenCalledWith(t('adminAccount.disable.doneTitle'), expect.anything());
    await act(async () => confirmDisable());
    await flush();
    expect(api.disableAdminAccount).toHaveBeenCalledTimes(1);
    expect(api.disableAdminAccount).toHaveBeenCalledWith(TARGET_ID);
    expect(alertMock).toHaveBeenCalledWith(t('adminAccount.disable.doneTitle'), t('adminAccount.disable.doneBody', { name: 'Prakash Velu' }));
    // The server's status drives the screen: there is no re-enable route, so no action at all, only the note.
    expect(findButton(tree, DISABLE)).toBeUndefined();
    expect(allText(tree)).not.toMatch(/Reactivate/);
    expect(allText(tree)).toContain(t('adminAccount.reactivate.unavailable'));
  });

  it('does NOT report "Status Updated" / "Account Disabled" when the disable fails, and the account stays active', async () => {
    api.disableAdminAccount.mockRejectedValue(problem('FORBIDDEN', 403));
    const tree = mount({ initialData: EXISTING, canDisableTarget: true });
    await press(button(tree, DISABLE));
    await act(async () => confirmDisable());
    await flush();
    expect(api.disableAdminAccount).toHaveBeenCalledTimes(1);
    expect(alertMock).not.toHaveBeenCalledWith(t('adminAccount.disable.doneTitle'), expect.anything());
    expect(alertMock).not.toHaveBeenCalledWith('Status Updated', expect.anything());
    expect(allText(tree)).toContain(t('admin.error.FORBIDDEN'));
    expect(textOf(tree.root)).toContain(DISABLE);
  });

  it('a 409 on disable is the last-Super-Admin message, not the create-conflict one', async () => {
    api.disableAdminAccount.mockRejectedValue(problem('CONFLICT', 409));
    const tree = mount({ initialData: EXISTING, canDisableTarget: true });
    await press(button(tree, DISABLE));
    await act(async () => confirmDisable());
    await flush();
    expect(allText(tree)).toContain(t('adminAccount.error.lastSuperAdmin'));
  });

  it('BR-110: without a caller decision (canDisableTarget undefined) Disable is hidden: fail closed', () => {
    const tree = mount({ initialData: EXISTING });
    expect(findButton(tree, DISABLE)).toBeUndefined();
  });

  it('BR-110: canDisableTarget false, or no admin.account.disable grant, shows the reason and no action', () => {
    const denied = mount({ initialData: EXISTING, canDisableTarget: false });
    expect(findButton(denied, DISABLE)).toBeUndefined();
    expect(allText(denied)).toContain(t('adminAccountCreate.disable.notAllowed'));
    const noGrant = mount({ initialData: EXISTING, canDisableTarget: true, can: makeCan([]) });
    expect(findButton(noGrant, DISABLE)).toBeUndefined();
    expect(allText(noGrant)).toContain(t('adminAccountCreate.disable.notAllowed'));
    expect(api.disableAdminAccount).not.toHaveBeenCalled();
  });

  it('BR-110: an already DISABLED account shows the no-re-enable note, never a Reactivate action', () => {
    const tree = mount({ initialData: { ...EXISTING, status: 'DISABLED' }, canDisableTarget: true });
    expect(findButton(tree, DISABLE)).toBeUndefined();
    expect(allText(tree)).not.toMatch(/Reactivate/);
    expect(allText(tree)).toContain(t('adminAccount.reactivate.unavailable'));
  });
});

describe('Manage (edit): only a Farmer Admin\'s zones can be saved', () => {
  it('a non-Farmer-Admin target: Save Changes is disabled with the honest note, never "Account Updated", sends nothing', async () => {
    const tree = mount({ initialData: EXISTING });
    const save = button(tree, SAVE);
    expect(save.props['disabled']).toBe(true);
    expect(allText(tree)).toContain(t('adminAccountCreate.edit.readOnlyNote'));
    await press(save);
    expect(api.createAdminAccount).not.toHaveBeenCalled();
    expect(api.createSubAdmin).not.toHaveBeenCalled();
    expect(api.setFarmerAdminZones).not.toHaveBeenCalled();
    expect(alertMock).not.toHaveBeenCalledWith('Account Updated', expect.anything());
  });

  const FARMER_ADMIN: AdminAccountData = {
    id: TARGET_ID,
    fullName: 'Selvi K',
    mobile: '',
    role: 'FA',
    status: 'ACTIVE',
    roleCodes: ['FARMER_ADMIN'],
    zoneIds: [ZONE_OOTY],
  };

  it('BR-113: name, mobile and role are read-only; adding a zone PUTs the whole set, success only after it resolves', async () => {
    api.setFarmerAdminZones.mockResolvedValue({ userId: TARGET_ID, zoneIds: [ZONE_OOTY, ZONE_KOTA] });
    const onSuccess = vi.fn();
    const onBack = vi.fn();
    const tree = mount({ initialData: FARMER_ADMIN, can: TOHFA, onSuccess, onBack });
    const inputs = tree.root.findAll((n) => String(n.type) === 'TextInput');
    expect(inputs.every((i) => i.props['editable'] === false)).toBe(true);
    expect(allText(tree)).toContain(t('adminAccountCreate.edit.readOnlyNote'));
    expect(button(tree, SAVE).props['disabled']).toBe(false);
    await press(button(tree, 'Kotagiri'));
    await press(button(tree, SAVE));
    expect(api.setFarmerAdminZones).toHaveBeenCalledTimes(1);
    expect(api.setFarmerAdminZones).toHaveBeenCalledWith(TARGET_ID, [ZONE_OOTY, ZONE_KOTA]);
    expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({ id: TARGET_ID, zoneIds: [ZONE_OOTY, ZONE_KOTA] }));
    // One navigation step: onSuccess moves the host's stack, so onBack must not pop it again.
    expect(onBack).not.toHaveBeenCalled();
  });

  it('BR-113: an empty selection is refused locally with the reason and nothing is sent', async () => {
    const tree = mount({ initialData: FARMER_ADMIN });
    await press(button(tree, 'Ooty')); // deselect the only zone
    await press(button(tree, SAVE));
    expect(api.setFarmerAdminZones).not.toHaveBeenCalled();
    expect(alertMock).toHaveBeenCalledWith(t('adminAccount.validation.title'), t('adminAccountCreate.validation.zonesEmpty'));
  });

  it('BR-113: an unchanged set is not sent and says "no changes"', async () => {
    const onSuccess = vi.fn();
    const tree = mount({ initialData: FARMER_ADMIN, onSuccess });
    await press(button(tree, SAVE));
    expect(api.setFarmerAdminZones).not.toHaveBeenCalled();
    expect(alertMock).toHaveBeenCalledWith(t('adminAccountCreate.zones.unchangedTitle'), t('adminAccountCreate.zones.unchangedBody'));
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('BR-113: a failed PUT shows the error and never success', async () => {
    api.setFarmerAdminZones.mockRejectedValue(problem('VALIDATION_FAILED', 422));
    const onSuccess = vi.fn();
    const tree = mount({ initialData: FARMER_ADMIN, onSuccess });
    await press(button(tree, 'Kotagiri'));
    await press(button(tree, SAVE));
    expect(api.setFarmerAdminZones).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(alertMock).not.toHaveBeenCalledWith(t('adminAccountCreate.zones.doneTitle'), expect.anything());
    expect(allText(tree)).toContain(t('admin.error.VALIDATION_FAILED'));
  });

  it('BR-113: without admin.farmer_admin.assign_zones the Farmer Admin is read-only too', async () => {
    const tree = mount({ initialData: FARMER_ADMIN, can: makeCan(['admin.account.disable', 'zone.view']) });
    const save = button(tree, SAVE);
    expect(save.props['disabled']).toBe(true);
    expect(findButton(tree, 'Kotagiri')).toBeUndefined();
    await press(save);
    expect(api.setFarmerAdminZones).not.toHaveBeenCalled();
  });

  it('BR-113: a bound zone that is no longer active stays listed so it can be removed', async () => {
    api.setFarmerAdminZones.mockResolvedValue({ userId: TARGET_ID, zoneIds: [ZONE_OOTY] });
    const tree = mount({ initialData: { ...FARMER_ADMIN, zoneIds: [ZONE_OOTY, ZONE_OLD] } });
    await press(button(tree, t('adminAccountCreate.zones.inactive', { name: 'Old Zone' })));
    await press(button(tree, SAVE));
    expect(api.setFarmerAdminZones).toHaveBeenCalledWith(TARGET_ID, [ZONE_OOTY]);
  });
});
