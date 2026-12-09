/**
 * BR-254 route wiring (farmRoutes.tsx): when the Milestones screen reports a new
 * crop status, the App-level selected-crop snapshot (`selections.selectedCrop`)
 * is updated, so screens that read it after the farmer navigates back (Crop
 * Detail's fallback, the per-crop Inputs history's read-only flag) are not
 * stale. Only the snapshot of THAT crop changes.
 *
 * Every screen is mocked to a host string so only the route's prop wiring is
 * under test (same approach as harvested_crops_route.test.tsx).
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
import type { FarmCropStatus } from '../api/crops';

const CROP: CropItem = {
  id: 'crop-beans',
  name: 'Beans',
  variety: 'French Bush',
  cropType: 'custom',
  zone: 'Zone A',
  zoneShort: 'Zone A',
  area: '',
  daysOld: null,
  statusType: 'growing',
  statusDays: null,
  statusText: '',
  accentColor: '',
};

type Updater = (prev: CropItem | null) => CropItem | null;

function route(screen: string, selectedCrop: CropItem | null, params: Record<string, unknown> = {}) {
  const setSelectedCrop = vi.fn();
  const element = renderFarmRoute({
    screen,
    params,
    navigate: vi.fn(),
    goBack: vi.fn(),
    selections: { selectedCrop, setSelectedCrop },
  } as unknown as FarmerRouteContext) as React.ReactElement<Record<string, unknown>> | undefined;
  return { element, setSelectedCrop };
}

/** Calls the route's onCropStatusChange and applies the state updater it passed, as React would. */
function reportStatus(selectedCrop: CropItem | null, status: FarmCropStatus, current: CropItem | null = selectedCrop) {
  const { element, setSelectedCrop } = route('CropMilestones', selectedCrop);
  expect(element?.type).toBe('CropMilestonesScreen');
  const onCropStatusChange = element!.props['onCropStatusChange'] as ((s: FarmCropStatus) => void) | undefined;
  expect(onCropStatusChange).toBeTypeOf('function');
  onCropStatusChange!(status);
  expect(setSelectedCrop).toHaveBeenCalledTimes(1);
  const arg = setSelectedCrop.mock.calls[0]![0] as Updater | CropItem | null;
  return typeof arg === 'function' ? arg(current) : arg;
}

describe('BR-254: the Milestones route keeps the selected-crop snapshot in step with the server', () => {
  it('BR-254: GROWING -> HARVESTED updates the snapshot, so the per-crop Inputs history becomes read-only', () => {
    const next = reportStatus(CROP, 'HARVESTED');
    expect(next).toEqual({ ...CROP, cropStatus: 'HARVESTED' });

    const { element } = route('CropInputsApplied', next);
    expect(element!.props['readOnly']).toBe(true);
  });

  it('BR-254: HARVESTED -> GROWING (last milestone reverted) clears read-only again', () => {
    const harvested: CropItem = { ...CROP, cropStatus: 'HARVESTED' };
    const next = reportStatus(harvested, 'GROWING');
    expect(next?.cropStatus).toBe('GROWING');

    const { element } = route('CropInputsApplied', next);
    expect(element!.props['readOnly']).toBe(false);
  });

  it('BR-254: the updater only touches the crop the Milestones screen was opened for', () => {
    const other: CropItem = { ...CROP, id: 'crop-other' };
    expect(reportStatus(CROP, 'HARVESTED', other)).toBe(other);
    expect(reportStatus(CROP, 'HARVESTED', null)).toBeNull();
  });
});
