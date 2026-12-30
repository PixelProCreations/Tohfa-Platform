/**
 * TohfaOperationsOverviewScreen (screens/tohfa-home/): the dedicated
 * "Operations overview" opened from the Home tab's Operations summary.
 *
 * Client bug: pressing Operations summary on the Home opened the Inventory
 * tab. The design (origin/tofhafarmfin-rbac AdminOperationsOverviewScreen,
 * `viewMode === 'overview'`) is a dedicated overview of farmers, produce,
 * audits, purchases and warehouses. Its figures were fixtures; here every
 * figure comes from the live data the Home already loads
 * (useTohfaHomeData), and a figure with no source shows the dash.
 *
 * Each section's link is drawn only when its callback is passed AND `can`
 * grants its docs/rbac.json code; a missing `can` grants nothing.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import type { Can } from '../permissions/can';
import type { TohfaHomeLiveData } from '../screens/tohfa-home/tohfaHomeLogic';

const backHandlers: Array<() => boolean> = [];

vi.mock('react-native', () => ({
  Alert: { alert: vi.fn() },
  BackHandler: {
    addEventListener: vi.fn((_event: string, handler: () => boolean) => {
      backHandlers.push(handler);
      return {
        remove: () => {
          const i = backHandlers.indexOf(handler);
          if (i >= 0) backHandlers.splice(i, 1);
        },
      };
    }),
  },
  Modal: 'Modal',
  TextInput: 'TextInput',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  RefreshControl: 'RefreshControl',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Defs: 'Defs',
  G: 'G',
  Line: 'Line',
  LinearGradient: 'LinearGradient',
  Path: 'Path',
  Polyline: 'Polyline',
  Rect: 'Rect',
  Stop: 'Stop',
}));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));

const hookState: { data: TohfaHomeLiveData; refresh: ReturnType<typeof vi.fn> } = {
  data: {},
  refresh: vi.fn(),
};
vi.mock('../screens/tohfa-home/useTohfaHomeData', () => ({
  useTohfaHomeData: vi.fn(() => hookState),
}));

import { useTohfaHomeData } from '../screens/tohfa-home/useTohfaHomeData';
import {
  TohfaOperationsOverviewScreen,
  type TohfaOperationsOverviewProps,
} from '../screens/tohfa-home/TohfaOperationsOverviewScreen';
import {
  TOHFA_OPS_OVERVIEW_LINKS,
  tohfaOpsOverviewLinkHandler,
  tohfaOpsOverviewSections,
  type TohfaOpsOverviewLink,
} from '../screens/tohfa-home/tohfaOpsOverviewLogic';
import { t } from '../i18n';

const ADMIN = path.join(__dirname, '..');
const DASH = '—';
const NOW = new Date('2026-11-11T04:30:00Z');

const LIVE: TohfaHomeLiveData = {
  farmerSummary: {
    totalFarmers: 42,
    pendingApplications: 7,
    activeFarmers: 35,
    deactivatedFarmers: 2,
    inactiveFarmers: 5,
    expiredCertifications: 1,
    activeSubscriptions: 30,
    approvalInbox: 3,
    zones: [],
  },
  pendingListingsCount: 9,
  activeAuditsCount: 4,
  transferDiscrepancyCount: 2,
  warehousesTotal: 3,
  warehouses: [
    { id: 'wh-1', code: 'WH-OOTY', name: 'Ooty Main', type: 'MAIN', city: 'Ooty' },
    { id: 'wh-2', code: 'WH-CNR', name: 'Coonoor Sub', type: 'SUB', city: 'Coonoor' },
  ] as unknown as TohfaHomeLiveData['warehouses'],
  lastUpdatedAt: new Date('2026-11-11T04:29:00Z'),
};

const LINKS: Array<{ link: TohfaOpsOverviewLink; callback: keyof TohfaOperationsOverviewProps; code: string }> = [
  { link: 'farmers', callback: 'onOpenFarmers', code: 'farmer.profile.view_all' },
  { link: 'applications', callback: 'onOpenPendingApplications', code: 'farmer.application.view' },
  { link: 'produce', callback: 'onOpenProduceListings', code: 'listing.queue.view_pending' },
  { link: 'audits', callback: 'onOpenAudits', code: 'audit.view' },
  { link: 'purchases', callback: 'onOpenPurchaseOrders', code: 'purchase.order.view' },
  { link: 'warehouses', callback: 'onOpenWarehouses', code: 'warehouse.all.view' },
];

const ALL: Can = () => true;
const NONE: Can = () => false;

function allCallbacks() {
  return {
    onOpenFarmers: vi.fn(),
    onOpenPendingApplications: vi.fn(),
    onOpenProduceListings: vi.fn(),
    onOpenAudits: vi.fn(),
    onOpenPurchaseOrders: vi.fn(),
    onOpenWarehouses: vi.fn(),
  };
}

function mount(props: Partial<TohfaOperationsOverviewProps>) {
  const full = { now: NOW, onBack: vi.fn(), ...props } as TohfaOperationsOverviewProps;
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<TohfaOperationsOverviewScreen {...full} />);
  });
  return { tree, props: full };
}

function allText(tree: renderer.ReactTestRenderer): string {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => [n.props.children].flat().join(''))
    .join('|');
}

function byTestId(tree: renderer.ReactTestRenderer, id: string) {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}

beforeEach(() => {
  hookState.data = {};
  hookState.refresh = vi.fn();
  backHandlers.length = 0;
});

afterEach(() => {
  vi.clearAllMocks();
});

// ─── Pure logic ─────────────────────────────────────────────────────────────

describe('tohfaOpsOverviewLogic', () => {
  it('every link maps to its callback and docs/rbac.json code', () => {
    const rbac = fs.readFileSync(path.join(ADMIN, '../../../../../docs/rbac.json'), 'utf8');
    for (const { link, callback, code } of LINKS) {
      expect(TOHFA_OPS_OVERVIEW_LINKS[link]).toEqual({ callback, code });
      expect(rbac, code).toContain(`"${code}"`);
    }
  });

  it('a link handler needs both the callback and the permission; missing can fails closed', () => {
    const cbs = allCallbacks();
    for (const { link, callback, code } of LINKS) {
      expect(tohfaOpsOverviewLinkHandler(link, ALL, cbs)).toBe(cbs[callback as keyof typeof cbs]);
      expect(tohfaOpsOverviewLinkHandler(link, undefined, cbs)).toBeUndefined();
      expect(tohfaOpsOverviewLinkHandler(link, NONE, cbs)).toBeUndefined();
      expect(tohfaOpsOverviewLinkHandler(link, (c) => c === code, {})).toBeUndefined();
      expect(tohfaOpsOverviewLinkHandler(link, (c) => c === code, cbs)).toBe(cbs[callback as keyof typeof cbs]);
    }
  });

  it('sections carry live figures', () => {
    const sections = tohfaOpsOverviewSections(LIVE);
    expect(sections.map((s) => s.id)).toEqual(['farmers', 'produce', 'audits', 'purchases', 'warehouses']);
    const values = Object.fromEntries(sections.map((s) => [s.id, s.rows.map((r) => r.value)]));
    expect(values['farmers']).toEqual(['35 / 42', '5 / 2', '7', '1']);
    expect(values['produce']).toEqual(['9']);
    expect(values['audits']).toEqual(['4']);
    expect(values['purchases']).toEqual([DASH]);
    expect(values['warehouses']).toEqual(['3', '2']);
  });

  it('with no data every figure is the dash; nothing is invented', () => {
    for (const section of tohfaOpsOverviewSections({})) {
      for (const row of section.rows) expect(row.value, `${section.id}: ${row.label}`).toBe(DASH);
    }
  });
});

// ─── Screen ─────────────────────────────────────────────────────────────────

describe('TohfaOperationsOverviewScreen', () => {
  it('loads data through useTohfaHomeData with the given can', () => {
    mount({ can: ALL });
    expect(useTohfaHomeData).toHaveBeenCalled();
    const call = vi.mocked(useTohfaHomeData).mock.calls[0]!;
    expect(call[0]).toBe(ALL);
    expect(call[1]).toBe('30d');
  });

  it('renders the title and every live figure', () => {
    hookState.data = LIVE;
    const { tree } = mount({ can: ALL });
    const text = allText(tree);
    expect(text).toContain(t('tohfaHome.opsOverview.title'));
    for (const v of ['35 / 42', '5 / 2', '9', '4', '3']) expect(text).toContain(v);
    expect(text).toContain('Ooty Main');
    expect(text).toContain('Coonoor Sub');
    expect(byTestId(tree, 'home.warehouse.row.wh-1')).toHaveLength(1);
  });

  it('renders the dash for every figure with no data, and the warehouse empty state', () => {
    const { tree } = mount({ can: ALL });
    const values = tree.root
      .findAll((n) => (n.type as unknown) === 'Text' && n.props.testID === 'home.summary.value')
      .map((n) => [n.props.children].flat().join(''));
    expect(values.length).toBeGreaterThanOrEqual(9);
    for (const v of values) expect(v).toBe(DASH);
    expect(allText(tree)).toContain(t('tohfaHome.opsOverview.warehouses.empty'));
  });

  it('each View link calls its callback', () => {
    hookState.data = LIVE;
    const cbs = allCallbacks();
    const { tree } = mount({ can: ALL, ...cbs });
    for (const { link, callback } of LINKS) {
      const nodes = byTestId(tree, `opsOverview.open.${link}`);
      expect(nodes, link).toHaveLength(1);
      act(() => nodes[0]!.props.onPress());
      expect(cbs[callback as keyof typeof cbs], link).toHaveBeenCalledTimes(1);
    }
  });

  it('links are hidden without permission (and with no can at all)', () => {
    hookState.data = LIVE;
    for (const can of [undefined, NONE]) {
      const { tree } = mount({ can, ...allCallbacks() });
      for (const { link } of LINKS) expect(byTestId(tree, `opsOverview.open.${link}`), link).toHaveLength(0);
    }
  });

  it('each link needs its own permission code', () => {
    hookState.data = LIVE;
    for (const { link, code } of LINKS) {
      const { tree } = mount({ can: (c) => c === code, ...allCallbacks() });
      for (const other of LINKS) {
        expect(byTestId(tree, `opsOverview.open.${other.link}`), `${code} -> ${other.link}`).toHaveLength(
          other.link === link ? 1 : 0,
        );
      }
    }
  });

  it('links are hidden without a callback even with permission', () => {
    hookState.data = LIVE;
    const { tree } = mount({ can: ALL });
    for (const { link } of LINKS) expect(byTestId(tree, `opsOverview.open.${link}`), link).toHaveLength(0);
  });

  it('back button and the Android hardware back call onBack', () => {
    const { tree, props } = mount({ can: ALL });
    const back = byTestId(tree, 'opsOverview.back');
    expect(back).toHaveLength(1);
    act(() => back[0]!.props.onPress());
    expect(props.onBack).toHaveBeenCalledTimes(1);
    expect(backHandlers).toHaveLength(1);
    let handled = false;
    act(() => {
      handled = backHandlers[0]!();
    });
    expect(handled).toBe(true);
    expect(props.onBack).toHaveBeenCalledTimes(2);
    act(() => tree.unmount());
    expect(backHandlers).toHaveLength(0);
  });

  it('pull-to-refresh calls the data hook refresh', () => {
    const { tree } = mount({ can: ALL });
    const scroll = tree.root.findAll((n) => (n.type as unknown) === 'ScrollView');
    expect(scroll).toHaveLength(1);
    const rc = scroll[0]!.props.refreshControl as React.ReactElement<{ onRefresh: () => void }>;
    expect(rc.type).toBe('RefreshControl');
    act(() => rc.props.onRefresh());
    expect(hookState.refresh).toHaveBeenCalledTimes(1);
  });
});
