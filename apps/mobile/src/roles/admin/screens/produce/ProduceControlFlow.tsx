/**
 * ProduceControlFlow: Produce Calendar & Overview (M4-S01) and its Filters
 * popup (M4-S01-1), Crop Data (M4-S28a,b,c), Add / Edit Crop Type,
 * Create Event, Zone & Crop Breakdown,
 * Crop Record Detail, Harvest Forecast & Insights, and Crop History Records.
 *
 * Gated with `can()`:
 *  - produce.calendar.view_consolidated  calendar, overview, filters
 *  - admin.crop_taxonomy.manage          crop types
 *  - admin.diary_taxonomy.manage         diary activity categories
 *  - platform.event.manage               platform events
 *
 * The 'farmRecordForm' sub-screen is the Farm Records form opened from the Farm Data tabs: design only (Save
 * disabled) except its Diary tab, which defines diary activities under admin.diary_taxonomy.manage and, opened
 * from a Diary card's Edit, edits that category.
 */
import React, { useState } from 'react';
import type { Can } from '../../permissions/can';
import { useFlowBack } from '../warehouse/useFlowBack';
import { CropDataScreen, type CropDataSegment, type CropTypeItem } from './CropDataScreen';
import { AddCropTypeScreen } from './AddCropTypeScreen';
import { AdminAddFarmRecordScreen, type AddRecordTab } from '../farmers/AdminAddFarmRecordScreen';
import { CreateEventScreen } from './CreateEventScreen';
import { ProduceCalendarView } from './ProduceCalendarView';
import { ZoneCropBreakdownScreen } from './ZoneCropBreakdownScreen';
import { CropRecordDetailScreen } from './CropRecordDetailScreen';
import { HarvestForecastInsightsScreen } from './HarvestForecastInsightsScreen';
import { CropHistoryRecordsScreen } from './CropHistoryRecordsScreen';
import { ProduceControlFiltersModal } from './ProduceControlFiltersModal';
import { useProduceFilterOptions } from '../../api/produceHooks';
import { useFarmerList } from '../../api/farmerHooks';
import type { ProduceRecordSummaryDto } from '../../api/w5ProduceRecords';
import type { DiaryCategoryWithSubsDto, PlatformEventDto } from '../../api/produce';

export type ProduceControlSubScreen =
  | 'calendar'
  | 'cropData'
  | 'addCropType'
  | 'farmRecordForm'
  | 'createEvent'
  | 'zoneBreakdown'
  | 'cropDetail'
  | 'harvestForecast'
  | 'cropHistory';

export interface ProduceControlFlowProps {
  can: Can;
  initialScreen?: ProduceControlSubScreen | undefined;
  onBack: () => void;
}

export function ProduceControlFlow({ can, initialScreen = 'calendar', onBack }: ProduceControlFlowProps): React.JSX.Element {
  const [activeSubScreen, setActiveSubScreen] = useState<ProduceControlSubScreen>(initialScreen);
  const [selectedCropItem, setSelectedCropItem] = useState<CropTypeItem | undefined>(undefined);
  // View opens the crop type read-only; Edit and Add open the form.
  const [cropReadOnly, setCropReadOnly] = useState(false);
  const [farmRecordTab, setFarmRecordTab] = useState<AddRecordTab>('Diary');
  // Set only while a Diary category is being edited (card Edit); undefined means the form is in add mode.
  const [selectedDiaryCategory, setSelectedDiaryCategory] = useState<DiaryCategoryWithSubsDto | undefined>(undefined);
  const [selectedEvent, setSelectedEvent] = useState<PlatformEventDto | undefined>(undefined);
  const [_selectedRecordId, setSelectedRecordId] = useState<string | undefined>(undefined);
  const [selectedRecord, setSelectedRecord] = useState<ProduceRecordSummaryDto | undefined>(undefined);
  const [detailOriginScreen, setDetailOriginScreen] = useState<'zoneBreakdown' | 'cropHistory'>('zoneBreakdown');

  // Filters Modal State
  const [showFiltersModal, setShowFiltersModal] = useState(false);
  const [selectedFarmer, setSelectedFarmer] = useState('All');
  const [selectedZone, setSelectedZone] = useState('All');
  const [selectedCrop, setSelectedCrop] = useState('All');
  const [selectedSeason, setSelectedSeason] = useState('All');
  const [selectedGrowthStage, setSelectedGrowthStage] = useState('All');

  // Picker sources for the filters modal. filter-options carries zones and crops only; farmers come
  // from the directory, which has its own permission, so without it the farmer picker stays empty.
  const canViewProduce = can('produce.calendar.view_consolidated');
  const filterOptions = useProduceFilterOptions({ enabled: canViewProduce });
  const farmerList = useFarmerList(undefined, {}, { enabled: canViewProduce && can('farmer.profile.view_all') });
  const modalZones = (filterOptions.data?.zones ?? []).map((z) => ({ id: z.id, name: z.name }));
  const modalCrops = (filterOptions.data?.crops ?? []).map((c) => ({ id: c.id, name: c.name }));
  const modalFarmers = farmerList.items.map((f) => ({ id: f.id, name: f.name }));

  const filterFarmerId = selectedFarmer === 'All' ? undefined : selectedFarmer;
  const filterZoneId = selectedZone === 'All' ? undefined : selectedZone;
  const filterCropId = selectedCrop === 'All' ? undefined : selectedCrop;

  // Crop Data returns to the tab it was left on.
  const [cropDataSegment, setCropDataSegment] = useState<CropDataSegment>('crop_types');

  const backToCropData = () => {
    setSelectedCropItem(undefined);
    setSelectedEvent(undefined);
    setSelectedDiaryCategory(undefined);
    setActiveSubScreen('cropData');
  };
  const backToCalendar = () => setActiveSubScreen('calendar');
  // A host may open the flow on Crop Data or on the zone breakdown: back from there leaves the flow.
  const opensAsRoot = initialScreen === 'cropData' || initialScreen === 'zoneBreakdown';

  const handleBack = (): boolean => {
    if (activeSubScreen === 'calendar' || (activeSubScreen === initialScreen && opensAsRoot)) return false;
    if (activeSubScreen === 'cropData') {
      backToCalendar();
    } else if (activeSubScreen === 'addCropType' || activeSubScreen === 'createEvent' || activeSubScreen === 'farmRecordForm') {
      backToCropData();
    } else if (activeSubScreen === 'cropDetail') {
      setActiveSubScreen(detailOriginScreen);
    } else {
      backToCalendar();
    }
    return true;
  };
  useFlowBack(handleBack);

  if (activeSubScreen === 'cropData') {
    return (
      <CropDataScreen
        can={can}
        initialSegment={cropDataSegment}
        onSegmentChange={setCropDataSegment}
        onBack={initialScreen === 'cropData' ? onBack : backToCalendar}
        onNavigateToAddCropType={(crop, mode) => {
          setSelectedCropItem(crop);
          setCropReadOnly(mode === 'view');
          setActiveSubScreen('addCropType');
        }}
        onNavigateToCreateEvent={(event) => {
          setSelectedEvent(event);
          setActiveSubScreen('createEvent');
        }}
        onNavigateToFarmRecordForm={(tab) => {
          setFarmRecordTab(tab);
          setSelectedDiaryCategory(undefined);
          setActiveSubScreen('farmRecordForm');
        }}
        onEditDiaryCategory={(category) => {
          setFarmRecordTab('Diary');
          setSelectedDiaryCategory(category);
          setActiveSubScreen('farmRecordForm');
        }}
      />
    );
  }

  if (activeSubScreen === 'addCropType') {
    return <AddCropTypeScreen can={can} crop={selectedCropItem} readOnly={cropReadOnly} onBack={backToCropData} onSuccess={backToCropData} />;
  }

  // The full Farm Records form. Plant, Crops, Livestock and Assets are design only (Save disabled until their
  // server operations are decided); the Diary tab defines diary activities and saves for real when can() allows.
  if (activeSubScreen === 'farmRecordForm') {
    return (
      <AdminAddFarmRecordScreen
        initialTab={farmRecordTab}
        saveEnabled={false}
        canManageDiary={can('admin.diary_taxonomy.manage')}
        mode={selectedDiaryCategory === undefined ? 'add' : 'edit'}
        diaryEdit={selectedDiaryCategory}
        onBack={backToCropData}
      />
    );
  }

  if (activeSubScreen === 'createEvent') {
    return <CreateEventScreen can={can} event={selectedEvent} onBack={backToCropData} onSuccess={backToCropData} />;
  }

  if (activeSubScreen === 'zoneBreakdown') {
    return (
      <>
        <ZoneCropBreakdownScreen
          can={can}
          farmerId={filterFarmerId}
          zoneId={filterZoneId}
          cropId={filterCropId}
          onBack={initialScreen === 'zoneBreakdown' ? onBack : backToCalendar}
          onOpenFilters={() => setShowFiltersModal(true)}
          onSelectCropRecord={(recordId, record) => {
            setSelectedRecordId(recordId);
            setSelectedRecord(record);
            setDetailOriginScreen('zoneBreakdown');
            setActiveSubScreen('cropDetail');
          }}
        />
        <ProduceControlFiltersModal
          zones={modalZones}
          crops={modalCrops}
          farmers={modalFarmers}
          visible={showFiltersModal}
          onClose={() => setShowFiltersModal(false)}
          selectedFarmer={selectedFarmer}
          onChangeFarmer={setSelectedFarmer}
          selectedZone={selectedZone}
          onChangeZone={setSelectedZone}
          selectedCrop={selectedCrop}
          onChangeCrop={setSelectedCrop}
          selectedSeason={selectedSeason}
          onChangeSeason={setSelectedSeason}
          selectedGrowthStage={selectedGrowthStage}
          onChangeGrowthStage={setSelectedGrowthStage}
        />
      </>
    );
  }

  if (activeSubScreen === 'cropDetail') {
    return (
      <CropRecordDetailScreen
        recordId={_selectedRecordId}
        record={selectedRecord ? {
          recordId: selectedRecord.id,
          cropName: selectedRecord.crop.name,
          farmerName: selectedRecord.farmer.name,
          farmerId: selectedRecord.farmer.tohfaFarmerId,
          category: undefined, // not on the DTO
          zone: selectedRecord.zone?.name,
          plot: selectedRecord.plot.name,
          plantingDate: selectedRecord.plantedOn ?? undefined,
          expectedHarvest: selectedRecord.expectedHarvestOn ?? undefined,
          stage: undefined, // not on the DTO
          lastUpdated: selectedRecord.updatedAt ?? undefined,
        } : undefined}
        onBack={() => setActiveSubScreen(detailOriginScreen)}
      />
    );
  }

  if (activeSubScreen === 'harvestForecast') {
    return (
      <>
        <HarvestForecastInsightsScreen
          can={can}
          onBack={backToCalendar}
          onOpenFilters={() => setShowFiltersModal(true)}
          farmerId={filterFarmerId}
          zoneId={filterZoneId}
          cropId={filterCropId}
        />
        <ProduceControlFiltersModal
          zones={modalZones}
          crops={modalCrops}
          farmers={modalFarmers}
          visible={showFiltersModal}
          onClose={() => setShowFiltersModal(false)}
          selectedFarmer={selectedFarmer}
          onChangeFarmer={setSelectedFarmer}
          selectedZone={selectedZone}
          onChangeZone={setSelectedZone}
          selectedCrop={selectedCrop}
          onChangeCrop={setSelectedCrop}
          selectedSeason={selectedSeason}
          onChangeSeason={setSelectedSeason}
          selectedGrowthStage={selectedGrowthStage}
          onChangeGrowthStage={setSelectedGrowthStage}
        />
      </>
    );
  }

  if (activeSubScreen === 'cropHistory') {
    return (
      <>
        <CropHistoryRecordsScreen
          can={can}
          farmerId={filterFarmerId}
          zoneId={filterZoneId}
          cropId={filterCropId}
          onBack={backToCalendar}
          onOpenFilters={() => setShowFiltersModal(true)}
          onSelectCropRecord={(recordId, record) => {
            setSelectedRecordId(recordId);
            setSelectedRecord(record);
            setDetailOriginScreen('cropHistory');
            setActiveSubScreen('cropDetail');
          }}
        />
        <ProduceControlFiltersModal
          zones={modalZones}
          crops={modalCrops}
          farmers={modalFarmers}
          visible={showFiltersModal}
          onClose={() => setShowFiltersModal(false)}
          selectedFarmer={selectedFarmer}
          onChangeFarmer={setSelectedFarmer}
          selectedZone={selectedZone}
          onChangeZone={setSelectedZone}
          selectedCrop={selectedCrop}
          onChangeCrop={setSelectedCrop}
          selectedSeason={selectedSeason}
          onChangeSeason={setSelectedSeason}
          selectedGrowthStage={selectedGrowthStage}
          onChangeGrowthStage={setSelectedGrowthStage}
        />
      </>
    );
  }

  return (
    <>
      <ProduceCalendarView
        can={can}
        onBack={onBack}
        onOpenCropData={() => setActiveSubScreen('cropData')}
        onOpenZoneBreakdown={() => setActiveSubScreen('zoneBreakdown')}
        onOpenHarvestForecast={() => setActiveSubScreen('harvestForecast')}
        onOpenCropHistory={() => setActiveSubScreen('cropHistory')}
      />
      <ProduceControlFiltersModal
          zones={modalZones}
          crops={modalCrops}
          farmers={modalFarmers}
        visible={showFiltersModal}
        onClose={() => setShowFiltersModal(false)}
        selectedFarmer={selectedFarmer}
        onChangeFarmer={setSelectedFarmer}
        selectedZone={selectedZone}
        onChangeZone={setSelectedZone}
        selectedCrop={selectedCrop}
        onChangeCrop={setSelectedCrop}
        selectedSeason={selectedSeason}
        onChangeSeason={setSelectedSeason}
        selectedGrowthStage={selectedGrowthStage}
        onChangeGrowthStage={setSelectedGrowthStage}
      />
    </>
  );
}
