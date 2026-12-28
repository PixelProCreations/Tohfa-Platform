/**
 * BR-265 unit tests: a crop type declares the SELLABLE produce grades it supports, as real enum
 * values (`crop_master.supported_grades produce_grade[]`), not free text. Storage only: nothing in
 * listings, pricing or receipts reads it yet (a deliberate follow-up, see docs/rules.md BR-265).
 *
 * A mocked repo only; the column, its CHECK, the 0229 backfill and the HTTP round trip are proved
 * against PostgreSQL in crops.supported-grades.db.test.ts.
 */
import { describe, expect, it } from 'vitest';
import type { SafeParseReturnType } from 'zod';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { zodToAppError } from '../../http/errorHandler.js';
import type { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { aScope, IDS, newId } from '../../test/factories.js';
import type { CropMasterAdminBase, CreateCropMasterData, CropsRepo, UpdateCropMasterPatch } from './crops.repo.js';
import {
  adminCropMasterResponse,
  cropMasterResponse,
  createCropMasterBody,
  normaliseSupportedGrades,
  updateCropMasterBody,
} from './crops.schema.js';
import { createCropsService, createCropTaxonomyAdminService, type TransactionRunner } from './crops.service.js';

const CATEGORY_ID = '80000000-0000-4000-8000-000000000001';
const adminScope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'admin.crop_taxonomy.manage',
  roleCode: RoleCode.TOHFA_ADMIN,
  userId: IDS.userTohfaAdmin,
});
const farmerScope: ResolvedScope = aScope({
  level: ScopeLevel.OWN,
  permission: 'farmer.crops.view_own',
  roleCode: RoleCode.FARMER,
  farmerId: IDS.farmer,
  userId: IDS.userFarmer,
});
const baseBody = { slug: 'carrot-br265', name: 'Carrot', categoryId: CATEGORY_ID, defaultUnit: 'kg' as const };

function issuesOf(schema: { safeParse: (v: unknown) => SafeParseReturnType<unknown, unknown> }, body: unknown): AppError | null {
  const r = schema.safeParse(body);
  return r.success ? null : zodToAppError(r.error);
}

/**
 * Stateful fake of the admin repo. A row created WITHOUT supportedGrades has no such key at all
 * (like a fake written before BR-265), so the service's `[]` default is exercised too.
 */
function setup() {
  const rows = new Map<string, CropMasterAdminBase>();
  const created: CreateCropMasterData[] = [];
  const patches: UpdateCropMasterPatch[] = [];
  const repo = {
    async listCropMaster() {
      return [...rows.values()].map((r) => ({ ...r }));
    },
    async listCropMasterAdmin() {
      return [...rows.values()].map((r) => ({ ...r }));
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
      created.push(d);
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
        gradeSystem: d.gradeSystem ?? null,
        durationDays: null,
        storageTemp: null,
        description: null,
        deactivationReason: null,
        createdBy: d.createdBy ?? null,
        createdByName: null,
        createdAt: '2026-12-09T00:00:00.000Z',
        updatedAt: null,
        family: null,
        classification: null,
        variety: null,
        suitableZones: null,
        suitableSoils: null,
        notes: null,
        ...(d.supportedGrades === undefined ? {} : { supportedGrades: d.supportedGrades }),
      };
      rows.set(r.id, r);
      return { ...r };
    },
    async updateCropMaster(_db: Executor, id: string, patch: UpdateCropMasterPatch) {
      patches.push(patch);
      const r = rows.get(id);
      if (r === undefined) return null;
      const next = { ...r, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as CropMasterAdminBase;
      rows.set(id, next);
      return { ...next };
    },
    async listOwnMilestoneTemplates() {
      return [];
    },
    async replaceOwnMilestoneTemplate() {},
    async touchCropMaster() {},
    async isActiveGrowthPattern() {
      return true;
    },
  };
  const audits: unknown[][] = [];
  const tx: Executor = {
    query: (async (text: string, params: unknown[]) => {
      if (/audit_log/i.test(text)) audits.push(params);
      return { rows: [{ id: newId() }], rowCount: 1 };
    }) as unknown as Executor['query'],
  };
  const runTx: TransactionRunner = async (fn) => fn(tx);
  const admin = createCropTaxonomyAdminService({ repo: repo as unknown as CropsRepo, runTx, db: tx });
  const farmer = createCropsService({ repo: repo as unknown as CropsRepo, runTx, db: tx });
  return { admin, farmer, rows, created, patches, audits };
}

/** The before / after JSON objects of the n-th audit row (writeAuditLog passes them as JSON strings). */
function auditJson(audits: unknown[][], n: number): Array<Record<string, unknown>> {
  return audits[n]!.filter((p): p is string => typeof p === 'string' && p.startsWith('{')).map((p) => JSON.parse(p) as Record<string, unknown>);
}

describe('BR-265: supportedGrades accepts only the sellable produce grades', () => {
  it('BR-265: rejects REJECT as a supported grade (create and update, 422 VALIDATION_FAILED on supportedGrades)', () => {
    for (const [schema, body] of [
      [createCropMasterBody, { ...baseBody, supportedGrades: ['GRADE_1', 'REJECT'] }],
      [updateCropMasterBody, { supportedGrades: ['REJECT'] }],
    ] as const) {
      const err = issuesOf(schema, body);
      expect(err?.status).toBe(422);
      expect(err?.code).toBe('VALIDATION_FAILED');
      expect(Object.keys(err?.errors ?? {}).length).toBeGreaterThan(0);
      expect(Object.keys(err?.errors ?? {}).every((k) => k.startsWith('supportedGrades'))).toBe(true);
    }
  });

  it('BR-265: rejects values that are not produce_grade enum values (GRADE_A, A, lower case, free text, null item)', () => {
    for (const bad of ['GRADE_A', 'A', 'grade_1', 'Grade (G1)', 'GRADE_4', '', null, 1]) {
      expect(issuesOf(createCropMasterBody, { ...baseBody, supportedGrades: [bad] })?.status).toBe(422);
      expect(issuesOf(updateCropMasterBody, { supportedGrades: [bad] })?.status).toBe(422);
    }
    // not an array at all
    expect(issuesOf(createCropMasterBody, { ...baseBody, supportedGrades: 'GRADE_1' })?.status).toBe(422);
  });

  it('BR-265: null is not a value for supportedGrades (send [] to clear); create rejects null too', () => {
    expect(issuesOf(updateCropMasterBody, { supportedGrades: null })?.status).toBe(422);
    expect(issuesOf(createCropMasterBody, { ...baseBody, supportedGrades: null })?.status).toBe(422);
  });

  it('BR-265: the set is de-duplicated and put in canonical order GRADE_1, GRADE_2, GRADE_3', () => {
    expect(createCropMasterBody.parse({ ...baseBody, supportedGrades: ['GRADE_3', 'GRADE_1', 'GRADE_3', 'GRADE_1'] }).supportedGrades).toEqual([
      'GRADE_1',
      'GRADE_3',
    ]);
    expect(updateCropMasterBody.parse({ supportedGrades: ['GRADE_2', 'GRADE_3', 'GRADE_1', 'GRADE_2'] }).supportedGrades).toEqual([
      'GRADE_1',
      'GRADE_2',
      'GRADE_3',
    ]);
    expect(updateCropMasterBody.parse({ supportedGrades: [] }).supportedGrades).toEqual([]);
    expect(normaliseSupportedGrades(['GRADE_3', 'GRADE_2', 'GRADE_2'])).toEqual(['GRADE_2', 'GRADE_3']);
  });

  it('BR-265: supportedGrades is optional on create and on update (absent stays absent)', () => {
    expect(createCropMasterBody.parse(baseBody)).not.toHaveProperty('supportedGrades');
    expect(updateCropMasterBody.parse({ name: 'X' })).not.toHaveProperty('supportedGrades');
  });

  it('BR-265: the CropMaster response (farmer and admin shapes) requires supportedGrades and allows only sellable grades', () => {
    const shape = cropMasterResponse.shape.supportedGrades;
    expect(shape).toBeDefined();
    expect(shape.safeParse(['GRADE_1', 'GRADE_3']).success).toBe(true);
    expect(shape.safeParse(['REJECT']).success).toBe(false);
    expect(adminCropMasterResponse.shape.supportedGrades.safeParse(['GRADE_2']).success).toBe(true);
  });
});

describe('BR-265: the admin service stores and returns supportedGrades', () => {
  it('BR-265: create passes the canonical set to the repo and returns it; absent means []', async () => {
    const { admin, created } = setup();
    const withGrades = await admin.create(adminScope, createCropMasterBody.parse({ ...baseBody, supportedGrades: ['GRADE_2', 'GRADE_1', 'GRADE_2'] }));
    expect(created[0]!.supportedGrades).toEqual(['GRADE_1', 'GRADE_2']);
    expect(withGrades.supportedGrades).toEqual(['GRADE_1', 'GRADE_2']);
    expect(adminCropMasterResponse.safeParse(withGrades).success).toBe(true);

    const without = await admin.create(adminScope, createCropMasterBody.parse({ ...baseBody, slug: 'plain-br265' }));
    expect(created[1]!.supportedGrades).toBeUndefined();
    expect(without.supportedGrades).toEqual([]);
    expect(adminCropMasterResponse.safeParse(without).success).toBe(true);
  });

  it('BR-265: PATCH replaces the set; omitted leaves it unchanged; [] clears it', async () => {
    const { admin, patches } = setup();
    const crop = await admin.create(adminScope, createCropMasterBody.parse({ ...baseBody, supportedGrades: ['GRADE_1', 'GRADE_2'] }));

    const renamed = await admin.update(adminScope, crop.id, updateCropMasterBody.parse({ name: 'Carrot 2' }));
    expect(patches[0]).not.toHaveProperty('supportedGrades');
    expect(renamed.supportedGrades).toEqual(['GRADE_1', 'GRADE_2']);

    const replaced = await admin.update(adminScope, crop.id, updateCropMasterBody.parse({ supportedGrades: ['GRADE_3'] }));
    expect(patches[1]!.supportedGrades).toEqual(['GRADE_3']);
    expect(replaced.supportedGrades).toEqual(['GRADE_3']);

    const cleared = await admin.update(adminScope, crop.id, updateCropMasterBody.parse({ supportedGrades: [] }));
    expect(patches[2]!.supportedGrades).toEqual([]);
    expect(cleared.supportedGrades).toEqual([]);
  });

  it('BR-265: the audit row carries supportedGrades (create after; update before/after and changed fields)', async () => {
    const { admin, audits } = setup();
    const crop = await admin.create(adminScope, createCropMasterBody.parse({ ...baseBody, supportedGrades: ['GRADE_1'] }));
    const [createAfter] = auditJson(audits, 0);
    expect(createAfter!['supportedGrades']).toEqual(['GRADE_1']);

    await admin.update(adminScope, crop.id, updateCropMasterBody.parse({ supportedGrades: ['GRADE_1', 'GRADE_3'] }));
    const [before, after] = auditJson(audits, 1);
    expect(before!['supportedGrades']).toEqual(['GRADE_1']);
    expect(after!['supportedGrades']).toEqual(['GRADE_1', 'GRADE_3']);
    const changed = audits[1]!.find((p) => Array.isArray(p)) as string[] | undefined;
    expect(changed).toContain('supportedGrades');
  });

  it('BR-265: a crop row that predates BR-265 (no supportedGrades key) reads as [] on admin and farmer lists', async () => {
    const { admin, farmer, rows } = setup();
    await admin.create(adminScope, createCropMasterBody.parse({ ...baseBody }));
    expect([...rows.values()][0]).not.toHaveProperty('supportedGrades');
    expect((await admin.list(adminScope)).items[0]!.supportedGrades).toEqual([]);
    const farmerItem = (await farmer.listCropMaster(farmerScope)).items[0]!;
    expect(farmerItem.supportedGrades).toEqual([]);
    expect(cropMasterResponse.safeParse(farmerItem).success).toBe(true);
  });

  it('BR-265: gradeSystem (deprecated) is still accepted, stored and returned beside supportedGrades', async () => {
    const { admin } = setup();
    const crop = await admin.create(
      adminScope,
      createCropMasterBody.parse({ ...baseBody, gradeSystem: 'Grade (G1), Grade (G2)', supportedGrades: ['GRADE_1', 'GRADE_2'] }),
    );
    expect(crop.gradeSystem).toBe('Grade (G1), Grade (G2)');
    expect(crop.supportedGrades).toEqual(['GRADE_1', 'GRADE_2']);
    const updated = await admin.update(adminScope, crop.id, updateCropMasterBody.parse({ gradeSystem: null }));
    expect(updated.gradeSystem).toBeNull();
    expect(updated.supportedGrades).toEqual(['GRADE_1', 'GRADE_2']);
  });
});
