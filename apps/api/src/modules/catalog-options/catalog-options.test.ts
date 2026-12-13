/**
 * BR-274 unit tests: the admin-managed master lists (catalog_options) behind the farmer app's
 * dropdowns. A mocked repo only; the table, its constraints, its seed, the usage counts and the
 * HTTP permission matrix are proved against PostgreSQL in catalog-options.db.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { aScope, IDS, newId } from '../../test/factories.js';
import type {
  AdminCatalogOptionRow,
  CatalogOptionPatch,
  CatalogOptionRow,
  CatalogOptionsRepo,
  InsertCatalogOptionData,
} from './catalog-options.repo.js';
import {
  adminCatalogOptionList,
  adminListCatalogOptionsQuery,
  createCatalogOptionBody,
  farmerCatalogOptionList,
  farmerListCatalogOptionsQuery,
  updateCatalogOptionBody,
  type CatalogOptionKind,
} from './catalog-options.schema.js';
import {
  createCatalogOptionsAdminService,
  createCatalogOptionsFarmerService,
  type TransactionRunner,
} from './catalog-options.service.js';
import { deriveSpeciesCodeBase, pickFreeSpeciesCode } from './speciesCode.js';

const adminScope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'admin.catalog_options.manage',
  roleCode: RoleCode.TOHFA_ADMIN,
  userId: IDS.userTohfaAdmin,
});

const farmerScope: ResolvedScope = aScope({
  level: ScopeLevel.OWN,
  permission: 'farmer.catalog_options.view',
  roleCode: RoleCode.FARMER,
  farmerId: IDS.farmer,
  userId: IDS.userFarmer,
});

interface StoredOption extends CatalogOptionRow {
  createdBy: string | null;
}

class FakeUniqueViolation extends Error {
  readonly code = '23505';
  constructor(readonly constraint: string) {
    super(`duplicate key value violates unique constraint "${constraint}"`);
  }
}

/** An in-memory catalog with the same uniqueness rules as the table. */
function fakeWorld() {
  const rows = new Map<string, StoredOption>();
  const audits: Array<{ actionCode: string; entityId: string | null; before?: unknown; after?: unknown; changedFields?: string[] | undefined }> = [];
  const usage = new Map<string, number>();
  const calls: string[] = [];

  function add(kind: CatalogOptionKind, name: string, extra: Partial<StoredOption> = {}): StoredOption {
    const row: StoredOption = {
      id: newId(),
      kind,
      parentId: null,
      code: null,
      name,
      nameTa: null,
      sortOrder: 0,
      isActive: true,
      createdBy: null,
      ...extra,
    };
    rows.set(row.id, row);
    return row;
  }

  const withUsage = (r: StoredOption): AdminCatalogOptionRow => {
    const { createdBy: _c, ...rest } = r;
    return { ...rest, usageCount: usage.get(r.id) ?? 0 };
  };
  const plain = (r: StoredOption): CatalogOptionRow => {
    const { createdBy: _c, ...rest } = r;
    return rest;
  };
  const visible = (r: StoredOption): boolean => {
    if (!r.isActive) return false;
    if (r.parentId === null) return true;
    return rows.get(r.parentId)?.isActive === true;
  };
  const sorted = (xs: StoredOption[]) =>
    [...xs].sort((a, b) => a.sortOrder - b.sortOrder || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

  const repo: CatalogOptionsRepo = {
    async listAdmin(_db, f) {
      calls.push(`listAdmin:${f.kind}:${f.parentId ?? '-'}:${String(f.includeInactive)}`);
      return sorted([...rows.values()].filter((r) => r.kind === f.kind && (f.parentId === undefined || r.parentId === f.parentId) && (f.includeInactive || visible(r)))).map(withUsage);
    },
    async findAdminById(_db, id) {
      const r = rows.get(id);
      return r === undefined ? null : withUsage(r);
    },
    async listActive(_db, f) {
      calls.push(`listActive:${f.kind}:${f.parentId ?? '-'}`);
      return sorted([...rows.values()].filter((r) => r.kind === f.kind && (f.parentId === undefined || r.parentId === f.parentId) && visible(r))).map(plain);
    },
    async findById(_db, id) {
      const r = rows.get(id);
      return r === undefined ? null : plain(r);
    },
    async findByName(_db, f) {
      const hit = [...rows.values()].find(
        (r) => r.kind === f.kind && r.parentId === f.parentId && r.name.toLowerCase() === f.name.toLowerCase() && r.id !== f.excludeId,
      );
      return hit === undefined ? null : plain(hit);
    },
    async findTakenCodes(_db, base) {
      return [...rows.values()].map((r) => r.code).filter((c): c is string => c !== null && (c === base || c.startsWith(`${base}_`)));
    },
    async nextSortOrder(_db, kind, parentId) {
      const xs = [...rows.values()].filter((r) => r.kind === kind && r.parentId === parentId).map((r) => r.sortOrder);
      return xs.length === 0 ? 10 : Math.max(...xs) + 10;
    },
    async insert(_db, data: InsertCatalogOptionData) {
      calls.push('insert');
      if ([...rows.values()].some((r) => r.kind === data.kind && r.parentId === data.parentId && r.name.toLowerCase() === data.name.toLowerCase())) {
        throw new FakeUniqueViolation('uq_catalog_options_kind_parent_name');
      }
      const row = add(data.kind, data.name, { parentId: data.parentId, code: data.code, nameTa: data.nameTa, sortOrder: data.sortOrder, createdBy: data.createdBy });
      return row.id;
    },
    async update(_db, id, patch: CatalogOptionPatch) {
      calls.push('update');
      const r = rows.get(id);
      if (r === undefined) return false;
      Object.assign(r, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
      return true;
    },
    async isActiveSpeciesCode(_db, code) {
      return [...rows.values()].some((r) => r.kind === 'LIVESTOCK_SPECIES' && r.code === code && r.isActive);
    },
  };

  // writeAuditLog runs INSERT ... RETURNING id on the transaction's executor.
  const tx: Executor = {
    query: (async (_sql: string, params: unknown[] = []) => {
      audits.push({
        actionCode: params[3] as string,
        entityId: params[5] as string | null,
        before: params[8] === null ? undefined : JSON.parse(params[8] as string),
        after: params[9] === null ? undefined : JSON.parse(params[9] as string),
        changedFields: (params[10] as string[] | null) ?? undefined,
      });
      return { rows: [{ id: newId() }], rowCount: 1 };
    }) as unknown as Executor['query'],
  };
  let txCount = 0;
  const runTx: TransactionRunner = async (fn) => {
    txCount += 1;
    const snapshot = new Map([...rows.entries()].map(([k, v]) => [k, { ...v }]));
    const auditLen = audits.length;
    try {
      return await fn(tx);
    } catch (error) {
      rows.clear();
      for (const [k, v] of snapshot) rows.set(k, v);
      audits.length = auditLen;
      throw error;
    }
  };

  const admin = createCatalogOptionsAdminService({ repo, db: tx, runTx });
  const farmer = createCatalogOptionsFarmerService({ repo, db: tx });
  return { rows, audits, usage, calls, add, repo, admin, farmer, txCount: () => txCount };
}

async function expectAppError(p: Promise<unknown>, code: string, status: number, field?: string): Promise<AppError> {
  const error = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  const appError = error as AppError;
  expect(appError.code).toBe(code);
  expect(appError.status).toBe(status);
  if (field !== undefined) expect(Object.keys(appError.errors ?? {})).toContain(field);
  return appError;
}

const createBody = (o: Record<string, unknown>) => createCatalogOptionBody.parse(o);
const updateBody = (o: Record<string, unknown>) => updateCatalogOptionBody.parse(o);

describe('BR-274: species code derivation', () => {
  it('BR-274: a species code is UPPER_SNAKE derived from the name', () => {
    expect(deriveSpeciesCodeBase('Duck')).toBe('DUCK');
    expect(deriveSpeciesCodeBase('  Guinea   fowl ')).toBe('GUINEA_FOWL');
    expect(deriveSpeciesCodeBase('Rabbit (Angora)')).toBe('RABBIT_ANGORA');
    expect(deriveSpeciesCodeBase('Émeu')).toBe('EMEU');
  });

  it('BR-274: a name with no Latin letter gets the neutral SPECIES base; a leading digit is prefixed', () => {
    expect(deriveSpeciesCodeBase('வாத்து')).toBe('SPECIES');
    expect(deriveSpeciesCodeBase('3 Toed Quail')).toBe('SPECIES_3_TOED_QUAIL');
  });

  it('BR-274: a long name is cut so base + suffix stays within 40 characters and the format', () => {
    const base = deriveSpeciesCodeBase('A very long species name that goes on and on and on forever');
    expect(base.length).toBeLessThanOrEqual(34);
    expect(base).toMatch(/^[A-Z][A-Z0-9_]*[A-Z0-9]$/);
  });

  it('BR-274: a taken code gets the first free _2, _3 suffix', () => {
    expect(pickFreeSpeciesCode('DUCK', new Set())).toBe('DUCK');
    expect(pickFreeSpeciesCode('DUCK', new Set(['DUCK']))).toBe('DUCK_2');
    expect(pickFreeSpeciesCode('DUCK', new Set(['DUCK', 'DUCK_2']))).toBe('DUCK_3');
  });
});

describe('BR-274: request schemas', () => {
  it('BR-274: the admin list needs a known kind; includeInactive defaults to false', () => {
    expect(adminListCatalogOptionsQuery.safeParse({}).success).toBe(false);
    expect(adminListCatalogOptionsQuery.safeParse({ kind: 'COLOUR' }).success).toBe(false);
    expect(adminListCatalogOptionsQuery.parse({ kind: 'TOOL' })).toEqual({ kind: 'TOOL', includeInactive: false });
    expect(adminListCatalogOptionsQuery.parse({ kind: 'TOOL', includeInactive: 'true' }).includeInactive).toBe(true);
    expect(farmerListCatalogOptionsQuery.safeParse({ kind: 'TOOL', includeInactive: 'true' }).success).toBe(false);
  });

  it('BR-274: create trims the name, refuses blank / over-long names and unknown fields (no code, no isActive)', () => {
    expect(createBody({ kind: 'TOOL', name: '  Sickle  ' }).name).toBe('Sickle');
    expect(createCatalogOptionBody.safeParse({ kind: 'TOOL', name: '   ' }).success).toBe(false);
    expect(createCatalogOptionBody.safeParse({ kind: 'TOOL', name: 'x'.repeat(121) }).success).toBe(false);
    expect(createCatalogOptionBody.safeParse({ kind: 'LIVESTOCK_SPECIES', name: 'Duck', code: 'DUCK' }).success).toBe(false);
    expect(createCatalogOptionBody.safeParse({ kind: 'TOOL', name: 'Sickle', isActive: false }).success).toBe(false);
  });

  it('BR-274: kind, parentId and code are immutable: PATCH refuses them, and an empty PATCH', () => {
    expect(updateCatalogOptionBody.safeParse({ kind: 'TOOL' }).success).toBe(false);
    expect(updateCatalogOptionBody.safeParse({ parentId: newId() }).success).toBe(false);
    expect(updateCatalogOptionBody.safeParse({ code: 'DUCK' }).success).toBe(false);
    expect(updateCatalogOptionBody.safeParse({}).success).toBe(false);
    expect(updateBody({ nameTa: null, isActive: false })).toEqual({ nameTa: null, isActive: false });
  });
});

describe('BR-274: admin catalog service', () => {
  it('BR-274: list passes kind / parentId / includeInactive to the repo and returns the strict admin shape with usageCount', async () => {
    const w = fakeWorld();
    const sickle = w.add('TOOL', 'Sickle', { sortOrder: 20 });
    w.add('TOOL', 'Axe', { sortOrder: 10 });
    w.add('TOOL', 'Old Hoe', { sortOrder: 5, isActive: false });
    w.usage.set(sickle.id, 3);

    const active = await w.admin.list(adminScope, adminListCatalogOptionsQuery.parse({ kind: 'TOOL' }));
    expect(active.items.map((i) => i.name)).toEqual(['Axe', 'Sickle']);
    expect(active.items[1]).toEqual({
      id: sickle.id,
      kind: 'TOOL',
      parentId: null,
      code: null,
      name: 'Sickle',
      nameTa: null,
      sortOrder: 20,
      isActive: true,
      usageCount: 3,
    });
    expect(adminCatalogOptionList.safeParse(active).success).toBe(true);

    const all = await w.admin.list(adminScope, adminListCatalogOptionsQuery.parse({ kind: 'TOOL', includeInactive: 'true' }));
    expect(all.items.map((i) => i.name)).toEqual(['Old Hoe', 'Axe', 'Sickle']);
    expect(w.calls).toEqual(['listAdmin:TOOL:-:false', 'listAdmin:TOOL:-:true']);
  });

  it('BR-274: parentId on a list of a kind that has no parent is 422 on query.parentId', async () => {
    const w = fakeWorld();
    await expectAppError(
      w.admin.list(adminScope, adminListCatalogOptionsQuery.parse({ kind: 'TOOL', parentId: newId() })),
      'VALIDATION_FAILED',
      422,
      'query.parentId',
    );
  });

  it('BR-274: a breed without a species parent is 422 on body.parentId and nothing is written', async () => {
    const w = fakeWorld();
    const tool = w.add('TOOL', 'Sickle');
    await expectAppError(w.admin.create(adminScope, createBody({ kind: 'LIVESTOCK_BREED', name: 'Jersey' })), 'VALIDATION_FAILED', 422, 'body.parentId');
    await expectAppError(
      w.admin.create(adminScope, createBody({ kind: 'LIVESTOCK_BREED', name: 'Jersey', parentId: tool.id })),
      'VALIDATION_FAILED',
      422,
      'body.parentId',
    );
    await expectAppError(
      w.admin.create(adminScope, createBody({ kind: 'LIVESTOCK_BREED', name: 'Jersey', parentId: newId() })),
      'VALIDATION_FAILED',
      422,
      'body.parentId',
    );
    expect(w.calls).not.toContain('insert');
    expect(w.audits).toHaveLength(0);
  });

  it('BR-274: a parent on any kind other than LIVESTOCK_BREED is 422 on body.parentId', async () => {
    const w = fakeWorld();
    const cattle = w.add('LIVESTOCK_SPECIES', 'Cattle', { code: 'CATTLE' });
    for (const kind of ['LIVESTOCK_SPECIES', 'PLANT_TYPE', 'TOOL', 'EQUIPMENT', 'MACHINERY', 'FUEL_TYPE'] as const) {
      await expectAppError(w.admin.create(adminScope, createBody({ kind, name: 'X', parentId: cattle.id })), 'VALIDATION_FAILED', 422, 'body.parentId');
    }
    expect(w.calls).not.toContain('insert');
  });

  it('BR-274: a duplicate name within the same kind and parent is 409 CONFLICT, ignoring case, even against a retired option', async () => {
    const w = fakeWorld();
    w.add('TOOL', 'Sickle');
    w.add('PLANT_TYPE', 'Old Tree', { isActive: false });
    await expectAppError(w.admin.create(adminScope, createBody({ kind: 'TOOL', name: 'SICKLE' })), 'CONFLICT', 409);
    const retired = await expectAppError(w.admin.create(adminScope, createBody({ kind: 'PLANT_TYPE', name: 'old tree' })), 'CONFLICT', 409);
    expect(retired.detail).toMatch(/retired/i);
    expect(w.calls).not.toContain('insert');
    // The same name under another kind is fine.
    const ok = await w.admin.create(adminScope, createBody({ kind: 'EQUIPMENT', name: 'Sickle' }));
    expect(ok.kind).toBe('EQUIPMENT');
  });

  it('BR-274: the same breed name may exist under two species, not twice under one', async () => {
    const w = fakeWorld();
    const cattle = w.add('LIVESTOCK_SPECIES', 'Cattle', { code: 'CATTLE' });
    const goat = w.add('LIVESTOCK_SPECIES', 'Goat', { code: 'GOAT' });
    await w.admin.create(adminScope, createBody({ kind: 'LIVESTOCK_BREED', parentId: cattle.id, name: 'Local' }));
    const goatLocal = await w.admin.create(adminScope, createBody({ kind: 'LIVESTOCK_BREED', parentId: goat.id, name: 'Local' }));
    expect(goatLocal.parentId).toBe(goat.id);
    expect(goatLocal.code).toBeNull();
    await expectAppError(w.admin.create(adminScope, createBody({ kind: 'LIVESTOCK_BREED', parentId: cattle.id, name: 'local' })), 'CONFLICT', 409);
  });

  it('BR-274: a unique violation that slips past the pre-check (a concurrent create) is still 409, not 500', async () => {
    const w = fakeWorld();
    w.add('TOOL', 'Sickle');
    const tx: Executor = { query: (async () => ({ rows: [{ id: newId() }], rowCount: 1 })) as unknown as Executor['query'] };
    const raced = createCatalogOptionsAdminService({
      repo: { ...w.repo, findByName: async () => null },
      db: tx,
      runTx: async (fn) => fn(tx),
    });
    await expectAppError(raced.create(adminScope, createBody({ kind: 'TOOL', name: 'sickle' })), 'CONFLICT', 409);
  });

  it('BR-274: a new species gets an UPPER_SNAKE code from its name, _2 when taken; other kinds get no code', async () => {
    const w = fakeWorld();
    w.add('LIVESTOCK_SPECIES', 'Cattle', { code: 'CATTLE' });
    const duck = await w.admin.create(adminScope, createBody({ kind: 'LIVESTOCK_SPECIES', name: 'Duck' }));
    expect(duck.code).toBe('DUCK');
    // A retired or renamed species still owns its code.
    w.rows.get(duck.id)!.name = 'Duck (old)';
    w.rows.get(duck.id)!.isActive = false;
    const duck2 = await w.admin.create(adminScope, createBody({ kind: 'LIVESTOCK_SPECIES', name: 'Duck' }));
    expect(duck2.code).toBe('DUCK_2');
    const tool = await w.admin.create(adminScope, createBody({ kind: 'TOOL', name: 'Duck Feeder' }));
    expect(tool.code).toBeNull();
  });

  it('BR-274: omitted sortOrder appends after the last option of the same list; an explicit one is kept', async () => {
    const w = fakeWorld();
    w.add('FUEL_TYPE', 'Diesel', { sortOrder: 10 });
    w.add('FUEL_TYPE', 'Petrol', { sortOrder: 20 });
    const lpg = await w.admin.create(adminScope, createBody({ kind: 'FUEL_TYPE', name: 'LPG' }));
    expect(lpg.sortOrder).toBe(30);
    const bio = await w.admin.create(adminScope, createBody({ kind: 'FUEL_TYPE', name: 'Biogas', sortOrder: 5 }));
    expect(bio.sortOrder).toBe(5);
  });

  it('BR-274: create writes one audit row (after image) inside the same transaction and returns the admin shape', async () => {
    const w = fakeWorld();
    const created = await w.admin.create(adminScope, createBody({ kind: 'PLANT_TYPE', name: 'Rambutan', nameTa: 'ரம்புட்டான்' }));
    expect(created).toMatchObject({ kind: 'PLANT_TYPE', parentId: null, code: null, name: 'Rambutan', nameTa: 'ரம்புட்டான்', isActive: true, usageCount: 0 });
    expect(w.rows.get(created.id)?.createdBy).toBe(IDS.userTohfaAdmin);
    expect(w.audits).toEqual([
      expect.objectContaining({ actionCode: 'catalog_options.create', entityId: created.id, after: expect.objectContaining({ name: 'Rambutan', kind: 'PLANT_TYPE' }) }),
    ]);
    expect(w.audits[0]!.before).toBeUndefined();
  });

  it('BR-274: update of an unknown id is 404 and writes nothing', async () => {
    const w = fakeWorld();
    await expectAppError(w.admin.update(adminScope, newId(), updateBody({ name: 'X' })), 'NOT_FOUND', 404);
    expect(w.calls).not.toContain('update');
    expect(w.audits).toHaveLength(0);
  });

  it('BR-274: renaming onto another option of the same list is 409; renaming its own casing is fine', async () => {
    const w = fakeWorld();
    w.add('TOOL', 'Sickle');
    const axe = w.add('TOOL', 'Axe');
    await expectAppError(w.admin.update(adminScope, axe.id, updateBody({ name: 'sickle' })), 'CONFLICT', 409);
    const renamed = await w.admin.update(adminScope, axe.id, updateBody({ name: 'AXE' }));
    expect(renamed.name).toBe('AXE');
  });

  it('BR-274: renaming a species changes only its display name, never its code', async () => {
    const w = fakeWorld();
    const cattle = w.add('LIVESTOCK_SPECIES', 'Cattle', { code: 'CATTLE' });
    const out = await w.admin.update(adminScope, cattle.id, updateBody({ name: 'Cow', nameTa: 'பசு' }));
    expect(out).toMatchObject({ code: 'CATTLE', name: 'Cow', nameTa: 'பசு', kind: 'LIVESTOCK_SPECIES' });
  });

  it('BR-274: update writes before/after/changedFields in the same transaction', async () => {
    const w = fakeWorld();
    const tea = w.add('PLANT_TYPE', 'Tea', { sortOrder: 20 });
    await w.admin.update(adminScope, tea.id, updateBody({ isActive: false, sortOrder: 25 }));
    expect(w.audits).toHaveLength(1);
    const audit = w.audits[0]!;
    expect(audit.actionCode).toBe('catalog_options.update');
    expect(audit.entityId).toBe(tea.id);
    expect(audit.before).toMatchObject({ isActive: true, sortOrder: 20 });
    expect(audit.after).toMatchObject({ isActive: false, sortOrder: 25 });
    expect([...(audit.changedFields ?? [])].sort()).toEqual(['isActive', 'sortOrder']);
  });

  it('BR-274: retiring a species keeps its breeds (they are hidden with it) and the admin list with includeInactive still shows all', async () => {
    const w = fakeWorld();
    const goat = w.add('LIVESTOCK_SPECIES', 'Goat', { code: 'GOAT' });
    w.add('LIVESTOCK_BREED', 'Boer', { parentId: goat.id });
    await w.admin.update(adminScope, goat.id, updateBody({ isActive: false }));
    expect((await w.farmer.list(farmerScope, farmerListCatalogOptionsQuery.parse({ kind: 'LIVESTOCK_BREED', parentId: goat.id }))).items).toEqual([]);
    const adminAll = await w.admin.list(adminScope, adminListCatalogOptionsQuery.parse({ kind: 'LIVESTOCK_BREED', parentId: goat.id, includeInactive: 'true' }));
    expect(adminAll.items.map((i) => i.name)).toEqual(['Boer']);
    expect(adminAll.items[0]!.isActive).toBe(true);
  });
});

describe('BR-274: farmer catalog read', () => {
  it('BR-274: the farmer list returns active options only, sorted by sortOrder then name, through an allow-list', async () => {
    const w = fakeWorld();
    w.add('PLANT_TYPE', 'Tea', { sortOrder: 20, nameTa: 'தேயிலை' });
    const coffee = w.add('PLANT_TYPE', 'Coffee', { sortOrder: 10 });
    w.add('PLANT_TYPE', 'Avocado', { sortOrder: 20 });
    w.add('PLANT_TYPE', 'Retired Tree', { sortOrder: 1, isActive: false });
    w.usage.set(coffee.id, 9);

    const out = await w.farmer.list(farmerScope, farmerListCatalogOptionsQuery.parse({ kind: 'PLANT_TYPE' }));
    expect(out.items.map((i) => i.name)).toEqual(['Coffee', 'Avocado', 'Tea']);
    expect(out.items[0]).toEqual({ id: coffee.id, kind: 'PLANT_TYPE', parentId: null, code: null, name: 'Coffee', nameTa: null });
    for (const item of out.items) expect(Object.keys(item).sort()).toEqual(['code', 'id', 'kind', 'name', 'nameTa', 'parentId']);
    expect(farmerCatalogOptionList.safeParse(out).success).toBe(true);
    expect(farmerCatalogOptionList.safeParse({ items: [{ ...out.items[0], usageCount: 1 }] }).success).toBe(false);
  });

  it('BR-274: a farmer breed list filters by species, and parentId on another kind is 422', async () => {
    const w = fakeWorld();
    const cattle = w.add('LIVESTOCK_SPECIES', 'Cattle', { code: 'CATTLE' });
    const goat = w.add('LIVESTOCK_SPECIES', 'Goat', { code: 'GOAT' });
    w.add('LIVESTOCK_BREED', 'Jersey', { parentId: cattle.id });
    w.add('LIVESTOCK_BREED', 'Boer', { parentId: goat.id });
    const cattleBreeds = await w.farmer.list(farmerScope, farmerListCatalogOptionsQuery.parse({ kind: 'LIVESTOCK_BREED', parentId: cattle.id }));
    expect(cattleBreeds.items.map((i) => i.name)).toEqual(['Jersey']);
    const allBreeds = await w.farmer.list(farmerScope, farmerListCatalogOptionsQuery.parse({ kind: 'LIVESTOCK_BREED' }));
    expect(allBreeds.items.map((i) => i.name).sort()).toEqual(['Boer', 'Jersey']);
    await expectAppError(
      w.farmer.list(farmerScope, farmerListCatalogOptionsQuery.parse({ kind: 'PLANT_TYPE', parentId: cattle.id })),
      'VALIDATION_FAILED',
      422,
      'query.parentId',
    );
  });
});
