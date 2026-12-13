/**
 * Farm Diary tests (BR-40..BR-45).
 *
 *  1. SERVICE tests against a stateful in-memory fake repo. The fake honours
 *     the same contract as the real repo (owner id in every entry query,
 *     deleted_at excluded, is_active respected), so the tests assert what the
 *     service asks for AND what the caller gets back.
 *  2. RBAC tests against the real docs/rbac.json (BR-41a, BR-45a).
 *  3. ONE integration block against a real pool, soft-skipped when the diary
 *     tables are not migrated, proving the repo SQL parses against 0020/0021.
 */
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import type { Request, Response } from 'express';
import request from 'supertest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { loadRbac } from '../../rbac/loadRbac.js';
import { requirePermission, type ResolvedScope } from '../../rbac/requirePermission.js';
import { aScope, anActor, aFarmer, databaseReady, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import type { FarmsService } from '../farms/farms.service.js';
import type { Plot, FarmWithPlotCount } from '../farms/farms.repo.js';
import type { CropsService } from '../crops/crops.service.js';
import type { FarmCropResponse, FarmCropStatus } from '../crops/crops.schema.js';
import type {
  AttachPhotoData,
  CreateEntryData,
  DiaryEntryRecord,
  FarmDiaryRepo,
  ListEntriesArgs,
  UpdateEntryPatch,
  WorkerRowInput,
} from './farm-diary.repo.js';
import {
  adminDiaryCategoriesListResponse,
  adminDiaryTaxonomyListSchema,
  createDiaryActivitiesBody,
  createDiaryActivitiesResponse,
  createDiaryCategoryBody,
  createDiaryEntryBody,
  createDiarySubActivityBody,
  diaryEntryResponse,
  listDiaryEntriesQuery,
  updateDiaryCategoryBody,
  type CreateDiaryEntryBody,
  type DiaryCategoryResponse,
  type DiaryEntryResponse,
  type DiarySubActivityResponse,
  diaryTaxonomySubActivityResponse,
  updateDiarySubActivityBody,
} from './farm-diary.schema.js';
import {
  createAdminFarmerDiaryService,
  createDiaryTaxonomyAdminService,
  createFarmDiaryService,
  type TransactionRunner,
} from './farm-diary.service.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const FARMER_A = IDS.farmer;
const FARMER_B = '30000000-0000-4000-8000-000000000002';
const PLOT_A = '50000000-0000-4000-8000-00000000000a';
const PLOT_A_NO_CROP = '50000000-0000-4000-8000-0000000000a2';
const PLOT_B = '50000000-0000-4000-8000-00000000000b';
const CROP_A = '60000000-0000-4000-8000-00000000000a';
const CROP_A_PLANNED = '60000000-0000-4000-8000-0000000000a2';
const CROP_B = '60000000-0000-4000-8000-00000000000b';
// BR-258: crop types (crop_master ids) behind the fake farm crops.
const CM_CARROT = '80000000-0000-4000-8000-000000000001';
const CM_CABBAGE = '80000000-0000-4000-8000-000000000002';
const CM_BEANS = '80000000-0000-4000-8000-000000000003';
const CM_DELETED = '80000000-0000-4000-8000-000000000004';
const CROP_A_GREENHOUSE = '60000000-0000-4000-8000-0000000000a3';
// BR-273: registered workforce workers (`workers` rows) of farmer A and farmer B.
const REG_WORKER_A = '90000000-0000-4000-8000-00000000000a';
const REG_WORKER_B = '90000000-0000-4000-8000-00000000000b';

// Farms/plots fixtures for the diary's plot/active-crop pickers, which now
// call the real farms/crops modules instead of returning fixed fixtures.
// FARMER_A owns two farms (BR-40 doctrine: one operation, possibly several
// land locations) so the flattening in listPlots is actually exercised.
const FARM_A1 = '70000000-0000-4000-8000-000000000001';
const FARM_A2 = '70000000-0000-4000-8000-000000000002';
const FARM_B1 = '70000000-0000-4000-8000-000000000003';
const PLOT_GREENHOUSE = '50000000-0000-4000-8000-00000000000c';

function fakeFarm(id: string, farmerId: string, name: string, plotCount: number): FarmWithPlotCount {
  return {
    id,
    farmerId,
    name,
    surveyNumber: null,
    areaAcres: null,
    centroidLat: null,
    centroidLng: null,
    boundary: null,
    boundaryAreaAcres: null,
    boundaryDrawnBy: null,
    boundaryDrawnAt: null,
    boundaryVersion: 0,
    address: null,
    village: null,
    taluk: null,
    district: 'The Nilgiris',
    isPrimary: false,
    waterSources: [],
    landBoundaryContext: [],
    notes: null,
    createdAt: new Date(0).toISOString(),
    updatedAt: null,
    plotCount,
  };
}

function fakePlot(id: string, farmId: string, name: string, areaAcres: number | null): Plot {
  return {
    id,
    farmId,
    name,
    areaAcres,
    soilType: null,
    sunExposure: null,
    irrigationType: null,
    boundary: null,
    createdAt: new Date(0).toISOString(),
    updatedAt: null,
  };
}

/**
 * Fake FarmsService — mirrors the real one's ownership doctrine (a farm/plot
 * not owned by scope.farmerId is NOT_FOUND, root CLAUDE.md §2.1) without a
 * database, the same relationship createFakeRepo() has to farm-diary.repo.ts.
 */
function createFakeFarmsService(): FarmsService {
  const farms: FarmWithPlotCount[] = [
    fakeFarm(FARM_A1, FARMER_A, 'Home farm', 2),
    fakeFarm(FARM_A2, FARMER_A, 'Second farm', 1),
    fakeFarm(FARM_B1, FARMER_B, 'Another farmer’s farm', 1),
  ];
  const plotsByFarm: Record<string, Plot[]> = {
    [FARM_A1]: [fakePlot(PLOT_A, FARM_A1, 'Field A', 1.5), fakePlot(PLOT_A_NO_CROP, FARM_A1, 'Field A2', 0.75)],
    [FARM_A2]: [fakePlot(PLOT_GREENHOUSE, FARM_A2, 'Greenhouse 1', 0.25)],
    [FARM_B1]: [fakePlot(PLOT_B, FARM_B1, 'Foreign field', 2)],
  };

  return {
    async list(scope) {
      return farms.filter((f) => f.farmerId === scope.farmerId);
    },
    async listPlots(scope, farmId) {
      const farm = farms.find((f) => f.id === farmId);
      if (farm === undefined || farm.farmerId !== scope.farmerId) {
        throw new AppError('NOT_FOUND', { detail: 'Farm not found.' });
      }
      return plotsByFarm[farmId] ?? [];
    },
    async create() {
      throw new Error('not used by farm-diary tests');
    },
    async update() {
      throw new Error('not used by farm-diary tests');
    },
    async remove() {
      throw new Error('not used by farm-diary tests');
    },
    async createPlot() {
      throw new Error('not used by farm-diary tests');
    },
    async updatePlot() {
      throw new Error('not used by farm-diary tests');
    },
    async removePlot() {
      throw new Error('not used by farm-diary tests');
    },
  };
}

function fakeFarmCrop(
  id: string,
  plotId: string,
  status: FarmCropStatus,
  cropName: string,
  plantedOn: string | null,
): FarmCropResponse {
  return {
    id,
    plotId,
    cropMasterId: newId(),
    cropName,
    cropNameTa: null,
    cropIconKey: null,
    cropImageUrl: null,
    categorySlug: null,
    categoryName: null,
    status,
    plantedOn,
    expectedHarvestOn: null,
    actualHarvestOn: null,
    expectedYieldKg: null,
    actualYieldKg: null,
    seedVariety: null,
    seedCompany: null,
    seedQuantity: null,
    seedQuantityUnit: null,
    seedCostPaise: null,
    expectedGrade: null,
    notes: null,
    createdAt: new Date(0).toISOString(),
    updatedAt: null,
    createdByAdminId: null,
    createdByAdminName: null,
    addedOnBehalf: false,
  };
}

/**
 * Fake CropsService — mirrors cropsService.listFarmCrops's own doctrine: a
 * plotId owned by a different farmer returns an empty page, not an error
 * (root CLAUDE.md §2.1), and BR-46 means at most one GROWING row per plot.
 */
function createFakeCropsService(): CropsService {
  const plotOwners: Record<string, string> = {
    [PLOT_A]: FARMER_A,
    [PLOT_A_NO_CROP]: FARMER_A,
    [PLOT_GREENHOUSE]: FARMER_A,
    [PLOT_B]: FARMER_B,
  };
  const cropsByPlot: Record<string, FarmCropResponse[]> = {
    [PLOT_A]: [fakeFarmCrop(CROP_A, PLOT_A, 'GROWING', 'Carrot', '2026-08-01')],
    [PLOT_A_NO_CROP]: [fakeFarmCrop(CROP_A_PLANNED, PLOT_A_NO_CROP, 'PLANNED', 'Beetroot', null)],
    [PLOT_B]: [fakeFarmCrop(CROP_B, PLOT_B, 'GROWING', 'Cabbage', '2026-07-01')],
  };

  return {
    async listFarmCrops(scope, plotId, query) {
      if (plotOwners[plotId] !== scope.farmerId) {
        return { items: [], page: { nextCursor: null, hasMore: false } };
      }
      const rows = (cropsByPlot[plotId] ?? []).filter((c) => query.status === undefined || c.status === query.status);
      return { items: rows.slice(0, query.limit), page: { nextCursor: null, hasMore: false } };
    },
    async listCropMaster() {
      throw new Error('not used by farm-diary tests');
    },
    async createFarmCrop() {
      throw new Error('not used by farm-diary tests');
    },
    async getFarmCrop() {
      throw new Error('not used by farm-diary tests');
    },
    async updateFarmCrop() {
      throw new Error('not used by farm-diary tests');
    },
    async getPlotRotationHistory() {
      throw new Error('not used by farm-diary tests');
    },
  };
}

function farmerScope(farmerId: string, permission = 'farmer.diary.view_own'): ResolvedScope {
  return aScope({
    level: ScopeLevel.OWN,
    permission,
    roleCode: RoleCode.FARMER,
    farmerId,
    userId: newId(),
  });
}

const adminScope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'admin.diary_taxonomy.manage',
  roleCode: RoleCode.TOHFA_ADMIN,
  userId: IDS.userTohfaAdmin,
});

interface StoredEntry {
  id: string;
  farmerId: string;
  data: CreateEntryData;
  activityOn: string;
  deletedAt: Date | null;
  updatedAt: Date | null;
}

interface StoredWorker extends WorkerRowInput {
  id: string;
  entryId: string;
}

interface StoredPhoto extends AttachPhotoData {
  id: string;
  entryId: string;
  createdAt: Date;
}

/**
 * Stateful fake. Mirrors the real repo's WHERE clauses: every entry-level
 * method filters by the farmerId it is handed and excludes soft-deleted rows.
 */
function createFakeRepo() {
  const categories = new Map<string, DiaryCategoryResponse>([
    ['land_prep', { key: 'land_prep', name: 'Land Preparation', nameTa: null, iconKey: null, sortOrder: 1, isActive: true, appliesTo: 'CROP' }],
    ['sowing', { key: 'sowing', name: 'Sowing / Planting', nameTa: null, iconKey: null, sortOrder: 2, isActive: true, appliesTo: 'CROP' }],
  ]);
  const subs = new Map<string, DiarySubActivityResponse>([
    ['land_prep.ploughing', { key: 'land_prep.ploughing', categoryKey: 'land_prep', name: 'Ploughing', nameTa: null, sortOrder: 1, isActive: true }],
    ['land_prep.levelling', { key: 'land_prep.levelling', categoryKey: 'land_prep', name: 'Levelling', nameTa: null, sortOrder: 2, isActive: true }],
    ['sowing.direct_seeding', { key: 'sowing.direct_seeding', categoryKey: 'sowing', name: 'Direct seeding', nameTa: null, sortOrder: 1, isActive: true }],
  ]);
  const plots = new Map<string, string>([
    [PLOT_A, FARMER_A],
    [PLOT_A_NO_CROP, FARMER_A],
    [PLOT_B, FARMER_B],
    [PLOT_GREENHOUSE, FARMER_A],
  ]);
  const crops = [
    { id: CROP_A, plotId: PLOT_A, status: 'GROWING', cropMasterId: CM_CARROT },
    { id: CROP_A_PLANNED, plotId: PLOT_A_NO_CROP, status: 'PLANNED', cropMasterId: CM_CABBAGE },
    { id: CROP_B, plotId: PLOT_B, status: 'GROWING', cropMasterId: CM_CABBAGE },
    { id: CROP_A_GREENHOUSE, plotId: PLOT_GREENHOUSE, status: 'GROWING', cropMasterId: CM_BEANS },
  ];
  // BR-258: live crop_master ids (CM_DELETED is soft-deleted) and diary_sub_activity_crops.
  const liveCropMasters = new Set([CM_CARROT, CM_CABBAGE, CM_BEANS]);
  const cropLinks = new Map<string, Set<string>>();
  const entries = new Map<string, StoredEntry>();
  let workers: StoredWorker[] = [];
  let photos: StoredPhoto[] = [];
  // BR-273: active (non-deleted) registered worker id -> the farmer whose farm it is on.
  const registeredWorkers = new Map<string, string>([
    [REG_WORKER_A, FARMER_A],
    [REG_WORKER_B, FARMER_B],
  ]);

  const calls = {
    listEntriesArgs: [] as ListEntriesArgs[],
    findEntryFarmerIds: [] as string[],
    replaceWorkersExecutors: [] as Executor[],
  };

  const live = (farmerId: string, entryId: string): StoredEntry | null => {
    const e = entries.get(entryId);
    return e !== undefined && e.farmerId === farmerId && e.deletedAt === null ? e : null;
  };

  const toRecord = (e: StoredEntry): DiaryEntryRecord => {
    const ws = workers.filter((w) => w.entryId === e.id);
    return {
      id: e.id,
      plotId: e.data.plotId,
      plotName: e.data.plotId === null ? null : `Plot ${e.data.plotId.slice(-2)}`,
      farmCropId: e.data.farmCropId,
      cropName: e.data.farmCropId === null ? null : `Crop ${e.data.farmCropId.slice(-2)}`,
      // BR-271: an entry is a FARM entry iff it has no crop (same rule as the real repo).
      appliesTo: e.data.farmCropId === null ? 'FARM' : 'CROP',
      categoryKey: e.data.categoryKey,
      subActivityKey: e.data.subActivityKey,
      minutes: e.data.minutes,
      notes: e.data.notes,
      activityOn: e.activityOn,
      loggedAt: new Date().toISOString(),
      totalLabourCostPaise: Math.round(ws.reduce((sum, w) => sum + w.hoursWorked * w.wageRatePaise, 0)),
      createdAt: new Date().toISOString(),
      updatedAt: e.updatedAt === null ? null : e.updatedAt.toISOString(),
      createdByAdminId: e.data.createdByAdminId ?? null,
      createdByAdminName: null,
      addedOnBehalf: Boolean(e.data.createdByAdminId),
      activityFields: e.data.activityFields,
      voiceNoteUploadId: e.data.voiceNoteUploadId,
      voiceNoteKey: e.data.voiceNoteKey,
      voiceNoteDurationS: e.data.voiceNoteDurationS,
      activityTime: e.data.activityTime ?? null,
      workers: ws.map((w) => ({
        id: w.id,
        workerId: w.workerId,
        name: w.name,
        role: w.role,
        hoursWorked: w.hoursWorked,
        wageRatePaise: w.wageRatePaise,
        paymentStatus: w.paymentStatus,
      })),
      photos: photos
        .filter((p) => p.entryId === e.id)
        .map((p) => ({ id: p.id, storageKey: p.storageKey, mimeType: p.mimeType, sizeBytes: p.sizeBytes, createdAt: p.createdAt.toISOString() })),
    };
  };

  const repo: FarmDiaryRepo = {
    async listActiveTaxonomy() {
      // Mirrors the real repo's ORDER BY sort_order, key for both queries.
      const byOrder = <T extends { sortOrder: number; key: string }>(a: T, b: T): number =>
        a.sortOrder - b.sortOrder || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
      const activeCats = [...categories.values()].filter((c) => c.isActive).sort(byOrder);
      const activeKeys = new Set(activeCats.map((c) => c.key));
      return {
        categories: activeCats,
        subActivities: [...subs.values()].filter((s) => s.isActive && activeKeys.has(s.categoryKey)).sort(byOrder),
      };
    },
    // Same contract as the real repo (BR-256): every row, inactive included, categories and
    // sub-activities each ordered by sortOrder then key (as listActiveTaxonomy).
    async listAllTaxonomy() {
      const byOrder = <T extends { sortOrder: number; key: string }>(a: T, b: T): number =>
        a.sortOrder - b.sortOrder || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
      return {
        categories: [...categories.values()].sort(byOrder).map((c) => ({ ...c })),
        subActivities: [...subs.values()].sort(byOrder).map((s) => ({ ...s })),
      };
    },
    // BR-42a / BR-271: the category's scope when the pair is valid and both rows are active, else null.
    async findActiveSubActivityScope(_db, categoryKey, subActivityKey) {
      const s = subs.get(subActivityKey);
      const c = categories.get(categoryKey);
      return s !== undefined && c !== undefined && s.categoryKey === categoryKey && s.isActive && c.isActive
        ? c.appliesTo
        : null;
    },
    async isPlotOwnedByFarmer(_db, plotId, farmerId) {
      return plots.get(plotId) === farmerId;
    },
    async findGrowingCropOnPlot(_db, plotId, farmCropId) {
      const found = crops.find(
        (c) => c.plotId === plotId && c.status === 'GROWING' && (farmCropId === undefined || c.id === farmCropId),
      );
      return found?.id ?? null;
    },
    async createEntry(_db, data) {
      const id = newId();
      entries.set(id, {
        id,
        farmerId: data.farmerId,
        data: { ...data },
        activityOn: data.activityOn ?? '2026-09-24',
        deletedAt: null,
        updatedAt: null,
      });
      return id;
    },
    async replaceWorkers(db, entryId, ws) {
      calls.replaceWorkersExecutors.push(db);
      workers = workers.filter((w) => w.entryId !== entryId);
      for (const w of ws) workers.push({ ...w, id: newId(), entryId });
    },
    async findEntry(_db, farmerId, entryId) {
      calls.findEntryFarmerIds.push(farmerId);
      const e = live(farmerId, entryId);
      return e === null ? null : toRecord(e);
    },
    async getVoiceNoteMaxSeconds() {
      return 60;
    },
    async isVoiceNoteUploadAttached(_db, uploadId, excludeEntryId) {
      for (const e of entries.values()) {
        if (e.data.voiceNoteUploadId === uploadId && e.id !== excludeEntryId) return true;
      }
      return false;
    },
    async listEntries(_db, args) {
      calls.listEntriesArgs.push(args);
      const items = [...entries.values()]
        .filter((e) => e.farmerId === args.farmerId && e.deletedAt === null)
        .filter((e) => args.plotId === undefined || e.data.plotId === args.plotId)
        .filter((e) => args.date === undefined || e.activityOn === args.date)
        // BR-271: same filters as the real repo — a crop filter never matches a FARM entry.
        .filter((e) => args.farmCropId === undefined || e.data.farmCropId === args.farmCropId)
        .filter((e) => args.appliesTo === undefined || (args.appliesTo === 'FARM') === (e.data.farmCropId === null))
        .map((e) => {
          const r = toRecord(e);
          return {
            id: r.id,
            plotId: r.plotId,
            plotName: r.plotName,
            farmCropId: r.farmCropId,
            cropName: r.cropName,
            appliesTo: r.appliesTo,
            categoryKey: r.categoryKey,
            subActivityKey: r.subActivityKey,
            minutes: r.minutes,
            notes: r.notes,
            activityOn: r.activityOn,
            loggedAt: r.loggedAt,
            totalLabourCostPaise: r.totalLabourCostPaise,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
            createdByAdminId: r.createdByAdminId,
            createdByAdminName: r.createdByAdminName,
            addedOnBehalf: r.addedOnBehalf,
            activityTime: r.activityTime,
            voiceNoteDurationS: r.voiceNoteUploadId !== null ? r.voiceNoteDurationS : null,
            workerCount: r.workers.length,
            photoCount: r.photos.length,
          };
        });
      return { items, next: null };
    },
    async calendarDays(_db, farmerId, monthStart) {
      const month = monthStart.slice(0, 7);
      const counts = new Map<string, number>();
      for (const e of entries.values()) {
        if (e.farmerId !== farmerId || e.deletedAt !== null || !e.activityOn.startsWith(month)) continue;
        counts.set(e.activityOn, (counts.get(e.activityOn) ?? 0) + 1);
      }
      return [...counts.entries()].sort().map(([date, entryCount]) => ({ date, entryCount }));
    },
    async updateEntry(_db, farmerId, entryId, patch: UpdateEntryPatch) {
      const e = live(farmerId, entryId);
      if (e === null) return false;
      if (patch.categoryKey !== undefined) e.data.categoryKey = patch.categoryKey;
      if (patch.subActivityKey !== undefined) e.data.subActivityKey = patch.subActivityKey;
      if (patch.minutes !== undefined) e.data.minutes = patch.minutes;
      if (patch.activityFields !== undefined) e.data.activityFields = patch.activityFields;
      if (patch.notes !== undefined) e.data.notes = patch.notes;
      if (patch.activityOn !== undefined) e.activityOn = patch.activityOn;
      if (patch.activityTime !== undefined) e.data.activityTime = patch.activityTime;
      e.updatedAt = new Date();
      return true;
    },
    async softDeleteEntry(_db, farmerId, entryId) {
      const e = live(farmerId, entryId);
      if (e === null) return false;
      e.deletedAt = new Date();
      return true;
    },
    async addPhoto(_db, entryId, photo) {
      const stored: StoredPhoto = { ...photo, id: newId(), entryId, createdAt: new Date() };
      photos.push(stored);
      return { id: stored.id, storageKey: stored.storageKey, mimeType: stored.mimeType, sizeBytes: stored.sizeBytes, createdAt: stored.createdAt.toISOString() };
    },
    async deletePhoto(_db, farmerId, entryId, photoId) {
      const e = live(farmerId, entryId);
      const before = photos.length;
      if (e !== null) photos = photos.filter((p) => !(p.id === photoId && p.entryId === entryId));
      return photos.length < before;
    },
    async listCategoriesWithCounts(_db) {
      const items = Array.from(categories.values()).map((c) => ({
        ...c,
        subActivityCount: Array.from(subs.values()).filter((s) => s.categoryKey === c.key).length,
      }));
      const activeCategories = items.filter((c) => c.isActive).length;
      const retiredActivities = items.filter((c) => !c.isActive).length;
      const totalSubActivities = Array.from(subs.values()).length;
      const counts = {
        totalActivityTypes: items.length,
        activeCategories,
        totalSubActivities,
        retiredActivities,
      };
      return {
        items,
        ...counts,
        counts,
      };
    },
    async findCategory(_db, key) {
      const c = categories.get(key);
      return c === undefined ? null : { ...c };
    },
    async createCategory(_db, data) {
      const c: DiaryCategoryResponse = {
        key: data.key,
        name: data.name,
        nameTa: data.nameTa ?? null,
        iconKey: data.iconKey ?? null,
        sortOrder: data.sortOrder,
        isActive: true,
        appliesTo: data.appliesTo ?? 'CROP',
      };
      categories.set(c.key, c);
      return { ...c };
    },
    async updateCategory(_db, key, patch) {
      const c = categories.get(key);
      if (c === undefined) return null;
      const next = { ...c };
      if (patch.name !== undefined) next.name = patch.name;
      if (patch.nameTa !== undefined) next.nameTa = patch.nameTa;
      if (patch.iconKey !== undefined) next.iconKey = patch.iconKey;
      if (patch.sortOrder !== undefined) next.sortOrder = patch.sortOrder;
      if (patch.isActive !== undefined) next.isActive = patch.isActive;
      if (patch.appliesTo !== undefined) next.appliesTo = patch.appliesTo;
      categories.set(key, next);
      return { ...next };
    },
    async findSubActivity(_db, key) {
      const s = subs.get(key);
      return s === undefined ? null : { ...s };
    },
    async createSubActivity(_db, categoryKey, data) {
      const s: DiarySubActivityResponse = {
        key: data.key,
        categoryKey,
        name: data.name,
        nameTa: data.nameTa ?? null,
        sortOrder: data.sortOrder,
        isActive: true,
      };
      subs.set(s.key, s);
      return { ...s };
    },
    async updateSubActivity(_db, key, patch) {
      const s = subs.get(key);
      if (s === undefined) return null;
      const next = { ...s };
      if (patch.name !== undefined) next.name = patch.name;
      if (patch.nameTa !== undefined) next.nameTa = patch.nameTa;
      if (patch.sortOrder !== undefined) next.sortOrder = patch.sortOrder;
      if (patch.isActive !== undefined) next.isActive = patch.isActive;
      subs.set(key, next);
      return { ...next };
    },
    async findVisibleFarmerId(_db, _farmerScope, farmerId) {
      return farmerId;
    },
    // BR-273: same contract as the real repo — the subset that are live workers on this farmer's farms.
    async findLinkableWorkerIds(_db, farmerId, workerIds) {
      return workerIds.filter((id) => registeredWorkers.get(id) === farmerId);
    },
    // BR-258: same contracts as the real repo.
    async cropIdsBySubActivity(_db, subActivityKeys) {
      const out = new Map<string, string[]>();
      for (const key of subActivityKeys) {
        const set = cropLinks.get(key);
        if (set !== undefined && set.size > 0) out.set(key, [...set].sort());
      }
      return out;
    },
    async insertSubActivityCrops(_db, subActivityKey, cropIds) {
      if (cropIds.length === 0) return; // same as the real repo
      const set = cropLinks.get(subActivityKey) ?? new Set<string>();
      for (const id of cropIds) set.add(id);
      cropLinks.set(subActivityKey, set);
    },
    async replaceSubActivityCrops(_db, subActivityKey, cropIds) {
      if (cropIds.length === 0) cropLinks.delete(subActivityKey);
      else cropLinks.set(subActivityKey, new Set(cropIds));
    },
    async findLiveCropIds(_db, cropIds) {
      return cropIds.filter((id) => liveCropMasters.has(id));
    },
    async isSubActivityAllowedForFarmCrop(_db, subActivityKey, farmCropId) {
      const set = cropLinks.get(subActivityKey);
      if (set === undefined || set.size === 0) return true;
      const crop = crops.find((c) => c.id === farmCropId);
      return crop !== undefined && set.has(crop.cropMasterId);
    },
  };

  return { repo, entries, calls, getWorkers: () => workers, cropLinks, categories, subs };
}

/** A transaction client that records every SQL string sent through it. */
function recordingTx(): Executor & { sql: string[]; params: unknown[][] } {
  const sql: string[] = [];
  const params: unknown[][] = [];
  return {
    sql,
    params,
    query: (async (text: string, values?: unknown[]) => {
      sql.push(text);
      params.push(values ?? []);
      return { rows: [{ id: newId() }], rowCount: 1 };
    }) as unknown as Executor['query'],
  };
}

const noopDb: Executor = {
  query: async () => {
    throw new Error('the fake repo should never reach the database');
  },
};

function setup() {
  const fake = createFakeRepo();
  const tx = recordingTx();
  const txsOpened: Executor[] = [];
  const runTx: TransactionRunner = async (fn) => {
    txsOpened.push(tx);
    return fn(tx);
  };
  const farmsSvc = createFakeFarmsService();
  const cropsSvc = createFakeCropsService();
  const service = createFarmDiaryService({ repo: fake.repo, db: noopDb, runTx, farmsSvc, cropsSvc });
  const admin = createDiaryTaxonomyAdminService({ repo: fake.repo, runTx });
  return { ...fake, tx, txsOpened, service, admin };
}

function validBody(overrides: Partial<CreateDiaryEntryBody> = {}): CreateDiaryEntryBody {
  return {
    plotId: PLOT_A,
    categoryKey: 'land_prep',
    subActivityKey: 'land_prep.ploughing',
    minutes: 90,
    activityFields: {},
    workers: [],
    ...overrides,
  };
}

async function errorOf(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => {
      throw new Error('expected the call to reject');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

// ---------------------------------------------------------------------------
// BR-40 — own data only
// ---------------------------------------------------------------------------

describe('farm diary — BR-40 own-data only', () => {
  it("BR-40a: farmer A never sees farmer B's entry via list, calendar, plot filter or a guessed id", async () => {
    const { service, calls } = setup();
    const bEntry = await service.createEntry(farmerScope(FARMER_B, 'farmer.diary.create_own'), validBody({ plotId: PLOT_B, activityOn: '2026-09-10' }));
    const aEntry = await service.createEntry(farmerScope(FARMER_A, 'farmer.diary.create_own'), validBody({ activityOn: '2026-09-11' }));
    const scopeA = farmerScope(FARMER_A);

    const list = await service.listEntries(scopeA, { limit: 20 });
    expect(list.items.map((e) => e.id)).toEqual([aEntry.id]);

    // Passing B's plot id explicitly yields an empty list, not an error.
    const byBPlot = await service.listEntries(scopeA, { plotId: PLOT_B, limit: 20 });
    expect(byBPlot.items).toEqual([]);

    // The owner handed to the repo is always the caller's own farmer id.
    expect(calls.listEntriesArgs.every((a) => a.farmerId === FARMER_A)).toBe(true);

    const calendar = await service.getCalendar(scopeA, { month: '2026-09' });
    expect(calendar.days).toEqual([{ date: '2026-09-11', entryCount: 1 }]);

    // A guessed id is indistinguishable from a missing one: 404, never 403.
    const error = await errorOf(service.getEntry(scopeA, bEntry.id));
    expect(error.code).toBe('NOT_FOUND');
    expect(error.status).toBe(404);

    // And a client cannot smuggle a farmerId in: the body schema is strict.
    const smuggled = createDiaryEntryBody.safeParse({ ...validBody(), farmerId: FARMER_B });
    expect(smuggled.success).toBe(false);
  });

  it("BR-40a: creating an entry on another farmer's plot is NOT_FOUND, not 403", async () => {
    const { service } = setup();
    const error = await errorOf(service.createEntry(farmerScope(FARMER_A, 'farmer.diary.create_own'), validBody({ plotId: PLOT_B })));
    expect(error.code).toBe('NOT_FOUND');
    expect(error.status).toBe(404);
  });

  it('an actor with no farmer profile gets NOT_FOUND on /me endpoints (all-scope admins included)', async () => {
    const { service } = setup();
    const error = await errorOf(service.listEntries(aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN }), { limit: 20 }));
    expect(error.code).toBe('NOT_FOUND');
  });
});

// ---------------------------------------------------------------------------
// BR-41 — never customer-visible
// ---------------------------------------------------------------------------

describe('farm diary — BR-41 never customer-visible', () => {
  it('BR-41a: every farmer.diary.* permission grants CUSTOMER nothing', () => {
    const diaryPermissions = [...loadRbac().byCode.values()].filter((p) => p.code.startsWith('farmer.diary.'));
    expect(diaryPermissions.length).toBeGreaterThan(0);
    for (const permission of diaryPermissions) {
      const grant = permission.grants[RoleCode.CUSTOMER];
      expect(grant === undefined || grant === ScopeLevel.NONE, `${permission.code} grants CUSTOMER "${String(grant)}"`).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// BR-42 — create-time validation
// ---------------------------------------------------------------------------

describe('farm diary — BR-42 entry validation', () => {
  it('BR-42a: rejects a subActivityKey that does not belong to the categoryKey (422 DIARY_INVALID_SUB_ACTIVITY)', async () => {
    const { service, entries } = setup();
    const error = await errorOf(
      service.createEntry(
        farmerScope(FARMER_A, 'farmer.diary.create_own'),
        validBody({ categoryKey: 'land_prep', subActivityKey: 'sowing.direct_seeding' }),
      ),
    );
    expect(error.code).toBe('DIARY_INVALID_SUB_ACTIVITY');
    expect(error.status).toBe(422);
    expect(entries.size).toBe(0);
  });

  it('BR-42b: rejects a plot with no farm_crops row in status GROWING (422 DIARY_NO_ACTIVE_CROP)', async () => {
    const { service, entries } = setup();
    const error = await errorOf(
      service.createEntry(farmerScope(FARMER_A, 'farmer.diary.create_own'), validBody({ plotId: PLOT_A_NO_CROP })),
    );
    expect(error.code).toBe('DIARY_NO_ACTIVE_CROP');
    expect(error.status).toBe(422);
    expect(entries.size).toBe(0);
  });

  it('BR-42b: attaches the GROWING crop found server-side when the plot has one', async () => {
    const { service } = setup();
    const entry = await service.createEntry(farmerScope(FARMER_A, 'farmer.diary.create_own'), validBody());
    expect(entry.farmCropId).toBe(CROP_A);
  });

  it('BR-42c: rejects missing, zero or negative minutes (422 DIARY_MINUTES_REQUIRED)', async () => {
    const { service, entries } = setup();
    const scope = farmerScope(FARMER_A, 'farmer.diary.create_own');
    const { minutes: _omit, ...withoutMinutes } = validBody();
    for (const body of [withoutMinutes as CreateDiaryEntryBody, validBody({ minutes: 0 }), validBody({ minutes: -15 })]) {
      const error = await errorOf(service.createEntry(scope, body));
      expect(error.code).toBe('DIARY_MINUTES_REQUIRED');
      expect(error.status).toBe(422);
    }
    expect(entries.size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// BR-43 — owner-only edit / soft delete
// ---------------------------------------------------------------------------

describe('farm diary — BR-43 owner-only edit and soft delete', () => {
  it("BR-43a: PATCH or DELETE of another farmer's entry is NOT_FOUND (404), never 403, and changes nothing", async () => {
    const { service, entries } = setup();
    const aEntry = await service.createEntry(farmerScope(FARMER_A, 'farmer.diary.create_own'), validBody({ notes: 'original' }));

    const patchError = await errorOf(service.updateEntry(farmerScope(FARMER_B, 'farmer.diary.edit_own'), aEntry.id, { notes: 'hijacked' }));
    expect(patchError.code).toBe('NOT_FOUND');
    expect(patchError.status).toBe(404);

    const deleteError = await errorOf(service.deleteEntry(farmerScope(FARMER_B, 'farmer.diary.delete_own'), aEntry.id));
    expect(deleteError.code).toBe('NOT_FOUND');
    expect(deleteError.status).toBe(404);

    const stored = entries.get(aEntry.id)!;
    expect(stored.data.notes).toBe('original');
    expect(stored.deletedAt).toBeNull();
  });

  it('BR-43b: DELETE sets deleted_at, keeps the row, and hides it from list, calendar and get', async () => {
    const { service, entries } = setup();
    const scope = farmerScope(FARMER_A);
    const entry = await service.createEntry(farmerScope(FARMER_A, 'farmer.diary.create_own'), validBody({ activityOn: '2026-09-05' }));

    await service.deleteEntry(farmerScope(FARMER_A, 'farmer.diary.delete_own'), entry.id);

    const stored = entries.get(entry.id);
    expect(stored).toBeDefined(); // not physically removed
    expect(stored!.deletedAt).toBeInstanceOf(Date);

    expect((await service.listEntries(scope, { limit: 20 })).items).toEqual([]);
    expect((await service.getCalendar(scope, { month: '2026-09' })).days).toEqual([]);
    expect((await errorOf(service.getEntry(scope, entry.id))).code).toBe('NOT_FOUND');

    // A second delete is also NOT_FOUND — the row is gone from the caller's view.
    expect((await errorOf(service.deleteEntry(farmerScope(FARMER_A, 'farmer.diary.delete_own'), entry.id))).code).toBe('NOT_FOUND');
  });

  it('BR-43c: PATCH succeeds no matter how old activity_on is', async () => {
    const { service } = setup();
    const entry = await service.createEntry(farmerScope(FARMER_A, 'farmer.diary.create_own'), validBody({ activityOn: '2019-01-01' }));
    const updated = await service.updateEntry(farmerScope(FARMER_A, 'farmer.diary.edit_own'), entry.id, { notes: 'late correction', minutes: 45 });
    expect(updated.activityOn).toBe('2019-01-01');
    expect(updated.notes).toBe('late correction');
    expect(updated.minutes).toBe(45);
  });
});

// ---------------------------------------------------------------------------
// BR-44 — workforce
// ---------------------------------------------------------------------------

describe('farm diary — BR-44 workforce validation', () => {
  const worker = { name: 'Murugan', hoursWorked: 8, wageRatePaise: 5000, paymentStatus: 'PENDING' as const };

  it('BR-44a: hoursWorked <= 0 or > 24 is rejected with 422 DIARY_WORKER_HOURS_INVALID', async () => {
    const { service, entries } = setup();
    const scope = farmerScope(FARMER_A, 'farmer.diary.create_own');
    for (const hoursWorked of [0, -1, 24.5, 100]) {
      const error = await errorOf(service.createEntry(scope, validBody({ workers: [{ ...worker, hoursWorked }] })));
      expect(error.code).toBe('DIARY_WORKER_HOURS_INVALID');
      expect(error.status).toBe(422);
    }
    expect(entries.size).toBe(0);

    // Boundary: exactly 24 hours is allowed.
    const ok = await service.createEntry(scope, validBody({ workers: [{ ...worker, hoursWorked: 24 }] }));
    expect(ok.workers[0]!.hoursWorked).toBe(24);
  });

  it('BR-44a: the same check applies on PATCH', async () => {
    const { service } = setup();
    const entry = await service.createEntry(farmerScope(FARMER_A, 'farmer.diary.create_own'), validBody());
    const error = await errorOf(
      service.updateEntry(farmerScope(FARMER_A, 'farmer.diary.edit_own'), entry.id, { workers: [{ ...worker, hoursWorked: 25 }] }),
    );
    expect(error.code).toBe('DIARY_WORKER_HOURS_INVALID');
  });

  it('BR-44b: wageRatePaise <= 0 or non-integer is rejected with 422 DIARY_WAGE_RATE_INVALID', async () => {
    const { service, entries } = setup();
    const scope = farmerScope(FARMER_A, 'farmer.diary.create_own');
    for (const wageRatePaise of [0, -500, 250.5, 0.1]) {
      const error = await errorOf(service.createEntry(scope, validBody({ workers: [{ ...worker, wageRatePaise }] })));
      expect(error.code).toBe('DIARY_WAGE_RATE_INVALID');
      expect(error.status).toBe(422);
    }
    expect(entries.size).toBe(0);
  });

  it('BR-44c: updating workers fully replaces the prior set in the same transaction — no orphans', async () => {
    const { service, getWorkers, calls, tx } = setup();
    const entry = await service.createEntry(
      farmerScope(FARMER_A, 'farmer.diary.create_own'),
      validBody({
        workers: [
          { ...worker, name: 'A' },
          { ...worker, name: 'B' },
          { ...worker, name: 'C' },
        ],
      }),
    );
    expect(getWorkers().filter((w) => w.entryId === entry.id)).toHaveLength(3);

    const updated = await service.updateEntry(farmerScope(FARMER_A, 'farmer.diary.edit_own'), entry.id, {
      workers: [{ ...worker, name: 'D', hoursWorked: 1.5, wageRatePaise: 333 }],
    });

    const remaining = getWorkers().filter((w) => w.entryId === entry.id);
    expect(remaining.map((w) => w.name)).toEqual(['D']);
    expect(updated.workers.map((w) => w.name)).toEqual(['D']);
    // Labour cost is computed at read time from the current set (1.5 x 333 = 499.5 -> 500).
    expect(updated.totalLabourCostPaise).toBe(500);
    // Both writes ran on the transaction client, not the pool.
    expect(calls.replaceWorkersExecutors.every((executor) => executor === tx)).toBe(true);

    // Omitting `workers` leaves the set untouched.
    await service.updateEntry(farmerScope(FARMER_A, 'farmer.diary.edit_own'), entry.id, { notes: 'x' });
    expect(getWorkers().filter((w) => w.entryId === entry.id).map((w) => w.name)).toEqual(['D']);
  });
});

// ---------------------------------------------------------------------------
// BR-273 — a diary worker row may link a registered workforce worker
// ---------------------------------------------------------------------------

describe('farm diary — BR-273 link to a registered worker', () => {
  const typed = { name: 'Murugan', hoursWorked: 8, wageRatePaise: 5000, paymentStatus: 'PENDING' as const };
  const linked = { ...typed, name: 'Muthu', workerId: REG_WORKER_A };

  it('BR-273: the worker input accepts an optional uuid workerId (or null) and rejects anything else', () => {
    const base = { plotId: PLOT_A, categoryKey: 'land_prep', subActivityKey: 'land_prep.ploughing', minutes: 30 };
    expect(createDiaryEntryBody.safeParse({ ...base, workers: [linked] }).success).toBe(true);
    expect(createDiaryEntryBody.safeParse({ ...base, workers: [{ ...typed, workerId: null }] }).success).toBe(true);
    expect(createDiaryEntryBody.safeParse({ ...base, workers: [typed] }).success).toBe(true);
    expect(createDiaryEntryBody.safeParse({ ...base, workers: [{ ...typed, workerId: 'not-a-uuid' }] }).success).toBe(false);
  });

  it('BR-273: a farmer links their own registered worker; a typed row stays unlinked (workerId null)', async () => {
    const { service, getWorkers } = setup();
    const entry = await service.createEntry(farmerScope(FARMER_A, 'farmer.diary.create_own'), validBody({ workers: [linked, typed] }));
    expect(entry.workers.map((w) => [w.name, w.workerId])).toEqual([
      ['Muthu', REG_WORKER_A],
      ['Murugan', null],
    ]);
    expect(diaryEntryResponse.safeParse(entry).success).toBe(true);
    expect(getWorkers().filter((w) => w.entryId === entry.id).map((w) => w.workerId)).toEqual([REG_WORKER_A, null]);
  });

  it('BR-273: another farmer\'s worker and an unknown worker id are the same 422 on body.workers.<i>.workerId, and nothing is written', async () => {
    for (const workerId of [REG_WORKER_B, newId()]) {
      const { service, entries } = setup();
      const error = await errorOf(
        service.createEntry(farmerScope(FARMER_A, 'farmer.diary.create_own'), validBody({ workers: [typed, { ...typed, workerId }] })),
      );
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.status).toBe(422);
      expect(Object.keys(error.errors ?? {})).toEqual(['body.workers.1.workerId']);
      // Identical wording for both, so the response cannot tell "exists elsewhere" from "missing".
      expect(error.errors?.['body.workers.1.workerId']).toEqual(['is not a registered worker on your farm']);
      expect(error.detail).not.toContain(workerId);
      expect(entries.size).toBe(0);
    }
  });

  it('BR-273: a PATCH replacing the worker set is checked the same way and the link is re-sent with each row', async () => {
    const { service, getWorkers } = setup();
    const entry = await service.createEntry(farmerScope(FARMER_A, 'farmer.diary.create_own'), validBody({ workers: [linked] }));
    const editScope = farmerScope(FARMER_A, 'farmer.diary.edit_own');

    const error = await errorOf(service.updateEntry(editScope, entry.id, { workers: [{ ...typed, workerId: REG_WORKER_B }] }));
    expect(Object.keys(error.errors ?? {})).toEqual(['body.workers.0.workerId']);
    expect(getWorkers().filter((w) => w.entryId === entry.id).map((w) => w.workerId)).toEqual([REG_WORKER_A]);

    // Re-sending the row without workerId unlinks it (replace-the-whole-set semantics).
    const unlinked = await service.updateEntry(editScope, entry.id, { workers: [{ ...typed, name: 'Muthu' }] });
    expect(unlinked.workers.map((w) => w.workerId)).toEqual([null]);
  });

  it('BR-273: an admin entry on the farmer\'s behalf is checked against THAT farmer\'s workers, and the audit image carries workerId', async () => {
    const fake = setup();
    const onBehalf = createAdminFarmerDiaryService({ repo: fake.repo, db: noopDb, runTx: async (fn) => fn(fake.tx) });
    const adminFarmScope = aScope({ level: ScopeLevel.ALL, permission: 'farmer.farm_records.manage', roleCode: RoleCode.SUPER_ADMIN, userId: IDS.userSuperAdmin });

    const refused = await errorOf(onBehalf.createEntry(adminFarmScope, FARMER_A, validBody({ workers: [{ ...typed, workerId: REG_WORKER_B }] })));
    expect(Object.keys(refused.errors ?? {})).toEqual(['body.workers.0.workerId']);

    const ok = await onBehalf.createEntry(adminFarmScope, FARMER_A, validBody({ workers: [linked] }));
    expect(ok.workers.map((w) => w.workerId)).toEqual([REG_WORKER_A]);
    const auditJson = JSON.stringify(fake.tx.params);
    expect(auditJson).toContain(REG_WORKER_A);
  });
});

// ---------------------------------------------------------------------------
// BR-45 — admin-managed taxonomy
// ---------------------------------------------------------------------------

/** Runs the real requirePermission middleware and returns what it passed to next(). */
function runPermission(code: string, actor: ReturnType<typeof anActor>, method = 'POST'): unknown {
  let passed: unknown = 'not-called';
  const req = { actor, method } as unknown as Request;
  requirePermission(code)(req, {} as Response, (err?: unknown) => {
    passed = err;
  });
  return passed;
}

describe('farm diary — BR-45 admin-managed taxonomy', () => {
  it('BR-45a: FARMER and CUSTOMER get 403 on the admin taxonomy permission; SUPER/TOHFA admins pass', () => {
    const farmer = aFarmer();
    const customer = anActor({ userId: newId(), roles: [{ code: RoleCode.CUSTOMER }], customerId: IDS.customer });
    for (const actor of [farmer, customer]) {
      for (const method of ['GET', 'POST', 'PATCH']) {
        const err = runPermission('admin.diary_taxonomy.manage', actor, method);
        expect(err).toBeInstanceOf(AppError);
        expect((err as AppError).status).toBe(403);
        expect((err as AppError).code).toBe('FORBIDDEN');
      }
    }
    for (const role of [RoleCode.SUPER_ADMIN, RoleCode.TOHFA_ADMIN]) {
      expect(runPermission('admin.diary_taxonomy.manage', anActor({ roles: [{ code: role }] }))).toBeUndefined();
    }
  });

  it('BR-45b: deactivating an in-use sub-activity keeps existing entries intact, hides it from the farmer taxonomy, and BR-42a rejects it for new entries', async () => {
    const { service, admin } = setup();
    const createScope = farmerScope(FARMER_A, 'farmer.diary.create_own');
    const existing = await service.createEntry(createScope, validBody({ subActivityKey: 'land_prep.levelling' }));

    const deactivated = await admin.updateSubActivity(adminScope, 'land_prep.levelling', { isActive: false });
    expect(deactivated.isActive).toBe(false);

    // Existing entry is untouched and still readable — and still editable.
    const reread = await service.getEntry(farmerScope(FARMER_A), existing.id);
    expect(reread.subActivityKey).toBe('land_prep.levelling');
    const edited = await service.updateEntry(farmerScope(FARMER_A, 'farmer.diary.edit_own'), existing.id, { notes: 'still fine' });
    expect(edited.subActivityKey).toBe('land_prep.levelling');

    // Gone from the farmer's taxonomy fetch.
    const taxonomy = await service.getTaxonomy(farmerScope(FARMER_A));
    const landPrep = taxonomy.categories.find((c) => c.key === 'land_prep')!;
    expect(landPrep.subActivities.map((s) => s.key)).toEqual(['land_prep.ploughing']);

    // Rejected for new entries.
    const error = await errorOf(service.createEntry(createScope, validBody({ subActivityKey: 'land_prep.levelling' })));
    expect(error.code).toBe('DIARY_INVALID_SUB_ACTIVITY');

    // Deactivating a whole category removes it and hides its sub-activities too.
    await admin.updateCategory(adminScope, 'sowing', { isActive: false });
    const after = await service.getTaxonomy(farmerScope(FARMER_A));
    expect(after.categories.map((c) => c.key)).toEqual(['land_prep']);
    expect((await errorOf(service.createEntry(createScope, validBody({ categoryKey: 'sowing', subActivityKey: 'sowing.direct_seeding' })))).code).toBe(
      'DIARY_INVALID_SUB_ACTIVITY',
    );
  });

  it('BR-45c: every admin taxonomy mutation writes exactly one audit_log row on the same transaction client', async () => {
    const mutations: Array<(admin: ReturnType<typeof setup>['admin']) => Promise<unknown>> = [
      (admin) => admin.createCategory(adminScope, { key: 'harvest', name: 'Harvest', sortOrder: 9 }),
      (admin) => admin.updateCategory(adminScope, 'land_prep', { name: 'Land prep', isActive: false }),
      (admin) => admin.createSubActivity(adminScope, 'land_prep', { key: 'land_prep.mulching', name: 'Mulching', sortOrder: 3 }),
      (admin) => admin.updateSubActivity(adminScope, 'land_prep.ploughing', { isActive: false }),
    ];

    for (const mutate of mutations) {
      const { admin, tx, txsOpened } = setup();
      await mutate(admin);
      expect(txsOpened).toHaveLength(1);
      const auditInserts = tx.sql.filter((s) => s.includes('INSERT INTO audit_log'));
      expect(auditInserts).toHaveLength(1);
    }
  });

  it('BR-45c: a failed admin mutation writes no audit row', async () => {
    const { admin, tx } = setup();
    expect((await errorOf(admin.updateCategory(adminScope, 'no_such_category', { name: 'x' }))).code).toBe('NOT_FOUND');
    expect((await errorOf(admin.createCategory(adminScope, { key: 'land_prep', name: 'dup', sortOrder: 1 }))).code).toBe('CONFLICT');
    expect(
      (await errorOf(admin.createSubActivity(adminScope, 'land_prep', { key: 'sowing.wrong_parent', name: 'x', sortOrder: 1 }))).code,
    ).toBe('VALIDATION_FAILED');
    expect(tx.sql.filter((s) => s.includes('INSERT INTO audit_log'))).toHaveLength(0);
  });

  it('BR-146: GET /admin/diary/categories returns categories with subActivityCount and summary counts', async () => {
    const { admin } = setup();
    const result = await admin.listCategories(adminScope);
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.totalActivityTypes).toBe(result.items.length);
    expect(result.activeCategories).toBe(result.items.filter((c) => c.isActive).length);
    expect(result.retiredActivities).toBe(result.items.filter((c) => !c.isActive).length);
    expect(result.counts.totalActivityTypes).toBe(result.totalActivityTypes);
    expect(result.items[0]).toHaveProperty('subActivityCount');
  });
});

// ---------------------------------------------------------------------------
// BR-256 — admin list of the whole taxonomy, nested, inactive included
// ---------------------------------------------------------------------------

describe('farm diary — BR-256 admin taxonomy list', () => {
  it('BR-256a: returns every category with its nested sub-activities, inactive ones included, ordered by sortOrder then key (the farmer taxonomy order)', async () => {
    const { admin, service } = setup();
    // Ties on sortOrder are broken by KEY, deliberately against the name order.
    await admin.createCategory(adminScope, { key: 'zzz', name: 'Alpha', sortOrder: 2 }); // ties with sowing; name 'Alpha' would sort first, key 'zzz' sorts after
    await admin.createSubActivity(adminScope, 'land_prep', { key: 'land_prep.aaa_mulch', name: 'Mulching', sortOrder: 2 }); // ties with levelling; name sorts after, key sorts first
    await admin.updateSubActivity(adminScope, 'land_prep.levelling', { isActive: false });

    const { categories } = await admin.listCategories(adminScope);
    expect(categories.map((c) => c.key)).toEqual(['land_prep', 'sowing', 'zzz']);
    const landPrep = categories[0]!;
    expect(landPrep.subActivities.map((s) => [s.key, s.isActive])).toEqual([
      ['land_prep.ploughing', true],
      ['land_prep.aaa_mulch', true],
      ['land_prep.levelling', false],
    ]);

    // The farmer's New Entry list shows the active rows in the same relative order.
    const farmer = await service.getTaxonomy(farmerScope(FARMER_A));
    expect(farmer.categories.map((c) => c.key)).toEqual(categories.filter((c) => c.isActive).map((c) => c.key));
    expect(farmer.categories[0]!.subActivities.map((s) => s.key)).toEqual(
      landPrep.subActivities.filter((s) => s.isActive).map((s) => s.key),
    );
    expect(landPrep.subActivities.every((s) => s.categoryKey === 'land_prep')).toBe(true);
    expect(categories[1]!.subActivities.map((s) => s.key)).toEqual(['sowing.direct_seeding']);
  });

  it('BR-256b: a category with no sub-activities lists an empty array, not a missing key', async () => {
    const { admin } = setup();
    await admin.createCategory(adminScope, { key: 'livestock', name: 'Livestock', sortOrder: 9 });
    const { categories } = await admin.listCategories(adminScope);
    const livestock = categories.find((c) => c.key === 'livestock');
    expect(livestock?.subActivities).toEqual([]);
  });

  it('BR-256c: a category and sub-activity created by the admin service appear at once in the admin list, and in the farmer taxonomy while active', async () => {
    const { admin, service } = setup();
    await admin.createCategory(adminScope, { key: 'livestock', name: 'Livestock', nameTa: 'கால்நடை', sortOrder: 9 });
    await admin.createSubActivity(adminScope, 'livestock', { key: 'livestock.feeding', name: 'Feeding', sortOrder: 1 });

    const adminList = await admin.listCategories(adminScope);
    const adminCat = adminList.categories.find((c) => c.key === 'livestock');
    expect(adminCat?.nameTa).toBe('கால்நடை');
    expect(adminCat?.subActivities.map((s) => s.key)).toEqual(['livestock.feeding']);

    const farmerList = await service.getTaxonomy(farmerScope(FARMER_A));
    const farmerCat = farmerList.categories.find((c) => c.key === 'livestock');
    expect(farmerCat?.subActivities.map((s) => s.key)).toEqual(['livestock.feeding']);
  });

  it('BR-256d: deactivated rows stay in the admin list with isActive=false and are absent from the farmer list', async () => {
    const { admin, service } = setup();
    await admin.updateSubActivity(adminScope, 'land_prep.levelling', { isActive: false });
    await admin.updateCategory(adminScope, 'sowing', { isActive: false });

    const { categories } = await admin.listCategories(adminScope);
    expect(categories.find((c) => c.key === 'sowing')?.isActive).toBe(false);
    expect(categories.find((c) => c.key === 'sowing')?.subActivities.map((s) => s.key)).toEqual(['sowing.direct_seeding']);
    expect(categories.find((c) => c.key === 'land_prep')?.subActivities.find((s) => s.key === 'land_prep.levelling')?.isActive).toBe(false);

    const farmer = await service.getTaxonomy(farmerScope(FARMER_A));
    expect(farmer.categories.map((c) => c.key)).toEqual(['land_prep']);
    expect(farmer.categories[0]!.subActivities.map((s) => s.key)).toEqual(['land_prep.ploughing']);
  });

  it('BR-256e: FARMER and CUSTOMER get 403 on GET /v1/admin/diary/categories before any handler runs; no token is 401', async () => {
    const app = createApp();
    const farmerToken = signAccessToken({ sub: newId(), roles: [{ code: RoleCode.FARMER }], customerId: null, farmerId: newId() });
    const customerToken = signAccessToken({ sub: newId(), roles: [{ code: RoleCode.CUSTOMER }], customerId: newId(), farmerId: null });
    for (const token of [farmerToken, customerToken]) {
      const res = await request(app).get('/v1/admin/diary/categories').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
    }
    expect((await request(app).get('/v1/admin/diary/categories')).status).toBe(401);
    // The middleware layer, per role: the same permission the writes use (BR-45a).
    for (const actor of [aFarmer(), anActor({ userId: newId(), roles: [{ code: RoleCode.CUSTOMER }], customerId: IDS.customer })]) {
      expect((runPermission('admin.diary_taxonomy.manage', actor, 'GET') as AppError).status).toBe(403);
    }
  });

  it('BR-256f: the response validates against the strict zod schema, with subActivities on every category', async () => {
    const { admin } = setup();
    await admin.createCategory(adminScope, { key: 'livestock', name: 'Livestock', sortOrder: 9 });
    const result = await admin.listCategories(adminScope);
    const strict = adminDiaryTaxonomyListSchema; // strict all the way down (see the schema)
    const parsed = strict.safeParse({ categories: result.categories });
    expect(parsed.success).toBe(true);
    // Extra keys on a nested sub-activity are rejected.
    const tampered = structuredClone(result.categories);
    (tampered[0]!.subActivities[0] as Record<string, unknown>)['farmerId'] = 'x';
    expect(strict.safeParse({ categories: tampered }).success).toBe(false);
    // The pre-existing BR-146 summary fields are still served next to `categories`.
    expect(adminDiaryCategoriesListResponse.safeParse(result).success).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// BR-258 — diary activities created in one admin operation, optionally linked to crops
// ---------------------------------------------------------------------------

describe('farm diary — BR-258 activities with optional crop links', () => {
  const auditCount = (tx: { sql: string[] }): number => tx.sql.filter((q) => q.includes('INSERT INTO audit_log')).length;

  it('BR-258a: a new category and two activities are created in one call, with slug keys, sort orders after the last and created=true', async () => {
    const { admin, tx, txsOpened, categories, subs } = setup();
    const result = await admin.createActivities(adminScope, {
      category: { name: '  Pest   Control ', nameTa: 'பூச்சி கட்டுப்பாடு' },
      activities: [{ name: 'Neem Spray' }, { name: 'Pheromone Traps', nameTa: 'பொறிகள்' }],
      cropIds: [],
    });
    expect(result.category).toEqual({
      key: 'pest_control',
      name: 'Pest Control',
      nameTa: 'பூச்சி கட்டுப்பாடு',
      iconKey: null,
      sortOrder: 3, // after sowing (2)
      isActive: true,
      appliesTo: 'CROP', // BR-271: a new category defaults to CROP
      created: true,
    });
    expect(result.activities).toEqual([
      { key: 'pest_control.neem_spray', categoryKey: 'pest_control', name: 'Neem Spray', nameTa: null, sortOrder: 1, isActive: true, cropIds: [] },
      { key: 'pest_control.pheromone_traps', categoryKey: 'pest_control', name: 'Pheromone Traps', nameTa: 'பொறிகள்', sortOrder: 2, isActive: true, cropIds: [] },
    ]);
    expect(categories.has('pest_control')).toBe(true);
    expect(subs.has('pest_control.pheromone_traps')).toBe(true);
    expect(createDiaryActivitiesResponse.safeParse(result).success).toBe(true);
    // One transaction; one audit row for the category and one per activity, on that client (BR-258g).
    expect(txsOpened).toHaveLength(1);
    expect(auditCount(tx)).toBe(3);
  });

  it('BR-258a: a name whose slug collides with a different category\'s key gets a unique key', async () => {
    const { admin } = setup();
    const result = await admin.createActivities(adminScope, {
      category: { name: 'Land-Prep' }, // slug land_prep is taken by "Land Preparation"
      activities: [{ name: 'Stone picking' }],
      cropIds: [],
    });
    expect(result.category).toMatchObject({ key: 'land_prep_2', name: 'Land-Prep', created: true });
    expect(result.activities[0]!.key).toBe('land_prep_2.stone_picking');
  });

  it('BR-258b: an existing category is reused by case- and space-insensitive name, and by key, with created=false', async () => {
    const { admin, tx, categories } = setup();
    const byName = await admin.createActivities(adminScope, {
      category: { name: '  land   PREPARATION ' },
      activities: [{ name: 'Mulching' }],
      cropIds: [],
    });
    expect(byName.category).toEqual({ key: 'land_prep', name: 'Land Preparation', nameTa: null, iconKey: null, sortOrder: 1, isActive: true, appliesTo: 'CROP', created: false });
    expect(byName.activities).toEqual([
      { key: 'land_prep.mulching', categoryKey: 'land_prep', name: 'Mulching', nameTa: null, sortOrder: 3, isActive: true, cropIds: [] },
    ]);
    expect(auditCount(tx)).toBe(1); // only the activity: no category row was created

    const byKey = await admin.createActivities(adminScope, {
      category: { key: 'sowing', name: 'ignored when key is given' },
      activities: [{ name: 'Transplanting' }],
      cropIds: [],
    });
    expect(byKey.category).toMatchObject({ key: 'sowing', name: 'Sowing / Planting', created: false });
    expect(byKey.activities[0]).toMatchObject({ key: 'sowing.transplanting', sortOrder: 2 });
    expect(categories.size).toBe(2);
  });

  it('BR-258b: an unknown category key is 422 naming body.category.key and saves nothing', async () => {
    const { admin, tx, categories, subs } = setup();
    const error = await errorOf(
      admin.createActivities(adminScope, { category: { key: 'no_such', name: 'X' }, activities: [{ name: 'Y' }], cropIds: [] }),
    );
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.status).toBe(422);
    expect(error.errors).toHaveProperty(['body.category.key']);
    expect(categories.size).toBe(2);
    expect(subs.size).toBe(3);
    expect(auditCount(tx)).toBe(0);
  });

  it('BR-258c: a duplicate activity (existing key, existing name in any case, or a repeat in the request) is 409 CONFLICT and saves nothing, not even a new category', async () => {
    const { admin, tx, categories, subs } = setup();
    // An existing sub-activity whose key is not the slug of its name, so the NAME check is what catches it.
    await admin.createSubActivity(adminScope, 'sowing', { key: 'sowing.custom_bc', name: 'Broadcasting', sortOrder: 5 });
    const auditBefore = auditCount(tx);
    const subsBefore = subs.size;

    const cases = [
      { category: { name: 'Land Preparation' }, activities: [{ name: 'Mulching' }, { name: 'ploughing' }] }, // existing key land_prep.ploughing
      { category: { key: 'sowing', name: 'Sowing' }, activities: [{ name: ' BROADCASTING ' }] }, // existing name, different key
      { category: { name: 'Brand New Type' }, activities: [{ name: 'Weeding' }, { name: 'weeding' }] }, // repeat in the request
    ];
    for (const body of cases) {
      const error = await errorOf(admin.createActivities(adminScope, { ...body, cropIds: [CM_CARROT] }));
      expect(error.code).toBe('CONFLICT');
      expect(error.status).toBe(409);
    }
    expect(categories.has('brand_new_type')).toBe(false);
    expect(categories.size).toBe(2);
    expect(subs.size).toBe(subsBefore);
    expect(subs.has('land_prep.mulching')).toBe(false);
    expect(auditCount(tx)).toBe(auditBefore);
  });

  it('BR-258d: crop links are stored for every activity and returned as cropIds; duplicates collapse', async () => {
    const { admin, cropLinks } = setup();
    const result = await admin.createActivities(adminScope, {
      category: { name: 'Pest Control' },
      activities: [{ name: 'Neem Spray' }, { name: 'Sticky Traps' }],
      cropIds: [CM_CABBAGE, CM_CARROT, CM_CABBAGE],
    });
    const expected = [CM_CARROT, CM_CABBAGE].sort();
    expect(result.activities.map((a) => a.cropIds)).toEqual([expected, expected]);
    expect([...(cropLinks.get('pest_control.neem_spray') ?? [])].sort()).toEqual(expected);
    expect([...(cropLinks.get('pest_control.sticky_traps') ?? [])].sort()).toEqual(expected);
  });

  it('BR-258d: an unknown or deleted crop id is 422 naming body.cropIds and saves nothing', async () => {
    const { admin, tx, categories, subs, cropLinks } = setup();
    for (const bad of [newId(), CM_DELETED]) {
      const error = await errorOf(
        admin.createActivities(adminScope, { category: { name: 'Pest Control' }, activities: [{ name: 'Neem Spray' }], cropIds: [CM_CARROT, bad] }),
      );
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.errors).toHaveProperty(['body.cropIds']);
    }
    expect(categories.has('pest_control')).toBe(false);
    expect(subs.size).toBe(3);
    expect(cropLinks.size).toBe(0);
    expect(auditCount(tx)).toBe(0);
  });

  it('BR-258e: the admin list and the farmer taxonomy carry cropIds on every sub-activity; an unlinked one has []', async () => {
    const { admin, service } = setup();
    await admin.createActivities(adminScope, { category: { key: 'land_prep', name: 'x' }, activities: [{ name: 'Mulching' }], cropIds: [CM_BEANS] });

    const adminCat = (await admin.listCategories(adminScope)).categories.find((c) => c.key === 'land_prep')!;
    expect(adminCat.subActivities.map((s) => [s.key, s.cropIds])).toEqual([
      ['land_prep.ploughing', []],
      ['land_prep.levelling', []],
      ['land_prep.mulching', [CM_BEANS]],
    ]);
    expect(adminDiaryTaxonomyListSchema.safeParse({ categories: (await admin.listCategories(adminScope)).categories }).success).toBe(true);

    const farmerCat = (await service.getTaxonomy(farmerScope(FARMER_A))).categories.find((c) => c.key === 'land_prep')!;
    expect(farmerCat.subActivities.map((s) => [s.key, s.cropIds])).toEqual([
      ['land_prep.ploughing', []],
      ['land_prep.levelling', []],
      ['land_prep.mulching', [CM_BEANS]],
    ]);
  });

  it('BR-258f: a linked activity is rejected for another crop (422 naming subActivityKey) and accepted for its crop; an unlinked one is accepted for every crop', async () => {
    const { admin, service, entries } = setup();
    await admin.createActivities(adminScope, { category: { key: 'land_prep', name: 'x' }, activities: [{ name: 'Mulching' }], cropIds: [CM_BEANS] });
    const createScope = farmerScope(FARMER_A, 'farmer.diary.create_own');

    // PLOT_A grows carrot: the beans-only activity is refused, nothing is written.
    const error = await errorOf(service.createEntry(createScope, validBody({ plotId: PLOT_A, subActivityKey: 'land_prep.mulching' })));
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.status).toBe(422);
    expect(error.errors).toHaveProperty(['body.subActivityKey']);
    expect(entries.size).toBe(0);

    // The greenhouse grows beans: accepted.
    const ok = await service.createEntry(createScope, validBody({ plotId: PLOT_GREENHOUSE, subActivityKey: 'land_prep.mulching' }));
    expect(ok.farmCropId).toBe(CROP_A_GREENHOUSE);

    // Unlinked activity: every crop.
    for (const plotId of [PLOT_A, PLOT_GREENHOUSE]) {
      await service.createEntry(createScope, validBody({ plotId, subActivityKey: 'land_prep.ploughing' }));
    }
    expect(entries.size).toBe(3);

    // Editing an entry onto a linked activity its crop is not allowed is refused the same way.
    const carrotEntry = await service.createEntry(createScope, validBody({ plotId: PLOT_A, subActivityKey: 'land_prep.levelling' }));
    const editError = await errorOf(
      service.updateEntry(farmerScope(FARMER_A, 'farmer.diary.edit_own'), carrotEntry.id, { subActivityKey: 'land_prep.mulching' }),
    );
    expect(editError.code).toBe('VALIDATION_FAILED');
    expect((await service.getEntry(farmerScope(FARMER_A), carrotEntry.id)).subActivityKey).toBe('land_prep.levelling');
  });

  it('BR-258f: an admin entry on a farmer\'s behalf gets the same check', async () => {
    const fake = setup();
    await fake.admin.createActivities(adminScope, { category: { key: 'land_prep', name: 'x' }, activities: [{ name: 'Mulching' }], cropIds: [CM_BEANS] });
    const onBehalf = createAdminFarmerDiaryService({ repo: fake.repo, db: noopDb, runTx: async (fn) => fn(fake.tx) });
    const adminFarmScope = aScope({ level: ScopeLevel.ALL, permission: 'farmer.farm_records.manage', roleCode: RoleCode.SUPER_ADMIN, userId: IDS.userSuperAdmin });
    const error = await errorOf(onBehalf.createEntry(adminFarmScope, FARMER_A, validBody({ plotId: PLOT_A, subActivityKey: 'land_prep.mulching' })));
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.errors).toHaveProperty(['body.subActivityKey']);
    const ok = await onBehalf.createEntry(adminFarmScope, FARMER_A, validBody({ plotId: PLOT_GREENHOUSE, subActivityKey: 'land_prep.mulching' }));
    expect(ok.addedOnBehalf).toBe(true);
  });

  it('BR-258g: a failed create writes no audit row; a successful one writes all of them on the one transaction client', async () => {
    const { admin, tx, txsOpened } = setup();
    await errorOf(admin.createActivities(adminScope, { category: { name: 'New' }, activities: [{ name: 'A' }, { name: 'a' }], cropIds: [] }));
    expect(auditCount(tx)).toBe(0);
    await admin.createActivities(adminScope, { category: { name: 'New' }, activities: [{ name: 'A' }, { name: 'B' }], cropIds: [CM_CARROT] });
    expect(auditCount(tx)).toBe(3);
    expect(txsOpened.every((t) => t === tx)).toBe(true);
  });

  it('BR-258h: FARMER and CUSTOMER get 403 on POST /v1/admin/diary/activities, no token is 401; only Super and Tohfa admins hold the permission', async () => {
    const app = createApp();
    const farmerToken = signAccessToken({ sub: newId(), roles: [{ code: RoleCode.FARMER }], customerId: null, farmerId: newId() });
    const customerToken = signAccessToken({ sub: newId(), roles: [{ code: RoleCode.CUSTOMER }], customerId: newId(), farmerId: null });
    const body = { category: { name: 'X' }, activities: [{ name: 'Y' }] };
    for (const token of [farmerToken, customerToken]) {
      const res = await request(app).post('/v1/admin/diary/activities').set('Authorization', `Bearer ${token}`).send(body);
      expect(res.status).toBe(403);
    }
    expect((await request(app).post('/v1/admin/diary/activities').send(body)).status).toBe(401);
    for (const role of [RoleCode.FARMER_ADMIN, RoleCode.MAIN_WH_ADMIN, RoleCode.SUB_WH_ADMIN]) {
      expect((runPermission('admin.diary_taxonomy.manage', anActor({ roles: [{ code: role }] }), 'POST') as AppError).status).toBe(403);
    }
    for (const role of [RoleCode.SUPER_ADMIN, RoleCode.TOHFA_ADMIN]) {
      expect(runPermission('admin.diary_taxonomy.manage', anActor({ roles: [{ code: role }] }), 'POST')).toBeUndefined();
    }
  });

  it('BR-258i: the farmer taxonomy exposes exactly the old fields plus cropIds, nothing else', async () => {
    const { admin, service } = setup();
    await admin.createActivities(adminScope, { category: { key: 'land_prep', name: 'x' }, activities: [{ name: 'Mulching' }], cropIds: [CM_BEANS] });
    const taxonomy = await service.getTaxonomy(farmerScope(FARMER_A));
    expect(Object.keys(taxonomy).sort()).toEqual(['categories']);
    for (const category of taxonomy.categories) {
      // BR-271 adds appliesTo to every category.
      expect(Object.keys(category).sort()).toEqual(['appliesTo', 'iconKey', 'isActive', 'key', 'name', 'nameTa', 'sortOrder', 'subActivities']);
      for (const sub of category.subActivities) {
        expect(Object.keys(sub).sort()).toEqual(['categoryKey', 'cropIds', 'isActive', 'key', 'name', 'nameTa', 'sortOrder']);
      }
    }
  });

  // -------------------------------------------------------------------------
  // BR-258 extension: an admin EDITS an activity's crop links
  // -------------------------------------------------------------------------

  const auditRows = (tx: { sql: string[]; params: unknown[][] }): Array<{ action: string; before: unknown; after: unknown; changed: unknown }> =>
    tx.sql.flatMap((q, i) =>
      q.includes('INSERT INTO audit_log')
        ? [
            {
              action: tx.params[i]![3] as string,
              before: tx.params[i]![8] === null ? null : JSON.parse(tx.params[i]![8] as string),
              after: tx.params[i]![9] === null ? null : JSON.parse(tx.params[i]![9] as string),
              changed: tx.params[i]![10],
            },
          ]
        : [],
    );

  it('BR-258j: PATCH with cropIds REPLACES the linked crop set; [] makes the activity available for every crop; the response and the audit row carry cropIds', async () => {
    const { admin, tx, cropLinks } = setup();
    await admin.createActivities(adminScope, { category: { key: 'land_prep', name: 'x' }, activities: [{ name: 'Mulching' }], cropIds: [CM_BEANS] });
    const key = 'land_prep.mulching';

    const replaced = await admin.updateSubActivity(adminScope, key, { cropIds: [CM_CARROT, CM_CABBAGE, CM_CARROT] });
    expect(replaced.cropIds).toEqual([CM_CARROT, CM_CABBAGE].sort());
    expect([...(cropLinks.get(key) ?? [])].sort()).toEqual([CM_CARROT, CM_CABBAGE].sort()); // CM_BEANS is gone
    expect(diaryTaxonomySubActivityResponse.safeParse(replaced).success).toBe(true);

    // One audit row for the update, with before/after crop ids (after the 3 creation rows).
    const audit = auditRows(tx).filter((a) => a.action === 'diary_taxonomy.sub_activity.update');
    expect(audit).toHaveLength(1);
    expect((audit[0]!.before as { cropIds: string[] }).cropIds).toEqual([CM_BEANS]);
    expect((audit[0]!.after as { cropIds: string[] }).cropIds).toEqual([CM_CARROT, CM_CABBAGE].sort());
    expect(audit[0]!.changed).toEqual(['cropIds']);

    // Name-only edit leaves the links alone and still reports them.
    const renamed = await admin.updateSubActivity(adminScope, key, { name: 'Mulch laying' });
    expect(renamed.name).toBe('Mulch laying');
    expect(renamed.cropIds).toEqual([CM_CARROT, CM_CABBAGE].sort());

    // Name and links in one call.
    const both = await admin.updateSubActivity(adminScope, key, { name: 'Mulching', cropIds: [CM_BEANS] });
    expect(both).toMatchObject({ name: 'Mulching', cropIds: [CM_BEANS] });

    // [] clears: available for all crops.
    const cleared = await admin.updateSubActivity(adminScope, key, { cropIds: [] });
    expect(cleared.cropIds).toEqual([]);
    expect(cropLinks.has(key)).toBe(false);

    // A cropIds-only patch is a valid patch (the "at least one field" rule counts it).
    expect(updateDiarySubActivityBody.safeParse({ cropIds: [] }).success).toBe(true);
  });

  it('BR-258j: an unknown or deleted crop id on PATCH is 422 naming body.cropIds; nothing (name, links, audit) is changed', async () => {
    const { admin, tx, subs, cropLinks } = setup();
    await admin.createActivities(adminScope, { category: { key: 'land_prep', name: 'x' }, activities: [{ name: 'Mulching' }], cropIds: [CM_BEANS] });
    const key = 'land_prep.mulching';
    const auditBefore = auditRows(tx).length;
    for (const bad of [newId(), CM_DELETED]) {
      const error = await errorOf(admin.updateSubActivity(adminScope, key, { name: 'Renamed', cropIds: [CM_CARROT, bad] }));
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.status).toBe(422);
      expect(error.errors).toHaveProperty(['body.cropIds']);
    }
    expect(subs.get(key)!.name).toBe('Mulching');
    expect([...(cropLinks.get(key) ?? [])]).toEqual([CM_BEANS]);
    expect(auditRows(tx)).toHaveLength(auditBefore);
    // An unknown activity is still 404, not a crop error.
    expect((await errorOf(admin.updateSubActivity(adminScope, 'land_prep.nope', { cropIds: [CM_CARROT] }))).status).toBe(404);
  });

  it('BR-258k: POST .../sub-activities accepts optional cropIds, links them in the same transaction, and returns cropIds ([] when omitted)', async () => {
    const { admin, tx, txsOpened, cropLinks } = setup();
    const linked = await admin.createSubActivity(adminScope, 'land_prep', {
      key: 'land_prep.mulching',
      name: 'Mulching',
      sortOrder: 3,
      cropIds: [CM_BEANS, CM_CARROT, CM_BEANS],
    });
    expect(linked).toEqual({
      key: 'land_prep.mulching',
      categoryKey: 'land_prep',
      name: 'Mulching',
      nameTa: null,
      sortOrder: 3,
      isActive: true,
      cropIds: [CM_CARROT, CM_BEANS].sort(),
    });
    expect([...(cropLinks.get('land_prep.mulching') ?? [])].sort()).toEqual([CM_CARROT, CM_BEANS].sort());
    expect(txsOpened).toHaveLength(1);
    const audit = auditRows(tx);
    expect(audit).toHaveLength(1);
    expect((audit[0]!.after as { cropIds: string[] }).cropIds).toEqual([CM_CARROT, CM_BEANS].sort());

    const open = await admin.createSubActivity(adminScope, 'land_prep', { key: 'land_prep.weeding', name: 'Weeding', sortOrder: 4 });
    expect(open.cropIds).toEqual([]);
    expect(cropLinks.has('land_prep.weeding')).toBe(false);
  });

  it('BR-258k: an unknown or deleted crop id on POST .../sub-activities is 422 naming body.cropIds and creates nothing', async () => {
    const { admin, tx, subs, cropLinks } = setup();
    for (const bad of [newId(), CM_DELETED]) {
      const error = await errorOf(
        admin.createSubActivity(adminScope, 'land_prep', { key: 'land_prep.mulching', name: 'Mulching', sortOrder: 3, cropIds: [CM_CARROT, bad] }),
      );
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.status).toBe(422);
      expect(error.errors).toHaveProperty(['body.cropIds']);
    }
    expect(subs.has('land_prep.mulching')).toBe(false);
    expect(cropLinks.size).toBe(0);
    expect(auditRows(tx)).toHaveLength(0);
  });

  it('BR-258l: changing an activity\'s cropIds changes what a farmer entry is allowed (422 before, accepted after, and back)', async () => {
    const { admin, service, entries } = setup();
    const createScope = farmerScope(FARMER_A, 'farmer.diary.create_own');
    const key = 'land_prep.ploughing'; // seeded, unlinked: PLOT_A (carrot) and the greenhouse (beans) both accept it
    expect((await service.createEntry(createScope, validBody({ plotId: PLOT_A, subActivityKey: key }))).farmCropId).toBe(CROP_A);

    // Limit it to beans: the carrot plot is now refused (422), the beans plot still accepted.
    await admin.updateSubActivity(adminScope, key, { cropIds: [CM_BEANS] });
    const refused = await errorOf(service.createEntry(createScope, validBody({ plotId: PLOT_A, subActivityKey: key })));
    expect(refused.code).toBe('VALIDATION_FAILED');
    expect(refused.status).toBe(422);
    expect(refused.errors).toHaveProperty(['body.subActivityKey']);
    await service.createEntry(createScope, validBody({ plotId: PLOT_GREENHOUSE, subActivityKey: key }));

    // Editing an existing carrot entry onto it is refused too.
    const carrotEntry = await service.createEntry(createScope, validBody({ plotId: PLOT_A, subActivityKey: 'land_prep.levelling' }));
    expect(
      (await errorOf(service.updateEntry(farmerScope(FARMER_A, 'farmer.diary.edit_own'), carrotEntry.id, { subActivityKey: key }))).code,
    ).toBe('VALIDATION_FAILED');

    // Re-link it to carrot instead: the carrot plot is accepted, the beans plot refused.
    await admin.updateSubActivity(adminScope, key, { cropIds: [CM_CARROT] });
    await service.createEntry(createScope, validBody({ plotId: PLOT_A, subActivityKey: key }));
    expect((await errorOf(service.createEntry(createScope, validBody({ plotId: PLOT_GREENHOUSE, subActivityKey: key })))).status).toBe(422);

    // Clear the links: every crop again.
    await admin.updateSubActivity(adminScope, key, { cropIds: [] });
    await service.createEntry(createScope, validBody({ plotId: PLOT_GREENHOUSE, subActivityKey: key }));
    expect(entries.size).toBe(5);
  });

  it('BR-258j/k: cropIds on the sub-activity bodies is a bounded, strict uuid array', () => {
    const base = { key: 'land_prep.mulching', name: 'Mulching', sortOrder: 3 };
    expect(createDiarySubActivityBody.safeParse(base).success).toBe(true);
    expect(createDiarySubActivityBody.safeParse({ ...base, cropIds: [] }).success).toBe(true);
    expect(createDiarySubActivityBody.safeParse({ ...base, cropIds: [newId()] }).success).toBe(true);
    for (const cropIds of [['nope'], Array.from({ length: 51 }, () => newId()), 'x', [null]]) {
      expect(createDiarySubActivityBody.safeParse({ ...base, cropIds }).success).toBe(false);
      expect(updateDiarySubActivityBody.safeParse({ cropIds }).success).toBe(false);
    }
    expect(updateDiarySubActivityBody.safeParse({}).success).toBe(false);
  });

  it('BR-258: the request schema is strict and bounded', () => {
    const ok = { category: { name: 'Pest Control' }, activities: [{ name: 'Neem Spray' }] };
    expect(createDiaryActivitiesBody.parse(ok).cropIds).toEqual([]);
    const bad: unknown[] = [
      { ...ok, extra: 1 },
      { ...ok, category: { name: 'x', iconKey: 'bug' } },
      { ...ok, activities: [] },
      { ...ok, activities: Array.from({ length: 21 }, (_, i) => ({ name: `a${i}` })) },
      { ...ok, activities: [{ name: 'a', key: 'x.a' }] },
      { ...ok, activities: [{ name: '   ' }] },
      { ...ok, category: { name: 'x'.repeat(121) } },
      { ...ok, cropIds: ['not-a-uuid'] },
      { ...ok, cropIds: Array.from({ length: 51 }, () => newId()) },
      { activities: ok.activities },
    ];
    for (const body of bad) expect(createDiaryActivitiesBody.safeParse(body).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Photos and pickers
// ---------------------------------------------------------------------------

describe('farm diary — photos and plot/crop pickers', () => {
  it('attaches a DIARY_PHOTO key to an owned entry and refuses a foreign entry or a non-diary key', async () => {
    const { service } = setup();
    const entry = await service.createEntry(farmerScope(FARMER_A, 'farmer.diary.create_own'), validBody());
    const photo = { storageKey: 'diary_photo/abc.jpg', mimeType: 'image/jpeg' as const, sizeBytes: 1024 };

    const attached = await service.attachPhoto(farmerScope(FARMER_A, 'farmer.diary.edit_own'), entry.id, photo);
    expect(attached.storageKey).toBe('diary_photo/abc.jpg');

    expect((await errorOf(service.attachPhoto(farmerScope(FARMER_B, 'farmer.diary.edit_own'), entry.id, photo))).code).toBe('NOT_FOUND');
    expect(
      (await errorOf(service.attachPhoto(farmerScope(FARMER_A, 'farmer.diary.edit_own'), entry.id, { ...photo, storageKey: 'listing_photo/abc.jpg' }))).code,
    ).toBe('VALIDATION_FAILED');

    expect((await errorOf(service.deletePhoto(farmerScope(FARMER_B, 'farmer.diary.edit_own'), entry.id, attached.id))).code).toBe('NOT_FOUND');
    await service.deletePhoto(farmerScope(FARMER_A, 'farmer.diary.edit_own'), entry.id, attached.id);
    expect((await service.getEntry(farmerScope(FARMER_A), entry.id)).photos).toEqual([]);
  });

  it('listPlots flattens plots across every farm the farmer owns, and never a foreign farm’s plots', async () => {
    const { service } = setup();
    const plots = await service.listPlots(farmerScope(FARMER_A));

    // FARM_A1 (2 plots) + FARM_A2 (1 plot), flattened into one list.
    expect(plots.items.map((p) => p.id).sort()).toEqual([PLOT_A, PLOT_A_NO_CROP, PLOT_GREENHOUSE].sort());
    expect(plots.items.find((p) => p.id === PLOT_A)).toEqual({ id: PLOT_A, name: 'Field A', areaAcres: 1.5 });
    expect(plots.items.find((p) => p.id === PLOT_GREENHOUSE)).toEqual({
      id: PLOT_GREENHOUSE,
      name: 'Greenhouse 1',
      areaAcres: 0.25,
    });

    // FARM_B1's plot belongs to FARMER_B and must never appear here.
    expect(plots.items.some((p) => p.id === PLOT_B)).toBe(false);
  });

  it('listActiveCrops returns the plot’s single GROWING crop, or none, and never a foreign plot’s crop', async () => {
    const { service } = setup();

    const growing = await service.listActiveCrops(farmerScope(FARMER_A), PLOT_A);
    expect(growing.items).toEqual([{ id: CROP_A, cropName: 'Carrot', plantedOn: '2026-08-01' }]);

    // BR-46: at most one GROWING crop per plot. This plot's only crop is
    // PLANNED, so the GROWING picker reports none, not the planned one.
    const none = await service.listActiveCrops(farmerScope(FARMER_A), PLOT_A_NO_CROP);
    expect(none.items).toEqual([]);

    // PLOT_B belongs to FARMER_B: its GROWING crop must not leak to FARMER_A,
    // and the call is an empty result, not a 403/404 (root CLAUDE.md §2.1).
    const foreign = await service.listActiveCrops(farmerScope(FARMER_A), PLOT_B);
    expect(foreign.items).toEqual([]);
  });

  it('rejects a tampered list cursor with VALIDATION_FAILED', async () => {
    const { service } = setup();
    const error = await errorOf(service.listEntries(farmerScope(FARMER_A), { limit: 20, cursor: 'not-a-cursor' }));
    expect(error.code).toBe('VALIDATION_FAILED');
  });
});

// ---------------------------------------------------------------------------
// Integration — proves listPlots/listActiveCrops now read the REAL
// farms/plots/farm_crops tables through the farms/crops modules, not the
// fixed fixtures the old stubs returned.
//
// This block MUST run before "farmDiaryRepo (integration)" below: that
// block's afterAll closes the shared `pool` singleton once its own tests are
// done, and vitest runs this file's describes serially (vitest.config.ts
// pins `poolOptions.forks.singleFork`), so anything after it would try to
// query a closed pool.
// ---------------------------------------------------------------------------

describeIfDatabase('farm diary plot/crop pickers — real farms/crops modules (integration)', () => {
  it('listPlots and listActiveCrops return a freshly seeded farm/plot/farm_crop, not a fixture', async () => {
    const ready =
      (await databaseReady('farms')) && (await databaseReady('plots')) && (await databaseReady('farm_crops'));
    if (!ready) {
      console.warn('[skip] farms/plots/farm_crops tables not reachable — run `docker compose up -d && pnpm db:migrate`');
      return;
    }

    const { pool } = await import('../../db/pool.js');
    const { createFarmsService } = await import('../farms/farms.service.js');
    const { createPlotBody, createFarmBody } = await import('../farms/farms.schema.js');
    const { createCropsService } = await import('../crops/crops.service.js');
    const { createFarmCropBody, updateFarmCropBody } = await import('../crops/crops.schema.js');

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const userId = newId();
      const mobile = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
      await client.query(
        `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, $3, 'FARMER', 'ACTIVE')`,
        [userId, mobile, 'Diary Picker Integration Farmer'],
      );

      const farmerId = newId();
      await client.query(`INSERT INTO farmers (id, user_id, tohfa_farmer_id) VALUES ($1, $2, $3)`, [
        farmerId,
        userId,
        `TOHFA-DIARY-${farmerId.slice(0, 8)}`,
      ]);

      const scope: ResolvedScope = aScope({
        level: ScopeLevel.OWN,
        permission: 'farmer.diary.view_own',
        roleCode: RoleCode.FARMER,
        farmerId,
        userId,
      });

      const txRunner: TransactionRunner = async (fn) => fn(client);
      const farmsSvc = createFarmsService({ db: client, runTx: txRunner });
      const cropsSvc = createCropsService({ db: client, runTx: txRunner });
      const service = createFarmDiaryService({ db: client, runTx: txRunner, farmsSvc, cropsSvc });

      const farm = await farmsSvc.create(scope, createFarmBody.parse({ name: 'Integration Diary Farm' }));
      const plot = await farmsSvc.createPlot(
        scope,
        farm.id,
        createPlotBody.parse({ name: 'Integration Diary Zone', areaAcres: 2.4 }),
      );

      const cropMasterResult = await client.query<{ id: string; name: string }>(
        'SELECT id, name FROM crop_master WHERE deleted_at IS NULL LIMIT 1',
      );
      const cropMasterRow = cropMasterResult.rows[0];
      if (cropMasterRow === undefined) throw new Error('crop_master has no seed rows — run `pnpm db:seed`');

      const farmCrop = await cropsSvc.createFarmCrop(
        scope,
        plot.id,
        createFarmCropBody.parse({ cropMasterId: cropMasterRow.id, plantedOn: '2026-08-01' }),
      );
      const growingCrop = await cropsSvc.updateFarmCrop(
        scope,
        farmCrop.id,
        updateFarmCropBody.parse({ status: 'GROWING' }),
      );
      expect(growingCrop.status).toBe('GROWING');

      // listPlots: the freshly created plot appears, addressed by its REAL
      // database id — never one of the old STUB_PLOTS fixture UUIDs
      // (5d1a0000-...).
      const plots = await service.listPlots(scope);
      expect(plots.items.find((p) => p.id === plot.id)).toEqual({
        id: plot.id,
        name: 'Integration Diary Zone',
        areaAcres: 2.4,
      });
      expect(plots.items.some((p) => p.id.startsWith('5d1a0000'))).toBe(false);

      // listActiveCrops: the freshly created, now-GROWING crop — never the
      // old STUB_ACTIVE_CROP fixture (id 5d1ac000-..., name "Carrot").
      const crops = await service.listActiveCrops(scope, plot.id);
      expect(crops.items).toEqual([{ id: growingCrop.id, cropName: cropMasterRow.name, plantedOn: '2026-08-01' }]);
      expect(crops.items.some((c) => c.id.startsWith('5d1ac000'))).toBe(false);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});

// ---------------------------------------------------------------------------
// Integration — proves the repo SQL parses against migrations 0020/0021.
// ---------------------------------------------------------------------------

describeIfDatabase('farmDiaryRepo (integration)', () => {
  let ready = false;

  beforeAll(async () => {
    ready = (await databaseReady('diary_entries')) && (await databaseReady('diary_entry_workers'));
    if (!ready) console.warn('[skip] diary tables not migrated — run `pnpm db:migrate`');
  });

  it('runs the taxonomy, list, calendar and lookup queries against Postgres', async () => {
    if (!ready) return;
    const { pool } = await import('../../db/pool.js');
    const { farmDiaryRepo } = await import('./farm-diary.repo.js');
    const nobody = newId();

    const taxonomy = await farmDiaryRepo.listActiveTaxonomy(pool);
    expect(taxonomy.categories.every((c) => c.isActive)).toBe(true);

    const list = await farmDiaryRepo.listEntries(pool, {
      farmerId: nobody,
      monthStart: '2026-09-01',
      cursor: { activityOn: '2026-09-30', loggedAt: new Date().toISOString(), id: newId() },
      limit: 5,
    });
    expect(list.items).toEqual([]);
    expect(await farmDiaryRepo.calendarDays(pool, nobody, '2026-09-01')).toEqual([]);
    expect(await farmDiaryRepo.findEntry(pool, nobody, newId())).toBeNull();
    expect(await farmDiaryRepo.isPlotOwnedByFarmer(pool, newId(), nobody)).toBe(false);
    expect(await farmDiaryRepo.findGrowingCropOnPlot(pool, newId())).toBeNull();
    expect(await farmDiaryRepo.softDeleteEntry(pool, nobody, newId())).toBe(false);
  });
});

describeIfDatabase('BR-228: GET /v1/admin/farmers/:farmerId/diary', () => {
  const app = createApp();
  let ready = false;
  const createdIds = {
    entryIds: [] as string[],
    cropIds: [] as string[],
    plotIds: [] as string[],
    farmIds: [] as string[],
    farmerIds: [] as string[],
    userIds: [] as string[],
    zoneIds: [] as string[],
    warehouseId: '' as string,
  };
  let farmerAId = '';
  let farmerBId = '';
  let zoneAId = '';
  let zoneBId = '';
  let farmerAdminAToken = '';
  let superAdminToken = '';
  let farmerToken = '';

  beforeAll(async () => {
    ready = (await databaseReady('diary_entries')) && (await databaseReady('farmers')) && (await databaseReady('zones'));
    if (!ready) return;

    const { pool } = await import('../../db/pool.js');
    const wh = await pool.query<{ id: string }>(`SELECT id FROM warehouses WHERE is_active = true LIMIT 1`);
    createdIds.warehouseId = wh.rows[0]!.id;

    zoneAId = newId();
    zoneBId = newId();
    createdIds.zoneIds.push(zoneAId, zoneBId);
    await pool.query(
      `INSERT INTO zones (id, code, name, warehouse_id, is_active) VALUES ($1, $2, 'Zone Diary A', $3, true), ($4, $5, 'Zone Diary B', $3, true)`,
      [zoneAId, `ZDA-${zoneAId.slice(0, 6)}`, createdIds.warehouseId, zoneBId, `ZDB-${zoneBId.slice(0, 6)}`],
    );

    const farmerUserA = newId();
    const farmerUserB = newId();
    const adminAUser = newId();
    const superAdminUser = newId();
    createdIds.userIds.push(farmerUserA, farmerUserB, adminAUser, superAdminUser);

    const rnd = () => Math.floor(10000000 + Math.random() * 89999999);
    await pool.query(
      `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES
       ($1, $2, 'Diary Farmer A', 'FARMER', 'ACTIVE'),
       ($3, $4, 'Diary Farmer B', 'FARMER', 'ACTIVE'),
       ($5, $6, 'Diary Farmer Admin A', 'ADMIN', 'ACTIVE'),
       ($7, $8, 'Diary Super Admin', 'ADMIN', 'ACTIVE')`,
      [
        farmerUserA, `+9193${rnd()}`,
        farmerUserB, `+9193${rnd()}`,
        adminAUser, `+9193${rnd()}`,
        superAdminUser, `+9193${rnd()}`,
      ],
    );

    farmerAId = newId();
    farmerBId = newId();
    createdIds.farmerIds.push(farmerAId, farmerBId);
    await pool.query(
      `INSERT INTO farmers (id, user_id, tohfa_farmer_id, district, zone_id, application_status)
       VALUES ($1, $2, $3, 'The Nilgiris', $4, 'APPROVED'),
              ($5, $6, $7, 'The Nilgiris', $8, 'APPROVED')`,
      [farmerAId, farmerUserA, `TFA-${farmerAId.slice(0, 6)}`, zoneAId, farmerBId, farmerUserB, `TFB-${farmerBId.slice(0, 6)}`, zoneBId],
    );

    const farmA = newId();
    const farmB = newId();
    const plotA = newId();
    const plotB = newId();
    createdIds.farmIds.push(farmA, farmB);
    createdIds.plotIds.push(plotA, plotB);
    await pool.query(`INSERT INTO farms (id, farmer_id, name, district, is_primary) VALUES ($1, $2, 'Farm A', 'The Nilgiris', true), ($3, $4, 'Farm B', 'The Nilgiris', true)`, [farmA, farmerAId, farmB, farmerBId]);
    await pool.query(`INSERT INTO plots (id, farm_id, name, area_acres) VALUES ($1, $2, 'Plot A', 1.5), ($3, $4, 'Plot B', 2.0)`, [plotA, farmA, plotB, farmB]);

    const cmRes = await pool.query<{ id: string }>(`SELECT id FROM crop_master WHERE deleted_at IS NULL LIMIT 1`);
    const cropMasterId = cmRes.rows[0]!.id;
    const fcA = newId();
    const fcB = newId();
    createdIds.cropIds.push(fcA, fcB);
    await pool.query(
      `INSERT INTO farm_crops (id, plot_id, crop_id, status, planted_on) VALUES ($1, $2, $3, 'GROWING', '2026-08-01'), ($4, $5, $3, 'GROWING', '2026-08-01')`,
      [fcA, plotA, cropMasterId, fcB, plotB],
    );

    const e1 = newId();
    const e2 = newId();
    const eB = newId();
    createdIds.entryIds.push(e1, e2, eB);
    await pool.query(
      `INSERT INTO diary_entries (id, farmer_id, plot_id, farm_crop_id, category_key, sub_activity_key, minutes, notes, activity_on, logged_at) VALUES
       ($1, $2, $3, $4, 'land_prep', 'land_prep.ploughing_tilling', 45, 'First entry', '2026-09-10', '2026-09-10T08:00:00Z'),
       ($5, $2, $3, $4, 'land_prep', 'land_prep.ploughing_tilling', 60, 'Second entry', '2026-09-11', '2026-09-11T08:00:00Z'),
       ($6, $7, $8, $9, 'land_prep', 'land_prep.ploughing_tilling', 30, 'Foreign zone entry', '2026-09-12', '2026-09-12T08:00:00Z')`,
      [e1, farmerAId, plotA, fcA, e2, eB, farmerBId, plotB, fcB],
    );

    farmerAdminAToken = signAccessToken({
      sub: adminAUser,
      roles: [{ code: RoleCode.FARMER_ADMIN, zoneId: zoneAId }],
      customerId: null,
      farmerId: null,
    });
    superAdminToken = signAccessToken({
      sub: superAdminUser,
      roles: [{ code: RoleCode.SUPER_ADMIN }],
      customerId: null,
      farmerId: null,
    });
    farmerToken = signAccessToken({
      sub: farmerUserA,
      roles: [{ code: RoleCode.FARMER }],
      customerId: null,
      farmerId: farmerAId,
    });
  });

  afterAll(async () => {
    if (!ready) return;
    const { pool } = await import('../../db/pool.js');
    if (createdIds.entryIds.length > 0) await pool.query(`DELETE FROM diary_entries WHERE id = ANY($1::uuid[])`, [createdIds.entryIds]).catch(() => undefined);
    if (createdIds.cropIds.length > 0) await pool.query(`DELETE FROM farm_crops WHERE id = ANY($1::uuid[])`, [createdIds.cropIds]).catch(() => undefined);
    if (createdIds.plotIds.length > 0) await pool.query(`DELETE FROM plots WHERE id = ANY($1::uuid[])`, [createdIds.plotIds]).catch(() => undefined);
    if (createdIds.farmIds.length > 0) await pool.query(`DELETE FROM farms WHERE id = ANY($1::uuid[])`, [createdIds.farmIds]).catch(() => undefined);
    if (createdIds.farmerIds.length > 0) await pool.query(`DELETE FROM farmers WHERE id = ANY($1::uuid[])`, [createdIds.farmerIds]).catch(() => undefined);
    if (createdIds.userIds.length > 0) await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [createdIds.userIds]).catch(() => undefined);
    if (createdIds.zoneIds.length > 0) await pool.query(`DELETE FROM zones WHERE id = ANY($1::uuid[])`, [createdIds.zoneIds]).catch(() => undefined);
  });

  it('BR-228: rejects Farmer caller with 403 and hides out-of-zone / unknown farmers with 404', async () => {
    const forbidden = await request(app)
      .get(`/v1/admin/farmers/${farmerAId}/diary`)
      .set('Authorization', `Bearer ${farmerToken}`);
    expect(forbidden.status).toBe(403);

    const outOfZone = await request(app)
      .get(`/v1/admin/farmers/${farmerBId}/diary`)
      .set('Authorization', `Bearer ${farmerAdminAToken}`);
    expect(outOfZone.status).toBe(404);

    const unknown = await request(app)
      .get(`/v1/admin/farmers/${newId()}/diary`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(unknown.status).toBe(404);
  });

  it('BR-228: Farmer Admin reads in-zone diary with keyset pagination, Super Admin reads any farmer, and route is read-only', async () => {
    const page1 = await request(app)
      .get(`/v1/admin/farmers/${farmerAId}/diary?limit=1`)
      .set('Authorization', `Bearer ${farmerAdminAToken}`);
    expect(page1.status).toBe(200);
    expect(page1.body.items).toHaveLength(1);
    expect(page1.body.items[0].notes).toBe('Second entry');
    expect(page1.body.page.hasMore).toBe(true);
    expect(typeof page1.body.page.nextCursor).toBe('string');

    const page2 = await request(app)
      .get(`/v1/admin/farmers/${farmerAId}/diary?limit=1&cursor=${encodeURIComponent(page1.body.page.nextCursor)}`)
      .set('Authorization', `Bearer ${farmerAdminAToken}`);
    expect(page2.status).toBe(200);
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.items[0].notes).toBe('First entry');
    expect(page2.body.page.hasMore).toBe(false);

    const superB = await request(app)
      .get(`/v1/admin/farmers/${farmerBId}/diary`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(superB.status).toBe(200);
    expect(superB.body.items).toHaveLength(1);
    expect(superB.body.items[0].notes).toBe('Foreign zone entry');

    const writeAttempt = await request(app)
      .post(`/v1/admin/farmers/${farmerAId}/diary`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({});
    expect(writeAttempt.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// BR-267d..e & BR-268a..b (unit) — activityFields shape & date/time validation
// ---------------------------------------------------------------------------

function seedRealTaxonomyForUnitTests(
  categories: Map<string, DiaryCategoryResponse>,
  subs: Map<string, DiarySubActivityResponse>,
): void {
  categories.set('water_mgmt', {
    key: 'water_mgmt',
    name: 'Water Management',
    nameTa: null,
    iconKey: 'water_drop',
    sortOrder: 4,
    isActive: true,
    appliesTo: 'CROP',
  });
  categories.set('harvesting', {
    key: 'harvesting',
    name: 'Harvesting',
    nameTa: null,
    iconKey: 'agriculture',
    sortOrder: 9,
    isActive: true,
    appliesTo: 'CROP',
  });
  categories.set('pest_mgmt', {
    key: 'pest_mgmt',
    name: 'Pest Management',
    nameTa: null,
    iconKey: 'bug_report',
    sortOrder: 6,
    isActive: true,
    appliesTo: 'CROP',
  });
  subs.set('water_mgmt.irrigation', {
    key: 'water_mgmt.irrigation',
    categoryKey: 'water_mgmt',
    name: 'Irrigation',
    nameTa: null,
    sortOrder: 1,
    isActive: true,
  });
  subs.set('harvesting.harvesting', {
    key: 'harvesting.harvesting',
    categoryKey: 'harvesting',
    name: 'Harvesting',
    nameTa: null,
    sortOrder: 1,
    isActive: true,
  });
  subs.set('pest_mgmt.pest_scouting', {
    key: 'pest_mgmt.pest_scouting',
    categoryKey: 'pest_mgmt',
    name: 'Pest scouting',
    nameTa: null,
    sortOrder: 1,
    isActive: true,
  });
}

function addDaysIst(days: number): string {
  const ist = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const d = new Date(`${ist}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

describe('farm diary — BR-267d..e & BR-268a..b (unit)', () => {
  it('BR-267d: create accepts valid details for irrigation, harvesting, pest scouting; rejects invalid with 422 before any write', async () => {
    const { service, categories, subs, entries, getWorkers } = setup();
    seedRealTaxonomyForUnitTests(categories, subs);
    const scope = farmerScope(FARMER_A, 'farmer.diary.create_own');

    const irr = await service.createEntry(
      scope,
      validBody({
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        activityFields: { irrigationMethod: 'DRIP', labourCount: 2 },
      }),
    );
    expect(irr.activityFields).toEqual({ irrigationMethod: 'DRIP', labourCount: 2 });

    const harv = await service.createEntry(
      scope,
      validBody({
        categoryKey: 'harvesting',
        subActivityKey: 'harvesting.harvesting',
        activityFields: { quantityHarvested: { value: 12.5, unit: 'KG' }, labourCount: 3 },
      }),
    );
    expect(harv.activityFields).toEqual({ quantityHarvested: { value: 12.5, unit: 'KG' }, labourCount: 3 });

    const pest = await service.createEntry(
      scope,
      validBody({
        categoryKey: 'pest_mgmt',
        subActivityKey: 'pest_mgmt.pest_scouting',
        activityFields: { pestFound: 'APHIDS', severity: 'MEDIUM' },
      }),
    );
    expect(pest.activityFields).toEqual({ pestFound: 'APHIDS', severity: 'MEDIUM' });

    const countBefore = entries.size;
    const workersBefore = getWorkers().length;
    const bad = await errorOf(
      service.createEntry(
        scope,
        validBody({
          categoryKey: 'water_mgmt',
          subActivityKey: 'water_mgmt.irrigation',
          activityFields: { irrigationMethod: 'Drip' },
          workers: [{ name: 'Worker 1', hoursWorked: 2, wageRatePaise: 50000, paymentStatus: 'PENDING' }],
        }),
      ),
    );
    expect(bad.status).toBe(422);
    expect(bad.code).toBe('VALIDATION_FAILED');
    expect(bad.errors).toHaveProperty('body.activityFields.irrigationMethod');
    expect(entries.size).toBe(countBefore);
    expect(getWorkers().length).toBe(workersBefore);
  });

  it('BR-267e: edit re-checks effective details against effective subActivityKey, allows notes-only edits on legacy rows', async () => {
    const { service, categories, subs, entries } = setup();
    seedRealTaxonomyForUnitTests(categories, subs);
    const createScope = farmerScope(FARMER_A, 'farmer.diary.create_own');
    const editScope = farmerScope(FARMER_A, 'farmer.diary.edit_own');

    const irr = await service.createEntry(
      createScope,
      validBody({
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        activityFields: { irrigationMethod: 'DRIP', labourCount: 2 },
      }),
    );

    // Changing only subActivityKey so stored { irrigationMethod: 'DRIP' } fails harvesting check
    const mismatch = await errorOf(
      service.updateEntry(editScope, irr.id, {
        categoryKey: 'harvesting',
        subActivityKey: 'harvesting.harvesting',
      }),
    );
    expect(mismatch.status).toBe(422);
    expect(mismatch.code).toBe('VALIDATION_FAILED');
    expect(mismatch.errors).toHaveProperty('body.activityFields.irrigationMethod');

    // Sending matching details alongside the new subActivityKey succeeds
    const fixed = await service.updateEntry(editScope, irr.id, {
      categoryKey: 'harvesting',
      subActivityKey: 'harvesting.harvesting',
      activityFields: { quantityHarvested: { value: 25, unit: 'KG' }, labourCount: 3 },
    });
    expect(fixed.subActivityKey).toBe('harvesting.harvesting');
    expect(fixed.activityFields).toEqual({ quantityHarvested: { value: 25, unit: 'KG' }, labourCount: 3 });

    // Legacy row with free-form details can still have notes edited untouched
    const legacyId = newId();
    entries.set(legacyId, {
      id: legacyId,
      farmerId: FARMER_A,
      data: {
        farmerId: FARMER_A,
        plotId: PLOT_A,
        farmCropId: CROP_A,
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        activityFields: { irrigationMethod: 'Drip', legacyFreeForm: 'yes' },
        minutes: 30,
        notes: 'old note',
        activityOn: '2026-09-01',
        voiceNoteUploadId: null,
        voiceNoteKey: null,
        voiceNoteDurationS: null,
      },
      activityOn: '2026-09-01',
      deletedAt: null,
      updatedAt: null,
    });
    const notesOnly = await service.updateEntry(editScope, legacyId, { notes: 'updated note' });
    expect(notesOnly.notes).toBe('updated note');
    expect(notesOnly.activityFields).toEqual({ irrigationMethod: 'Drip', legacyFreeForm: 'yes' });
  });

  it('BR-268a: rejects future activityOn (IST) with 422 on body.activityOn, accepts today and past dates', async () => {
    const { service, entries } = setup();
    const createScope = farmerScope(FARMER_A, 'farmer.diary.create_own');
    const editScope = farmerScope(FARMER_A, 'farmer.diary.edit_own');

    const tomorrow = addDaysIst(1);
    const today = addDaysIst(0);
    const yesterday = addDaysIst(-1);

    const err = await errorOf(service.createEntry(createScope, validBody({ activityOn: tomorrow })));
    expect(err.status).toBe(422);
    expect(err.code).toBe('VALIDATION_FAILED');
    expect(err.errors).toHaveProperty('body.activityOn');
    expect(entries.size).toBe(0);

    const createdToday = await service.createEntry(createScope, validBody({ activityOn: today }));
    expect(createdToday.activityOn).toBe(today);

    const createdPast = await service.createEntry(createScope, validBody({ activityOn: yesterday }));
    expect(createdPast.activityOn).toBe(yesterday);

    const editErr = await errorOf(service.updateEntry(editScope, createdToday.id, { activityOn: tomorrow }));
    expect(editErr.status).toBe(422);
    expect(editErr.errors).toHaveProperty('body.activityOn');
  });

  it('BR-268b: validates HH:MM activityTime, stores and clears null cleanly', async () => {
    const { service } = setup();
    const createScope = farmerScope(FARMER_A, 'farmer.diary.create_own');
    const editScope = farmerScope(FARMER_A, 'farmer.diary.edit_own');

    expect(createDiaryEntryBody.safeParse({ ...validBody(), activityTime: '25:00' }).success).toBe(false);
    expect(createDiaryEntryBody.safeParse({ ...validBody(), activityTime: '9:5' }).success).toBe(false);
    expect(createDiaryEntryBody.safeParse({ ...validBody(), activityTime: '08:30' }).success).toBe(true);

    const withTime = await service.createEntry(
      createScope,
      validBody({ activityTime: '08:30' } as Partial<CreateDiaryEntryBody>),
    );
    expect((withTime as DiaryEntryResponse & { activityTime?: string | null }).activityTime).toBe('08:30');

    const withoutTime = await service.createEntry(createScope, validBody());
    expect((withoutTime as DiaryEntryResponse & { activityTime?: string | null }).activityTime).toBeNull();

    const cleared = await service.updateEntry(
      editScope,
      withTime.id,
      { activityTime: null } as unknown as Record<string, unknown>,
    );
    expect((cleared as DiaryEntryResponse & { activityTime?: string | null }).activityTime).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// BR-271 (unit) — FARM entries: diary work that is not about any crop
// ---------------------------------------------------------------------------

const FARM_CATEGORY = 'farm_maintenance';
const FARM_SUB = 'farm_maintenance.fencing_boundary_work';
const FARM_SUB_2 = 'farm_maintenance.equipment_maintenance';

/** A FARM category (applies_to = 'FARM', as migration 0234 sets for farm_maintenance) with two activities. */
function addFarmCategory(
  categories: Map<string, DiaryCategoryResponse>,
  subs: Map<string, DiarySubActivityResponse>,
): void {
  categories.set(FARM_CATEGORY, {
    key: FARM_CATEGORY,
    name: 'Maintenance',
    nameTa: null,
    iconKey: 'tools_hammer',
    sortOrder: 11,
    isActive: true,
    appliesTo: 'FARM',
  });
  subs.set(FARM_SUB, { key: FARM_SUB, categoryKey: FARM_CATEGORY, name: 'Fencing', nameTa: null, sortOrder: 1, isActive: true });
  subs.set(FARM_SUB_2, { key: FARM_SUB_2, categoryKey: FARM_CATEGORY, name: 'Equipment', nameTa: null, sortOrder: 2, isActive: true });
}

/** A FARM entry body: no plotId, no farmCropId. */
function farmBody(overrides: Partial<CreateDiaryEntryBody> = {}): CreateDiaryEntryBody {
  return {
    categoryKey: FARM_CATEGORY,
    subActivityKey: FARM_SUB,
    minutes: 120,
    activityFields: {},
    workers: [],
    ...overrides,
  } as CreateDiaryEntryBody;
}

describe('farm diary — BR-271 FARM entries (no crop)', () => {
  const createScope = (farmerId: string = FARMER_A): ResolvedScope => farmerScope(farmerId, 'farmer.diary.create_own');

  it('BR-271a: a FARM activity is logged with no plot and no crop, and reads back as a FARM entry', async () => {
    const { service, categories, subs, entries } = setup();
    addFarmCategory(categories, subs);

    const entry = await service.createEntry(createScope(), farmBody({ notes: 'Mended the north fence' }));
    expect(entry.appliesTo).toBe('FARM');
    expect(entry.plotId).toBeNull();
    expect(entry.plotName).toBeNull();
    expect(entry.farmCropId).toBeNull();
    expect(entry.cropName).toBeNull();
    expect(entries.size).toBe(1);
    const stored = [...entries.values()][0]!;
    expect(stored.data.plotId).toBeNull();
    expect(stored.data.farmCropId).toBeNull();
    // The response satisfies the wire schema with its nulls.
    expect(diaryEntryResponse.safeParse(entry).success).toBe(true);
  });

  it('BR-271a: a farmer with no plot and no crop at all can still log a FARM activity (no DIARY_NO_ACTIVE_CROP)', async () => {
    const { service, categories, subs } = setup();
    addFarmCategory(categories, subs);
    const farmerWithNothing = newId();
    const entry = await service.createEntry(createScope(farmerWithNothing), farmBody());
    expect(entry.appliesTo).toBe('FARM');
    expect((await service.listEntries(farmerScope(farmerWithNothing), { limit: 20 })).items.map((i) => i.id)).toEqual([entry.id]);
  });

  it('BR-271b: a FARM activity may name one of the farmer\'s own plots; no crop is attached even when the plot grows one', async () => {
    const { service, categories, subs } = setup();
    addFarmCategory(categories, subs);
    const entry = await service.createEntry(createScope(), farmBody({ plotId: PLOT_A }));
    expect(entry.appliesTo).toBe('FARM');
    expect(entry.plotId).toBe(PLOT_A);
    expect(entry.farmCropId).toBeNull();
  });

  it('BR-271b: a FARM activity on another farmer\'s plot is NOT_FOUND (never 403) and writes nothing', async () => {
    const { service, categories, subs, entries } = setup();
    addFarmCategory(categories, subs);
    const error = await errorOf(service.createEntry(createScope(), farmBody({ plotId: PLOT_B })));
    expect(error.code).toBe('NOT_FOUND');
    expect(error.status).toBe(404);
    expect(entries.size).toBe(0);
  });

  it('BR-271c: farmCropId on a FARM activity is 422 VALIDATION_FAILED naming body.farmCropId and writes nothing', async () => {
    const { service, categories, subs, entries } = setup();
    addFarmCategory(categories, subs);
    for (const body of [farmBody({ farmCropId: CROP_A }), farmBody({ plotId: PLOT_A, farmCropId: CROP_A })]) {
      const error = await errorOf(service.createEntry(createScope(), body));
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.status).toBe(422);
      expect(error.errors).toHaveProperty(['body.farmCropId']);
    }
    expect(entries.size).toBe(0);
  });

  it('BR-271d: a CROP activity still needs a plot (422 naming body.plotId) and a GROWING crop (BR-42b DIARY_NO_ACTIVE_CROP unchanged)', async () => {
    const { service, entries } = setup();
    const { plotId: _omit, ...withoutPlot } = validBody();
    const noPlot = await errorOf(service.createEntry(createScope(), withoutPlot as CreateDiaryEntryBody));
    expect(noPlot.code).toBe('VALIDATION_FAILED');
    expect(noPlot.status).toBe(422);
    expect(noPlot.errors).toHaveProperty(['body.plotId']);

    const noCrop = await errorOf(service.createEntry(createScope(), validBody({ plotId: PLOT_A_NO_CROP })));
    expect(noCrop.code).toBe('DIARY_NO_ACTIVE_CROP');
    expect(entries.size).toBe(0);

    const ok = await service.createEntry(createScope(), validBody({ plotId: PLOT_A }));
    expect(ok.appliesTo).toBe('CROP');
    expect(ok.farmCropId).toBe(CROP_A);
  });

  it('BR-271e: the main list and the calendar include FARM entries; a farmCropId filter excludes them; appliesTo filters by kind', async () => {
    const { service, categories, subs, calls } = setup();
    addFarmCategory(categories, subs);
    const crop = await service.createEntry(createScope(), validBody({ plotId: PLOT_A, activityOn: '2026-09-15' }));
    const farm = await service.createEntry(createScope(), farmBody({ activityOn: '2026-09-15' }));
    const view = farmerScope(FARMER_A);

    expect((await service.listEntries(view, { limit: 20 })).items.map((i) => i.id).sort()).toEqual([crop.id, farm.id].sort());
    expect((await service.getCalendar(view, { month: '2026-09' })).days).toEqual([{ date: '2026-09-15', entryCount: 2 }]);

    const perCrop = await service.listEntries(view, { limit: 20, farmCropId: CROP_A });
    expect(perCrop.items.map((i) => i.id)).toEqual([crop.id]);
    expect(calls.listEntriesArgs.at(-1)?.farmCropId).toBe(CROP_A);

    expect((await service.listEntries(view, { limit: 20, appliesTo: 'FARM' })).items.map((i) => i.id)).toEqual([farm.id]);
    expect((await service.listEntries(view, { limit: 20, appliesTo: 'CROP' })).items.map((i) => i.id)).toEqual([crop.id]);
    expect(calls.listEntriesArgs.at(-1)?.appliesTo).toBe('CROP');
  });

  it('BR-271f: an edit never changes an entry\'s kind: FARM -> CROP category and CROP -> FARM category are 422 naming body.categoryKey; other edits work', async () => {
    const { service, categories, subs } = setup();
    addFarmCategory(categories, subs);
    const farm = await service.createEntry(createScope(), farmBody());
    const crop = await service.createEntry(createScope(), validBody({ plotId: PLOT_A }));
    const edit = farmerScope(FARMER_A, 'farmer.diary.edit_own');

    const toCrop = await errorOf(service.updateEntry(edit, farm.id, { categoryKey: 'land_prep', subActivityKey: 'land_prep.ploughing' }));
    expect(toCrop.code).toBe('VALIDATION_FAILED');
    expect(toCrop.errors).toHaveProperty(['body.categoryKey']);
    const toFarm = await errorOf(service.updateEntry(edit, crop.id, { categoryKey: FARM_CATEGORY, subActivityKey: FARM_SUB }));
    expect(toFarm.code).toBe('VALIDATION_FAILED');
    expect(toFarm.errors).toHaveProperty(['body.categoryKey']);

    // Unchanged after the refusals.
    expect((await service.getEntry(farmerScope(FARMER_A), farm.id)).categoryKey).toBe(FARM_CATEGORY);
    expect((await service.getEntry(farmerScope(FARMER_A), crop.id)).categoryKey).toBe('land_prep');

    // Within its own kind a FARM entry edits like any entry (no crop check runs: it has no crop).
    const moved = await service.updateEntry(edit, farm.id, { subActivityKey: FARM_SUB_2, notes: 'Sprayer serviced' });
    expect(moved.subActivityKey).toBe(FARM_SUB_2);
    expect(moved.appliesTo).toBe('FARM');
    expect(moved.farmCropId).toBeNull();
  });

  it('BR-271g: an admin logs a FARM activity on a farmer\'s behalf under the same rules', async () => {
    const fake = setup();
    addFarmCategory(fake.categories, fake.subs);
    const onBehalf = createAdminFarmerDiaryService({ repo: fake.repo, db: noopDb, runTx: async (fn) => fn(fake.tx) });
    const adminFarmScope = aScope({ level: ScopeLevel.ALL, permission: 'farmer.farm_records.manage', roleCode: RoleCode.SUPER_ADMIN, userId: IDS.userSuperAdmin });

    const created = await onBehalf.createEntry(adminFarmScope, FARMER_A, farmBody({ plotId: PLOT_A }));
    expect(created.appliesTo).toBe('FARM');
    expect(created.farmCropId).toBeNull();
    expect(created.addedOnBehalf).toBe(true);

    const withCrop = await errorOf(onBehalf.createEntry(adminFarmScope, FARMER_A, farmBody({ farmCropId: CROP_A })));
    expect(withCrop.errors).toHaveProperty(['body.farmCropId']);

    // The admin read of the farmer's diary (BR-228) lists it.
    const read = await onBehalf.listEntries(adminFarmScope, FARMER_A, { limit: 20 });
    expect(read.items.map((i) => [i.id, i.appliesTo])).toEqual([[created.id, 'FARM']]);
  });

  it('BR-271h: every taxonomy category carries appliesTo; admin create defaults to CROP, PATCH changes it only when sent', async () => {
    const { service, admin, categories, subs } = setup();
    addFarmCategory(categories, subs);

    const farmerTaxonomy = await service.getTaxonomy(farmerScope(FARMER_A));
    expect(Object.fromEntries(farmerTaxonomy.categories.map((c) => [c.key, c.appliesTo]))).toEqual({
      land_prep: 'CROP',
      sowing: 'CROP',
      [FARM_CATEGORY]: 'FARM',
    });

    expect((await admin.createCategory(adminScope, { key: 'livestock', name: 'Livestock', sortOrder: 12, appliesTo: 'FARM' })).appliesTo).toBe('FARM');
    expect((await admin.createCategory(adminScope, { key: 'nursery', name: 'Nursery', sortOrder: 13 })).appliesTo).toBe('CROP');
    expect((await admin.updateCategory(adminScope, 'nursery', { name: 'Nursery beds' })).appliesTo).toBe('CROP');
    expect((await admin.updateCategory(adminScope, 'nursery', { appliesTo: 'FARM' })).appliesTo).toBe('FARM');

    const adminList = adminDiaryCategoriesListResponse.parse(await admin.listCategories(adminScope));
    expect(adminList.categories.find((c) => c.key === 'livestock')?.appliesTo).toBe('FARM');
    expect(adminList.categories.find((c) => c.key === 'land_prep')?.appliesTo).toBe('CROP');
    expect(adminList.items.find((c) => c.key === 'nursery')?.appliesTo).toBe('FARM');
  });

  it('BR-271i: crop links are refused on a FARM category (422 naming body.cropIds) and never required', async () => {
    const { admin, categories, subs, cropLinks } = setup();
    addFarmCategory(categories, subs);

    const onCreate = await errorOf(
      admin.createSubActivity(adminScope, FARM_CATEGORY, { key: `${FARM_CATEGORY}.gate_repair`, name: 'Gate repair', sortOrder: 3, cropIds: [CM_CARROT] }),
    );
    expect(onCreate.code).toBe('VALIDATION_FAILED');
    expect(onCreate.errors).toHaveProperty(['body.cropIds']);
    expect(subs.has(`${FARM_CATEGORY}.gate_repair`)).toBe(false);
    expect((await admin.createSubActivity(adminScope, FARM_CATEGORY, { key: `${FARM_CATEGORY}.gate_repair`, name: 'Gate repair', sortOrder: 3 })).cropIds).toEqual([]);

    const onUpdate = await errorOf(admin.updateSubActivity(adminScope, FARM_SUB, { cropIds: [CM_CARROT] }));
    expect(onUpdate.errors).toHaveProperty(['body.cropIds']);
    expect(cropLinks.has(FARM_SUB)).toBe(false);
    expect((await admin.updateSubActivity(adminScope, FARM_SUB, { cropIds: [], name: 'Fencing work' })).cropIds).toEqual([]);

    const onBulk = await errorOf(
      admin.createActivities(adminScope, { category: { key: FARM_CATEGORY, name: 'x' }, activities: [{ name: 'Shed repair' }], cropIds: [CM_CARROT] }),
    );
    expect(onBulk.errors).toHaveProperty(['body.cropIds']);
    expect(subs.has(`${FARM_CATEGORY}.shed_repair`)).toBe(false);

    const newFarmCategory = await errorOf(
      admin.createActivities(adminScope, { category: { name: 'Poultry', appliesTo: 'FARM' }, activities: [{ name: 'Egg collection' }], cropIds: [CM_CARROT] }),
    );
    expect(newFarmCategory.errors).toHaveProperty(['body.cropIds']);
    expect(categories.has('poultry')).toBe(false);
    const created = await admin.createActivities(adminScope, { category: { name: 'Poultry', appliesTo: 'FARM' }, activities: [{ name: 'Egg collection' }], cropIds: [] });
    expect(created.category.appliesTo).toBe('FARM');
    expect(created.activities.map((a) => a.cropIds)).toEqual([[]]);

    // A CROP category whose activities are crop-linked cannot become FARM until the links are cleared.
    await admin.createActivities(adminScope, { category: { key: 'land_prep', name: 'x' }, activities: [{ name: 'Mulching' }], cropIds: [CM_BEANS] });
    const flip = await errorOf(admin.updateCategory(adminScope, 'land_prep', { appliesTo: 'FARM' }));
    expect(flip.code).toBe('VALIDATION_FAILED');
    expect(flip.errors).toHaveProperty(['body.appliesTo']);
    expect(categories.get('land_prep')?.appliesTo).toBe('CROP');
  });

  it('BR-271j: request/response schemas — plotId optional on create, appliesTo on category bodies, list filters farmCropId/appliesTo', () => {
    expect(createDiaryEntryBody.safeParse({ categoryKey: FARM_CATEGORY, subActivityKey: FARM_SUB, minutes: 30 }).success).toBe(true);
    expect(createDiaryCategoryBody.safeParse({ key: 'livestock', name: 'Livestock', sortOrder: 1, appliesTo: 'FARM' }).success).toBe(true);
    expect(createDiaryCategoryBody.safeParse({ key: 'livestock', name: 'Livestock', sortOrder: 1, appliesTo: 'BOTH' }).success).toBe(false);
    expect(updateDiaryCategoryBody.safeParse({ appliesTo: 'CROP' }).success).toBe(true);
    expect(createDiaryActivitiesBody.safeParse({ category: { name: 'Poultry', appliesTo: 'FARM' }, activities: [{ name: 'Eggs' }] }).success).toBe(true);
    expect(listDiaryEntriesQuery.safeParse({ farmCropId: CROP_A, appliesTo: 'FARM' }).success).toBe(true);
    expect(listDiaryEntriesQuery.safeParse({ appliesTo: 'crop' }).success).toBe(false);
  });
});
