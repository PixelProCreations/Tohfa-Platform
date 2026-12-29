/**
 * Route wiring for the Pest Management hub's farm choice (farmRoutes.tsx).
 *
 * A farmer with several farms picks one on the hub. The choice is written into
 * the hub's own route params, exactly as soilRoutes.tsx does for the soil hub,
 * so the history entry pushed when Library / Schedule / Weather Risk opens
 * carries it and Back returns to the same farm (not the primary one).
 *
 * Every screen is mocked to a host string so only the route's prop wiring is
 * under test (same approach as edit_crop_route.test.tsx). The hub's behaviour
 * itself is covered by pest_farm_choice.test.tsx.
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

function route(screen: string, params: Record<string, unknown> = {}) {
  const navigate = vi.fn();
  const setParams = vi.fn();
  const element = renderFarmRoute({
    screen,
    params,
    navigate,
    goBack: vi.fn(),
    nav: { setHistory: vi.fn(), setCurrentTab: vi.fn(), setParams, setScreen: vi.fn() },
    selections: { selectedCrop: null, setSelectedCrop: vi.fn() },
  } as unknown as FarmerRouteContext) as React.ReactElement<Record<string, unknown>> | undefined;
  return { element, navigate, setParams };
}

describe('Pest Management route keeps the farm the farmer chose', () => {
  it("a farm change is written into the hub's own route params, keeping the others", () => {
    const { element, setParams } = route('PestManagement', { other: 'x' });
    (element!.props['onFarmChange'] as (id: string) => void)('farm-1');
    expect(setParams).toHaveBeenCalledWith({ other: 'x', farmId: 'farm-1' });
  });

  it('the hub is opened on the farm carried in its params (so Back returns to it)', () => {
    const { element } = route('PestManagement', { farmId: 'farm-1' });
    expect(element!.props['farmId']).toBe('farm-1');
  });

  it('Library, Schedule and Weather Risk are opened with the farm the hub hands over', () => {
    const { element, navigate } = route('PestManagement');
    (element!.props['onNavigateToPestLibrary'] as (id: string) => void)('farm-1');
    (element!.props['onNavigateToSchedule'] as (id: string) => void)('farm-1');
    (element!.props['onNavigateToWeatherRisk'] as (id: string) => void)('farm-1');
    expect(navigate).toHaveBeenCalledWith('PestLibrary', { farmId: 'farm-1' });
    expect(navigate).toHaveBeenCalledWith('TreatmentSchedule', { farmId: 'farm-1' });
    expect(navigate).toHaveBeenCalledWith('WeatherRiskAnalytics', { farmId: 'farm-1' });
  });
});
