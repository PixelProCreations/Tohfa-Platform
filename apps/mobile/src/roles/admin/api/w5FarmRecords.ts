/**
 * A farmer's livestock, read by an admin (docs/openapi.yaml):
 *
 *   GET /admin/farmers/{farmerId}/livestock/animals    admin.livestock.view_all  (every animal, one response)
 *
 * Read-only: the spec has no admin write for it (no production log or
 * end-of-life route), so the screen's actions for it stay disabled.
 *
 * The farmer's farm assets are no longer read here: owner decision 2026-12-11
 * removed them from the admin Farm Records view (the server route stays).
 *
 * Field names are docs/openapi.yaml `Animal`, verbatim. No UI imports.
 */
import { useAdminQuery } from './hooks';
import { adminGet } from './http';
import { adminKeys } from './queryKeys';

export const FARM_RECORDS_MODULE = 'farmRecords';

export type AnimalSpecies = 'CATTLE' | 'BUFFALO' | 'GOAT' | 'POULTRY' | 'SHEEP';
export type AnimalSource = 'BORN_ON_FARM' | 'PURCHASED';
export type AnimalLifecycleStatus = 'ACTIVE' | 'SOLD' | 'TRANSFERRED' | 'CULLED' | 'DECEASED';

/** openapi Animal. */
export interface AnimalDto {
  id: string;
  tag: string;
  name: string | null;
  species: AnimalSpecies;
  breed: string | null;
  gender: 'FEMALE' | 'MALE';
  dateOfBirth: string | null;
  source: AnimalSource;
  purchasedOn: string | null;
  sourceFarm: string | null;
  organicStatus: 'ORGANIC' | 'TRANSITIONING' | 'CONVENTIONAL';
  lifecycleStatus: AnimalLifecycleStatus;
  withdrawalUntil: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface AnimalList {
  items: AnimalDto[];
}

function farmerPath(farmerId: string): string {
  return `/admin/farmers/${encodeURIComponent(farmerId)}`;
}

export function listAdminFarmerAnimals(farmerId: string, signal?: AbortSignal): Promise<AnimalList> {
  return adminGet<AnimalList>(`${farmerPath(farmerId)}/livestock/animals`, undefined, signal);
}

export const farmRecordKeys = {
  animals: (farmerId: string | undefined) =>
    adminKeys.scoped(FARM_RECORDS_MODULE, undefined, { resource: 'animals', farmerId: farmerId ?? null }),
};

export interface FarmRecordHookOptions {
  enabled?: boolean | undefined;
}

/** admin.livestock.view_all. The response carries every animal, so its length is a real count. */
export function useAdminFarmerAnimals(farmerId: string | undefined, options: FarmRecordHookOptions = {}) {
  const enabled = farmerId !== undefined && (options.enabled ?? true);
  const query = useAdminQuery(farmRecordKeys.animals(farmerId), (signal) => listAdminFarmerAnimals(farmerId ?? '', signal), {
    enabled,
  });
  return {
    animals: query.data?.items,
    isLoading: enabled && query.isPending,
    error: query.error,
    refresh: () => {
      void query.refetch();
    },
  };
}
