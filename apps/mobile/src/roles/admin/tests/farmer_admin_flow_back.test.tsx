/**
 * Back inside the flows the Farmer Admin Home opens, with the flows real and
 * their screens stubbed: the first screen hands over to the host, a deeper
 * screen steps back inside the flow, and header and hardware back agree.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const h = vi.hoisted(() => {
  const listeners: (() => boolean)[] = [];
  const stub = (name: string) => {
    const C = (_props: Record<string, unknown>) => null;
    C.displayName = name;
    return C;
  };
  return { listeners, stub };
});
vi.mock('react-native', () => ({
  BackHandler: {
    addEventListener: (_e: string, fn: () => boolean) => {
      h.listeners.push(fn);
      return { remove: () => void h.listeners.splice(h.listeners.indexOf(fn), 1) };
    },
  },
}));

vi.mock('../screens/produce/CropDataScreen', () => ({ CropDataScreen: h.stub('CropDataScreen') }));
vi.mock('../screens/produce/AddCropTypeScreen', () => ({ AddCropTypeScreen: h.stub('AddCropTypeScreen') }));
vi.mock('../screens/farmers/AdminAddFarmRecordScreen', () => ({ AdminAddFarmRecordScreen: h.stub('AdminAddFarmRecordScreen') }));
vi.mock('../screens/produce/CreateEventScreen', () => ({ CreateEventScreen: h.stub('CreateEventScreen') }));
vi.mock('../screens/produce/ProduceCalendarView', () => ({ ProduceCalendarView: h.stub('ProduceCalendarView') }));
vi.mock('../screens/produce/ZoneCropBreakdownScreen', () => ({ ZoneCropBreakdownScreen: h.stub('ZoneCropBreakdownScreen') }));
vi.mock('../screens/produce/CropRecordDetailScreen', () => ({ CropRecordDetailScreen: h.stub('CropRecordDetailScreen') }));
vi.mock('../screens/produce/HarvestForecastInsightsScreen', () => ({ HarvestForecastInsightsScreen: h.stub('HarvestForecastInsightsScreen') }));
vi.mock('../screens/produce/CropHistoryRecordsScreen', () => ({ CropHistoryRecordsScreen: h.stub('CropHistoryRecordsScreen') }));
vi.mock('../screens/produce/ProduceControlFiltersModal', () => ({ ProduceControlFiltersModal: h.stub('ProduceControlFiltersModal') }));
vi.mock('../api/produceHooks', () => ({ useProduceFilterOptions: () => ({ data: undefined }) }));
vi.mock('../api/farmerHooks', () => ({ useFarmerList: () => ({ items: [], isLoading: false, error: null, hasMore: false, refresh: () => undefined }) }));

vi.mock('../screens/audits/AuditManagementScreen', () => ({ AuditManagementScreen: h.stub('AuditManagementScreen') }));
vi.mock('../screens/audits/AuditScheduleAssignmentScreen', () => ({ AuditScheduleAssignmentScreen: h.stub('AuditScheduleAssignmentScreen') }));
vi.mock('../screens/audits/ScheduleAuditFormScreen', () => ({ ScheduleAuditFormScreen: h.stub('ScheduleAuditFormScreen') }));
vi.mock('../screens/dashboard/AuditInspectionOverviewScreen', () => ({ AuditInspectionOverviewScreen: h.stub('AuditInspectionOverviewScreen') }));
vi.mock('../screens/audits/inspection/InspectionSectionScreen', () => ({ InspectionSectionScreen: h.stub('InspectionSectionScreen') }));
vi.mock('../screens/audits/inspection/ReviewSubmitScreen', () => ({ ReviewSubmitScreen: h.stub('ReviewSubmitScreen') }));
vi.mock('../screens/audits/AuditHistoryComplianceScreen', () => ({ AuditHistoryComplianceScreen: h.stub('AuditHistoryComplianceScreen') }));
vi.mock('../screens/audits/GenerateAuditReportScreen', () => ({ GenerateAuditReportScreen: h.stub('GenerateAuditReportScreen') }));
vi.mock('../screens/audits/AuditReportsTierConfigScreen', () => ({ AuditReportsTierConfigScreen: h.stub('AuditReportsTierConfigScreen') }));
vi.mock('../screens/audits/AuditReportHistoryScreen', () => ({ AuditReportHistoryScreen: h.stub('AuditReportHistoryScreen') }));
vi.mock('../screens/audits/AuditDetailsFarmerRecordsScreen', () => ({ AuditDetailsFarmerRecordsScreen: h.stub('AuditDetailsFarmerRecordsScreen') }));
// AuditScheduleScreen itself is real: its own views are part of the back chain.
vi.mock('../screens/dashboard/audit-schedule/AuditDetailView', () => ({ AuditDetailView: h.stub('AuditDetailView') }));
vi.mock('../screens/dashboard/audit-schedule/AuditDetailsM5View', () => ({ AuditDetailsM5View: h.stub('AuditDetailsM5View') }));
vi.mock('../screens/dashboard/audit-schedule/AuditReportView', () => ({ AuditReportView: h.stub('AuditReportView') }));
vi.mock('../screens/dashboard/audit-schedule/AuditTimelineView', () => ({ AuditTimelineView: h.stub('AuditTimelineView') }));
vi.mock('../screens/dashboard/audit-schedule/CalendarMonthView', () => ({ CalendarMonthView: h.stub('CalendarMonthView') }));
vi.mock('../screens/dashboard/audit-schedule/FiltersPageView', () => ({ FiltersPageView: h.stub('FiltersPageView') }));
vi.mock('../screens/dashboard/audit-schedule/HistoryView', () => ({ HistoryView: h.stub('HistoryView'), defaultHistoryFilters: () => ({}) }));
vi.mock('../screens/dashboard/audit-schedule/ScheduleListView', () => ({ ScheduleListView: h.stub('ScheduleListView'), DEFAULT_SCHEDULE_FILTERS: {} }));
vi.mock('../screens/dashboard/audit-schedule/detailParts', () => ({ useSelectedAudit: () => ({ audit: undefined }) }));

// FarmerManagementFlow: only its list screens are walked, so every screen is a stub.
vi.mock('../screens/farmers/AdminAllFarmersScreen', () => ({ AdminAllFarmersScreen: h.stub('AdminAllFarmersScreen') }));
vi.mock('../screens/farmers/AdminFarmerDetailScreen', () => ({ AdminFarmerDetailScreen: h.stub('AdminFarmerDetailScreen') }));
vi.mock('../screens/farmers/AdminFarmMapScreen', () => ({ AdminFarmMapScreen: h.stub('AdminFarmMapScreen') }));
vi.mock('../screens/farmers/AdminRatingScorecardScreen', () => ({ AdminRatingScorecardScreen: h.stub('AdminRatingScorecardScreen') }));
vi.mock('../screens/farmers/AdminEditRatingCategoriesScreen', () => ({ AdminEditRatingCategoriesScreen: h.stub('AdminEditRatingCategoriesScreen') }));
vi.mock('../screens/farmers/AdminEditFarmerScreen', () => ({ AdminEditFarmerScreen: h.stub('AdminEditFarmerScreen') }));
vi.mock('../screens/certifications/AdminComplianceTiersScreen', () => ({ AdminComplianceTiersScreen: h.stub('AdminComplianceTiersScreen') }));
vi.mock('../screens/certifications/AdminCertVerificationScreen', () => ({ AdminCertVerificationScreen: h.stub('AdminCertVerificationScreen') }));
vi.mock('../screens/audits/AuditDetailRecordScreen', () => ({ AuditDetailRecordScreen: h.stub('AuditDetailRecordScreen') }));
vi.mock('../screens/audits/FarmerAuditHistoryScreen', () => ({ FarmerAuditHistoryScreen: h.stub('FarmerAuditHistoryScreen') }));
vi.mock('../screens/registration/AdminApplicationDetailScreen', () => ({ AdminApplicationDetailScreen: h.stub('AdminApplicationDetailScreen') }));
vi.mock('../screens/registration/AdminApplicationRejectScreen', () => ({ AdminApplicationRejectScreen: h.stub('AdminApplicationRejectScreen') }));
vi.mock('../screens/farmers/SuperAdminVerificationComplianceScreen', () => ({ SuperAdminVerificationComplianceScreen: h.stub('SuperAdminVerificationComplianceScreen') }));
vi.mock('../screens/farmers/SuperAdminFarmRecordsListScreen', () => ({ SuperAdminFarmRecordsListScreen: h.stub('SuperAdminFarmRecordsListScreen') }));
vi.mock('../screens/farmers/FarmerBankAccountDetailsScreen', () => ({ FarmerBankAccountDetailsScreen: h.stub('FarmerBankAccountDetailsScreen') }));
vi.mock('../screens/farmers/FarmerPayoutDetailScreen', () => ({ FarmerPayoutDetailScreen: h.stub('FarmerPayoutDetailScreen') }));
vi.mock('../screens/zones', () => ({ AdminZoneManagementScreen: h.stub('AdminZoneManagementScreen') }));

import { FarmerManagementFlow } from '../screens/farmers/FarmerManagementFlow';
import { AdminAllFarmersScreen } from '../screens/farmers/AdminAllFarmersScreen';
import { AdminFarmerDetailScreen } from '../screens/farmers/AdminFarmerDetailScreen';
import { AdminRatingScorecardScreen } from '../screens/farmers/AdminRatingScorecardScreen';
import { AdminApplicationDetailScreen } from '../screens/registration/AdminApplicationDetailScreen';
import { ProduceControlFlow, type ProduceControlSubScreen } from '../screens/produce/ProduceControlFlow';
import { ZoneCropBreakdownScreen } from '../screens/produce/ZoneCropBreakdownScreen';
import { CropRecordDetailScreen } from '../screens/produce/CropRecordDetailScreen';
import { ProduceCalendarView } from '../screens/produce/ProduceCalendarView';
import { AuditManagementFlow } from '../screens/audits/AuditManagementFlow';
import { AuditManagementScreen } from '../screens/audits/AuditManagementScreen';
import { AuditHistoryComplianceScreen } from '../screens/audits/AuditHistoryComplianceScreen';
import { AuditInspectionOverviewScreen } from '../screens/dashboard/AuditInspectionOverviewScreen';
import { AuditDetailView } from '../screens/dashboard/audit-schedule/AuditDetailView';
import { HistoryView } from '../screens/dashboard/audit-schedule/HistoryView';
import { makeCan } from '../permissions/can';

type Tree = renderer.ReactTestRenderer;
type Fns = Record<string, (...a: unknown[]) => void>;
const can = makeCan(['audit.view', 'produce.calendar.view_consolidated']);
const props = (tree: Tree, C: React.ElementType) => tree.root.findByType(C).props as Fns;
const call = (fn: () => void) => act(() => fn());

function mount(el: React.ReactElement): Tree {
  let tree!: Tree;
  act(() => {
    tree = renderer.create(el);
  });
  return tree;
}
function hardwareBack(): boolean {
  let handled = false;
  act(() => {
    for (const fn of [...h.listeners].reverse()) {
      if (fn()) {
        handled = true;
        break;
      }
    }
  });
  return handled;
}
beforeEach(() => {
  h.listeners.length = 0;
});

describe('ProduceControlFlow back', () => {
  const produce = (initialScreen: ProduceControlSubScreen | undefined, onBack: () => void) =>
    mount(<ProduceControlFlow can={can} initialScreen={initialScreen} onBack={onBack} />);

  it('opened at zoneBreakdown: header back leaves the flow and hardware back falls through to the host', () => {
    const onBack = vi.fn();
    const tree = produce('zoneBreakdown', onBack);
    expect(hardwareBack()).toBe(false);
    call(() => props(tree, ZoneCropBreakdownScreen).onBack!());
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('opened at zoneBreakdown: a crop record steps back to the breakdown', () => {
    const tree = produce('zoneBreakdown', vi.fn());
    const record = { id: 'r', crop: { name: 'c' }, farmer: { name: 'f', tohfaFarmerId: 't' }, zone: null, plot: { name: 'p' } };
    call(() => props(tree, ZoneCropBreakdownScreen).onSelectCropRecord!('r', record));
    props(tree, CropRecordDetailScreen);
    expect(hardwareBack()).toBe(true);
    props(tree, ZoneCropBreakdownScreen);
  });

  it('opened at the calendar: the breakdown still returns to the calendar', () => {
    const onBack = vi.fn();
    const tree = produce(undefined, onBack);
    call(() => props(tree, ProduceCalendarView).onOpenZoneBreakdown!());
    call(() => props(tree, ZoneCropBreakdownScreen).onBack!());
    props(tree, ProduceCalendarView);
    call(() => props(tree, ProduceCalendarView).onOpenZoneBreakdown!());
    expect(hardwareBack()).toBe(true);
    props(tree, ProduceCalendarView);
    expect(onBack).not.toHaveBeenCalled();
  });
});

describe('AuditManagementFlow back', () => {
  const openedOnAudit = (onBack: () => void) =>
    mount(<AuditManagementFlow can={can} initialScreen="detailsRecord" initialAuditId="aud-1" onBack={onBack} />);

  it('opened on one audit: header back and hardware back both leave the flow', () => {
    const onBack = vi.fn();
    const tree = openedOnAudit(onBack);
    call(() => props(tree, AuditDetailView).onBack!());
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(hardwareBack()).toBe(true);
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('opened on one audit: its history and inspection step back to the audit first', () => {
    const onBack = vi.fn();
    const tree = openedOnAudit(onBack);
    call(() => props(tree, AuditDetailView).onViewHistory!());
    props(tree, HistoryView);
    expect(hardwareBack()).toBe(true);
    call(() => props(tree, AuditDetailView).onOpenInspection!('aud-1'));
    props(tree, AuditInspectionOverviewScreen);
    expect(hardwareBack()).toBe(true);
    props(tree, AuditDetailView);
    expect(onBack).not.toHaveBeenCalled();
    call(() => props(tree, AuditDetailView).onBack!());
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('opened on the hub: hardware back falls through at the hub and steps back from deeper screens', () => {
    const onBack = vi.fn();
    const tree = mount(<AuditManagementFlow can={can} onBack={onBack} />);
    expect(hardwareBack()).toBe(false);
    call(() => props(tree, AuditManagementScreen).onOpenHistory!());
    props(tree, AuditHistoryComplianceScreen);
    expect(hardwareBack()).toBe(true);
    call(() => props(tree, AuditManagementScreen).onSelectAuditItem!({ id: 'aud-2' }));
    expect(hardwareBack()).toBe(true);
    props(tree, AuditManagementScreen);
    expect(onBack).not.toHaveBeenCalled();
  });
});

describe('FarmerManagementFlow back (Ratings and View Farmers open it)', () => {
  const farmer = { id: 'f1', name: 'Live', initials: 'L', location: '', status: 'ACTIVE', rating: null };

  it('falls through at the list; the scorecard steps back to the farmer; the farmer detail keeps its own back', () => {
    const tree = mount(<FarmerManagementFlow can={can} onBack={vi.fn()} />);
    expect(hardwareBack()).toBe(false);
    call(() => props(tree, AdminAllFarmersScreen).onSelectFarmer!(farmer));
    // AdminFarmerDetailScreen registers its own listener (stubbed here), so the flow must not answer for it.
    expect(hardwareBack()).toBe(false);
    call(() => props(tree, AdminFarmerDetailScreen).onOpenRatingScorecard!());
    props(tree, AdminRatingScorecardScreen);
    expect(hardwareBack()).toBe(true);
    props(tree, AdminFarmerDetailScreen);
  });

  it('an application steps back to the applications list', () => {
    const tree = mount(<FarmerManagementFlow can={can} onBack={vi.fn()} initialTab="applications" />);
    call(() => props(tree, AdminAllFarmersScreen).onReviewApplication!({ id: 'app1' }));
    props(tree, AdminApplicationDetailScreen);
    expect(hardwareBack()).toBe(true);
    expect((props(tree, AdminAllFarmersScreen) as unknown as { initialTab: string }).initialTab).toBe('applications');
  });
});
