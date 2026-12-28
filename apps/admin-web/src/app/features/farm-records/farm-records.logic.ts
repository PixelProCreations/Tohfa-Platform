/**
 * Pure logic for Farmers Management → Farm Records: server DTO → the view models the screens already
 * render. No Angular, so plain-Node tests cover it (test/farm-records.logic.test.ts).
 *
 * Copied decision for decision from the Super Admin mobile app (origin/Dev):
 *   - screens/farmers/SuperAdminFarmRecordsListScreen.tsx: farm records are per farmer and the farmer
 *     list is the only source (no bulk farm-records endpoint); the card title is the farmer's own name
 *     (the list API sends no farm name), code and mobile are the server's, or the dash.
 *   - screens/farmers/FarmRecordsSection.tsx (toCropItem / toLivestockItem): what the API sends is
 *     shown as sent; what it does not send is the dash / empty, never a guess.
 *   - api/w5ProduceRecords.ts (CropRecordSummary) and api/w5FarmRecords.ts (Animal).
 * The mobile Diary tab has no admin endpoint, and a farmer's assets were removed from the admin Farm
 * Records view (owner decision 2026-12-11), so neither has a mapper here.
 */
import type { FarmerCropRecordMock, CropMasterMock } from '../farmers/farmer-crops.mock';
import type { LivestockAnimal, LivestockRecordDraft } from '../farmers/farmer-livestock.mock';
import type { FarmRecordRow } from './farm-records.mock';

/** The placeholder for a value the API does not send (mobile ADMIN_NO_VALUE). */
export const NO_VALUE = '—';

// ─── Permissions (docs/rbac.json) ────────────────────────────────────────────

export const FARMER_LIST_PERMISSION = 'farmer.profile.view_all';
export const PRODUCE_RECORDS_PERMISSION = 'produce.calendar.view_consolidated';
export const LIVESTOCK_VIEW_PERMISSION = 'admin.livestock.view_all';

// ─── DTOs (docs/openapi.yaml) ────────────────────────────────────────────────

export interface FarmRecordsPageMeta {
  nextCursor: string | null;
  hasMore: boolean;
}

export interface FarmRecordsPage<T> {
  items: T[];
  page: FarmRecordsPageMeta;
}

/** AdminFarmerListItem (the fields this screen reads). */
export interface AdminFarmerRecordListItemDto {
  id: string;
  tohfaFarmerId: string;
  fullName: string;
  mobile: string;
  accountStatus: 'PENDING' | 'ACTIVE' | 'DISABLED';
  zone: { id: string; code: string; name: string } | null;
  village?: string | null;
  farmingType?: string | null;
  /** SUM of the farmer's live farm areas as a 2-decimal string ("3.75"). */
  areaAcres?: string | null;
}

export type ProduceRecordStatusDto = 'PLANNED' | 'GROWING' | 'HARVESTED' | 'FAILED';

/** CropRecordSummary. */
export interface ProduceRecordSummaryDto {
  id: string;
  crop: { id: string; name: string; botanicalName: string | null };
  variety: string | null;
  farmer: { id: string; tohfaFarmerId: string; name: string };
  farm: { id: string; name: string };
  zone: { id: string; code: string; name: string } | null;
  plot: { id: string; name: string; areaAcres: number | null };
  status: ProduceRecordStatusDto;
  plantedOn: string | null;
  expectedHarvestOn: string | null;
  actualHarvestOn: string | null;
  expectedYieldKg: number | null;
  actualYieldKg: number | null;
  createdAt: string;
  updatedAt: string | null;
}

export type AnimalLifecycleStatusDto = 'ACTIVE' | 'SOLD' | 'TRANSFERRED' | 'CULLED' | 'DECEASED';

/** Animal. */
export interface AnimalDto {
  id: string;
  tag: string;
  name: string | null;
  species: 'CATTLE' | 'BUFFALO' | 'GOAT' | 'POULTRY' | 'SHEEP';
  breed: string | null;
  gender: 'FEMALE' | 'MALE';
  dateOfBirth: string | null;
  source: 'BORN_ON_FARM' | 'PURCHASED';
  purchasedOn: string | null;
  sourceFarm: string | null;
  organicStatus: 'ORGANIC' | 'TRANSITIONING' | 'CONVENTIONAL';
  lifecycleStatus: AnimalLifecycleStatusDto;
  withdrawalUntil: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string | null;
}

// ─── Farm Records list (one row per farmer) ──────────────────────────────────

/**
 * The list has two statuses; the mobile card shows the account status as the server has it, so
 * anything that is not ACTIVE (PENDING, DISABLED) is the inactive pill here.
 */
export function toFarmRecordRow(dto: AdminFarmerRecordListItemDto): FarmRecordRow {
  const nonBlank = (v: string | null | undefined): string => (v === null || v === undefined || v.trim() === '' ? NO_VALUE : v);
  return {
    id: dto.id,
    farmName: dto.fullName,
    farmerName: dto.fullName,
    farmerCode: nonBlank(dto.tohfaFarmerId),
    mobile: nonBlank(dto.mobile),
    location: dto.zone?.name ?? NO_VALUE,
    farmingType: nonBlank(dto.farmingType),
    landAreaAcres: nonBlank(dto.areaAcres),
    status: dto.accountStatus === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE',
  };
}

/** Distinct, sorted zone names of the loaded rows (the mobile screen offers only zones that exist). */
export function zoneOptions(rows: readonly FarmRecordRow[]): string[] {
  const zones = new Set<string>();
  for (const r of rows) if (r.location !== NO_VALUE) zones.add(r.location);
  return [...zones].sort((a, b) => a.localeCompare(b));
}

/** Distinct, sorted farming types of the loaded rows. */
export function farmingTypeOptions(rows: readonly FarmRecordRow[]): string[] {
  const types = new Set<string>();
  for (const r of rows) if (r.farmingType !== NO_VALUE) types.add(r.farmingType);
  return [...types].sort((a, b) => a.localeCompare(b));
}

// ─── Plant & Crops ───────────────────────────────────────────────────────────

const BLANK_MASTER_BASE: Omit<CropMasterMock, 'localName' | 'scientificName' | 'variety'> = {
  code: '',
  category: '',
  description: '',
  family: '',
  classification: '',
  season: '',
  zone: '',
  soil: '',
  examHarvestDays: 0,
  gradeSupported: '',
  stageDays: [],
  notes: '',
  hasImage: false,
  document: null,
  lastUpdatedOn: '',
  lastUpdatedBy: '',
};

/** A crop type with nothing known about it; the base for a planting the API has no master for. */
export function blankCropMaster(localName = ''): CropMasterMock {
  return { ...BLANK_MASTER_BASE, localName, scientificName: '', variety: '' };
}

/**
 * A crop record (CropRecordSummary) as the tab's card. The list carries no growth stage, grade, seed
 * source or notes, so those stay empty (mobile: stageIndex null draws an empty stage bar, the rest
 * is the dash). `displayId` is the dash: the record has only a UUID.
 */
export function toCropRecord(dto: ProduceRecordSummaryDto): FarmerCropRecordMock {
  return {
    id: dto.id,
    displayId: NO_VALUE,
    name: dto.variety === null || dto.variety === '' ? dto.crop.name : `${dto.crop.name} - ${dto.variety}`,
    zone: dto.zone?.name ?? NO_VALUE,
    plot: dto.plot.name,
    areaAcres: dto.plot.areaAcres ?? 0,
    status: dto.status,
    plantedOn: dto.plantedOn ?? '',
    expectedHarvestOn: dto.expectedHarvestOn,
    stageIndex: null,
    stageDates: [null, null, null, null, null, null, null],
    seedSource: NO_VALUE,
    grade: null,
    harvestedOn: dto.actualHarvestOn,
    yieldKg: dto.actualYieldKg,
    harvestSource: null,
    harvestNotes: '',
    addedBy: NO_VALUE,
    master: {
      ...blankCropMaster(dto.crop.name),
      scientificName: dto.crop.botanicalName ?? '',
      variety: dto.variety ?? '',
    },
  };
}

// ─── Livestock ───────────────────────────────────────────────────────────────

export function blankDraft(): LivestockRecordDraft {
  return {
    livestockType: '',
    livestockId: '',
    breed: '',
    gender: '',
    sourceFarm: '',
    organicStatus: '',
    tag: '',
    name: '',
    acquiredOn: '',
    basicNotes: '',
    hasPhoto: false,
    feedPlan: '',
    feedType: '',
    feedSource: '',
    feedNotes: '',
    productionType: '',
    productionSection: '',
    productionQuantity: '',
    productionGender: '',
    fatPercent: '',
    qualityGrade: '',
    appearanceType: '',
    productionNotes: '',
    breedType: '',
    sire: '',
    breedingMethod: '',
    breedColor: '',
    inseminationType: '',
    pregnancyCheckType: '',
    pregnancyResult: '',
    examinationMethod: '',
    calving: '',
    calvingOutcome: '',
    deliveryType: '',
    expectedDeliveryDay: '',
    breedingNotes: '',
    checkupType: '',
    healthStatus: '',
    treatmentType: '',
    medicineType: '',
    frequency: '',
    symptoms: '',
    examinationFindings: '',
    diagnosis: '',
    treatmentRequired: '',
    targetParasite: '',
    administrationRoute: '',
    healthNotes: '',
    nextCheckupOn: '',
  };
}

/**
 * An animal (openapi Animal) as the tab's row. Production logs are not in the admin read (mobile
 * shows the dash), so the count is 0 and `latest` is null. The acquisition date is `purchasedOn`
 * falling back to `dateOfBirth`, as mobile does. A non-ACTIVE lifecycle status is an ended record;
 * the server sends no end date or reason in the list, so those are empty.
 */
export function toLivestockAnimal(dto: AnimalDto): LivestockAnimal {
  const ended = dto.lifecycleStatus === 'ACTIVE' ? null : { eventType: dto.lifecycleStatus, date: '', reason: '' };
  return {
    id: dto.id,
    animalId: dto.tag,
    status: ended === null ? 'ACTIVE' : 'ENDED',
    productionLogCount: 0,
    latest: null,
    addedByFarmer: true,
    record: {
      ...blankDraft(),
      livestockType: dto.species,
      livestockId: dto.tag,
      breed: dto.breed ?? '',
      gender: dto.gender,
      sourceFarm: dto.source,
      organicStatus: dto.organicStatus,
      tag: dto.tag,
      name: dto.name ?? '',
      acquiredOn: dto.purchasedOn ?? dto.dateOfBirth ?? '',
      basicNotes: dto.notes ?? '',
    },
    ended,
  };
}

// ─── Paging ──────────────────────────────────────────────────────────────────

/** Upper bound on pages followed when loading a whole list, so a misbehaving cursor cannot loop forever. */
export const MAX_PAGES_FOLLOWED = 100;

/** The next cursor to request, or undefined when the server says there is no more. */
export function nextCursor(page: FarmRecordsPageMeta | undefined): string | undefined {
  return page !== undefined && page.hasMore && page.nextCursor !== null ? page.nextCursor : undefined;
}
