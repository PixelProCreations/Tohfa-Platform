import React, { useState } from 'react';
import { StatusBar } from 'react-native';
import { appAlert, SafeAreaView } from '@tohfa/mobile-ui';
import { t } from '../../../../../i18n/farmer';
import { PestLibraryScreen } from './PestLibraryScreen';
import { TreatmentScheduleScreen } from './TreatmentScheduleScreen';
import { WeatherRiskAnalyticsScreen } from './WeatherRiskAnalyticsScreen';
import { useInputApplications } from '../crops/inputApplications';
import { showStatusAlert } from './pestManagement/alerts';
import { DetectionDetailView } from './pestManagement/DetectionDetailView';
import { DetectionLogView } from './pestManagement/DetectionLogView';
import { PestHubView } from './pestManagement/PestHubView';
import type { PestLogContext } from './pestManagement/PestActivitySections';
import { ReportDetectionModal } from './pestManagement/ReportDetectionModal';
import { styles } from './pestManagement/styles';
import { usePestDetections } from './pestManagement/usePestDetections';
import { useReportForm } from './pestManagement/useReportForm';

// ── Types ────────────────────────────────────────────────────────────────────

export interface PestManagementScreenProps {
  /**
   * The farm to open on, when the route carries one (the farmer's own earlier
   * choice, echoed back by `onFarmChange`). Farm Management and Input Management
   * open the hub with none; it then opens on the primary farm, else the first --
   * the soil hub's rule (soil/soilFarmChoice.ts), never a blind farms[0].
   */
  farmId?: string | undefined;
  /**
   * The farmer switched farm on the hub (only offered with 2+ farms). The route
   * keeps it in this screen's params so Back from a sub-screen returns to it.
   */
  onFarmChange?: ((farmId: string) => void) | undefined;
  onBack?: () => void;
  onNavigateToSchedule?: ((farmId: string) => void) | undefined;
  onNavigateToPestLibrary?: ((farmId: string) => void) | undefined;
  onNavigateToWeatherRisk?: ((farmId: string) => void) | undefined;
  /**
   * Opens Log Pest Treatment (moved here from Input Management's "Pest Mgmt" card). A pest
   * reminder's "Log now" passes the reminder's zone so the treatment saves against it.
   */
  onNavigateToLogPestTreatment?: ((context?: PestLogContext) => void) | undefined;
}

type PestView = 'hub' | 'log' | 'detail' | 'library' | 'schedule' | 'weatherRisk';

export function PestManagementScreen({
  farmId,
  onFarmChange,
  onBack,
  onNavigateToSchedule,
  onNavigateToPestLibrary,
  onNavigateToWeatherRisk,
  onNavigateToLogPestTreatment,
}: PestManagementScreenProps): React.JSX.Element {
  const [currentView, setCurrentView] = useState<PestView>('hub');

  // Open pest reminders + recent pest treatments, from the same loader Input Management
  // used for them (BR-56h, BR-38). The route remounts this screen when the farmer comes
  // back from Log Pest Treatment, so a fresh mount refetches and shows what was logged.
  const pestActivity = useInputApplications('recent', null, 'pest');

  const openLogTreatment = (context?: PestLogContext) => {
    if (!onNavigateToLogPestTreatment) return;
    if (context) onNavigateToLogPestTreatment(context);
    else onNavigateToLogPestTreatment();
  };

  const data = usePestDetections(farmId, currentView === 'detail');
  const { resolvedFarmId, selectedDetection, applyDetectionUpdate } = data;

  const handleSelectFarm = (nextFarmId: string) => {
    if (data.selectFarm(nextFarmId)) onFarmChange?.(nextFarmId);
  };

  const reportForm = useReportForm({
    farmId: resolvedFarmId,
    farmPlotIds: data.farmPlotIds,
    onCreated: (created, savedFarmId) => {
      if (savedFarmId === resolvedFarmId) {
        data.setDetections((prev) => [created, ...prev]);
      } else {
        // Saved on a crop on another farm: the log follows it to that farm (its
        // detections, including this one, are reloaded from the server).
        handleSelectFarm(savedFarmId);
      }
      data.setSelectedDetection(created);
      setCurrentView('log');
    },
  });

  const openSchedule = () => {
    if (onNavigateToSchedule) {
      onNavigateToSchedule(resolvedFarmId);
    } else {
      setCurrentView('schedule');
    }
  };

  const openLibrary = () => {
    if (onNavigateToPestLibrary) {
      onNavigateToPestLibrary(resolvedFarmId);
    } else {
      setCurrentView('library');
    }
  };

  const openWeatherRisk = () => {
    if (onNavigateToWeatherRisk) {
      onNavigateToWeatherRisk(resolvedFarmId);
    } else {
      setCurrentView('weatherRisk');
    }
  };

  const handleToggleResolved = () => {
    if (!selectedDetection) return;
    if (selectedDetection.status === 'Resolved') {
      void applyDetectionUpdate({ status: 'Ongoing' });
      showStatusAlert('Ongoing');
      return;
    }
    // Closes the gap between the mock and what WeatherRiskAnalyticsScreen's
    // effectiveness stat needs: `resolutionEffective` is the farmer's own
    // after-the-fact assessment (BR-38), never guessed by the client.
    const resolveWith = (resolutionEffective: boolean) => () => {
      void applyDetectionUpdate({ status: 'Resolved', resolutionEffective });
      showStatusAlert('Resolved');
    };
    appAlert(
      t('farmer.pestManagement.alert.markResolvedTitle'),
      t('farmer.pestManagement.alert.markResolvedQuestion'),
      [
        { text: t('farmer.pestManagement.cancel'), style: 'cancel' },
        { text: t('farmer.pestManagement.alert.notEffective'), onPress: resolveWith(false) },
        { text: t('farmer.pestManagement.alert.effective'), onPress: resolveWith(true) },
      ],
      { tone: 'info' },
    );
  };

  const openReport = () => reportForm.setIsReportModalVisible(true);

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar barStyle="dark-content" />

      {currentView === 'hub' && (
        <PestHubView
          onBack={onBack}
          farms={data.farms}
          currentFarm={data.currentFarm}
          onSelectFarm={handleSelectFarm}
          contextError={data.contextError}
          contextLoading={data.contextLoading}
          activeCount={data.activeCount}
          resolvedCount={data.resolvedCount}
          nextTreatmentLabel={data.nextTreatmentLabel}
          onOpenLog={() => setCurrentView('log')}
          onOpenLibrary={openLibrary}
          onOpenSchedule={openSchedule}
          onOpenWeatherRisk={openWeatherRisk}
          onReport={openReport}
          pestActivity={pestActivity}
          onLogTreatment={openLogTreatment}
        />
      )}

      {currentView === 'log' && (
        <DetectionLogView
          activeCount={data.activeCount}
          resolvedCount={data.resolvedCount}
          filterTab={data.filterTab}
          onFilterChange={data.setFilterTab}
          detectionsLoading={data.detectionsLoading}
          detectionsError={data.detectionsError}
          filteredDetections={data.filteredDetections}
          plotNames={data.plotNames}
          onBack={() => setCurrentView('hub')}
          onSelect={(item) => {
            data.setSelectedDetection(item);
            setCurrentView('detail');
          }}
          onReport={openReport}
        />
      )}

      {currentView === 'detail' && selectedDetection && (
        <DetectionDetailView
          detection={selectedDetection}
          plotName={data.plotNames[selectedDetection.plotId] ?? ''}
          referenceTreatments={data.referenceTreatments}
          detailTreatmentHistory={data.detailTreatmentHistory}
          detailLoading={data.detailLoading}
          onBack={() => setCurrentView('log')}
          onSchedule={openSchedule}
          onToggleResolved={handleToggleResolved}
        />
      )}

      {currentView === 'library' && (
        <PestLibraryScreen
          farmId={resolvedFarmId || undefined}
          onBack={() => setCurrentView('hub')}
          onNavigateToSchedule={openSchedule}
        />
      )}

      {currentView === 'schedule' && (
        <TreatmentScheduleScreen farmId={resolvedFarmId || undefined} onBack={() => setCurrentView('hub')} />
      )}

      {currentView === 'weatherRisk' && (
        <WeatherRiskAnalyticsScreen farmId={resolvedFarmId || undefined} onBack={() => setCurrentView('hub')} />
      )}

      <ReportDetectionModal form={reportForm} />
    </SafeAreaView>
  );
}
