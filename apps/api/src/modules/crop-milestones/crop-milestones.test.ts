import { beforeAll, describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { aScope, databaseReady, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import type {
  CropMilestoneRecord,
  CropMilestoneTemplateRecord,
  CropMilestonesRepo,
  FarmCropBasicInfo,
} from './crop-milestones.repo.js';
import type { CropsRepo, UpdateFarmCropPatch } from '../crops/crops.repo.js';
import type { FarmCropResponse } from '../crops/crops.schema.js';
import {
  cropMilestoneUpdateResponse,
  cropMilestonesListResponse,
  updateMilestoneBody,
} from './crop-milestones.schema.js';
import { createCropMilestonesService } from './crop-milestones.service.js';

function todayIst(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const FARMER_A = IDS.farmer;
const FARMER_B = '30000000-0000-4000-8000-000000000002';
const CROP_A = '50000000-0000-4000-8000-000000000001';
const CROP_B = '50000000-0000-4000-8000-000000000002';
const CROP_LATE = '50000000-0000-4000-8000-000000000003';
const MASTER_CROP = '40000000-0000-4000-8000-000000000001';

function farmerScope(farmerId: string, permission = 'farmer.crop_milestone.manage_own'): ResolvedScope {
  return aScope({
    level: ScopeLevel.OWN,
    farmerId,
    userId: newId(),
    roleCode: RoleCode.FARMER,
    permission,
  });
}

type FakeCropStatus = 'PLANNED' | 'GROWING' | 'HARVESTED' | 'FAILED';

/** The farm_crops columns BR-254 reads and writes. */
interface FakeCrop {
  id: string;
  farmerId: string;
  plotId: string;
  status: FakeCropStatus;
  plantedOn: string | null;
  actualHarvestOn: string | null;
  actualYieldKg: number | null;
}

interface FakeDbState {
  milestones: Map<string, CropMilestoneRecord>;
  templates: CropMilestoneTemplateRecord[];
  crops: Map<string, FakeCrop>;
  audits: unknown[][];
  lockedFarmers: string[];
  cropWrites: Array<{ farmCropId: string; patch: UpdateFarmCropPatch }>;
  /** BR-254g: the next crop write fails as if a concurrent transaction had just committed a GROWING crop. */
  raceOnNextCropWrite: boolean;
  /** BR-254k: just before the next crop write, a concurrent request moves CROP_A to this status. */
  statusChangeBeforeNextCropWrite: FakeCropStatus | null;
}

const PLOT_1 = '60000000-0000-4000-8000-000000000001';
const PLOT_2 = '60000000-0000-4000-8000-000000000002';

function createFakeRepo(state: FakeDbState): CropMilestonesRepo {
  return {
    async lockFarmer(_db, farmerId) {
      state.lockedFarmers.push(farmerId);
    },

    async getFarmCropBasicInfo(_db, farmerId, farmCropId): Promise<FarmCropBasicInfo | null> {
      const crop = state.crops.get(farmCropId);
      if (crop === undefined || crop.farmerId !== farmerId) return null;
      return {
        id: crop.id,
        cropId: MASTER_CROP,
        plantedOn: crop.plantedOn,
        actualHarvestOn: crop.actualHarvestOn,
        status: crop.status,
      };
    },

    async listMilestonesForCrop(_db, farmerId, farmCropId) {
      return Array.from(state.milestones.values())
        .filter((m) => m.farmerId === farmerId && m.farmCropId === farmCropId)
        .sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    },

    async findMilestoneById(_db, farmerId, farmCropId, id) {
      const m = state.milestones.get(id);
      if (!m || m.farmerId !== farmerId || m.farmCropId !== farmCropId) {
        return null;
      }
      return { ...m };
    },

    async updateMilestone(_db, farmerId, farmCropId, id, patch) {
      const m = state.milestones.get(id);
      if (!m || m.farmerId !== farmerId || m.farmCropId !== farmCropId) {
        return null;
      }
      if (patch.status !== undefined) m.status = patch.status;
      if ('completedOn' in patch) m.completedOn = patch.completedOn ?? null;
      if ('targetDate' in patch) m.targetDate = patch.targetDate ?? null;
      if ('notes' in patch) m.notes = patch.notes ?? null;
      m.updatedAt = new Date().toISOString();
      return { ...m };
    },

    async listTemplates(_db, cropMasterId) {
      return state.templates.filter(
        (t) => t.cropMasterId === null || (cropMasterId !== undefined && t.cropMasterId === cropMasterId),
      );
    },

    async insertMilestones(_db, milestones) {
      const results: CropMilestoneRecord[] = [];
      for (const item of milestones) {
        const exists = Array.from(state.milestones.values()).some(
          (m) => m.farmCropId === item.farmCropId && m.stageCode === item.stageCode,
        );
        if (exists) continue;
        const id = newId();
        const rec: CropMilestoneRecord = {
          id,
          farmerId: item.farmerId,
          farmCropId: item.farmCropId,
          templateId: item.templateId,
          stageCode: item.stageCode,
          stageName: item.stageName,
          sequenceOrder: item.sequenceOrder,
          status: 'PENDING',
          targetDate: item.targetDate,
          completedOn: null,
          notes: null,
          createdAt: new Date().toISOString(),
          updatedAt: null,
        };
        state.milestones.set(id, rec);
        results.push(rec);
      }
      return results;
    },
  };
}

/**
 * The two crops-repo calls the shared BR-46 helper makes. Like the database's partial unique
 * index, a second live GROWING crop on a plot is refused with a raw 23505.
 */
function createFakeCropsRepo(state: FakeDbState): CropsRepo {
  const view = (crop: FakeCrop) => ({ ...crop }) as unknown as FarmCropResponse;
  const fake: Pick<CropsRepo, 'findFarmCrop' | 'updateFarmCrop'> = {
    async findFarmCrop(_db, farmerId, farmCropId) {
      const crop = state.crops.get(farmCropId);
      return crop === undefined || crop.farmerId !== farmerId ? null : view(crop);
    },
    async updateFarmCrop(_db, farmerId, farmCropId, patch, expectedStatus) {
      const crop = state.crops.get(farmCropId);
      if (crop === undefined || crop.farmerId !== farmerId) return false;
      if (state.statusChangeBeforeNextCropWrite !== null) {
        crop.status = state.statusChangeBeforeNextCropWrite;
        state.statusChangeBeforeNextCropWrite = null;
      }
      // `AND status = $expected`: a row whose status moved meanwhile is not updated.
      if (expectedStatus !== undefined && crop.status !== expectedStatus) return false;
      const raced = state.raceOnNextCropWrite;
      state.raceOnNextCropWrite = false;
      // farm_crops_harvest_after_planting_chk (migration 0004): the database answers 23514.
      const planted = 'plantedOn' in patch ? (patch.plantedOn ?? null) : crop.plantedOn;
      const harvested = 'actualHarvestOn' in patch ? (patch.actualHarvestOn ?? null) : crop.actualHarvestOn;
      if (planted !== null && harvested !== null && harvested < planted) {
        throw Object.assign(new Error('new row violates check constraint'), {
          code: '23514',
          constraint: 'farm_crops_harvest_after_planting_chk',
        });
      }
      if (patch.status === 'GROWING') {
        const other = Array.from(state.crops.values()).some(
          (c) => c.id !== farmCropId && c.plotId === crop.plotId && c.status === 'GROWING',
        );
        if (other || raced) {
          throw Object.assign(new Error('duplicate key value violates unique constraint'), {
            code: '23505',
            constraint: 'uq_farm_crops_one_growing_per_plot',
          });
        }
      }
      state.cropWrites.push({ farmCropId, patch: { ...patch } });
      if (patch.status !== undefined) crop.status = patch.status;
      if ('plantedOn' in patch) crop.plantedOn = patch.plantedOn ?? null;
      if ('actualHarvestOn' in patch) crop.actualHarvestOn = patch.actualHarvestOn ?? null;
      if ('actualYieldKg' in patch) crop.actualYieldKg = patch.actualYieldKg ?? null;
      return true;
    },
  };
  return fake as CropsRepo;
}

function aCrop(id: string, farmerId: string, overrides: Partial<FakeCrop> = {}): FakeCrop {
  return {
    id,
    farmerId,
    plotId: PLOT_1,
    status: 'GROWING',
    plantedOn: '2026-09-01',
    actualHarvestOn: null,
    actualYieldKg: null,
    ...overrides,
  };
}

function createTestContext() {
  const state: FakeDbState = {
    crops: new Map([
      [CROP_A, aCrop(CROP_A, FARMER_A)],
      [CROP_LATE, aCrop(CROP_LATE, FARMER_A, { plotId: PLOT_2, plantedOn: '9999-12-31' })],
      [CROP_B, aCrop(CROP_B, FARMER_B, { plotId: '60000000-0000-4000-8000-0000000000bb', plantedOn: '2026-09-15' })],
    ]),
    cropWrites: [],
    raceOnNextCropWrite: false,
    statusChangeBeforeNextCropWrite: null,
    milestones: new Map(),
    templates: [
      {
        id: '10000000-0000-4000-8000-000000000001',
        cropMasterId: null,
        stageCode: 'STAGE_SOWING',
        stageName: 'Sowing & Germination',
        description: 'Seed emergence',
        sequenceOrder: 1,
        expectedDaysAfterPlanting: 7,
      },
      {
        id: '10000000-0000-4000-8000-000000000002',
        cropMasterId: null,
        stageCode: 'STAGE_VEGETATIVE',
        stageName: 'Vegetative Growth',
        description: 'Leaf and shoot growth',
        sequenceOrder: 2,
        expectedDaysAfterPlanting: 30,
      },
      {
        id: '10000000-0000-4000-8000-000000000003',
        cropMasterId: null,
        stageCode: 'STAGE_FLOWERING',
        stageName: 'Flowering',
        description: 'Bud opening',
        sequenceOrder: 3,
        expectedDaysAfterPlanting: 50,
      },
      {
        id: '10000000-0000-4000-8000-000000000004',
        cropMasterId: null,
        stageCode: 'STAGE_HARVEST',
        stageName: 'Harvest',
        description: 'Produce harvest',
        sequenceOrder: 4,
        expectedDaysAfterPlanting: 75,
      },
    ],
    audits: [],
    lockedFarmers: [],
  };
  const repo = createFakeRepo(state);
  const fakeTx: Executor = {
    query: async (_sql: string, params?: unknown[]) => {
      state.audits.push(params ?? []);
      return { rows: [{ id: newId() }], rowCount: 1 } as never;
    },
  };
  // Like a real transaction, a throw rolls back every milestone, crop and audit write made inside it.
  const runTx = async <T>(fn: (tx: Executor) => Promise<T>): Promise<T> => {
    const milestones = new Map(Array.from(state.milestones, ([k, v]) => [k, { ...v }]));
    const crops = new Map(Array.from(state.crops, ([k, v]) => [k, { ...v }]));
    const audits = state.audits.length;
    const writes = state.cropWrites.length;
    try {
      return await fn(fakeTx);
    } catch (error) {
      state.milestones.clear();
      for (const [k, v] of milestones) state.milestones.set(k, v);
      state.crops.clear();
      for (const [k, v] of crops) state.crops.set(k, v);
      state.audits.length = audits;
      state.cropWrites.length = writes;
      throw error;
    }
  };
  const service = createCropMilestonesService({
    repo,
    cropsRepo: createFakeCropsRepo(state),
    db: fakeTx,
    runTx,
  });

  return { state, repo, service, audits: state.audits };
}

async function expectAppError(promise: Promise<unknown>, code: string, status: number): Promise<void> {
  await expect(promise).rejects.toMatchObject({ name: 'AppError', code, status });
}

const auditsOf = (audits: unknown[][], actionCode: string) => audits.filter((a) => a[3] === actionCode);

describe('Crop Milestones (BR-57)', () => {
  it('BR-57a: rejects completedOn in the future relative to Asia/Kolkata with 422 VALIDATION_FAILED', async () => {
    const { service } = createTestContext();
    const scope = farmerScope(FARMER_A);

    const list = await service.listMilestones(scope, CROP_A);
    const first = list.items[0]!;
    const futureDate = addDays(todayIst(), 3);

    await expectAppError(
      service.updateMilestone(scope, CROP_A, first.id, { status: 'COMPLETED', completedOn: futureDate }),
      'VALIDATION_FAILED',
      422,
    );
    // The rule is about the date itself, not about the status it arrives with.
    await expectAppError(
      service.updateMilestone(scope, CROP_A, first.id, { completedOn: futureDate }),
      'VALIDATION_FAILED',
      422,
    );
  });

  it('BR-57a: completedOn and targetDate must be real calendar dates, so 2026-02-30 is a 422 at the schema, not a 500 from Postgres', () => {
    expect(updateMilestoneBody.safeParse({ completedOn: '2026-02-28' }).success).toBe(true);
    expect(updateMilestoneBody.safeParse({ completedOn: '2026-02-30' }).success).toBe(false);
    expect(updateMilestoneBody.safeParse({ targetDate: '2026-13-01' }).success).toBe(false);
    expect(updateMilestoneBody.safeParse({ completedOn: null }).success).toBe(true);
  });

  it('BR-57b: auto-initializes milestones from templates with 0% progress on first list', async () => {
    const { service } = createTestContext();
    const scope = farmerScope(FARMER_A);

    const list = await service.listMilestones(scope, CROP_A);
    expect(list.totalCount).toBe(4);
    expect(list.completedCount).toBe(0);
    expect(list.progressPct).toBe(0);
    expect(list.items[0]?.stageCode).toBe('STAGE_SOWING');
    expect(list.items[0]?.targetDate).toBe('2026-09-08'); // 2026-09-01 + 7 days
    expect(list.items[1]?.stageCode).toBe('STAGE_VEGETATIVE');
  });

  it('BR-57b: a planting date so late that a due date passes year 9999 is a 422 VALIDATION_FAILED, not a Postgres 500', async () => {
    const { service, state } = createTestContext();
    const scope = farmerScope(FARMER_A);

    await expectAppError(service.initializeMilestones(scope, CROP_LATE), 'VALIDATION_FAILED', 422);
    await expect(service.initializeMilestones(scope, CROP_LATE)).rejects.toMatchObject({
      detail: 'planting date is too far in the future to schedule milestones',
    });
    expect(state.milestones.size).toBe(0);
  });

  it('BR-57b: a crop with its own templates gets only those; universal templates are the fallback, so sequences cannot collide', async () => {
    const { service, state } = createTestContext();
    const scope = farmerScope(FARMER_A);
    state.templates.push(
      {
        id: '10000000-0000-4000-8000-0000000000a1',
        cropMasterId: MASTER_CROP,
        stageCode: 'STAGE_NURSERY',
        stageName: 'Nursery',
        description: null,
        sequenceOrder: 1,
        expectedDaysAfterPlanting: 10,
      },
      {
        id: '10000000-0000-4000-8000-0000000000a2',
        cropMasterId: MASTER_CROP,
        stageCode: 'STAGE_HARVEST',
        stageName: 'Crop-specific harvest',
        description: null,
        sequenceOrder: 2,
        expectedDaysAfterPlanting: 60,
      },
    );

    const templates = await service.listTemplates(scope, { cropMasterId: MASTER_CROP });
    expect(templates.map((t) => t.stageCode)).toEqual(['STAGE_NURSERY', 'STAGE_HARVEST']);
    expect(templates.every((t) => t.cropMasterId === MASTER_CROP)).toBe(true);

    // Another crop type has no templates of its own and falls back to the universal set.
    const other = await service.listTemplates(scope, { cropMasterId: '40000000-0000-4000-8000-0000000000ff' });
    expect(other.map((t) => t.stageCode)).toEqual([
      'STAGE_SOWING',
      'STAGE_VEGETATIVE',
      'STAGE_FLOWERING',
      'STAGE_HARVEST',
    ]);
    // No crop named: universal only.
    expect((await service.listTemplates(scope, {})).every((t) => t.cropMasterId === null)).toBe(true);

    // Auto-initialisation uses the same selection.
    const list = await service.listMilestones(scope, CROP_A);
    expect(list.items.map((i) => i.stageCode)).toEqual(['STAGE_NURSERY', 'STAGE_HARVEST']);
  });

  it('BR-57c: marking a milestone COMPLETED records the completion date and updates progress', async () => {
    const { service } = createTestContext();
    const scope = farmerScope(FARMER_A);

    const initial = await service.listMilestones(scope, CROP_A);
    const first = initial.items[0]!;
    const second = initial.items[1]!;

    const updatedFirst = await service.updateMilestone(scope, CROP_A, first.id, {
      status: 'COMPLETED',
      completedOn: '2026-09-08',
      notes: 'Germination successful, 95% emergence.',
    });
    expect(updatedFirst.status).toBe('COMPLETED');
    expect(updatedFirst.completedOn).toBe('2026-09-08');

    const afterFirst = await service.listMilestones(scope, CROP_A);
    expect(afterFirst.completedCount).toBe(1);
    expect(afterFirst.progressPct).toBe(25);

    // No date supplied: the server records today (Asia/Kolkata).
    const updatedSecond = await service.updateMilestone(scope, CROP_A, second.id, { status: 'COMPLETED' });
    expect(updatedSecond.completedOn).toBe(todayIst());

    const afterSecond = await service.listMilestones(scope, CROP_A);
    expect(afterSecond.completedCount).toBe(2);
    expect(afterSecond.progressPct).toBe(50);
  });

  it('BR-57c: a milestone moves between PENDING, COMPLETED and SKIPPED, and only COMPLETED counts toward progress', async () => {
    const { service } = createTestContext();
    const scope = farmerScope(FARMER_A);

    const list = await service.listMilestones(scope, CROP_A);
    const milestone = list.items[2]!;

    const skipped = await service.updateMilestone(scope, CROP_A, milestone.id, {
      status: 'SKIPPED',
      notes: 'Skipping flowering stage check due to weather.',
    });
    expect(skipped.status).toBe('SKIPPED');
    expect((await service.listMilestones(scope, CROP_A)).completedCount).toBe(0);

    await service.updateMilestone(scope, CROP_A, milestone.id, { status: 'COMPLETED', completedOn: '2026-09-20' });
    expect((await service.listMilestones(scope, CROP_A)).completedCount).toBe(1);

    const reopened = await service.updateMilestone(scope, CROP_A, milestone.id, { status: 'PENDING' });
    expect(reopened.status).toBe('PENDING');
    expect((await service.listMilestones(scope, CROP_A)).completedCount).toBe(0);
  });

  it('BR-57d: cross-farmer access returns 404 NOT_FOUND on list, initialize and update (BR-36)', async () => {
    const { service } = createTestContext();
    const scopeA = farmerScope(FARMER_A);
    const scopeB = farmerScope(FARMER_B);

    const listA = await service.listMilestones(scopeA, CROP_A);
    const first = listA.items[0]!;

    await expectAppError(service.listMilestones(scopeB, CROP_A), 'NOT_FOUND', 404);
    await expectAppError(service.initializeMilestones(scopeB, CROP_A), 'NOT_FOUND', 404);
    await expectAppError(
      service.updateMilestone(scopeB, CROP_A, first.id, { status: 'COMPLETED' }),
      'NOT_FOUND',
      404,
    );
    // B's own crop, A's milestone id: still invisible.
    await expectAppError(
      service.updateMilestone(scopeB, CROP_B, first.id, { status: 'COMPLETED' }),
      'NOT_FOUND',
      404,
    );
  });

  it('BR-57e: the auto-initialising GET takes the owner lock and writes exactly one audit row, and a repeat GET writes none', async () => {
    const { service, state, audits } = createTestContext();
    const scope = farmerScope(FARMER_A);

    const first = await service.listMilestones(scope, CROP_A);
    expect(first.totalCount).toBe(4);
    expect(state.lockedFarmers).toEqual([FARMER_A]);
    const written = auditsOf(audits, 'crop_milestone.initialize');
    expect(audits.length).toBe(1);
    expect(written.length).toBe(1);
    expect(written[0]?.[5]).toBe(CROP_A);
    // Masked: the image names the crop and the stages, never the farmer id.
    expect(String(written[0]?.[9] ?? written[0]?.[10])).not.toContain(FARMER_A);

    await service.listMilestones(scope, CROP_A);
    expect(audits.length).toBe(1);
    expect(state.lockedFarmers).toEqual([FARMER_A]);
  });

  it('BR-57e: explicit initialize reports created with one audit row when rows were inserted, and not created with no audit otherwise', async () => {
    const { service, audits } = createTestContext();
    const scope = farmerScope(FARMER_A);

    const first = await service.initializeMilestones(scope, CROP_A);
    expect(first.created).toBe(true);
    expect(first.milestones.totalCount).toBe(4);
    expect(auditsOf(audits, 'crop_milestone.initialize').length).toBe(1);

    const again = await service.initializeMilestones(scope, CROP_A);
    expect(again.created).toBe(false);
    expect(again.milestones.totalCount).toBe(4);
    expect(auditsOf(audits, 'crop_milestone.initialize').length).toBe(1);
  });

  it('BR-57e: locks farmer row and writes audit logs on milestone mutations (BR-35)', async () => {
    const { service, state, audits } = createTestContext();
    const scope = farmerScope(FARMER_A);

    const list = await service.listMilestones(scope, CROP_A);
    const milestone = list.items[0]!;
    state.lockedFarmers.length = 0;

    await service.updateMilestone(scope, CROP_A, milestone.id, { status: 'COMPLETED', completedOn: '2026-09-05' });

    expect(state.lockedFarmers).toEqual([FARMER_A]);
    expect(auditsOf(audits, 'crop_milestone.update').length).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// BR-254: completing the first / last milestone moves the crop's status
// ---------------------------------------------------------------------------

describe('Crop milestones drive the crop status (BR-254)', () => {
  /** CROP_A on PLOT_1 with `crop` applied, its four milestones initialised, and `completed` stages pre-completed. */
  async function cropWithMilestones(crop: Partial<FakeCrop>, completed: number[] = []) {
    const ctx = createTestContext();
    Object.assign(ctx.state.crops.get(CROP_A)!, crop);
    const scope = farmerScope(FARMER_A);
    const { items } = await ctx.service.initializeMilestones(scope, CROP_A).then((r) => r.milestones);
    for (const index of completed) {
      const m = ctx.state.milestones.get(items[index]!.id)!;
      m.status = 'COMPLETED';
      m.completedOn = '2026-09-10';
    }
    ctx.state.cropWrites.length = 0;
    ctx.audits.length = 0;
    const ids = items.map((m) => m.id);
    return { ...ctx, scope, ids, first: ids[0]!, last: ids[ids.length - 1]!, crop: ctx.state.crops.get(CROP_A)! };
  }

  /** A second crop on the same plot, already GROWING (BR-46 then refuses a second one). */
  function growElsewhereOnPlot(state: FakeDbState) {
    state.crops.set(CROP_LATE, aCrop(CROP_LATE, FARMER_A, { plotId: PLOT_1, status: 'GROWING' }));
  }

  const auditAfter = (audits: unknown[][]) => {
    const rows = auditsOf(audits, 'crop_milestone.update');
    expect(rows.length).toBe(1);
    return JSON.parse(String(rows[0]![9])) as Record<string, unknown>;
  };

  it('BR-254a: completing the first milestone of a PLANNED crop moves it to GROWING and sets planted_on to the completion date when it was empty', async () => {
    const { service, scope, first, crop } = await cropWithMilestones({ status: 'PLANNED', plantedOn: null });

    const res = await service.updateMilestone(scope, CROP_A, first, { status: 'COMPLETED', completedOn: '2026-09-03' });

    expect(res.status).toBe('COMPLETED');
    expect(res.cropStatus).toBe('GROWING');
    expect(crop.status).toBe('GROWING');
    expect(crop.plantedOn).toBe('2026-09-03');
  });

  it('BR-254a: an existing planted_on is never overwritten, and with no date sent the start uses today (Asia/Kolkata)', async () => {
    const kept = await cropWithMilestones({ status: 'PLANNED', plantedOn: '2026-08-20' });
    await kept.service.updateMilestone(kept.scope, CROP_A, kept.first, { status: 'COMPLETED', completedOn: '2026-09-03' });
    expect(kept.crop.status).toBe('GROWING');
    expect(kept.crop.plantedOn).toBe('2026-08-20');
    expect(kept.state.cropWrites[0]?.patch).toEqual({ status: 'GROWING' });

    const today = await cropWithMilestones({ status: 'PLANNED', plantedOn: null });
    await today.service.updateMilestone(today.scope, CROP_A, today.first, { status: 'COMPLETED' });
    expect(today.crop.plantedOn).toBe(todayIst());
  });

  it('BR-254b: when the plot already grows another crop the whole update is 409 CROP_PLOT_ALREADY_GROWING and nothing changes', async () => {
    const { service, scope, first, crop, state, audits } = await cropWithMilestones({ status: 'PLANNED', plantedOn: null });
    growElsewhereOnPlot(state);

    await expectAppError(
      service.updateMilestone(scope, CROP_A, first, { status: 'COMPLETED', completedOn: '2026-09-03' }),
      'CROP_PLOT_ALREADY_GROWING',
      409,
    );
    expect(state.milestones.get(first)?.status).toBe('PENDING');
    expect(state.milestones.get(first)?.completedOn).toBeNull();
    expect(crop.status).toBe('PLANNED');
    expect(crop.plantedOn).toBeNull();
    expect(auditsOf(audits, 'crop_milestone.update').length).toBe(0);
  });

  it('BR-254c: completing the last milestone of a GROWING crop moves it to HARVESTED on the completion date and leaves the yield alone', async () => {
    const { service, scope, last, crop } = await cropWithMilestones({ status: 'GROWING', actualYieldKg: 120 }, [0, 1, 2]);

    const res = await service.updateMilestone(scope, CROP_A, last, { status: 'COMPLETED', completedOn: '2026-11-20' });

    expect(res.cropStatus).toBe('HARVESTED');
    expect(crop.status).toBe('HARVESTED');
    expect(crop.actualHarvestOn).toBe('2026-11-20');
    expect(crop.actualYieldKg).toBe(120);
    expect(crop.plantedOn).toBe('2026-09-01');
  });

  it('BR-254c: with no completion date sent, the harvest date is today (Asia/Kolkata) and no yield is invented', async () => {
    const { service, scope, last, crop, state } = await cropWithMilestones({ status: 'GROWING' }, [0, 1, 2]);

    await service.updateMilestone(scope, CROP_A, last, { status: 'COMPLETED' });

    expect(crop.status).toBe('HARVESTED');
    expect(crop.actualHarvestOn).toBe(todayIst());
    expect(crop.actualYieldKg).toBeNull();
    expect(state.cropWrites[0]?.patch).not.toHaveProperty('actualYieldKg');
  });

  it('BR-254d: reverting the last milestone of a HARVESTED crop to PENDING moves it back to GROWING and clears actual_harvest_on', async () => {
    const { service, scope, last, crop } = await cropWithMilestones(
      { status: 'HARVESTED', actualHarvestOn: '2026-11-20', actualYieldKg: 90 },
      [0, 1, 2, 3],
    );

    const res = await service.updateMilestone(scope, CROP_A, last, { status: 'PENDING' });

    expect(res.cropStatus).toBe('GROWING');
    expect(crop.status).toBe('GROWING');
    expect(crop.actualHarvestOn).toBeNull();
    expect(crop.actualYieldKg).toBe(90);
  });

  it('BR-254d: reverting the last milestone is 409 when another crop now grows on the plot, and nothing changes', async () => {
    const { service, scope, last, crop, state } = await cropWithMilestones(
      { status: 'HARVESTED', actualHarvestOn: '2026-11-20' },
      [0, 1, 2, 3],
    );
    growElsewhereOnPlot(state);

    await expectAppError(service.updateMilestone(scope, CROP_A, last, { status: 'PENDING' }), 'CROP_PLOT_ALREADY_GROWING', 409);
    expect(state.milestones.get(last)?.status).toBe('COMPLETED');
    expect(crop.status).toBe('HARVESTED');
    expect(crop.actualHarvestOn).toBe('2026-11-20');
  });

  it('BR-254d: reverting the first milestone of a GROWING crop moves it back to PLANNED only when no other milestone is completed', async () => {
    const alone = await cropWithMilestones({ status: 'GROWING' }, [0]);
    const res = await alone.service.updateMilestone(alone.scope, CROP_A, alone.first, { status: 'PENDING' });
    expect(res.cropStatus).toBe('PLANNED');
    expect(alone.crop.status).toBe('PLANNED');
    expect(alone.crop.plantedOn).toBe('2026-09-01');

    const withOthers = await cropWithMilestones({ status: 'GROWING' }, [0, 1]);
    const kept = await withOthers.service.updateMilestone(withOthers.scope, CROP_A, withOthers.first, { status: 'PENDING' });
    expect(kept.cropStatus).toBe('GROWING');
    expect(withOthers.state.cropWrites).toEqual([]);
  });

  it('BR-254d: any other revert changes no status (a middle milestone; the first on a HARVESTED crop; COMPLETED to SKIPPED)', async () => {
    const middle = await cropWithMilestones({ status: 'GROWING' }, [0, 1]);
    expect((await middle.service.updateMilestone(middle.scope, CROP_A, middle.ids[1]!, { status: 'PENDING' })).cropStatus).toBe('GROWING');
    expect(middle.state.cropWrites).toEqual([]);

    const harvested = await cropWithMilestones({ status: 'HARVESTED', actualHarvestOn: '2026-11-20' }, [0, 1, 2, 3]);
    expect((await harvested.service.updateMilestone(harvested.scope, CROP_A, harvested.first, { status: 'PENDING' })).cropStatus).toBe(
      'HARVESTED',
    );
    expect((await harvested.service.updateMilestone(harvested.scope, CROP_A, harvested.last, { status: 'SKIPPED' })).cropStatus).toBe(
      'HARVESTED',
    );
    expect(harvested.state.cropWrites).toEqual([]);
    expect(harvested.crop.actualHarvestOn).toBe('2026-11-20');
  });

  it('BR-254e: SKIPPED never moves the crop, on the first or the last milestone', async () => {
    const planned = await cropWithMilestones({ status: 'PLANNED' });
    expect((await planned.service.updateMilestone(planned.scope, CROP_A, planned.first, { status: 'SKIPPED' })).cropStatus).toBe('PLANNED');

    const growing = await cropWithMilestones({ status: 'GROWING' }, [0, 1, 2]);
    expect((await growing.service.updateMilestone(growing.scope, CROP_A, growing.last, { status: 'SKIPPED' })).cropStatus).toBe('GROWING');

    expect(planned.state.cropWrites).toEqual([]);
    expect(growing.state.cropWrites).toEqual([]);
  });

  it('BR-254e: a FAILED crop never moves, whichever milestone is completed or reverted', async () => {
    const { service, scope, first, last, crop, state } = await cropWithMilestones({ status: 'FAILED' }, [1]);

    await service.updateMilestone(scope, CROP_A, first, { status: 'COMPLETED', completedOn: '2026-09-03' });
    await service.updateMilestone(scope, CROP_A, last, { status: 'COMPLETED', completedOn: '2026-09-04' });
    await service.updateMilestone(scope, CROP_A, last, { status: 'PENDING' });
    expect((await service.updateMilestone(scope, CROP_A, first, { status: 'PENDING' })).cropStatus).toBe('FAILED');

    expect(crop.status).toBe('FAILED');
    expect(state.cropWrites).toEqual([]);
  });

  it('BR-254e: a middle milestone never moves the crop, and order is not enforced (completing the last of a PLANNED crop does nothing)', async () => {
    const { service, scope, ids, last, crop, state } = await cropWithMilestones({ status: 'PLANNED' });

    await service.updateMilestone(scope, CROP_A, ids[1]!, { status: 'COMPLETED', completedOn: '2026-09-03' });
    expect((await service.updateMilestone(scope, CROP_A, last, { status: 'COMPLETED', completedOn: '2026-09-04' })).cropStatus).toBe(
      'PLANNED',
    );

    expect(state.milestones.get(last)?.status).toBe('COMPLETED');
    expect(crop.status).toBe('PLANNED');
    expect(state.cropWrites).toEqual([]);
  });

  it('BR-254e: a transition to the status the crop already has is a silent no-op, so re-running over seeded data writes no crop row', async () => {
    // First milestone of a crop already GROWING (no planted_on is filled in either).
    const growing = await cropWithMilestones({ status: 'GROWING', plantedOn: null });
    expect((await growing.service.updateMilestone(growing.scope, CROP_A, growing.first, { status: 'COMPLETED' })).cropStatus).toBe('GROWING');
    expect(growing.crop.plantedOn).toBeNull();

    // Last milestone of a crop already HARVESTED.
    const harvested = await cropWithMilestones({ status: 'HARVESTED', actualHarvestOn: '2026-11-20' }, [0, 1, 2]);
    await harvested.service.updateMilestone(harvested.scope, CROP_A, harvested.last, { status: 'COMPLETED', completedOn: '2026-11-25' });
    expect(harvested.crop.actualHarvestOn).toBe('2026-11-20');

    // Re-completing an already COMPLETED last milestone of a GROWING crop is not a completion.
    const recomplete = await cropWithMilestones({ status: 'GROWING' }, [0, 1, 2, 3]);
    expect(
      (await recomplete.service.updateMilestone(recomplete.scope, CROP_A, recomplete.last, { status: 'COMPLETED', notes: 'again' })).cropStatus,
    ).toBe('GROWING');

    expect(growing.state.cropWrites).toEqual([]);
    expect(harvested.state.cropWrites).toEqual([]);
    expect(recomplete.state.cropWrites).toEqual([]);
  });

  it('BR-254f: the BR-57e audit row is written once, under the farmer lock, and its after-image records the crop status transition', async () => {
    const { service, scope, first, state, audits } = await cropWithMilestones({ status: 'PLANNED', plantedOn: null });
    state.lockedFarmers.length = 0;

    await service.updateMilestone(scope, CROP_A, first, { status: 'COMPLETED', completedOn: '2026-09-03' });

    expect(state.lockedFarmers).toEqual([FARMER_A]);
    const after = auditAfter(audits);
    expect(after['cropStatusTransition']).toEqual({ from: 'PLANNED', to: 'GROWING' });
    expect(after['status']).toBe('COMPLETED');
    // Status codes only: no dates or crop row in the transition.
    expect(Object.keys(after['cropStatusTransition'] as object).sort()).toEqual(['from', 'to']);
  });

  it('BR-254f: an update that moves no status records no transition', async () => {
    const { service, scope, ids, audits } = await cropWithMilestones({ status: 'GROWING' });
    await service.updateMilestone(scope, CROP_A, ids[1]!, { status: 'COMPLETED', completedOn: '2026-09-03' });
    expect(auditAfter(audits)).not.toHaveProperty('cropStatusTransition');
  });

  it('BR-254g: a unique-index violation from a concurrent GROWING write is translated to 409 CROP_PLOT_ALREADY_GROWING and rolls the milestone back', async () => {
    const { service, scope, first, crop, state } = await cropWithMilestones({ status: 'PLANNED' });
    state.raceOnNextCropWrite = true;

    await expect(
      service.updateMilestone(scope, CROP_A, first, { status: 'COMPLETED', completedOn: '2026-09-03' }),
    ).rejects.toMatchObject({ name: 'AppError', code: 'CROP_PLOT_ALREADY_GROWING', status: 409, meta: { plotId: PLOT_1 } });
    expect(state.milestones.get(first)?.status).toBe('PENDING');
    expect(crop.status).toBe('PLANNED');
  });

  const expectCompletedOnRejected = async (promise: Promise<unknown>, message: string) => {
    await expect(promise).rejects.toMatchObject({
      name: 'AppError',
      code: 'VALIDATION_FAILED',
      status: 422,
      errors: { 'body.completedOn': [expect.stringContaining(message)] },
    });
  };

  it('BR-254i: finishing with a completion date before the planting date is 422 VALIDATION_FAILED on body.completedOn, and nothing is written', async () => {
    const { service, scope, last, crop, state, audits } = await cropWithMilestones({ status: 'GROWING', plantedOn: '2026-09-01' }, [0, 1, 2]);

    await expectCompletedOnRejected(
      service.updateMilestone(scope, CROP_A, last, { status: 'COMPLETED', completedOn: '2026-08-15' }),
      "before the crop's planting date",
    );
    expect(state.milestones.get(last)).toMatchObject({ status: 'PENDING', completedOn: null });
    expect(crop).toMatchObject({ status: 'GROWING', actualHarvestOn: null });
    expect(state.cropWrites).toEqual([]);
    expect(auditsOf(audits, 'crop_milestone.update').length).toBe(0);
  });

  it('BR-254i: re-completing a last milestone whose stored date is older than the planting date is 422, not a database error', async () => {
    const { service, scope, last, crop, state } = await cropWithMilestones({ status: 'GROWING', plantedOn: '2026-09-01' }, [0, 1, 2]);
    Object.assign(state.milestones.get(last)!, { status: 'SKIPPED', completedOn: '2026-08-01' });

    await expectCompletedOnRejected(
      service.updateMilestone(scope, CROP_A, last, { status: 'COMPLETED' }),
      "before the crop's planting date",
    );
    expect(state.milestones.get(last)?.status).toBe('SKIPPED');
    expect(crop.status).toBe('GROWING');
  });

  it('BR-254i: the planting day itself is a valid harvest day, and a backdated date on an update that moves nothing is unchanged behaviour', async () => {
    const same = await cropWithMilestones({ status: 'GROWING', plantedOn: '2026-09-01' }, [0, 1, 2]);
    expect((await same.service.updateMilestone(same.scope, CROP_A, same.last, { status: 'COMPLETED', completedOn: '2026-09-01' })).cropStatus).toBe(
      'HARVESTED',
    );
    expect(same.crop.actualHarvestOn).toBe('2026-09-01');

    const middle = await cropWithMilestones({ status: 'GROWING', plantedOn: '2026-09-01' });
    const res = await middle.service.updateMilestone(middle.scope, CROP_A, middle.ids[1]!, { status: 'COMPLETED', completedOn: '2026-08-01' });
    expect(res).toMatchObject({ status: 'COMPLETED', completedOn: '2026-08-01', cropStatus: 'GROWING' });
  });

  it('BR-254j: starting a crop whose new planting date would fall after its recorded harvest date is 422 VALIDATION_FAILED on body.completedOn, and nothing is written', async () => {
    const { service, scope, first, state, audits } = await cropWithMilestones({
      status: 'PLANNED',
      plantedOn: null,
      actualHarvestOn: '2026-09-02',
    });

    await expectCompletedOnRejected(
      service.updateMilestone(scope, CROP_A, first, { status: 'COMPLETED', completedOn: '2026-09-05' }),
      'after its harvest date',
    );
    expect(state.milestones.get(first)?.status).toBe('PENDING');
    expect(state.crops.get(CROP_A)).toMatchObject({ status: 'PLANNED', plantedOn: null });
    expect(auditsOf(audits, 'crop_milestone.update').length).toBe(0);

    // The harvest day itself is allowed.
    expect((await service.updateMilestone(scope, CROP_A, first, { status: 'COMPLETED', completedOn: '2026-09-02' })).cropStatus).toBe('GROWING');
    expect(state.crops.get(CROP_A)?.plantedOn).toBe('2026-09-02');
  });

  it('BR-254k: when a concurrent request changed the crop status after it was read, the move is 409 CONFLICT and the milestone is rolled back (no lost update)', async () => {
    const { service, scope, last, state, audits } = await cropWithMilestones({ status: 'GROWING' }, [0, 1, 2]);
    state.statusChangeBeforeNextCropWrite = 'FAILED';

    await expect(
      service.updateMilestone(scope, CROP_A, last, { status: 'COMPLETED', completedOn: '2026-11-20' }),
    ).rejects.toMatchObject({ name: 'AppError', code: 'CONFLICT', status: 409 });
    expect(state.milestones.get(last)?.status).toBe('PENDING');
    // Never HARVESTED over the other request's status (the fake rolls its own change back too).
    expect(state.crops.get(CROP_A)).toMatchObject({ status: 'GROWING', actualHarvestOn: null });
    expect(state.cropWrites).toEqual([]);
    expect(auditsOf(audits, 'crop_milestone.update').length).toBe(0);
  });

  it('BR-254h: the list returned by an auto-initialising GET carries the status read under the lock', async () => {
    const ctx = createTestContext();
    ctx.state.crops.get(CROP_A)!.status = 'PLANNED';
    const repo = ctx.repo;
    // A concurrent request starts the crop between the GET's unlocked read and its locked initialise.
    let first = true;
    const originalBasic = repo.getFarmCropBasicInfo.bind(repo);
    repo.getFarmCropBasicInfo = async (db, farmerId, farmCropId) => {
      const info = await originalBasic(db, farmerId, farmCropId);
      if (first) {
        first = false;
        ctx.state.crops.get(CROP_A)!.status = 'GROWING';
      }
      return info;
    };
    const listed = await ctx.service.listMilestones(farmerScope(FARMER_A), CROP_A);
    expect(listed.cropStatus).toBe('GROWING');
  });

  it('BR-254h: the update and list responses carry cropStatus (the status after the call) and match their schemas', async () => {
    const { service, scope, first } = await cropWithMilestones({ status: 'PLANNED' });

    const listed = await service.listMilestones(scope, CROP_A);
    expect(listed.cropStatus).toBe('PLANNED');
    expect(cropMilestonesListResponse.strict().safeParse(listed).success).toBe(true);

    const updated = await service.updateMilestone(scope, CROP_A, first, { status: 'COMPLETED', completedOn: '2026-09-03' });
    expect(updated.cropStatus).toBe('GROWING');
    expect(cropMilestoneUpdateResponse.strict().safeParse(updated).success).toBe(true);

    expect((await service.listMilestones(scope, CROP_A)).cropStatus).toBe('GROWING');
    const init = await service.initializeMilestones(scope, CROP_A);
    expect(init.milestones.cropStatus).toBe('GROWING');
  });
});

// ---------------------------------------------------------------------------
// PostgreSQL: the SQL itself (owner filter, template selection, unique index)
// ---------------------------------------------------------------------------

class RollbackFixture extends Error {}

describeIfDatabase('Crop Milestones (PostgreSQL)', () => {
  let ready = false;

  beforeAll(async () => {
    ready = await databaseReady('farm_crop_milestones');
  });

  /** Runs `fn` in a real transaction and always rolls it back, so no fixture rows survive. */
  async function inRolledBackTx(fn: (tx: Executor) => Promise<void>): Promise<void> {
    const { withTransaction } = await import('../../db/pool.js');
    await withTransaction(async (tx) => {
      await fn(tx);
      throw new RollbackFixture();
    }).catch((error: unknown) => {
      if (!(error instanceof RollbackFixture)) throw error;
    });
  }

  async function seedFarmCrop(tx: Executor, label: string) {
    const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const user = await tx.query<{ id: string }>(
      `INSERT INTO users (mobile, full_name, user_type, status)
       VALUES ($1, $2, 'FARMER', 'ACTIVE') RETURNING id`,
      [`+9199${stamp.slice(-8)}`, `CM ${label}`],
    );
    const userId = user.rows[0]!.id;
    const farmer = await tx.query<{ id: string }>(
      `INSERT INTO farmers (user_id, tohfa_farmer_id) VALUES ($1, $2) RETURNING id`,
      [userId, `TF-CM-${label}-${stamp}`],
    );
    const farmerId = farmer.rows[0]!.id;
    const farm = await tx.query<{ id: string }>(
      `INSERT INTO farms (farmer_id, name) VALUES ($1, 'CM farm') RETURNING id`,
      [farmerId],
    );
    const plot = await tx.query<{ id: string }>(
      `INSERT INTO plots (farm_id, name) VALUES ($1, 'CM plot') RETURNING id`,
      [farm.rows[0]!.id],
    );
    const crop = await tx.query<{ id: string }>(`SELECT id FROM crop_master ORDER BY slug LIMIT 1`);
    const cropMasterId = crop.rows[0]!.id;
    const farmCrop = await tx.query<{ id: string }>(
      `INSERT INTO farm_crops (plot_id, crop_id, planted_on) VALUES ($1, $2, '2026-01-01') RETURNING id`,
      [plot.rows[0]!.id, cropMasterId],
    );
    return { userId, farmerId, farmCropId: farmCrop.rows[0]!.id, cropMasterId };
  }

  async function serviceFor(tx: Executor) {
    const { cropMilestonesRepo } = await import('./crop-milestones.repo.js');
    return createCropMilestonesService({ repo: cropMilestonesRepo, db: tx, runTx: async (fn) => fn(tx) });
  }

  const scopeOf = (farmerId: string, userId: string): ResolvedScope => {
    const scope = farmerScope(farmerId);
    scope.userId = userId;
    return scope;
  };

  it('BR-57b (PostgreSQL): the database refuses a second universal template for the same stage_code', async () => {
    if (!ready) return;
    await inRolledBackTx(async (tx) => {
      await tx.query('SAVEPOINT dup');
      await expect(
        tx.query(
          `INSERT INTO crop_milestone_templates (crop_master_id, stage_code, stage_name, sequence_order)
           VALUES (NULL, 'STAGE_SOWING', 'Duplicate sowing', 9)`,
        ),
      ).rejects.toMatchObject({ code: '23505' });
      await tx.query('ROLLBACK TO SAVEPOINT dup');

      // A crop-specific template with the same stage_code is still allowed.
      const crop = await tx.query<{ id: string }>(`SELECT id FROM crop_master ORDER BY slug LIMIT 1`);
      await tx.query(
        `INSERT INTO crop_milestone_templates (crop_master_id, stage_code, stage_name, sequence_order)
         VALUES ($1, 'STAGE_SOWING', 'Crop-specific sowing', 1)`,
        [crop.rows[0]!.id],
      );
    });
  });

  it('BR-57b (PostgreSQL): a crop with its own templates is offered only those, other crops get the universal six', async () => {
    if (!ready) return;
    await inRolledBackTx(async (tx) => {
      const a = await seedFarmCrop(tx, 'A');
      const service = await serviceFor(tx);
      const scope = scopeOf(a.farmerId, a.userId);

      const before = await service.listTemplates(scope, { cropMasterId: a.cropMasterId });
      expect(before.length).toBe(6);
      expect(before.every((t) => t.cropMasterId === null)).toBe(true);

      await tx.query(
        `INSERT INTO crop_milestone_templates (crop_master_id, stage_code, stage_name, sequence_order, expected_days_after_planting)
         VALUES ($1, 'STAGE_SOWING', 'Crop-specific sowing', 1, 5), ($1, 'STAGE_PICKING', 'Picking', 2, 40)`,
        [a.cropMasterId],
      );
      const after = await service.listTemplates(scope, { cropMasterId: a.cropMasterId });
      expect(after.map((t) => t.stageCode)).toEqual(['STAGE_SOWING', 'STAGE_PICKING']);
      expect(after.every((t) => t.cropMasterId === a.cropMasterId)).toBe(true);

      const universal = await service.listTemplates(scope, {});
      expect(universal.length).toBe(6);

      // And the milestones a farmer is given follow the same choice.
      const milestones = await service.listMilestones(scope, a.farmCropId);
      expect(milestones.items.map((m) => m.stageCode)).toEqual(['STAGE_SOWING', 'STAGE_PICKING']);
      expect(milestones.items[0]?.targetDate).toBe('2026-01-06');
    });
  });

  it('BR-57d (PostgreSQL): the owner filter hides a crop and its milestones from every other farmer', async () => {
    if (!ready) return;
    await inRolledBackTx(async (tx) => {
      const a = await seedFarmCrop(tx, 'A');
      const b = await seedFarmCrop(tx, 'B');
      const service = await serviceFor(tx);
      const scopeA = scopeOf(a.farmerId, a.userId);
      const scopeB = scopeOf(b.farmerId, b.userId);

      const listA = await service.listMilestones(scopeA, a.farmCropId);
      const milestoneId = listA.items[0]!.id;

      await expectAppError(service.listMilestones(scopeB, a.farmCropId), 'NOT_FOUND', 404);
      await expectAppError(service.initializeMilestones(scopeB, a.farmCropId), 'NOT_FOUND', 404);
      await expectAppError(
        service.updateMilestone(scopeB, a.farmCropId, milestoneId, { status: 'SKIPPED' }),
        'NOT_FOUND',
        404,
      );
      await expectAppError(
        service.updateMilestone(scopeB, b.farmCropId, milestoneId, { status: 'SKIPPED' }),
        'NOT_FOUND',
        404,
      );

      await tx.query(`UPDATE farm_crops SET deleted_at = now() WHERE id = $1`, [a.farmCropId]);
      await expectAppError(service.listMilestones(scopeA, a.farmCropId), 'NOT_FOUND', 404);
    });
  });

  it('BR-57e (PostgreSQL): the auto-initialising GET writes exactly one masked audit row in the caller\'s transaction, and a repeat writes none', async () => {
    if (!ready) return;
    await inRolledBackTx(async (tx) => {
      const a = await seedFarmCrop(tx, 'A');
      const service = await serviceFor(tx);
      const scope = scopeOf(a.farmerId, a.userId);
      const countAudits = async () =>
        (
          await tx.query<{ n: string; after: unknown }>(
            `SELECT count(*)::text AS n, max(after::text)::text AS after
               FROM audit_log WHERE action_code = 'crop_milestone.initialize' AND entity_id = $1`,
            [a.farmCropId],
          )
        ).rows[0]!;

      await service.listMilestones(scope, a.farmCropId);
      const once = await countAudits();
      expect(once.n).toBe('1');
      expect(String(once.after)).not.toContain(a.farmerId);

      await service.listMilestones(scope, a.farmCropId);
      expect((await countAudits()).n).toBe('1');

      const explicit = await service.initializeMilestones(scope, a.farmCropId);
      expect(explicit.created).toBe(false);
      expect((await countAudits()).n).toBe('1');
    });
  });
});
