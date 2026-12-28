/**
 * BR-257j..m unit tests: `POST /admin/crop-master` no longer needs a `slug`. The server derives it
 * from the crop name (the admin form has no Crop Code field; the visible code CRP-nnn is generated
 * by the repo as before). A mocked repo only -- the real unique constraint is proved against
 * PostgreSQL in crops.slug.db.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { aScope, IDS, newId } from '../../test/factories.js';
import type { CreateCropMasterData, CropMasterAdminBase, CropsRepo } from './crops.repo.js';
import { createCropMasterBody } from './crops.schema.js';
import { createCropTaxonomyAdminService, type TransactionRunner } from './crops.service.js';
import { deriveCropSlugBase, pickFreeSlug } from './cropSlug.js';

const CATEGORY_ID = '80000000-0000-4000-8000-000000000001';
const adminScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'admin.crop_taxonomy.manage',
  roleCode: RoleCode.TOHFA_ADMIN,
  userId: IDS.userTohfaAdmin,
});

/** A slug-aware fake: `racing` slugs are taken by someone else the moment we try to insert them. */
function fakeRepo(opts: { racing?: string[]; alwaysRace?: boolean } = {}) {
  const rows: CropMasterAdminBase[] = [];
  const taken = new Set<string>();
  const racing = [...(opts.racing ?? [])];
  const attempts: string[] = [];
  const repo = {
    async findCropMasterBySlug(_db: Executor, slug: string) {
      return rows.find((r) => r.slug === slug) ?? null;
    },
    async findTakenCropSlugs(_db: Executor, base: string) {
      return [...taken].filter((s) => s === base || s.startsWith(`${base}-`));
    },
    async listOwnMilestoneTemplates() {
      return [];
    },
    async createCropMaster(_db: Executor, data: CreateCropMasterData) {
      attempts.push(data.slug);
      if (opts.alwaysRace === true || racing.includes(data.slug) || taken.has(data.slug)) {
        // Another request committed this slug between our check and our insert.
        taken.add(data.slug);
        throw Object.assign(new Error('duplicate key value violates unique constraint "crop_master_slug_key"'), {
          code: '23505',
          constraint: 'crop_master_slug_key',
        });
      }
      const row = {
        id: newId(),
        code: `CRP-${String(rows.length + 1).padStart(3, '0')}`,
        slug: data.slug,
        name: data.name,
        categoryId: data.categoryId,
        defaultUnit: 'kg',
        isActive: true,
        createdAt: '2026-12-08T00:00:00.000Z',
        updatedAt: null,
      } as unknown as CropMasterAdminBase;
      rows.push(row);
      taken.add(data.slug);
      return { ...row };
    },
  };
  return { repo: repo as unknown as CropsRepo, rows, taken, attempts };
}

function service(fake: ReturnType<typeof fakeRepo>) {
  const tx: Executor = {
    query: (async () => ({ rows: [{ id: newId() }], rowCount: 1 })) as unknown as Executor['query'],
  };
  const runTx: TransactionRunner = (fn) => fn(tx);
  return createCropTaxonomyAdminService({ repo: fake.repo, runTx, db: tx });
}

const body = (name: string, extra: Record<string, unknown> = {}) =>
  createCropMasterBody.parse({ name, categoryId: CATEGORY_ID, ...extra });

describe('BR-257j: the create body accepts no slug', () => {
  it('BR-257j: slug is optional; an explicit slug is still validated', () => {
    expect(createCropMasterBody.safeParse({ name: 'Carrot', categoryId: CATEGORY_ID }).success).toBe(true);
    expect(createCropMasterBody.safeParse({ slug: 'carrot', name: 'Carrot', categoryId: CATEGORY_ID }).success).toBe(true);
    expect(createCropMasterBody.safeParse({ slug: 'Not A Slug', name: 'Carrot', categoryId: CATEGORY_ID }).success).toBe(false);
    // The display code is server-generated; a client may not send it.
    expect(createCropMasterBody.safeParse({ name: 'Carrot', categoryId: CATEGORY_ID, code: 'CRP-001' }).success).toBe(false);
  });
});

describe('BR-257k: the slug is derived from the crop name', () => {
  it('BR-257k: lowercase letters, digits and "-" only; diacritics folded; runs of other characters become one "-"', () => {
    expect(deriveCropSlugBase('Ooty Carrot')).toBe('ooty-carrot');
    expect(deriveCropSlugBase('  Bell   Pepper (Red) ')).toBe('bell-pepper-red');
    expect(deriveCropSlugBase('Jalapeño')).toBe('jalapeno');
    expect(deriveCropSlugBase('Tomato #2 / Roma')).toBe('tomato-2-roma');
    expect(deriveCropSlugBase('Carrot')).toMatch(/^[a-z0-9-]+$/);
  });

  it('BR-257k: a long name is cut so that a numeric suffix still fits the 80 character slug limit', () => {
    const base = deriveCropSlugBase('a'.repeat(200));
    expect(base.length).toBeLessThanOrEqual(70);
    expect(pickFreeSlug(base, new Set([base])).length).toBeLessThanOrEqual(80);
  });

  it('BR-257k: a name with no Latin letter or digit falls back to "crop" (not "crp", which looks like the CRP-nnn code)', () => {
    expect(deriveCropSlugBase('தக்காளி')).toBe('crop');
    expect(deriveCropSlugBase('---')).toBe('crop');
    expect(deriveCropSlugBase('')).toBe('crop');
  });

  it('BR-257k: the first free of base, base-2, base-3 is chosen', () => {
    expect(pickFreeSlug('tomato', new Set())).toBe('tomato');
    expect(pickFreeSlug('tomato', new Set(['tomato']))).toBe('tomato-2');
    expect(pickFreeSlug('tomato', new Set(['tomato', 'tomato-2', 'tomato-4']))).toBe('tomato-3');
    // "tomato-seed" is a different crop, not a taken suffix.
    expect(pickFreeSlug('tomato', new Set(['tomato-seed']))).toBe('tomato');
  });

  it('BR-257k: create with no slug returns the created crop with a derived slug and its CRP-nnn code', async () => {
    const fake = fakeRepo();
    const created = await service(fake).create(adminScope, body('Ooty Carrot'));
    expect(created.slug).toBe('ooty-carrot');
    expect(created.code).toMatch(/^CRP-\d{3,}$/);
  });

  it('BR-257k: two crops with the same name get distinct slugs (-2, -3)', async () => {
    const fake = fakeRepo();
    const admin = service(fake);
    const a = await admin.create(adminScope, body('Tomato'));
    const b = await admin.create(adminScope, body('Tomato'));
    const c = await admin.create(adminScope, body('tomato'));
    expect([a.slug, b.slug, c.slug]).toEqual(['tomato', 'tomato-2', 'tomato-3']);
  });

  it('BR-257k: a Tamil-only name works and uses the neutral "crop" prefix, numbered when repeated', async () => {
    const fake = fakeRepo();
    const admin = service(fake);
    const a = await admin.create(adminScope, body('தக்காளி'));
    const b = await admin.create(adminScope, body('கேரற்'));
    expect([a.slug, b.slug]).toEqual(['crop', 'crop-2']);
  });
});

describe('BR-257l: an explicit slug keeps working', () => {
  it('BR-257l: an explicit slug is used as sent, and a taken one is still 409 CONFLICT', async () => {
    const fake = fakeRepo();
    const admin = service(fake);
    const a = await admin.create(adminScope, body('Beetroot', { slug: 'beet' }));
    expect(a.slug).toBe('beet');
    await expect(admin.create(adminScope, body('Beetroot 2', { slug: 'beet' }))).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

describe('BR-257m: the derived slug survives a race with another create', () => {
  it('BR-257m: losing the unique-constraint race retries with the next free suffix', async () => {
    const fake = fakeRepo({ racing: ['tomato'] });
    const created = await service(fake).create(adminScope, body('Tomato'));
    expect(created.slug).toBe('tomato-2');
    expect(fake.attempts).toEqual(['tomato', 'tomato-2']);
  });

  it('BR-257m: the retry is bounded; when every attempt loses the race the answer is 409 CONFLICT', async () => {
    const fake = fakeRepo({ alwaysRace: true });
    const err = await service(fake)
      .create(adminScope, body('Tomato'))
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('CONFLICT');
    expect(fake.attempts.length).toBeGreaterThan(1);
    expect(fake.attempts.length).toBeLessThanOrEqual(10);
  });

  it('BR-257m: a lost race on the explicit-slug path is not retried; it stays 409 naming the slug', async () => {
    const fake = fakeRepo({ racing: ['beet'] });
    const err = await service(fake)
      .create(adminScope, body('Beetroot', { slug: 'beet' }))
      .catch((e: unknown) => e);
    expect((err as AppError).code).toBe('CONFLICT');
    expect(fake.attempts).toEqual(['beet']);
  });
});
