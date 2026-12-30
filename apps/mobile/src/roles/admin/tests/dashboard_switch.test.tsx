/**
 * Super Admin "Switch dashboard" (client bug: no way to open the other admin
 * dashboards). Pins:
 *   - which dashboards are offered comes from rbac codes, never a role name;
 *   - the picker opens TOHFA / Farmer Admin / Main Warehouse directly, and the
 *     Sub Warehouse dashboard only after choosing an active SUB warehouse;
 *   - the view-as host renders the chosen dashboard under a banner whose Exit returns;
 *   - the Super Admin More menu draws the row only when a dashboard is available.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

const back = vi.hoisted(() => ({ listeners: [] as (() => boolean)[] }));
vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: {
    addEventListener: (_e: string, fn: () => boolean) => {
      back.listeners.push(fn);
      return { remove: () => void back.listeners.splice(back.listeners.indexOf(fn), 1) };
    },
  },
  Modal: 'Modal',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  buildThemeForRole: () => ({}),
  EmptyState: 'EmptyState',
  SkeletonScreen: 'SkeletonScreen',
  ThemeProvider: 'ThemeProvider',
}));
const wh = vi.hoisted(() => ({ useWarehouseOptions: vi.fn() }));
vi.mock('../screens/warehouse/shared/useWarehouseOptions', () => wh);
function stub(name: string) {
  return (props: Record<string, unknown>) => React.createElement(name, props);
}
vi.mock('../screens/dashboard/TohfaAdminDashboardScreen', () => ({ TohfaAdminDashboardScreen: stub('TohfaDash') }));
vi.mock('../screens/dashboard/FarmerAdminDashboardScreen', () => ({ FarmerAdminDashboardScreen: stub('FarmerAdminDash') }));
vi.mock('../screens/dashboard/MainWarehouseAdminDashboardScreen', () => ({ MainWarehouseAdminDashboardScreen: stub('MainDash') }));
vi.mock('../screens/dashboard/SubWarehouseAdminDashboardScreen', () => ({ SubWarehouseAdminDashboardScreen: stub('SubDash') }));
vi.mock('../components', () => ({ AdminConfirmDialog: stub('ConfirmDialog') }));

import { makeCan } from '../permissions/can';
import { t } from '../i18n';
import {
  DASHBOARD_OPTIONS,
  subWarehouseChoices,
  switchableDashboards,
} from '../screens/dashboard/dashboard-switch/dashboardSwitchModel';
import { DashboardSwitcherScreen } from '../screens/dashboard/dashboard-switch/DashboardSwitcherScreen';
import { DashboardViewAsHost } from '../screens/dashboard/dashboard-switch/DashboardViewAsHost';
import { SuperAdminMoreScreen } from '../screens/dashboard/SuperAdminMoreScreen';

const ALL_CODES = [...new Set(DASHBOARD_OPTIONS.flatMap((o) => o.codes))];
const SA = makeCan(ALL_CODES);

const MAIN = { warehouseId: 'w-main', warehouseName: 'Ooty Main', warehouseCode: 'WH-OOTY', type: 'MAIN', city: null, isActive: true };
const SUB = { warehouseId: 'w-sub', warehouseName: 'Coonoor Sub', warehouseCode: 'WH-COON', type: 'SUB', city: null, isActive: true };
const SUB_OFF = { ...SUB, warehouseId: 'w-off', isActive: false };

function render(el: React.ReactElement): ReactTestInstance {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(el);
  });
  return tree.root;
}
const byId = (root: ReactTestInstance, id: string) => root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const press = (root: ReactTestInstance, id: string) =>
  act(() => {
    (byId(root, id)[0]!.props.onPress as () => void)();
  });

/** What Android does: newest listener first, until one handles it; false closes the app. */
const phoneBack = (): boolean => {
  let handled = false;
  act(() => {
    handled = [...back.listeners].reverse().some((fn) => fn());
  });
  return handled;
};

beforeEach(() => {
  vi.clearAllMocks();
  back.listeners.length = 0;
  wh.useWarehouseOptions.mockReturnValue({ options: [MAIN, SUB, SUB_OFF], isLoading: false, error: null, refresh: vi.fn() });
});

describe('switchableDashboards', () => {
  it('a Super Admin (every code) gets all four dashboards', () => {
    expect(switchableDashboards(SA).map((o) => o.id)).toEqual(['TOHFA', 'FARMER_ADMIN', 'MAIN_WH', 'SUB_WH']);
  });
  it('codes decide, not a role: farmer-only codes offer only the Farmer Admin dashboard; none offers nothing', () => {
    expect(switchableDashboards(makeCan(['farmer.application.view', 'farmer.profile.view_all'])).map((o) => o.id)).toEqual(['FARMER_ADMIN']);
    expect(switchableDashboards(makeCan([]))).toEqual([]);
    expect(switchableDashboards(undefined)).toEqual([]);
  });
  it('only active SUB warehouses host the Sub Warehouse dashboard', () => {
    expect(subWarehouseChoices([MAIN, SUB, SUB_OFF])).toEqual([SUB]);
  });
  it('the model never compares a role string', () => {
    const src = fs.readFileSync(path.join(__dirname, '../screens/dashboard/dashboard-switch/dashboardSwitchModel.ts'), 'utf8');
    expect(src).not.toMatch(/===\s*'(SUPER_ADMIN|TOHFA_ADMIN|FARMER_ADMIN|MAIN_WH_ADMIN|SUB_WH_ADMIN)'/);
  });
});

describe('DashboardSwitcherScreen', () => {
  it('opens TOHFA / Farmer Admin / Main Warehouse directly', () => {
    const onSelect = vi.fn();
    const root = render(<DashboardSwitcherScreen can={SA} onBack={vi.fn()} onSelect={onSelect} />);
    press(root, 'dashboardSwitch.option.TOHFA');
    press(root, 'dashboardSwitch.option.FARMER_ADMIN');
    press(root, 'dashboardSwitch.option.MAIN_WH');
    expect(onSelect.mock.calls.map((c) => c[0])).toEqual([{ dashboard: 'TOHFA' }, { dashboard: 'FARMER_ADMIN' }, { dashboard: 'MAIN_WH' }]);
  });

  it('Sub Warehouse first lists the active sub warehouses, then opens the chosen one', () => {
    const onSelect = vi.fn();
    const root = render(<DashboardSwitcherScreen can={SA} onBack={vi.fn()} onSelect={onSelect} />);
    press(root, 'dashboardSwitch.option.SUB_WH');
    expect(onSelect).not.toHaveBeenCalled();
    expect(byId(root, 'dashboardSwitch.warehouse.w-main')).toHaveLength(0);
    expect(byId(root, 'dashboardSwitch.warehouse.w-off')).toHaveLength(0);
    press(root, 'dashboardSwitch.warehouse.w-sub');
    expect(onSelect).toHaveBeenCalledWith({ dashboard: 'SUB_WH', warehouse: { warehouseId: 'w-sub', warehouseName: 'Coonoor Sub' } });
  });

  it('an admin with no dashboard codes sees the empty state, no options', () => {
    const root = render(<DashboardSwitcherScreen can={makeCan([])} onBack={vi.fn()} onSelect={vi.fn()} />);
    expect(byId(root, 'dashboardSwitch.option.TOHFA')).toHaveLength(0);
  });
});

describe('DashboardViewAsHost', () => {
  it.each([
    { dashboard: 'TOHFA' as const },
    { dashboard: 'FARMER_ADMIN' as const },
    { dashboard: 'MAIN_WH' as const },
    { dashboard: 'SUB_WH' as const, warehouse: { warehouseId: 'w-sub', warehouseName: 'Coonoor Sub' } },
  ])('phone Back on the Home of $dashboard returns to the Super Admin, like Exit', (target) => {
    const onExit = vi.fn();
    render(<DashboardViewAsHost target={target} can={SA} onExit={onExit} onSignOut={vi.fn()} />);
    expect(phoneBack()).toBe(true);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('phone Back belongs to the dashboard first: a page open inside it closes before the session ends', () => {
    const onExit = vi.fn();
    render(<DashboardViewAsHost target={{ dashboard: 'TOHFA' }} can={SA} onExit={onExit} onSignOut={vi.fn()} />);
    let pageOpen = true;
    // The real dashboards register from inside the host, so after its own listener.
    back.listeners.push(() => {
      const handled = pageOpen;
      pageOpen = false;
      return handled;
    });
    expect(phoneBack()).toBe(true);
    expect(onExit).not.toHaveBeenCalled();
    expect(phoneBack()).toBe(true);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('renders the chosen dashboard under a banner; Exit returns', () => {
    const onExit = vi.fn();
    const root = render(<DashboardViewAsHost target={{ dashboard: 'MAIN_WH' }} can={SA} onExit={onExit} onSignOut={vi.fn()} />);
    expect(root.findAllByType('MainDash' as never)).toHaveLength(1);
    press(root, 'dashboardSwitch.exit');
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('the Sub Warehouse dashboard gets the chosen warehouse as its scope and the admin can', () => {
    const root = render(
      <DashboardViewAsHost
        target={{ dashboard: 'SUB_WH', warehouse: { warehouseId: 'w-sub', warehouseName: 'Coonoor Sub' } }}
        can={SA}
        onExit={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );
    const sub = root.findByType('SubDash' as never);
    expect(sub.props.scope).toEqual({ warehouseId: 'w-sub', warehouseName: 'Coonoor Sub' });
    expect(sub.props.can).toBe(SA);
  });
});

describe('Super Admin More menu', () => {
  it('draws "Switch dashboard" when a dashboard is available and the host handles it', () => {
    const onSwitchDashboard = vi.fn();
    const root = render(<SuperAdminMoreScreen can={SA} onSwitchDashboard={onSwitchDashboard} />);
    press(root, 'moreMenu.row.switch_dashboard');
    expect(onSwitchDashboard).toHaveBeenCalledTimes(1);
    expect(root.findAll((n) => n.props.accessibilityLabel === t('dashboardSwitch.menuRow')).length).toBeGreaterThan(0);
  });
  it('no row without a dashboard code or without a host handler', () => {
    expect(byId(render(<SuperAdminMoreScreen can={makeCan([])} onSwitchDashboard={vi.fn()} />), 'moreMenu.row.switch_dashboard')).toHaveLength(0);
    expect(byId(render(<SuperAdminMoreScreen can={SA} />), 'moreMenu.row.switch_dashboard')).toHaveLength(0);
  });
});
