/**
 * Super Admin > Farmers Management Quick Access (client bug 7): "Farm Records"
 * and "Verification & Compliance" open their screens, every action on them
 * opens the screen its label names, Android back returns to the overview, and
 * both lists can load past the first page of farmers.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

const back = vi.hoisted(() => ({ listeners: [] as Array<() => boolean> }));
vi.mock('react-native', () => ({
  BackHandler: {
    addEventListener: (_e: string, fn: () => boolean) => {
      back.listeners.push(fn);
      return { remove: () => (back.listeners = back.listeners.filter((l) => l !== fn)) };
    },
  },
  Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o['ios'] ?? o['default'] },
  StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView', Icon: 'Icon', buildThemeForRole: () => ({}) }));

const hooks = vi.hoisted(() => ({ useFarmerList: vi.fn() }));
vi.mock('../api/farmerHooks', () => ({ useFarmerList: hooks.useFarmerList }));

function stub(name: string) {
  return (props: Record<string, unknown>) => React.createElement(name, props);
}
vi.mock('../screens/farmers/AdminAllFarmersScreen', () => ({ AdminAllFarmersScreen: stub('AllFarmers') }));
vi.mock('../screens/farmers/allFarmersMappers', () => ({ toDesignFarmerItem: (x: unknown) => x }));
vi.mock('../screens/farmers/AdminFarmerDetailScreen', () => ({ AdminFarmerDetailScreen: stub('FarmerDetail') }));
vi.mock('../screens/farmers/AdminFarmMapScreen', () => ({ AdminFarmMapScreen: stub('FarmMap') }));
vi.mock('../screens/farmers/AdminRatingScorecardScreen', () => ({ AdminRatingScorecardScreen: stub('Scorecard') }));
vi.mock('../screens/farmers/AdminEditRatingCategoriesScreen', () => ({ AdminEditRatingCategoriesScreen: stub('EditCategories') }));
vi.mock('../screens/farmers/AdminEditFarmerScreen', () => ({ AdminEditFarmerScreen: stub('EditFarmer') }));
vi.mock('../screens/certifications/AdminComplianceTiersScreen', () => ({ AdminComplianceTiersScreen: stub('ComplianceTiers') }));
vi.mock('../screens/certifications/AdminCertVerificationScreen', () => ({ AdminCertVerificationScreen: stub('CertVerification') }));
vi.mock('../screens/audits/AuditDetailRecordScreen', () => ({ AuditDetailRecordScreen: stub('AuditRecord') }));
vi.mock('../screens/audits/FarmerAuditHistoryScreen', () => ({ FarmerAuditHistoryScreen: stub('AuditHistory') }));
vi.mock('../screens/registration/AdminApplicationRejectScreen', () => ({ AdminApplicationRejectScreen: stub('ApplicationReject') }));
vi.mock('../screens/registration/AdminApplicationDetailScreen', () => ({ AdminApplicationDetailScreen: stub('ApplicationDetail') }));
vi.mock('../screens/farmers/SuperAdminVerificationComplianceScreen', () => ({ SuperAdminVerificationComplianceScreen: stub('Compliance') }));
vi.mock('../screens/farmers/SuperAdminFarmRecordsListScreen', () => ({ SuperAdminFarmRecordsListScreen: stub('RecordsList') }));
vi.mock('../screens/farmers/FarmerBankAccountDetailsScreen', () => ({ FarmerBankAccountDetailsScreen: stub('BankDetails') }));
vi.mock('../screens/farmers/FarmerPayoutDetailScreen', () => ({ FarmerPayoutDetailScreen: stub('PayoutDetail') }));

import { FarmerManagementFlow } from '../screens/farmers/FarmerManagementFlow';
import { makeCan } from '../permissions/can';

const FARMER = { id: '33333333-3333-4333-8333-333333333333', code: 'TOHFA-F-2026-0042', name: 'Lakshmi Devi', status: 'ACTIVE' };
const loadMore = vi.fn();

function mount(): ReactTestInstance {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<FarmerManagementFlow can={makeCan([])} role="SUPER_ADMIN" />);
  });
  return tree.root;
}
const press = (node: ReactTestInstance, prop: string, ...args: unknown[]) =>
  act(() => {
    (node.props[prop] as (...a: unknown[]) => void)(...args);
  });
/** What Android back does: the most recently added listener first, until one handles it. */
function hardwareBack(): boolean {
  let handled = false;
  act(() => {
    for (const l of [...back.listeners].reverse()) if (l()) { handled = true; break; }
  });
  return handled;
}

beforeEach(() => {
  vi.clearAllMocks();
  back.listeners = [];
  hooks.useFarmerList.mockReturnValue({ items: [FARMER], isLoading: false, error: null, refresh: vi.fn(), hasMore: true, loadMore });
});

describe('Quick Access: Farm Records', () => {
  it('opens the farm records list of the live farmers, and it can load the next page', () => {
    const root = mount();
    press(root.findByType('AllFarmers' as never), 'onOpenFarmRecords');
    const list = root.findByType('RecordsList' as never);
    expect(list.props.farmers).toEqual([FARMER]);
    expect(list.props.hasMore).toBe(true);
    press(list, 'onLoadMore');
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  it('a record opens that farmer on the Farmer Records tab; back returns to the list', () => {
    const root = mount();
    press(root.findByType('AllFarmers' as never), 'onOpenFarmRecords');
    press(root.findByType('RecordsList' as never), 'onSelectRecord', FARMER);
    const detail = root.findByType('FarmerDetail' as never);
    expect(detail.props.initialTab).toBe('Farmer Records');
    press(detail, 'onBack');
    root.findByType('RecordsList' as never);
  });

  it('Android back on the list returns to the Farmers overview instead of leaving the flow', () => {
    const root = mount();
    press(root.findByType('AllFarmers' as never), 'onOpenFarmRecords');
    expect(hardwareBack()).toBe(true);
    root.findByType('AllFarmers' as never);
    // At the overview the press falls through to the host.
    expect(hardwareBack()).toBe(false);
  });
});

describe('Quick Access: Verification & Compliance', () => {
  const C_FARMER = { id: FARMER.id, name: FARMER.name } as never;

  it('opens the compliance screen with the live rows, and it can load the next page', () => {
    const root = mount();
    press(root.findByType('AllFarmers' as never), 'onOpenVerificationCompliance');
    const screen = root.findByType('Compliance' as never);
    expect(screen.props.farmers).toEqual([FARMER]);
    expect(screen.props.hasMore).toBe(true);
    press(screen, 'onLoadMore');
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  it('"View Audit Record" opens the farmer audit records (not the Farmer Records tab); a record opens its detail; back returns', () => {
    const root = mount();
    press(root.findByType('AllFarmers' as never), 'onOpenVerificationCompliance');
    press(root.findByType('Compliance' as never), 'onViewAuditRecord', C_FARMER);
    expect(root.findAllByType('FarmerDetail' as never)).toHaveLength(0);
    const history = root.findByType('AuditHistory' as never);
    expect(history.props.farmerId).toBe(FARMER.id);
    press(history, 'onSelectAuditRecord', { id: 'a1', title: 'Q3' });
    const record = root.findByType('AuditRecord' as never);
    press(record, 'onBack');
    press(root.findByType('AuditHistory' as never), 'onBack');
    root.findByType('Compliance' as never);
  });

  it('"View Compliance" opens the farmer on the verification (KYC) tab; back returns to compliance', () => {
    const root = mount();
    press(root.findByType('AllFarmers' as never), 'onOpenVerificationCompliance');
    press(root.findByType('Compliance' as never), 'onViewCompliance', C_FARMER);
    const detail = root.findByType('FarmerDetail' as never);
    expect(detail.props.initialTab).toBe('Verification & Compliance');
    // The detail owns its back (its own BackHandler calls onBack); the flow must not pre-empt it.
    expect(hardwareBack()).toBe(false);
    press(detail, 'onBack');
    root.findByType('Compliance' as never);
    expect(hardwareBack()).toBe(true);
    root.findByType('AllFarmers' as never);
  });
});

describe('Quick Access labels', () => {
  it('come from the i18n catalogue, not literals', () => {
    const src = fs.readFileSync(path.join(__dirname, '../screens/farmers/AdminAllFarmersScreen.tsx'), 'utf8');
    expect(src).toContain("t('superAdmin.farmersManagement.farmRecords')");
    expect(src).toContain("t('superAdmin.farmersManagement.verificationCompliance')");
    expect(src).toContain("t('superAdmin.farmersManagement.quickAccess')");
  });
});
