/**
 * BR-257 unit tests: the admin crop-master form's botanical / growing fields and growth stages
 * (the crop's own milestone template). A mocked repo only — the SQL is proved against PostgreSQL in
 * crops.growth-stages.db.test.ts.
 */
import type { Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import type { SafeParseReturnType } from 'zod';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { zodToAppError } from '../../http/errorHandler.js';
import { requirePermission, type ResolvedScope } from '../../rbac/requirePermission.js';
import { aFarmer, anActor, aScope, IDS, newId } from '../../test/factories.js';
import type {
  CropMasterAdminBase,
  CropMasterRecord,
  CreateCropMasterData,
  CropsRepo,
  OwnTemplateRow,
  TemplateStageRow,
  UpdateCropMasterPatch,
} from './crops.repo.js';
import {
  adminCropMasterResponse,
  createCropMasterBody,
  updateCropMasterBody,
} from './crops.schema.js';
import {
  createCropsService,
  createCropTaxonomyAdminService,
  growthStagesToTemplateRows,
  templateRowsToGrowthStages,
  type TransactionRunner,
} from './crops.service.js';

const CATEGORY_ID = '80000000-0000-4000-8000-000000000001';
const adminScope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'admin.crop_taxonomy.manage',
  roleCode: RoleCode.TOHFA_ADMIN,
  userId: IDS.userTohfaAdmin,
});

const SEVEN = [
  { stageCode: 'seeding', days: 5 },
  { stageCode: 'germination', days: 7 },
  { stageCode: 'vegetative', days: 20 },
  { stageCode: 'flowering', days: 15 },
  { stageCode: 'fruit_setting', days: 10 },
  { stageCode: 'ripening', days: 15 },
  { stageCode: 'harvest', days: 10 },
] as const;

/**
 * BR-264 (2026-12-08): admin responses now carry each stage's stored name and nameTa beside
 * {stageCode, days}. A legacy stage's name is BR-257's readable name, so the expectations below
 * add exactly that; the stage codes, order and days they assert are unchanged.
 */
const LEGACY_NAMES: Record<string, string> = {
  seeding: 'Seeding',
  germination: 'Germination',
  vegetative: 'Vegetative',
  flowering: 'Flowering',
  fruit_setting: 'Fruit-setting',
  ripening: 'Ripening',
  harvest: 'Harvest',
};
const named = (stages: ReadonlyArray<{ stageCode: string; days: number }>) =>
  stages.map((s) => ({ stageCode: s.stageCode, name: LEGACY_NAMES[s.stageCode], nameTa: null, days: s.days }));

/** Stateful fake of the admin half of the repo: crop rows plus each crop's own template rows. */
function fakeAdminRepo() {
  const rows = new Map<string, CropMasterAdminBase>();
  const templates = new Map<string, TemplateStageRow[]>();
  const events: string[] = [];
  const fail = { replace: false };

  const repo = {
    async listCropMasterAdmin() {
      return [...rows.values()];
    },
    async findCropMasterAdmin(_db: Executor, id: string) {
      const r = rows.get(id);
      return r === undefined ? null : { ...r };
    },
    async findCropMasterBySlug(_db: Executor, slug: string) {
      const r = [...rows.values()].find((x) => x.slug === slug);
      return r === undefined ? null : { ...r };
    },
    async createCropMaster(_db: Executor, data: CreateCropMasterData) {
      events.push('create');
      const d = data;
      const r: CropMasterAdminBase = {
        id: newId(),
        code: `CRP-${String(rows.size + 1).padStart(3, '0')}`,
        slug: d.slug,
        name: d.name,
        nameTa: d.nameTa ?? null,
        categoryId: d.categoryId,
        botanicalName: d.botanicalName ?? null,
        defaultUnit: 'kg',
        seasonMonths: d.seasonMonths ?? null,
        shelfLifeDays: null,
        iconKey: null,
        isActive: true,
        gradeSystem: d.gradeSystem ?? null,
        durationDays: d.durationDays ?? null,
        storageTemp: null,
        description: d.description ?? null,
        deactivationReason: null,
        createdBy: d.createdBy ?? null,
        createdByName: null,
        createdAt: '2026-12-08T00:00:00.000Z',
        updatedAt: null,
        family: d.family ?? null,
        classification: d.classification ?? null,
        variety: d.variety ?? null,
        suitableZones: d.suitableZones ?? null,
        suitableSoils: d.suitableSoils ?? null,
        notes: d.notes ?? null,
      };
      rows.set(r.id, r);
      return { ...r };
    },
    async updateCropMaster(_db: Executor, id: string, patch: UpdateCropMasterPatch) {
      events.push('update');
      const r = rows.get(id);
      if (r === undefined) return null;
      const next = { ...r, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) };
      rows.set(id, next as CropMasterAdminBase);
      return { ...next } as CropMasterAdminBase;
    },
    async listOwnMilestoneTemplates(_db: Executor, cropIds: string[]): Promise<OwnTemplateRow[]> {
      return cropIds.flatMap((id) =>
        (templates.get(id) ?? []).map((t) => ({ cropMasterId: id, ...t })),
      );
    },
    async touchCropMaster() {
      events.push('touch');
    },
    async replaceOwnMilestoneTemplate(_db: Executor, cropId: string, stages: TemplateStageRow[]) {
      events.push('replace');
      if (fail.replace) throw new Error('template write failed');
      if (stages.length === 0) templates.delete(cropId);
      else templates.set(cropId, stages);
    },
  };
  return { repo: repo as unknown as CropsRepo, rows, templates, events, fail };
}

/** A runTx that records commit/rollback so a failure can be seen to abort the whole unit. */
function setup() {
  const fake = fakeAdminRepo();
  const outcomes: string[] = [];
  const audits: unknown[] = [];
  const tx: Executor = {
    query: (async (text: string, params: unknown[]) => {
      if (/audit_log/i.test(text)) audits.push(params);
      return { rows: [{ id: newId() }], rowCount: 1 };
    }) as unknown as Executor['query'],
  };
  const runTx: TransactionRunner = async (fn) => {
    try {
      const out = await fn(tx);
      outcomes.push('commit');
      return out;
    } catch (e) {
      outcomes.push('rollback');
      throw e;
    }
  };
  const admin = createCropTaxonomyAdminService({ repo: fake.repo, runTx, db: tx });
  const farmer = createCropsService({ repo: fake.repo, runTx, db: tx });
  return { ...fake, admin, farmer, outcomes, audits };
}

const baseBody = { slug: 'beetroot', name: 'Beetroot', categoryId: CATEGORY_ID, defaultUnit: 'kg' as const };

function issuesOf(schema: { safeParse: (v: unknown) => SafeParseReturnType<unknown, unknown> }, body: unknown): AppError | null {
  const r = schema.safeParse(body);
  return r.success ? null : zodToAppError(r.error);
}

describe('BR-257: growth stages become the crop template rows', () => {
  it('BR-257b: stage codes, readable names, order 1..n and CUMULATIVE offsets, zero-day stages skipped', () => {
    const rows = growthStagesToTemplateRows([...SEVEN]);
    expect(rows).toEqual([
      { stageCode: 'STAGE_SEEDING', stageName: 'Seeding', sequenceOrder: 1, expectedDaysAfterPlanting: 5 },
      { stageCode: 'STAGE_GERMINATION', stageName: 'Germination', sequenceOrder: 2, expectedDaysAfterPlanting: 12 },
      { stageCode: 'STAGE_VEGETATIVE', stageName: 'Vegetative', sequenceOrder: 3, expectedDaysAfterPlanting: 32 },
      { stageCode: 'STAGE_FLOWERING', stageName: 'Flowering', sequenceOrder: 4, expectedDaysAfterPlanting: 47 },
      { stageCode: 'STAGE_FRUIT_SETTING', stageName: 'Fruit-setting', sequenceOrder: 5, expectedDaysAfterPlanting: 57 },
      { stageCode: 'STAGE_RIPENING', stageName: 'Ripening', sequenceOrder: 6, expectedDaysAfterPlanting: 72 },
      { stageCode: 'STAGE_HARVEST', stageName: 'Harvest', sequenceOrder: 7, expectedDaysAfterPlanting: 82 },
    ]);
  });

  it('BR-257b: a zero-day stage is skipped and order/offsets close up around it; input order does not matter', () => {
    const rows = growthStagesToTemplateRows([
      { stageCode: 'harvest', days: 10 },
      { stageCode: 'germination', days: 0 },
      { stageCode: 'seeding', days: 4 },
      { stageCode: 'flowering', days: 6 },
    ]);
    expect(rows.map((r) => [r.stageCode, r.sequenceOrder, r.expectedDaysAfterPlanting])).toEqual([
      ['STAGE_SEEDING', 1, 4],
      ['STAGE_FLOWERING', 2, 10],
      ['STAGE_HARVEST', 3, 20],
    ]);
    expect(growthStagesToTemplateRows([{ stageCode: 'seeding', days: 0 }])).toEqual([]);
  });

  it('BR-257f: per-stage days are rebuilt from consecutive cumulative offsets; skipped stages come back as absent', () => {
    const rows = growthStagesToTemplateRows([...SEVEN]).map((r) => ({ cropMasterId: 'c', ...r }));
    expect(templateRowsToGrowthStages(rows)).toEqual(named(SEVEN));

    const sparse = growthStagesToTemplateRows([
      { stageCode: 'seeding', days: 4 },
      { stageCode: 'harvest', days: 10 },
    ]).map((r) => ({ cropMasterId: 'c', ...r }));
    expect(templateRowsToGrowthStages(sparse)).toEqual(
      named([
        { stageCode: 'seeding', days: 4 },
        { stageCode: 'harvest', days: 10 },
      ]),
    );
    expect(templateRowsToGrowthStages([])).toEqual([]);
  });

  // SUPERSEDED 2026-12-08 by BR-264 (owner decision: stages are free-form, so a row that is not
  // one of the seven IS a growth stage). Was: such a row is ignored and only harvest (30 days) came
  // back. Now every row is reported, in order, with stageCode null for a non-standard one.
  it('BR-257f (superseded by BR-264): a template row that is not one of the seven standard stages is reported with stageCode null', () => {
    const out = templateRowsToGrowthStages([
      { cropMasterId: 'c', stageCode: 'STAGE_SOWING', stageName: 'x', sequenceOrder: 1, expectedDaysAfterPlanting: 7 },
      { cropMasterId: 'c', stageCode: 'STAGE_HARVEST', stageName: 'Harvest', sequenceOrder: 2, expectedDaysAfterPlanting: 30 },
    ]);
    expect(out).toEqual([
      { stageCode: null, name: 'x', nameTa: null, days: 7 },
      { stageCode: 'harvest', name: 'Harvest', nameTa: null, days: 23 },
    ]);
  });
});

describe('BR-257: create / update through the admin service', () => {
  it('BR-257a: create with every new field stores and returns them, and the response is the admin schema', async () => {
    const { admin, rows } = setup();
    const created = await admin.create(adminScope, {
      ...baseBody,
      family: 'Amaranthaceae',
      classification: 'Root vegetable',
      variety: 'Detroit Dark Red',
      suitableZones: ['Zone A', 'Zone B'],
      suitableSoils: ['Loamy'],
      notes: 'Needs cool nights',
      growthStages: [{ stageCode: 'seeding', days: 5 }, { stageCode: 'harvest', days: 60 }],
    });
    expect(created).toMatchObject({
      family: 'Amaranthaceae',
      classification: 'Root vegetable',
      variety: 'Detroit Dark Red',
      suitableZones: ['Zone A', 'Zone B'],
      suitableSoils: ['Loamy'],
      notes: 'Needs cool nights',
      growthStages: [{ stageCode: 'seeding', days: 5 }, { stageCode: 'harvest', days: 60 }],
    });
    expect(adminCropMasterResponse.safeParse(created).success).toBe(true);
    expect(rows.get(created.id)?.variety).toBe('Detroit Dark Red');
  });

  it('BR-257a: a crop created without the new fields returns nulls and an empty growthStages', async () => {
    const { admin } = setup();
    const created = await admin.create(adminScope, baseBody);
    expect(created).toMatchObject({
      family: null,
      classification: null,
      variety: null,
      suitableZones: null,
      suitableSoils: null,
      notes: null,
      growthStages: [],
    });
  });

  it('BR-257b: create writes the template rows (cumulative offsets) in the same transaction as the crop', async () => {
    const { admin, templates, events, outcomes } = setup();
    const created = await admin.create(adminScope, { ...baseBody, growthStages: SEVEN.map((s) => ({ ...s })) });
    expect(events).toEqual(['create', 'replace']);
    expect(outcomes).toEqual(['commit']);
    expect(templates.get(created.id)?.map((t) => t.expectedDaysAfterPlanting)).toEqual([5, 12, 32, 47, 57, 72, 82]);
  });

  it('BR-257c: update replaces the crop template; growthStages null or absent leaves it untouched', async () => {
    const { admin, templates, events } = setup();
    const created = await admin.create(adminScope, { ...baseBody, growthStages: [{ stageCode: 'seeding', days: 5 }] });
    events.length = 0;

    const untouchedA = await admin.update(adminScope, created.id, { name: 'Beet' });
    const untouchedB = await admin.update(adminScope, created.id, { name: 'Beet 2', growthStages: null });
    expect(events).not.toContain('replace');
    expect(untouchedA.growthStages).toEqual(named([{ stageCode: 'seeding', days: 5 }]));
    expect(untouchedB.growthStages).toEqual(named([{ stageCode: 'seeding', days: 5 }]));

    const replaced = await admin.update(adminScope, created.id, {
      growthStages: [{ stageCode: 'flowering', days: 9 }, { stageCode: 'harvest', days: 3 }],
    });
    expect(events).toContain('replace');
    expect(replaced.growthStages).toEqual(named([{ stageCode: 'flowering', days: 9 }, { stageCode: 'harvest', days: 3 }]));
    expect(templates.get(created.id)?.map((t) => t.stageCode)).toEqual(['STAGE_FLOWERING', 'STAGE_HARVEST']);
  });

  it('BR-257c: an empty growthStages array removes the crop template, so the universal one applies', async () => {
    const { admin, templates } = setup();
    const created = await admin.create(adminScope, { ...baseBody, growthStages: [{ stageCode: 'seeding', days: 5 }] });
    const cleared = await admin.update(adminScope, created.id, { growthStages: [] });
    expect(cleared.growthStages).toEqual([]);
    expect(templates.has(created.id)).toBe(false);
  });

  it('BR-257d: a failing template write aborts the unit: no commit, no audit row', async () => {
    const { admin, fail, outcomes, audits } = setup();
    fail.replace = true;
    await expect(
      admin.create(adminScope, { ...baseBody, growthStages: [{ stageCode: 'seeding', days: 5 }] }),
    ).rejects.toThrow('template write failed');
    expect(outcomes).toEqual(['rollback']);
    expect(audits).toHaveLength(0);
  });

  it('BR-257f: the admin list carries each crop with its own stages (and an empty array for one with none)', async () => {
    const { admin } = setup();
    const a = await admin.create(adminScope, { ...baseBody, growthStages: [{ stageCode: 'seeding', days: 5 }] });
    const b = await admin.create(adminScope, { ...baseBody, slug: 'radish', name: 'Radish' });
    const { items } = await admin.list(adminScope);
    expect(items.find((i) => i.id === a.id)?.growthStages).toEqual(named([{ stageCode: 'seeding', days: 5 }]));
    expect(items.find((i) => i.id === b.id)?.growthStages).toEqual([]);
  });

  it('BR-257e: the audit row of an update records the growth stages', async () => {
    const { admin, audits } = setup();
    const created = await admin.create(adminScope, baseBody);
    audits.length = 0;
    await admin.update(adminScope, created.id, { growthStages: [{ stageCode: 'harvest', days: 3 }] });
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0])).toContain('growthStages');
  });
});

describe('BR-257g: the farmer crop-master list is unchanged', () => {
  it('BR-257g: no new field and no growth stage reaches GET /farmers/me/crop-master', async () => {
    // The farmer service reads the farmer-shaped repo methods. Prove it with a repo whose farmer
    // list returns rows exactly as the real one now does (no extra fields) AND whose admin list
    // would leak if the farmer service used it.
    const { admin, rows } = setup();
    const created = await admin.create(adminScope, { ...baseBody, family: 'F', notes: 'n', growthStages: [{ stageCode: 'seeding', days: 5 }] });
    const farmerRepo = {
      async listCropMaster(): Promise<CropMasterRecord[]> {
        // what the real farmer SELECT returns: the allow-list only
        const { family: _f, classification: _c, variety: _v, suitableZones: _z, suitableSoils: _s, notes: _n, ...rest } = rows.get(created.id)!;
        return [rest];
      },
    } as unknown as CropsRepo;
    const farmer = createCropsService({ repo: farmerRepo, db: { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as Executor });
    const out = await farmer.listCropMaster(
      aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'farmer.crops.view_own', farmerId: IDS.farmer, userId: newId() }),
    );
    const keys = Object.keys(out.items[0]!);
    for (const leaked of ['family', 'classification', 'variety', 'suitableZones', 'suitableSoils', 'notes', 'growthStages', 'createdByName']) {
      expect(keys).not.toContain(leaked);
    }
  });

  it('BR-257g: the farmer path never asks the repo for the admin shape or the templates', async () => {
    const calls: string[] = [];
    const spy = new Proxy({} as Record<string, unknown>, {
      get: (_t, name: string) => async () => {
        calls.push(name);
        return [];
      },
    }) as unknown as CropsRepo;
    const farmer = createCropsService({ repo: spy, db: { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as Executor });
    await farmer.listCropMaster(
      aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'farmer.crops.view_own', farmerId: IDS.farmer, userId: newId() }),
    );
    expect(calls).toEqual(['listCropMaster']);
  });
});

describe('BR-257h: permission', () => {
  function runPermission(actor: ReturnType<typeof anActor>): unknown {
    let passed: unknown = 'not-called';
    requirePermission('admin.crop_taxonomy.manage')({ actor, method: 'POST' } as unknown as Request, {} as Response, (err?: unknown) => {
      passed = err;
    });
    return passed;
  }

  it('BR-257h: farmer, customer and the non-taxonomy admin roles get 403; super and tohfa admin pass', () => {
    const customer = anActor({ userId: newId(), roles: [{ code: RoleCode.CUSTOMER }], customerId: IDS.customer });
    for (const actor of [aFarmer(), customer]) {
      const err = runPermission(actor);
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).status).toBe(403);
    }
    for (const role of [RoleCode.SUPER_ADMIN, RoleCode.TOHFA_ADMIN]) {
      expect(runPermission(anActor({ roles: [{ code: role }] }))).toBeUndefined();
    }
  });
});

describe('BR-257i: invalid growthStages are 422 VALIDATION_FAILED', () => {
  const bad: Array<[string, unknown]> = [
    ['a duplicate stage code', [{ stageCode: 'seeding', days: 1 }, { stageCode: 'seeding', days: 2 }]],
    ['an unknown stage code', [{ stageCode: 'dormancy', days: 1 }]],
    ['a negative day count', [{ stageCode: 'seeding', days: -1 }]],
    ['a fractional day count', [{ stageCode: 'seeding', days: 1.5 }]],
    ['more than 3650 days', [{ stageCode: 'seeding', days: 3651 }]],
    ['an extra key on a stage', [{ stageCode: 'seeding', days: 1, note: 'x' }]],
    ['more than seven stages', [...SEVEN, { stageCode: 'seeding', days: 1 }]],
  ];

  for (const [label, growthStages] of bad) {
    it(`BR-257i: create rejects ${label}`, () => {
      const err = issuesOf(createCropMasterBody, { ...baseBody, growthStages });
      expect(err?.status).toBe(422);
      expect(err?.code).toBe('VALIDATION_FAILED');
    });
    it(`BR-257i: update rejects ${label}`, () => {
      expect(issuesOf(updateCropMasterBody, { growthStages })?.status).toBe(422);
    });
  }

  it('BR-257i: the new text fields and arrays are length-limited and strict', () => {
    expect(createCropMasterBody.safeParse({ ...baseBody, family: 'x'.repeat(121) }).success).toBe(false);
    expect(createCropMasterBody.safeParse({ ...baseBody, notes: 'x'.repeat(2001) }).success).toBe(false);
    expect(createCropMasterBody.safeParse({ ...baseBody, suitableZones: Array.from({ length: 21 }, () => 'z') }).success).toBe(false);
    expect(createCropMasterBody.safeParse({ ...baseBody, suitableSoils: ['s'.repeat(81)] }).success).toBe(false);
  });

  it('BR-257c: update accepts null to clear the new fields and growthStages alone counts as a change', () => {
    expect(updateCropMasterBody.safeParse({ family: null, classification: null, variety: null, suitableZones: null, suitableSoils: null, notes: null }).success).toBe(true);
    expect(updateCropMasterBody.safeParse({ growthStages: [] }).success).toBe(true);
    expect(updateCropMasterBody.safeParse({}).success).toBe(false);
  });

  it('BR-257a: valid stages are accepted in any order, zero days allowed, all seven at once', () => {
    expect(createCropMasterBody.safeParse({ ...baseBody, growthStages: [...SEVEN].reverse().map((s) => ({ ...s })) }).success).toBe(true);
    expect(createCropMasterBody.safeParse({ ...baseBody, growthStages: [{ stageCode: 'seeding', days: 0 }] }).success).toBe(true);
  });
});
