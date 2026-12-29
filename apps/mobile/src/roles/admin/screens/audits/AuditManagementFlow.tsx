import React, { useState } from 'react';
import type { Can } from '../../permissions/can';
import { useFlowBack } from '../warehouse/useFlowBack';
import { AuditManagementScreen } from './AuditManagementScreen';
import { AuditScheduleAssignmentScreen } from './AuditScheduleAssignmentScreen';
import { ScheduleAuditFormScreen, type ScheduleAuditDraft } from './ScheduleAuditFormScreen';
import { AuditScheduleScreen } from '../dashboard/AuditScheduleScreen';
import { AuditInspectionFlow } from './inspection/AuditInspectionFlow';
import { AuditHistoryComplianceScreen } from './AuditHistoryComplianceScreen';
import { GenerateAuditReportScreen } from './GenerateAuditReportScreen';
import { AuditReportsTierConfigScreen } from './AuditReportsTierConfigScreen';
import { AuditReportHistoryScreen } from './AuditReportHistoryScreen';
import { AuditDetailsFarmerRecordsScreen } from './AuditDetailsFarmerRecordsScreen';
import type { AuditListFilters } from './useAuditsData';

export type AuditSubScreen =
  | 'management'
  | 'scheduleAssignment'
  | 'detailsRecord'
  | 'detailsFarmerRecords'
  | 'scheduleForm'
  | 'inspectionOverview'
  | 'historyCompliance'
  | 'generateReport'
  | 'reportsTierConfig'
  | 'reportHistory';

export interface AuditManagementFlowProps {
  can?: Can | undefined;
  /** Accepted for the design's call shape; gating is `can` only. */
  role?: string | undefined;
  userScope?: { warehouseId?: string | undefined; zoneId?: string | undefined } | undefined;
  initialScreen?: AuditSubScreen | undefined;
  /** API id (uuid) of the audit the detail / form screens open on. */
  initialAuditId?: string | undefined;
  onBack: () => void;
  onOpenFarmerProfile?: ((farmerId?: string) => void) | undefined;
}

interface SavedDraft {
  auditId: string | undefined;
  draft: ScheduleAuditDraft;
}

/**
 * Audit Management flow (origin/Superadmin-main AuditManagementFlow): one
 * state machine over the audit screens. Every audit id it carries is the API
 * id of the row the user picked; nothing is preselected.
 *
 * Back: every screen has one target (`backTargets`), used by its header arrow
 * and by Android back alike. The first screen's target is the host, including
 * when the host opened the flow on one audit (`initialScreen="detailsRecord"`).
 */
export function AuditManagementFlow({
  can,
  initialScreen = 'management',
  initialAuditId,
  onBack,
  onOpenFarmerProfile,
}: AuditManagementFlowProps): React.JSX.Element {
  const [currentScreen, setCurrentScreen] = useState<AuditSubScreen>(initialScreen);
  const [selectedAuditId, setSelectedAuditId] = useState<string | undefined>(initialAuditId);
  const [detailsReturnScreen, setDetailsReturnScreen] = useState<AuditSubScreen | 'host'>(
    initialScreen === 'detailsRecord' ? 'host' : 'management',
  );
  const [scheduleFormReturnScreen, setScheduleFormReturnScreen] = useState<AuditSubScreen>('management');
  const [reportHistoryReturnScreen, setReportHistoryReturnScreen] = useState<AuditSubScreen>('management');
  const [farmerRecordsReturnScreen, setFarmerRecordsReturnScreen] = useState<AuditSubScreen>('management');
  const [schedulePreFilter, setSchedulePreFilter] = useState<AuditListFilters | undefined>(undefined);
  const [savedDraft, setSavedDraft] = useState<SavedDraft | undefined>(undefined);

  const openDetails = (auditId: string, from: AuditSubScreen) => {
    setSelectedAuditId(auditId);
    setDetailsReturnScreen(from);
    setCurrentScreen('detailsRecord');
  };
  const openFarmerRecords = (auditId: string, from: AuditSubScreen) => {
    setSelectedAuditId(auditId);
    setFarmerRecordsReturnScreen(from);
    setCurrentScreen('detailsFarmerRecords');
  };
  const openScheduleList = (preFilter: AuditListFilters | undefined) => {
    setSchedulePreFilter(preFilter);
    setCurrentScreen('scheduleAssignment');
  };
  const openScheduleForm = (auditId: string | undefined, from: AuditSubScreen) => {
    setSelectedAuditId(auditId);
    setScheduleFormReturnScreen(from);
    setCurrentScreen('scheduleForm');
  };

  const backTargets: Record<AuditSubScreen, AuditSubScreen | 'host'> = {
    management: 'host',
    scheduleAssignment: 'management',
    detailsRecord: detailsReturnScreen,
    detailsFarmerRecords: farmerRecordsReturnScreen,
    scheduleForm: scheduleFormReturnScreen,
    inspectionOverview: 'detailsRecord',
    historyCompliance: 'management',
    generateReport: 'management',
    reportsTierConfig: 'generateReport',
    reportHistory: reportHistoryReturnScreen,
  };
  const back = () => {
    const target = backTargets[currentScreen];
    if (target === 'host') onBack();
    else setCurrentScreen(target);
  };
  useFlowBack(() => {
    // These two step through their own views first, then call onBack.
    if (currentScreen === 'detailsRecord' || currentScreen === 'inspectionOverview' || backTargets[currentScreen] === 'host') return false;
    back();
    return true;
  });

  const management = (
    <AuditManagementScreen
      can={can}
      onBack={onBack}
      onOpenNewAudit={() => openScheduleForm(undefined, 'management')}
      onOpenSchedule={() => openScheduleList(undefined)}
      onOpenHistory={() => setCurrentScreen('historyCompliance')}
      onOpenGenerateReport={() => setCurrentScreen('generateReport')}
      onOpenReportHistory={() => {
        setReportHistoryReturnScreen('management');
        setCurrentScreen('reportHistory');
      }}
      onSelectAuditItem={(audit) => openDetails(audit.id, 'management')}
      onNavigateSchedule={(preFilter, auditId) => {
        if (auditId !== undefined) openDetails(auditId, 'management');
        else openScheduleList(preFilter);
      }}
    />
  );

  switch (currentScreen) {
    case 'detailsRecord':
      return (
        <AuditScheduleScreen
          key={selectedAuditId ?? ''}
          {...(can !== undefined ? { can } : {})}
          initialAuditId={selectedAuditId}
          initialView="detail"
          onBack={back}
          onNavigateFarmerProfile={onOpenFarmerProfile}
          onOpenInspection={(auditId) => {
            setSelectedAuditId(auditId);
            setCurrentScreen('inspectionOverview');
          }}
        />
      );

    case 'inspectionOverview':
      return selectedAuditId === undefined ? (
        management
      ) : (
        <AuditInspectionFlow key={selectedAuditId} auditId={selectedAuditId} can={can} onBack={back} />
      );

    case 'scheduleForm':
      return (
        <ScheduleAuditFormScreen
          key={selectedAuditId ?? ''}
          can={can}
          initialAuditId={selectedAuditId}
          initialDraft={savedDraft !== undefined && savedDraft.auditId === selectedAuditId ? savedDraft.draft : undefined}
          onBack={back}
          onScheduleSuccess={() => {
            setSavedDraft(undefined);
            setCurrentScreen(scheduleFormReturnScreen);
          }}
          onSaveDraft={(draft) => {
            setSavedDraft({ auditId: selectedAuditId, draft });
            setCurrentScreen(scheduleFormReturnScreen);
          }}
        />
      );

    case 'scheduleAssignment':
      return (
        <AuditScheduleAssignmentScreen
          can={can}
          preFilter={schedulePreFilter}
          onBack={back}
          onViewSchedule={(row) => openDetails(row.id, 'scheduleAssignment')}
          onEditSchedule={(row) => openScheduleForm(row.id, 'scheduleAssignment')}
          onReschedule={(row) => openScheduleForm(row.id, 'scheduleAssignment')}
        />
      );

    case 'historyCompliance':
      return (
        <AuditHistoryComplianceScreen
          can={can}
          onBack={back}
          onSelectAudit={(audit) => openFarmerRecords(audit.id, 'historyCompliance')}
        />
      );

    // The design's `detailsRecord`. It is a second detail view, kept separate
    // from the existing `detailsRecord` (AuditScheduleScreen) route so that the
    // schedule-side entry points behave exactly as they did before.
    case 'detailsFarmerRecords':
      return (
        <AuditDetailsFarmerRecordsScreen
          key={selectedAuditId ?? ''}
          auditId={selectedAuditId}
          can={can}
          onBack={back}
          onEditSchedule={() => openScheduleForm(selectedAuditId, 'detailsFarmerRecords')}
          onReschedule={() => openScheduleForm(selectedAuditId, 'detailsFarmerRecords')}
          onCancelSchedule={() => setCurrentScreen(farmerRecordsReturnScreen)}
          onOpenFarmerProfile={onOpenFarmerProfile}
        />
      );

    case 'generateReport':
      return (
        <GenerateAuditReportScreen
          can={can}
          auditId={selectedAuditId}
          onBack={back}
          onConfigureReport={() => setCurrentScreen('reportsTierConfig')}
          onGenerateReport={() => setCurrentScreen('reportsTierConfig')}
        />
      );

    case 'reportsTierConfig':
      return (
        <AuditReportsTierConfigScreen
          can={can}
          onBack={back}
          onGenerateReportSuccess={() => {
            setReportHistoryReturnScreen('reportsTierConfig');
            setCurrentScreen('reportHistory');
          }}
        />
      );

    // Reachable from the hub and from reportsTierConfig, so back has to return
    // to whichever one opened it.
    case 'reportHistory':
      return <AuditReportHistoryScreen can={can} onBack={back} />;

    case 'management':
    default:
      return management;
  }
}
