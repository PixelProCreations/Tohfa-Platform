/**
 * Route wiring for Harvested Crops (farmRoutes.tsx):
 *  - All Active Crops' "Harvested crops (N) ›" row navigates to `HarvestedCrops`;
 *  - `HarvestedCrops` renders the new screen; Back returns to All Active Crops
 *    (goBack pops history first, the 'ActiveCrops' fallback is only for an empty
 *    stack), and a card opens the existing CropDetail with that crop selected;
 *  - the per-crop Inputs history is read-only for a HARVESTED selected crop,
 *    and unchanged for a growing crop or the farm-wide history;
 *  - the screen is in the farmer font allow-list.
 *
 * Every screen is mocked to a host string so only the route's prop wiring is
 * under test (same approach as soil_routes_ids.test.tsx).
 */
import { describe, it, expect, vi } from 'vitest';
import type React from 'react';

vi.mock('../screens/dashboard/WeatherScreen', () => ({ WeatherScreen: 'WeatherScreen' }));
vi.mock('../screens/dashboard/ActiveCropsScreen', () => ({ ActiveCropsScreen: 'ActiveCropsScreen' }));
vi.mock('../screens/dashboard/HarvestedCropsScreen', () => ({ HarvestedCropsScreen: 'HarvestedCropsScreen' }));
vi.mock('../screens/dashboard/TohfaCalendarScreen', () => ({ TohfaCalendarScreen: 'TohfaCalendarScreen' }));
vi.mock('../screens/dashboard/CropPlanningInsightScreen', () => ({ CropPlanningInsightScreen: 'CropPlanningInsightScreen' }));
vi.mock('../screens/farm/FarmManagementScreen', () => ({ FarmManagementScreen: 'FarmManagementScreen' }));
vi.mock('../screens/farm/livestock/DairyProduceScreen', () => ({ DairyProduceScreen: 'DairyProduceScreen' }));
vi.mock('../screens/farm/crops/CropManagementScreen', () => ({ CropManagementScreen: 'CropManagementScreen' }));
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
import { isFarmerFontScreen } from '../theme/farmerFontScreens';

const CROP: CropItem = {
  id: 'crop-beans',
  name: 'Beans',
  variety: 'French Bush',
  cropType: 'custom',
  zone: 'Zone A',
  zoneShort: 'Zone A',
  area: '',
  daysOld: null,
  statusType: 'harvest',
  statusDays: 0,
  statusText: '',
  accentColor: '',
};

function route(screen: string, params: Record<string, unknown> = {}, selectedCrop: CropItem | null = null) {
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

describe('Harvested Crops route', () => {
  it('ActiveCrops wires its "Harvested crops" row to the HarvestedCrops route', () => {
    const { element, navigate } = route('ActiveCrops');
    expect(element?.type).toBe('ActiveCropsScreen');
    (element!.props['onNavigateToHarvestedCrops'] as () => void)();
    expect(navigate).toHaveBeenCalledWith('HarvestedCrops');
  });

  it('HarvestedCrops is registered and renders the Harvested Crops screen', () => {
    const { element } = route('HarvestedCrops');
    expect(element).toBeDefined();
    expect(element!.type).toBe('HarvestedCropsScreen');
  });

  it('Back from HarvestedCrops returns to All Active Crops', () => {
    const { element, goBack } = route('HarvestedCrops');
    (element!.props['onNavigateBack'] as () => void)();
    expect(goBack).toHaveBeenCalledWith('ActiveCrops');
  });

  it('a harvested card opens the existing CropDetail with that crop selected, as All Active Crops does', () => {
    const harvested = route('HarvestedCrops');
    const crop: CropItem = { ...CROP, cropStatus: 'HARVESTED' };
    (harvested.element!.props['onNavigateToCropDetail'] as (c: CropItem) => void)(crop);
    expect(harvested.setSelectedCrop).toHaveBeenCalledWith(crop);
    expect(harvested.navigate).toHaveBeenCalledWith('CropDetail');

    const active = route('ActiveCrops');
    (active.element!.props['onNavigateToCropDetail'] as (c: CropItem) => void)(CROP);
    expect(active.navigate).toHaveBeenCalledWith('CropDetail');
  });

  it('renders in the farmer font like every other farmer screen', () => {
    expect(isFarmerFontScreen('HarvestedCrops')).toBe(true);
  });
});

describe('per-crop Inputs history is read-only for a HARVESTED crop', () => {
  it('a HARVESTED selected crop gets readOnly', () => {
    const { element } = route('CropInputsApplied', {}, { ...CROP, cropStatus: 'HARVESTED' });
    expect(element!.props['readOnly']).toBe(true);
  });

  it('a growing selected crop is unchanged (not read-only)', () => {
    const { element } = route('CropInputsApplied', {}, { ...CROP, statusType: 'growing' });
    expect(element!.props['readOnly']).toBe(false);
  });

  it('the farm-wide history (scope=all) is unchanged even if the last selected crop was harvested', () => {
    const { element } = route('CropInputsApplied', { scope: 'all' }, { ...CROP, cropStatus: 'HARVESTED' });
    expect(element!.props['crop']).toBeNull();
    expect(element!.props['readOnly']).toBe(false);
  });
});
