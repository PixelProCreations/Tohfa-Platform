/**
 * Route wiring for editing a crop (farmRoutes.tsx): Crop Detail's Edit opens
 * the crop form FOR THAT CROP (its id travels as a param), not a blank New
 * Crop form, and a saved edit updates the selected-crop snapshot before going
 * back, so Crop Detail shows the new values.
 *
 * Every screen is mocked to a host string so only the route's prop wiring is
 * under test (same approach as crop_stage_snapshot_route.test.tsx).
 */
import { describe, it, expect, vi } from 'vitest';
import type React from 'react';

vi.mock('../screens/dashboard/WeatherScreen', () => ({ WeatherScreen: 'WeatherScreen' }));
vi.mock('../screens/dashboard/ActiveCropsScreen', () => ({ ActiveCropsScreen: 'ActiveCropsScreen' }));
vi.mock('../screens/dashboard/HarvestedCropsScreen', () => ({ HarvestedCropsScreen: 'HarvestedCropsScreen' }));
vi.mock('../screens/dashboard/TohfaCalendarScreen', () => ({ TohfaCalendarScreen: 'TohfaCalendarScreen' }));
vi.mock('../screens/dashboard/TohfaCalendarCropDetailScreen', () => ({ TohfaCalendarCropDetailScreen: 'TohfaCalendarCropDetailScreen' }));
vi.mock('../screens/dashboard/CropPlanningInsightScreen', () => ({ CropPlanningInsightScreen: 'CropPlanningInsightScreen' }));
vi.mock('../screens/farm/FarmManagementScreen', () => ({ FarmManagementScreen: 'FarmManagementScreen' }));
vi.mock('../screens/farm/livestock/DairyProduceScreen', () => ({ DairyProduceScreen: 'DairyProduceScreen' }));
vi.mock('../screens/farm/crops/ProduceCalendarScreen', () => ({ ProduceCalendarScreen: 'ProduceCalendarScreen' }));
vi.mock('../screens/farm/crops/NewCropScreen', () => ({ NewCropScreen: 'NewCropScreen' }));
vi.mock('../screens/farm/crops/CropDetailScreen', () => ({ CropDetailScreen: 'CropDetailScreen' }));
vi.mock('../screens/farm/crops/CropMilestonesScreen', () => ({ CropMilestonesScreen: 'CropMilestonesScreen' }));
vi.mock('../screens/farm/diary/CropDiaryEntriesScreen', () => ({ CropDiaryEntriesScreen: 'CropDiaryEntriesScreen' }));
vi.mock('../screens/farm/crops/CropInputsAppliedScreen', () => ({ CropInputsAppliedScreen: 'CropInputsAppliedScreen' }));
vi.mock('../screens/farm/crops/InputManagementScreen', () => ({ InputManagementScreen: 'InputManagementScreen' }));
vi.mock('../screens/farm/crops/LogFertigationScreen', () => ({ LogFertigationScreen: 'LogFertigationScreen' }));
vi.mock('../screens/farm/pest/LogPestTreatmentScreen', () => ({ LogPestTreatmentScreen: 'LogPestTreatmentScreen' }));
vi.mock('../screens/farm/crops/AddInputAppliedScreen', () => ({ AddInputAppliedScreen: 'AddInputAppliedScreen' }));
vi.mock('../screens/farm/crops/EditInputAppliedScreen', () => ({ EditInputAppliedScreen: 'EditInputAppliedScreen' }));
vi.mock('../screens/farm/pest/PestManagementScreen', () => ({ PestManagementScreen: 'PestManagementScreen' }));
vi.mock('../screens/farm/pest/PestLibraryScreen', () => ({ PestLibraryScreen: 'PestLibraryScreen' }));
vi.mock('../screens/farm/pest/TreatmentScheduleScreen', () => ({ TreatmentScheduleScreen: 'TreatmentScheduleScreen' }));
vi.mock('../screens/farm/pest/WeatherRiskAnalyticsScreen', () => ({ WeatherRiskAnalyticsScreen: 'WeatherRiskAnalyticsScreen' }));
vi.mock('../screens/farm/crops/CropWorkforceHoursScreen', () => ({ CropWorkforceHoursScreen: 'CropWorkforceHoursScreen' }));
vi.mock('../screens/farm/crops/CropNPKContributionScreen', () => ({ CropNPKContributionScreen: 'CropNPKContributionScreen' }));

import { renderFarmRoute } from '../routes/farmRoutes';
import type { FarmerRouteContext } from '../routes/types';
import type { CropItem } from '../screens/farm/crops/cropItems';

const CROP: CropItem = {
  id: 'fc-beans',
  name: 'Beans',
  variety: 'French Bush',
  cropType: 'custom',
  zone: 'Zone B',
  zoneShort: 'Zone B',
  area: '',
  daysOld: null,
  statusType: 'growing',
  statusDays: null,
  statusText: '',
  accentColor: '',
};

function route(screen: string, selectedCrop: CropItem | null, params: Record<string, unknown> = {}) {
  const navigate = vi.fn();
  const goBack = vi.fn();
  const setSelectedCrop = vi.fn();
  const element = renderFarmRoute({
    screen,
    params,
    navigate,
    goBack,
    selections: { selectedCrop, setSelectedCrop },
  } as unknown as FarmerRouteContext) as React.ReactElement<Record<string, unknown>> | undefined;
  return { element, navigate, goBack, setSelectedCrop };
}

describe('Crop Detail Edit opens the form for the selected crop', () => {
  it('onEdit navigates to the crop form with the selected crop id', () => {
    const { element, navigate } = route('CropDetail', CROP);
    (element!.props['onEdit'] as () => void)();
    expect(navigate).toHaveBeenCalledWith('NewCrop', { farmCropId: 'fc-beans' });
  });

  it('the crop form route passes that id to the screen (edit mode)', () => {
    const { element } = route('NewCrop', CROP, { farmCropId: 'fc-beans' });
    expect(element?.type).toBe('NewCropScreen');
    expect(element!.props['farmCropId']).toBe('fc-beans');
  });

  it('a saved edit replaces the selected-crop snapshot and returns to Crop Detail', () => {
    const { element, setSelectedCrop, goBack } = route('NewCrop', CROP, { farmCropId: 'fc-beans' });
    const saved: CropItem = { ...CROP, variety: 'Contender' };
    (element!.props['onSaveCrop'] as (c: CropItem) => void)(saved);
    expect(setSelectedCrop).toHaveBeenCalledWith(saved);
    expect(goBack).toHaveBeenCalledWith('CropDetail');
  });

  it('the New Crop route without an id is the create form, as before', () => {
    const { element, setSelectedCrop, goBack } = route('NewCrop', null);
    expect(element!.props['farmCropId']).toBeUndefined();
    (element!.props['onSaveCrop'] as (c: CropItem) => void)({ ...CROP, id: 'fc-new' });
    expect(setSelectedCrop).not.toHaveBeenCalled();
    expect(goBack).toHaveBeenCalledWith('ProduceCalendar');
  });
});
