/**
 * Route wiring for the soil screens: which ids reach which screen.
 *
 * Two real bugs lived here. (1) Profile > Soil Test opens `SoilTest` with no
 * farmId; that screen resolves the farm itself, but its "Upload New Report"
 * callback took no argument, so the route forwarded `params.farmId` (undefined)
 * and UploadNewSoilTest always said "No farm selected". (3) Tapping a record in
 * Soil Test Records dropped the record id, so the detail always showed the
 * latest test instead of the one tapped.
 *
 * Every screen is mocked to a host string so only the route's prop wiring is
 * under test.
 */
import { describe, it, expect, vi } from 'vitest';
import type React from 'react';

vi.mock('../screens/farm/soil/SoilManagementScreen', () => ({ SoilManagementScreen: 'SoilManagementScreen' }));
vi.mock('../screens/farm/soil/SoilTestRecordsScreen', () => ({ SoilTestRecordsScreen: 'SoilTestRecordsScreen' }));
vi.mock('../screens/farm/soil/SoilHealthTrackerScreen', () => ({ SoilHealthTrackerScreen: 'SoilHealthTrackerScreen' }));
vi.mock('../screens/farm/soil/SoilTypeClassificationScreen', () => ({
  SoilTypeClassificationScreen: 'SoilTypeClassificationScreen',
}));
vi.mock('../screens/farm/soil/SoilAmendmentsLogScreen', () => ({ SoilAmendmentsLogScreen: 'SoilAmendmentsLogScreen' }));
vi.mock('../screens/farm/CreateSoilAmendmentScreen', () => ({ CreateSoilAmendmentScreen: 'CreateSoilAmendmentScreen' }));
vi.mock('../screens/farm/crops/CropRotationScreen', () => ({ CropRotationScreen: 'CropRotationScreen' }));
vi.mock('../screens/farm/soil/SoilMoistureTrackingScreen', () => ({
  SoilMoistureTrackingScreen: 'SoilMoistureTrackingScreen',
}));
vi.mock('../screens/farm/soil/ErosionConservationScreen', () => ({
  ErosionConservationScreen: 'ErosionConservationScreen',
}));
vi.mock('../screens/farm/CreateErosionNoteScreen', () => ({ CreateErosionNoteScreen: 'CreateErosionNoteScreen' }));
vi.mock('../screens/farm/soil/ExportSoilReportsScreen', () => ({ ExportSoilReportsScreen: 'ExportSoilReportsScreen' }));
vi.mock('../screens/farm/soil/UploadNewSoilTestScreen', () => ({ UploadNewSoilTestScreen: 'UploadNewSoilTestScreen' }));
vi.mock('../screens/profile/SoilTestScreen', () => ({ SoilTestScreen: 'SoilTestScreen' }));

import { renderSoilRoute } from '../routes/soilRoutes';
import type { FarmerRouteContext } from '../routes/types';

function route(screen: string, params: Record<string, unknown>) {
  const navigate = vi.fn();
  const element = renderSoilRoute({
    screen,
    params,
    navigate,
    goBack: vi.fn(),
  } as unknown as FarmerRouteContext) as React.ReactElement<Record<string, unknown>>;
  return { element, navigate };
}

describe('soil routes forward the ids the screen resolved', () => {
  it('SoilTest opened from Profile (no farmId param) passes the farm the screen resolved to UploadNewSoilTest', () => {
    const { element, navigate } = route('SoilTest', {});
    (element.props['onNavigateToNewSoilTest'] as (farmId: string) => void)('farm-resolved');
    expect(navigate).toHaveBeenCalledWith('UploadNewSoilTest', { farmId: 'farm-resolved' });
  });

  it('SoilTestRecords forwards the tapped record id (and the farm) to SoilTest', () => {
    const { element, navigate } = route('SoilTestRecords', { farmId: 'farm-1' });
    (element.props['onNavigateToRecordDetail'] as (recordId: string) => void)('rec-42');
    expect(navigate).toHaveBeenCalledWith('SoilTest', { farmId: 'farm-1', recordId: 'rec-42' });
  });

  it('SoilManagement keeps the farm the farmer chose in its own params, so Back from a sub-screen returns to it', () => {
    const setParams = vi.fn();
    const element = renderSoilRoute({
      screen: 'SoilManagement',
      params: { farmId: 'farm-2' },
      navigate: vi.fn(),
      goBack: vi.fn(),
      nav: { setParams },
    } as unknown as FarmerRouteContext) as React.ReactElement<Record<string, unknown>>;
    expect(element.props['farmId']).toBe('farm-2');
    (element.props['onFarmChange'] as (farmId: string) => void)('farm-3');
    expect(setParams).toHaveBeenCalledWith({ farmId: 'farm-3' });
  });

  it('UploadNewSoilTest opens Field Context for the farm chosen in the form, not the route farm', () => {
    // The farmer can switch farms inside the form; editing the route farm's water
    // sources then showed nothing on return. An empty route farm opened Field
    // Context with "No farm selected" and Save disabled.
    for (const routeFarm of ['farm-1', undefined]) {
      const { element, navigate } = route('UploadNewSoilTest', routeFarm ? { farmId: routeFarm } : {});
      (element.props['onNavigateToFieldContext'] as (farmId: string) => void)('farm-2');
      expect(navigate).toHaveBeenCalledWith('FieldContext', { farmId: 'farm-2', returnTo: 'UploadNewSoilTest' });
    }
  });

  it('SoilTest hands the recordId param to the screen, and none when absent', () => {
    expect(route('SoilTest', { farmId: 'farm-1', recordId: 'rec-42' }).element.props['recordId']).toBe('rec-42');
    expect(route('SoilTest', { farmId: 'farm-1' }).element.props['recordId']).toBeUndefined();
  });
});
