/**
 * BR-264 unit tests: crop growth patterns (reference data that pre-fills the admin crop form) and
 * the crop's own, freely edited milestone template (named stages). A mocked repo only; the SQL,
 * the migration and the farmer milestones are proved against PostgreSQL in
 * crops.growth-patterns.db.test.ts.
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
import { deriveStageCode } from './growthStageKey.js';
import type {
  CropGrowthPatternRecord,
  CropMasterAdminBase,
  CreateCropMasterData,
  CropsRepo,
  OwnTemplateRow,
  TemplateStageRow,
  UpdateCropMasterPatch,
} from './crops.repo.js';
import {
  adminCropMasterResponse,
  createCropMasterBody,
  listCropGrowthPatternsResponse,
  updateCropMasterBody,
} from './crops.schema.js';
import {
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
const baseBody = { slug: 'leek', name: 'Leek', categoryId: CATEGORY_ID, defaultUnit: 'kg' as const };

const PATTERNS: CropGrowthPatternRecord[] = [
  {
    key: 'cut_greens',
    name: 'Cut greens',
    nameTa: null,
    sortOrder: 4,
    stages: [
      { name: 'Sowing', nameTa: null, sortOrder: 1 },
      { name: 'Repeat cuts', nameTa: null, sortOrder: 2 },
    ],
  },
];

/** Stateful fake of the admin repo: crops, their own template rows and the active patterns. */
function setup(activePatternKeys: string[] = ['cut_greens', 'tuber']) {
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
    async createCropMaster(_db: Executor, d: CreateCropMasterData) {
      events.push('create');
      const r: CropMasterAdminBase = {
        id: newId(),
        code: `CRP-${String(rows.size + 1).padStart(3, '0')}`,
        slug: d.slug,
        name: d.name,
        nameTa: null,
        categoryId: d.categoryId,
        botanicalName: null,
        defaultUnit: 'kg',
        seasonMonths: null,
        shelfLifeDays: null,
        iconKey: null,
        isActive: true,
        gradeSystem: null,
        durationDays: null,
        storageTemp: null,
        description: null,
        deactivationReason: null,
        createdBy: d.createdBy ?? null,
        createdByName: null,
        createdAt: '2026-12-08T00:00:00.000Z',
        updatedAt: null,
        family: null,
        classification: null,
        variety: null,
        suitableZones: null,
        suitableSoils: null,
        notes: null,
        growthPatternKey: d.growthPatternKey ?? null,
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
      return cropIds.flatMap((id) => (templates.get(id) ?? []).map((t) => ({ cropMasterId: id, ...t })));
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
    async isActiveGrowthPattern(_db: Executor, key: string) {
      events.push(`pattern:${key}`);
      return activePatternKeys.includes(key);
    },
    async listGrowthPatterns() {
      events.push('listPatterns');
      return PATTERNS;
    },
  };
  const outcomes: string[] = [];
  const audits: unknown[][] = [];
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
  const admin = createCropTaxonomyAdminService({ repo: repo as unknown as CropsRepo, runTx, db: tx });
  return { admin, rows, templates, events, fail, outcomes, audits };
}

function issuesOf(schema: { safeParse: (v: unknown) => SafeParseReturnType<unknown, unknown> }, body: unknown): AppError | null {
  const r = schema.safeParse(body);
  return r.success ? null : zodToAppError(r.error);
}

const CUSTOM = [
  { name: 'Nursery sowing', nameTa: null, days: 10 },
  { name: 'Transplant', days: 0 },
  { name: 'Leaf growth', nameTa: 'இலை வளர்ச்சி', days: 25 },
  { name: 'Harvest', days: 15 },
];

describe('BR-264: stage codes are derived from stage names', () => {
  it('BR-264b: the seven standard names keep their legacy STAGE_ codes, whatever the punctuation or case', () => {
    expect(deriveStageCode('Seeding')).toBe('STAGE_SEEDING');
    expect(deriveStageCode('Fruit setting')).toBe('STAGE_FRUIT_SETTING');
    expect(deriveStageCode('Fruit-setting')).toBe('STAGE_FRUIT_SETTING');
    expect(deriveStageCode('  fruit   SETTING ')).toBe('STAGE_FRUIT_SETTING');
    expect(deriveStageCode('Harvest')).toBe('STAGE_HARVEST');
  });

  it('BR-264b: punctuation runs become one underscore, diacritics fold, the code is capped at 60 characters', () => {
    expect(deriveStageCode('Root/bulb filling')).toBe('STAGE_ROOT_BULB_FILLING');
    expect(deriveStageCode('Fruit/berry setting')).toBe('STAGE_FRUIT_BERRY_SETTING');
    expect(deriveStageCode('Café — première coupe!')).toBe('STAGE_CAFE_PREMIERE_COUPE');
    const long = deriveStageCode(`${'a'.repeat(59)} b c`);
    expect(long).toBe(`STAGE_${'A'.repeat(59)}`); // capped at 60 then the trailing '_' re-trimmed
    expect(long.length).toBe(6 + 59);
    expect(deriveStageCode('x'.repeat(80))).toBe(`STAGE_${'X'.repeat(60)}`);
  });

  it('BR-264b: a name with no Latin letter or digit gets a stable hash code', () => {
    const ta = deriveStageCode('இலை வளர்ச்சி');
    expect(ta).toMatch(/^STAGE_X[0-9a-f]{8}$/);
    expect(deriveStageCode('  இலை   வளர்ச்சி ')).toBe(ta);
    expect(deriveStageCode('விதைப்பு')).not.toBe(ta);
  });
});

describe('BR-264b: custom stages become the crop template rows', () => {
  it('BR-264b: rows in the order sent, 0-day rows dropped, sequence 1..n, cumulative offsets, derived codes and names', () => {
    expect(growthStagesToTemplateRows(CUSTOM)).toEqual([
      { stageCode: 'STAGE_NURSERY_SOWING', stageName: 'Nursery sowing', stageNameTa: null, sequenceOrder: 1, expectedDaysAfterPlanting: 10 },
      { stageCode: 'STAGE_LEAF_GROWTH', stageName: 'Leaf growth', stageNameTa: 'இலை வளர்ச்சி', sequenceOrder: 2, expectedDaysAfterPlanting: 35 },
      { stageCode: 'STAGE_HARVEST', stageName: 'Harvest', stageNameTa: null, sequenceOrder: 3, expectedDaysAfterPlanting: 50 },
    ]);
    // Order is the order sent, not the legacy fixed order.
    const reversed = growthStagesToTemplateRows([{ name: 'Harvest', days: 5 }, { name: 'Seeding', days: 3 }]);
    expect(reversed.map((r) => [r.stageCode, r.sequenceOrder, r.expectedDaysAfterPlanting])).toEqual([
      ['STAGE_HARVEST', 1, 5],
      ['STAGE_SEEDING', 2, 8],
    ]);
  });

  it('BR-264b: every own template row is reported, with the legacy code for a standard stage and null otherwise', () => {
    const rows = growthStagesToTemplateRows(CUSTOM).map((r) => ({ cropMasterId: 'c', ...r }));
    expect(templateRowsToGrowthStages(rows)).toEqual([
      { stageCode: null, name: 'Nursery sowing', nameTa: null, days: 10 },
      { stageCode: null, name: 'Leaf growth', nameTa: 'இலை வளர்ச்சி', days: 25 },
      { stageCode: 'harvest', name: 'Harvest', nameTa: null, days: 15 },
    ]);
  });

  it('BR-264c: the legacy shape still writes exactly the BR-257 rows, and reads back with names', () => {
    const legacy = growthStagesToTemplateRows([{ stageCode: 'fruit_setting', days: 4 }, { stageCode: 'seeding', days: 2 }]);
    expect(legacy).toEqual([
      { stageCode: 'STAGE_SEEDING', stageName: 'Seeding', sequenceOrder: 1, expectedDaysAfterPlanting: 2 },
      { stageCode: 'STAGE_FRUIT_SETTING', stageName: 'Fruit-setting', sequenceOrder: 2, expectedDaysAfterPlanting: 6 },
    ]);
    const back = templateRowsToGrowthStages(legacy.map((r) => ({ cropMasterId: 'c', ...r })));
    expect(back).toEqual([
      { stageCode: 'seeding', name: 'Seeding', nameTa: null, days: 2 },
      { stageCode: 'fruit_setting', name: 'Fruit-setting', nameTa: null, days: 4 },
    ]);
    // Re-sent as custom stages built from that response, the same codes (so the same rows) come out.
    const resent = growthStagesToTemplateRows(back.map(({ name, nameTa, days }) => ({ name, nameTa, days })));
    expect(resent.map((r) => [r.stageCode, r.sequenceOrder, r.expectedDaysAfterPlanting])).toEqual(
      legacy.map((r) => [r.stageCode, r.sequenceOrder, r.expectedDaysAfterPlanting]),
    );
  });
});

describe('BR-264d: invalid custom growthStages are 422 VALIDATION_FAILED', () => {
  const bad: Array<[string, unknown]> = [
    ['two names equal case-insensitively', [{ name: 'Harvest', days: 1 }, { name: 'harvest', days: 2 }]],
    ['two names deriving the same code', [{ name: 'Fruit setting', days: 1 }, { name: 'Fruit-setting', days: 2 }]],
    ['more than 20 entries', Array.from({ length: 21 }, (_v, i) => ({ name: `Stage ${i}`, days: 1 }))],
    ['an empty name', [{ name: '', days: 1 }]],
    ['a whitespace-only name', [{ name: '   ', days: 1 }]],
    ['a name over 80 characters', [{ name: 'n'.repeat(81), days: 1 }]],
    ['a nameTa over 80 characters', [{ name: 'Sowing', nameTa: 'த'.repeat(81), days: 1 }]],
    ['more than 3650 days', [{ name: 'Sowing', days: 3651 }]],
    ['negative days', [{ name: 'Sowing', days: -1 }]],
    ['fractional days', [{ name: 'Sowing', days: 1.5 }]],
    ['mixed legacy and custom items', [{ stageCode: 'seeding', days: 1 }, { name: 'Harvest', days: 2 }]],
    ['an extra key on a custom item', [{ name: 'Sowing', days: 1, stageCode: 'seeding' }]],
    ['an unknown key on a custom item', [{ name: 'Sowing', days: 1, order: 1 }]],
    ['a missing days', [{ name: 'Sowing' }]],
  ];

  for (const [label, growthStages] of bad) {
    it(`BR-264d: create rejects ${label}`, () => {
      const err = issuesOf(createCropMasterBody, { ...baseBody, growthStages });
      expect(err?.status).toBe(422);
      expect(err?.code).toBe('VALIDATION_FAILED');
      expect(Object.keys(err?.errors ?? {}).every((k) => k.startsWith('growthStages'))).toBe(true);
    });
    it(`BR-264d: update rejects ${label}`, () => {
      expect(issuesOf(updateCropMasterBody, { growthStages })?.status).toBe(422);
    });
  }

  it('BR-264d: valid custom stages: 20 entries, 0 days, 3650 days, nameTa null/absent; names are trimmed and collapsed', () => {
    const twenty = Array.from({ length: 20 }, (_v, i) => ({ name: `Stage ${i}`, days: i === 0 ? 0 : 3650 }));
    expect(createCropMasterBody.safeParse({ ...baseBody, growthStages: twenty }).success).toBe(true);
    const parsed = createCropMasterBody.parse({ ...baseBody, growthStages: [{ name: '  Leaf    growth ', nameTa: ' இலை ', days: 3 }] });
    expect(parsed.growthStages).toEqual([{ name: 'Leaf growth', nameTa: 'இலை', days: 3 }]);
    expect(updateCropMasterBody.safeParse({ growthStages: [{ name: 'Sowing', nameTa: null, days: 1 }] }).success).toBe(true);
  });

  it('BR-264d: growthPatternKey must look like a key; update accepts null', () => {
    expect(createCropMasterBody.safeParse({ ...baseBody, growthPatternKey: 'cut_greens' }).success).toBe(true);
    expect(issuesOf(createCropMasterBody, { ...baseBody, growthPatternKey: 'Cut Greens' })?.errors).toHaveProperty('growthPatternKey');
    expect(createCropMasterBody.safeParse({ ...baseBody, growthPatternKey: 'x'.repeat(41) }).success).toBe(false);
    expect(createCropMasterBody.safeParse({ ...baseBody, growthPatternKey: null }).success).toBe(false);
    expect(updateCropMasterBody.safeParse({ growthPatternKey: null }).success).toBe(true);
  });
});

describe('BR-264: the admin service', () => {
  it('BR-264b: create with custom stages round-trips names, nameTa, days and order and matches the admin schema', async () => {
    const { admin, templates } = setup();
    const created = await admin.create(adminScope, { ...baseBody, growthStages: CUSTOM });
    expect(created.growthStages).toEqual([
      { stageCode: null, name: 'Nursery sowing', nameTa: null, days: 10 },
      { stageCode: null, name: 'Leaf growth', nameTa: 'இலை வளர்ச்சி', days: 25 },
      { stageCode: 'harvest', name: 'Harvest', nameTa: null, days: 15 },
    ]);
    expect(templates.get(created.id)?.map((t) => t.stageCode)).toEqual(['STAGE_NURSERY_SOWING', 'STAGE_LEAF_GROWTH', 'STAGE_HARVEST']);
    expect(adminCropMasterResponse.safeParse(created).success).toBe(true);
  });

  it('BR-264g: growthPatternKey is stored and returned; null clears it; absent leaves it', async () => {
    const { admin } = setup();
    const created = await admin.create(adminScope, { ...baseBody, growthPatternKey: 'cut_greens' });
    expect(created.growthPatternKey).toBe('cut_greens');
    const kept = await admin.update(adminScope, created.id, { name: 'Leek 2' });
    expect(kept.growthPatternKey).toBe('cut_greens');
    const changed = await admin.update(adminScope, created.id, { growthPatternKey: 'tuber' });
    expect(changed.growthPatternKey).toBe('tuber');
    const cleared = await admin.update(adminScope, created.id, { growthPatternKey: null });
    expect(cleared.growthPatternKey).toBeNull();
    const plain = await admin.create(adminScope, { ...baseBody, slug: 'plain' });
    expect(plain.growthPatternKey).toBeNull();
  });

  it('BR-264g: an unknown or inactive growthPatternKey is 422 naming body.growthPatternKey and nothing is written', async () => {
    const { admin, events, rows, audits, outcomes } = setup(['cut_greens']);
    for (const key of ['no_such_pattern', 'tuber']) {
      events.length = 0;
      const err = await admin
        .create(adminScope, { ...baseBody, growthPatternKey: key, growthStages: CUSTOM })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).status).toBe(422);
      expect((err as AppError).code).toBe('VALIDATION_FAILED');
      expect((err as AppError).errors).toHaveProperty(['body.growthPatternKey']);
      expect(events).toEqual([`pattern:${key}`]);
    }
    expect(rows.size).toBe(0);
    expect(audits).toHaveLength(0);
    expect(outcomes).toEqual(['rollback', 'rollback']);

    const created = await admin.create(adminScope, { ...baseBody, growthStages: CUSTOM });
    audits.length = 0;
    events.length = 0;
    const err = await admin.update(adminScope, created.id, { name: 'X', growthPatternKey: 'tuber', growthStages: [] }).catch((e: unknown) => e);
    expect((err as AppError).errors).toHaveProperty(['body.growthPatternKey']);
    expect(events).not.toContain('update');
    expect(events).not.toContain('replace');
    expect(audits).toHaveLength(0);
    expect(rows.get(created.id)?.name).toBe('Leek');
  });

  it('BR-264h: the audit row carries the named stages and growthPatternKey', async () => {
    const { admin, audits } = setup();
    await admin.create(adminScope, { ...baseBody, growthPatternKey: 'cut_greens', growthStages: CUSTOM });
    expect(audits).toHaveLength(1);
    const afterJson = audits[0]!.find((p) => typeof p === 'string' && p.includes('growthStages')) as string;
    const after = JSON.parse(afterJson) as Record<string, unknown>;
    expect(after['growthPatternKey']).toBe('cut_greens');
    expect(after['growthStages']).toEqual([
      { stageCode: null, name: 'Nursery sowing', nameTa: null, days: 10 },
      { stageCode: null, name: 'Leaf growth', nameTa: 'இலை வளர்ச்சி', days: 25 },
      { stageCode: 'harvest', name: 'Harvest', nameTa: null, days: 15 },
    ]);
  });

  it('BR-264h: a failing template write rolls everything back: no commit and no audit row', async () => {
    const { admin, fail, outcomes, audits } = setup();
    fail.replace = true;
    await expect(admin.create(adminScope, { ...baseBody, growthPatternKey: 'cut_greens', growthStages: CUSTOM })).rejects.toThrow(
      'template write failed',
    );
    expect(outcomes).toEqual(['rollback']);
    expect(audits).toHaveLength(0);
  });

  it('BR-264a: listGrowthPatterns returns the repo patterns in the list schema, reading them once', async () => {
    const { admin, events } = setup();
    const out = await admin.listGrowthPatterns(adminScope);
    expect(out).toEqual({ items: PATTERNS });
    expect(listCropGrowthPatternsResponse.safeParse(out).success).toBe(true);
    expect(events).toEqual(['listPatterns']);
    // strict: an extra key on a pattern or a stage fails the schema
    expect(listCropGrowthPatternsResponse.safeParse({ items: [{ ...PATTERNS[0], isActive: true }] }).success).toBe(false);
  });
});

describe('BR-264a: permission on GET /admin/crop-growth-patterns', () => {
  function runPermission(actor: ReturnType<typeof anActor>): unknown {
    let passed: unknown = 'not-called';
    requirePermission('admin.crop_taxonomy.manage')({ actor, method: 'GET' } as unknown as Request, {} as Response, (err?: unknown) => {
      passed = err;
    });
    return passed;
  }

  it('BR-264a: farmer, customer and the other admin roles get 403; super and tohfa admin pass', () => {
    const customer = anActor({ userId: newId(), roles: [{ code: RoleCode.CUSTOMER }], customerId: IDS.customer });
    const others = [RoleCode.FARMER_ADMIN, RoleCode.MAIN_WH_ADMIN, RoleCode.SUB_WH_ADMIN].map((code) => anActor({ roles: [{ code }] }));
    for (const actor of [aFarmer(), customer, ...others]) {
      const err = runPermission(actor);
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).status).toBe(403);
    }
    for (const role of [RoleCode.SUPER_ADMIN, RoleCode.TOHFA_ADMIN]) {
      expect(runPermission(anActor({ roles: [{ code: role }] }))).toBeUndefined();
    }
  });
});
