import React from 'react';
import { WeatherScreen } from '../screens/dashboard/WeatherScreen';
import { ActiveCropsScreen } from '../screens/dashboard/ActiveCropsScreen';
import { HarvestedCropsScreen } from '../screens/dashboard/HarvestedCropsScreen';
import { TohfaCalendarScreen } from '../screens/dashboard/TohfaCalendarScreen';
import { TohfaCalendarCropDetailScreen } from '../screens/dashboard/TohfaCalendarCropDetailScreen';
import { CropPlanningInsightScreen } from '../screens/dashboard/CropPlanningInsightScreen';
import { FarmManagementScreen } from '../screens/farm/FarmManagementScreen';
import { DairyProduceScreen } from '../screens/farm/livestock/DairyProduceScreen';
import { ProduceCalendarScreen } from '../screens/farm/crops/ProduceCalendarScreen';
import { NewCropScreen } from '../screens/farm/crops/NewCropScreen';
import { CropDetailScreen } from '../screens/farm/crops/CropDetailScreen';
import { CropMilestonesScreen } from '../screens/farm/crops/CropMilestonesScreen';
import { CropDiaryEntriesScreen } from '../screens/farm/diary/CropDiaryEntriesScreen';
import { CropInputsAppliedScreen } from '../screens/farm/crops/CropInputsAppliedScreen';
import { InputManagementScreen } from '../screens/farm/crops/InputManagementScreen';
import { LogFertigationScreen } from '../screens/farm/crops/LogFertigationScreen';
import { LogPestTreatmentScreen } from '../screens/farm/pest/LogPestTreatmentScreen';
import { AddInputAppliedScreen } from '../screens/farm/crops/AddInputAppliedScreen';
import { EditInputAppliedScreen } from '../screens/farm/crops/EditInputAppliedScreen';
import { PestManagementScreen } from '../screens/farm/pest/PestManagementScreen';
import { PestLibraryScreen } from '../screens/farm/pest/PestLibraryScreen';
import { TreatmentScheduleScreen } from '../screens/farm/pest/TreatmentScheduleScreen';
import { WeatherRiskAnalyticsScreen } from '../screens/farm/pest/WeatherRiskAnalyticsScreen';
import { CropWorkforceHoursScreen } from '../screens/farm/crops/CropWorkforceHoursScreen';
import { CropNPKContributionScreen } from '../screens/farm/crops/CropNPKContributionScreen';
import { readRouteParams, stringParam } from './routeParams';
import { withNewestEntryParams } from '../utils/navigationSession';
import type { FarmerRouteRenderer } from './types';

/** The Farm hub, crops and their records, crop inputs, pest management and the dashboard's detail screens. */
export const renderFarmRoute: FarmerRouteRenderer = ({ screen, params, navigate, goBack, nav, selections }) => {
  const { selectedCrop, setSelectedCrop } = selections;
  switch (screen) {
    case 'FarmManagement':
      return (
        <FarmManagementScreen
          onBack={() => goBack('MainTabs')}
          onNavigateToAudits={() => navigate('Audits')}
          onNavigateToDiary={() => navigate('FarmDiary')}
          onNavigateToCertifications={() => navigate('Certifications')}
          onNavigateToProduceCalendar={() => navigate('ProduceCalendar')}
          onNavigateToCalendar={() => navigate('TohfaCalendar')}
          onNavigateToInputManagement={() => navigate('InputManagement')}
          onNavigateToPestManagement={() => navigate('PestManagement')}
          onNavigateToAttendance={() => navigate('DailyAttendance')}
          onNavigateToWorkforce={() => navigate('Workforce')}
          onNavigateToLivestock={() => navigate('Livestock')}
          onNavigateToDairyProduce={() => navigate('DairyProduce')}
          onNavigateToSoilManagement={() => navigate('SoilManagement')}
        />
      );
    case 'DairyProduce':
      return <DairyProduceScreen onBack={goBack} />;
    case 'InputManagement':
      return (
        <InputManagementScreen
          onBack={goBack}
          onNavigateToLogFertigation={(crop) => {
            if (crop) setSelectedCrop(crop);
            navigate('LogFertigation');
          }}
          // An upcoming-application reminder: the crop and input travel as ids/names, and any
          // crop left over from an earlier screen is dropped so it cannot win over them.
          onNavigateToLogFertigationFor={({ farmCropId, inputName }) => {
            setSelectedCrop(null);
            navigate('LogFertigation', { farmCropId, inputName });
          }}
          onNavigateToLogInput={(crop, inputType) => {
            if (crop) setSelectedCrop(crop);
            if (inputType === 'Fertigation') {
              navigate('LogFertigation');
            } else if (inputType === 'Pest Treatment') {
              navigate('LogPestTreatment');
            } else {
              navigate('AddInputApplied', { initialInputType: inputType });
            }
          }}
          onNavigateToFullHistory={() => navigate('CropInputsApplied', { scope: 'all' })}
          // Pest treatments and pest reminders moved to Pest Management (owner decision 2026-12-15).
          onNavigateToPestManagement={() => navigate('PestManagement')}
        />
      );
    case 'LogFertigation':
      return (
        <LogFertigationScreen
          crop={selectedCrop}
          initialCropId={typeof params['farmCropId'] === 'string' ? params['farmCropId'] : undefined}
          initialInputName={typeof params['inputName'] === 'string' ? params['inputName'] : undefined}
          onBack={goBack}
          onSave={() => goBack('InputManagement')}
        />
      );
    case 'LogPestTreatment':
      return (
        <LogPestTreatmentScreen
          crop={selectedCrop}
          farmId={typeof params['farmId'] === 'string' ? params['farmId'] : undefined}
          plotId={typeof params['plotId'] === 'string' ? params['plotId'] : undefined}
          onBack={goBack}
          // Pops back to the opener (Pest Management); the fallback only applies with no history.
          onSave={() => goBack('PestManagement')}
        />
      );
    case 'PestManagement':
      return (
        <PestManagementScreen
          // A farmer with several farms picks one on the hub. Keeping the choice in
          // the hub's own params (as soilRoutes.tsx does) means the history entry
          // pushed when a sub-screen opens carries it, so Back returns to that farm.
          farmId={typeof params['farmId'] === 'string' ? params['farmId'] : undefined}
          onFarmChange={(id) => nav.setParams({ ...params, farmId: id })}
          onBack={goBack}
          onNavigateToSchedule={(farmId) => navigate('TreatmentSchedule', { farmId })}
          onNavigateToPestLibrary={(farmId) => navigate('PestLibrary', { farmId })}
          onNavigateToWeatherRisk={(farmId) => navigate('WeatherRiskAnalytics', { farmId })}
          // Moved from Input Management: no crop is pre-selected (same as the old wiring, which
          // always passed null); a pest reminder's "Log now" carries the reminder's zone.
          onNavigateToLogPestTreatment={(context) => {
            navigate('LogPestTreatment', context ? { farmId: context.farmId, plotId: context.plotId } : {});
          }}
        />
      );
    case 'PestLibrary':
      return (
        <PestLibraryScreen
          farmId={typeof params['farmId'] === 'string' ? params['farmId'] : undefined}
          onBack={goBack}
          onNavigateToSchedule={() => {
            navigate('TreatmentSchedule', { farmId: params['farmId'] });
          }}
        />
      );
    case 'TreatmentSchedule':
      return (
        <TreatmentScheduleScreen
          farmId={typeof params['farmId'] === 'string' ? params['farmId'] : undefined}
          onBack={goBack}
        />
      );
    case 'WeatherRiskAnalytics':
      return (
        <WeatherRiskAnalyticsScreen
          farmId={typeof params['farmId'] === 'string' ? params['farmId'] : undefined}
          onBack={goBack}
        />
      );
    case 'ProduceCalendar':
      return (
        <ProduceCalendarScreen
          onBack={() => goBack('FarmManagement')}
          onNavigateToNewCrop={() => navigate('NewCrop')}
          onNavigateToCropDetail={(item) => {
            setSelectedCrop(item);
            navigate('CropDetail');
          }}
        />
      );
    case 'CropDetail':
      return (
        <CropDetailScreen
          crop={selectedCrop}
          onBack={() => goBack('ProduceCalendar')}
          // Edit THIS crop (PATCH), never a blank create form that would add a second crop.
          onEdit={() => {
            if (selectedCrop) navigate('NewCrop', { farmCropId: selectedCrop.id });
          }}
          onNavigateToMilestones={() => navigate('CropMilestones')}
          onNavigateToDiary={() => navigate('FarmDiary')}
          onNavigateToInputs={() => navigate('CropInputsApplied')}
          onNavigateToWorkforce={() => navigate('CropWorkforceHours')}
          onNavigateToNPK={() => navigate('CropNPKContribution')}
        />
      );
    case 'CropMilestones':
      return (
        <CropMilestonesScreen
          crop={selectedCrop}
          onBack={() => goBack('CropDetail')}
          // BR-254: a milestone can move the crop's stage. Keep the shared snapshot's
          // status in step so screens that read it on the way back (Crop Detail before
          // its row loads, the per-crop Inputs history's read-only flag) are not stale.
          onCropStatusChange={(cropStatus) => {
            const cropId = selectedCrop?.id;
            setSelectedCrop((prev) => (prev !== null && prev.id === cropId ? { ...prev, cropStatus } : prev));
          }}
        />
      );
    case 'CropDiaryEntries':
      return (
        <CropDiaryEntriesScreen
          crop={selectedCrop}
          onBack={() => goBack('CropDetail')}
          onNewEntry={() => navigate('AddInputApplied', { fromDiary: '1', initialInputType: 'Fertigation' })}
        />
      );
    case 'CropInputsApplied':
      return (
        <CropInputsAppliedScreen
          // Input Management's "Full history" is farm-wide; Crop Detail's is that crop's.
          crop={params['scope'] === 'all' ? null : selectedCrop}
          onBack={goBack}
          onNewInput={() => navigate('AddInputApplied', params['scope'] === 'all' ? { scope: 'all' } : {})}
          // BR-56l: back from the edit screen remounts this list, which refetches.
          onEditInput={(target) => navigate('EditInputApplied', { ...target })}
          // A HARVESTED crop's own history is read-only (closed season); the farm-wide list is unchanged.
          readOnly={params['scope'] !== 'all' && selectedCrop?.cropStatus === 'HARVESTED'}
        />
      );
    case 'AddInputApplied':
      return (
        <AddInputAppliedScreen
          // Opened from the farm-wide history there is no single crop to log against: never reuse a stale
          // one. With crop=null the screen shows a crop picker and the farmer chooses the crop.
          crop={params['scope'] === 'all' ? null : selectedCrop}
          initialInputType={params['initialInputType'] as 'Fertigation' | 'Pest Treatment' | undefined}
          onBack={goBack}
          onSave={goBack}
        />
      );
    case 'EditInputApplied':
      if (typeof params['farmCropId'] !== 'string' || typeof params['inputId'] !== 'string') return undefined;
      return (
        <EditInputAppliedScreen
          farmCropId={params['farmCropId']}
          inputId={params['inputId']}
          cropName={typeof params['cropName'] === 'string' ? params['cropName'] : null}
          zoneName={typeof params['zoneName'] === 'string' ? params['zoneName'] : null}
          onBack={goBack}
          onSaved={() => goBack()}
          onDeleted={() => goBack()}
        />
      );
    case 'CropWorkforceHours':
      return (
        <CropWorkforceHoursScreen
          crop={selectedCrop}
          onBack={() => goBack('CropDetail')}
        />
      );
    case 'CropNPKContribution':
      return (
        <CropNPKContributionScreen
          crop={selectedCrop}
          onBack={() => goBack('CropDetail')}
        />
      );
    case 'NewCrop': {
      // With a farmCropId the form edits that crop (opened from Crop Detail); without, it creates one.
      const farmCropId = stringParam(params['farmCropId']);
      const backTo = farmCropId !== undefined ? 'CropDetail' : 'ProduceCalendar';
      return (
        <NewCropScreen
          farmCropId={farmCropId}
          onBack={() => goBack(backTo)}
          onCancel={() => goBack(backTo)}
          onSaveCrop={(saved) => {
            // NewCropScreen already persisted the crop (createFarmCrop / updateFarmCrop).
            // An edit replaces the shared snapshot so Crop Detail shows the new values
            // at once; it and the crop lists re-fetch from the API when they remount.
            if (farmCropId !== undefined) setSelectedCrop(saved);
            goBack(backTo);
          }}
        />
      );
    }
    case 'Weather':
      return (
        <WeatherScreen
          onNavigateBack={goBack}
        />
      );
    case 'ActiveCrops':
      return (
        <ActiveCropsScreen
          onNavigateBack={goBack}
          onNavigateToCropDetail={(crop) => {
            setSelectedCrop(crop);
            navigate('CropDetail');
          }}
          onNavigateToNewCrop={() => navigate('NewCrop')}
          onNavigateToHarvestedCrops={() => navigate('HarvestedCrops')}
        />
      );
    case 'HarvestedCrops':
      return (
        <HarvestedCropsScreen
          // goBack pops history first; 'ActiveCrops' is only the empty-stack fallback.
          onNavigateBack={() => goBack('ActiveCrops')}
          onNavigateToCropDetail={(crop) => {
            setSelectedCrop(crop);
            navigate('CropDetail');
          }}
        />
      );
    case 'TohfaCalendar':
      return (
        <TohfaCalendarScreen
          onNavigateBack={goBack}
          // Leaving for anything but a crop: forget the return state, so a later Back does not restore an old place.
          onNavigateToCropInsight={() => {
            navigate('CropPlanningInsight');
            nav.setHistory((prev) => withNewestEntryParams(prev, 'TohfaCalendar', {}));
          }}
          restore={readRouteParams('TohfaCalendar', params).restore}
          focusFairPrices={readRouteParams('TohfaCalendar', params).focus === 'fairPrices'}
          onNavigateToCalendarCrop={(cropParams, returnState) => {
            navigate('TohfaCalendarCrop', cropParams);
            // BR-294 item 1: navigate() just pushed this screen's history entry; give
            // it the calendar's place and lists so Back (button or Android) restores them.
            nav.setHistory((prev) => withNewestEntryParams(prev, 'TohfaCalendar', { restore: returnState }));
          }}
        />
      );
    case 'TohfaCalendarCrop':
      return (
        <TohfaCalendarCropDetailScreen
          params={readRouteParams('TohfaCalendarCrop', params)}
          onNavigateBack={goBack}
        />
      );
    case 'CropPlanningInsight':
      return <CropPlanningInsightScreen onNavigateBack={goBack} />;
    default:
      return undefined;
  }
};
