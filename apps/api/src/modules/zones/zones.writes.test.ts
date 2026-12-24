/**
 * BR-240 (D10) zone writes, unit level: the repo is mocked and every `withTransaction` runs
 * against one recording fake client, so these tests need no database. They pin the properties
 * the DB-gated suite in zones.test.ts also covers end to end: one transaction per write, the
 * audit row on the SAME client, and the refusals that must happen before anything is written.
 */
import type { PoolClient } from 'pg';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import type * as PoolModule from '../../db/pool.js';
import { aScope } from '../../test/factories.js';
import type { ZoneDetailRow, ZonesRepo } from './zones.repo.js';
import { createZoneBody, transferZoneFarmersBody, updateZoneBody } from './zones.schema.js';
import { createZonesService } from './zones.service.js';

const capture = vi.hoisted(() => ({
  transactions: 0,
  clients: [] as unknown[],
  queries: [] as Array<{ sql: string; params: unknown[] }>,
}));

vi.mock('../../db/pool.js', async (importOriginal) => {
  const actual = await importOriginal<typeof PoolModule>();
  return {
    ...actual,
    withTransaction: async <T>(fn: (client: PoolClient) => Promise<T>): Promise<T> => {
      capture.transactions += 1;
      const tx = {
        query: async (sql: string, params: unknown[] = []) => {
          capture.queries.push({ sql, params });
          return { rows: [{ id: '90000000-0000-4000-8000-0000000000aa' }], rowCount: 1 };
        },
      };
      capture.clients.push(tx);
      return fn(tx as unknown as PoolClient);
    },
  };
});

const SOURCE = '20000000-0000-4000-8000-0000000000a1';
const TARGET = '20000000-0000-4000-8000-0000000000b2';
const FARMER_1 = '30000000-0000-4000-8000-000000000011';
const FARMER_2 = '30000000-0000-4000-8000-000000000012';
const SCOPE = aScope({ permission: 'zone.manage', roleCode: RoleCode.SUPER_ADMIN });

function zoneRow(id: string, overrides: Partial<ZoneDetailRow> = {}): ZoneDetailRow {
  return {
    id,
    code: `ZONE-${id.slice(-2)}`,
    name: 'Zone',
    warehouseId: null,
    warehouseName: null,
    description: null,
    taluks: [],
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: null,
    district: null,
    farmAreaAcres: null,
    manager: null,
    ...overrides,
  };
}

/** A repo whose zone rows live in a map; every call records the executor it was given. */
function fakeRepo(zones: Record<string, ZoneDetailRow>, opts: { farmers?: number; moved?: string[] } = {}) {
  const executors: unknown[] = [];
  const repo = {
    list: vi.fn(),
    listPublic: vi.fn(),
    findById: vi.fn(async (db: unknown, id: string) => {
      executors.push(db);
      return zones[id] ?? null;
    }),
    isActiveWarehouse: vi.fn(async () => true),
    countActiveFarmersInZone: vi.fn(async (db: unknown) => {
      executors.push(db);
      return opts.farmers ?? 0;
    }),
    createZone: vi.fn(async (db: unknown, _data: { code: string; name: string }) => {
      executors.push(db);
      return SOURCE;
    }),
    updateZone: vi.fn(async (db: unknown, id: string, patch: Partial<ZoneDetailRow>) => {
      executors.push(db);
      const current = zones[id];
      if (current) {
        const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
        zones[id] = { ...current, ...defined, updatedAt: new Date('2026-02-01T00:00:00Z') };
      }
      return true;
    }),
    replaceZoneTaluks: vi.fn(async (db: unknown) => {
      executors.push(db);
    }),
    transferFarmers: vi.fn(async (db: unknown) => {
      executors.push(db);
      return opts.moved ?? [];
    }),
  };
  return { repo: repo as unknown as ZonesRepo & typeof repo, executors };
}

const auditInserts = () => capture.queries.filter((q) => q.sql.includes('INSERT INTO audit_log'));

beforeEach(() => {
  capture.transactions = 0;
  capture.clients = [];
  capture.queries = [];
});

describe('BR-240: zone write request bodies (.strict(), as docs/openapi.yaml)', () => {
  it('BR-240: an empty PATCH body is refused (nothing to change)', () => {
    expect(updateZoneBody.safeParse({}).success).toBe(false);
  });

  it('BR-240: a PATCH body with an unknown key or a 1-character name is refused', () => {
    expect(updateZoneBody.safeParse({ code: 'NEW' }).success).toBe(false);
    expect(updateZoneBody.safeParse({ name: 'X' }).success).toBe(false);
  });

  it('BR-240: PATCH accepts null to clear warehouse and description', () => {
    expect(updateZoneBody.safeParse({ warehouseId: null, description: null }).success).toBe(true);
  });

  it('BR-240: a transfer needs a UUID target and a reason of at least 3 characters', () => {
    expect(transferZoneFarmersBody.safeParse({ targetZoneId: TARGET }).success).toBe(false);
    expect(transferZoneFarmersBody.safeParse({ targetZoneId: 'nope', reason: 'Rebalance' }).success).toBe(false);
    expect(transferZoneFarmersBody.safeParse({ targetZoneId: TARGET, reason: 'ok' }).success).toBe(false);
    expect(transferZoneFarmersBody.safeParse({ targetZoneId: TARGET, reason: 'Rebalance', farmerIds: [] }).success).toBe(false);
    expect(transferZoneFarmersBody.safeParse({ targetZoneId: TARGET, reason: 'Rebalance' }).success).toBe(true);
  });

  it('BR-240: create requires code and name and defaults isActive to true', () => {
    expect(createZoneBody.safeParse({ name: 'Ooty East' }).success).toBe(false);
    const parsed = createZoneBody.parse({ code: 'ze', name: 'Ooty East' });
    expect(parsed.isActive).toBe(true);
  });
});

describe('BR-240: transfer farmers between zones', () => {
  it('BR-240: a transfer to the same zone is 422 and opens no transaction', async () => {
    const { repo } = fakeRepo({ [SOURCE]: zoneRow(SOURCE) });
    await expect(
      createZonesService(repo).transferFarmers(SCOPE, SOURCE, { targetZoneId: SOURCE, reason: 'Rebalance' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(capture.transactions).toBe(0);
    expect(repo.transferFarmers).not.toHaveBeenCalled();
  });

  it('BR-240: an inactive target zone is 422 and nothing moves', async () => {
    const { repo } = fakeRepo({ [SOURCE]: zoneRow(SOURCE), [TARGET]: zoneRow(TARGET, { isActive: false }) });
    await expect(
      createZonesService(repo).transferFarmers(SCOPE, SOURCE, { targetZoneId: TARGET, reason: 'Rebalance' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(repo.transferFarmers).not.toHaveBeenCalled();
    expect(auditInserts()).toHaveLength(0);
  });

  it('BR-240: an unknown source or target zone is 404', async () => {
    const { repo } = fakeRepo({ [SOURCE]: zoneRow(SOURCE) });
    await expect(
      createZonesService(repo).transferFarmers(SCOPE, SOURCE, { targetZoneId: TARGET, reason: 'Rebalance' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('BR-240: all farmers move in ONE statement inside ONE transaction, and the audit row is written on the same client', async () => {
    const { repo, executors } = fakeRepo(
      { [SOURCE]: zoneRow(SOURCE), [TARGET]: zoneRow(TARGET) },
      { moved: [FARMER_1, FARMER_2] },
    );
    const result = await createZonesService(repo).transferFarmers(SCOPE, SOURCE, {
      targetZoneId: TARGET,
      farmerIds: [FARMER_1, FARMER_2],
      reason: 'Rebalancing warehouse coverage',
    });

    expect(result).toEqual({
      sourceZoneId: SOURCE,
      targetZoneId: TARGET,
      transferredCount: 2,
      transferredFarmerIds: [FARMER_1, FARMER_2],
    });
    expect(capture.transactions).toBe(1);
    expect(repo.transferFarmers).toHaveBeenCalledTimes(1);
    expect(repo.transferFarmers).toHaveBeenCalledWith(capture.clients[0], SOURCE, TARGET, [FARMER_1, FARMER_2]);
    expect(new Set(executors)).toEqual(new Set([capture.clients[0]]));

    const audits = auditInserts();
    expect(audits).toHaveLength(1);
    expect(audits[0]!.params).toContain('zone.transfer_farmers');
    expect(JSON.parse(audits[0]!.params[9] as string)).toMatchObject({ reason: 'Rebalancing warehouse coverage', transferredCount: 2 });
  });
});

describe('BR-240: edit and deactivate a zone', () => {
  it('BR-240: deactivating a zone that still holds farmers is 409 with meta.farmerCount, and nothing is written', async () => {
    const { repo } = fakeRepo({ [SOURCE]: zoneRow(SOURCE) }, { farmers: 3 });
    await expect(createZonesService(repo).update(SCOPE, SOURCE, { isActive: false })).rejects.toMatchObject({
      code: 'CONFLICT',
      meta: { farmerCount: 3 },
    });
    expect(repo.updateZone).not.toHaveBeenCalled();
    expect(auditInserts()).toHaveLength(0);
  });

  it('BR-240: an unknown zone is 404', async () => {
    const { repo } = fakeRepo({});
    await expect(createZonesService(repo).update(SCOPE, SOURCE, { name: 'New name' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('BR-240: duplicate taluks in one request are 422 before any transaction', async () => {
    const { repo } = fakeRepo({ [SOURCE]: zoneRow(SOURCE) });
    await expect(
      createZonesService(repo).update(SCOPE, SOURCE, { taluks: ['Ooty', ' ooty '] }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(capture.transactions).toBe(0);
  });

  it('BR-240 / BR-313: an edit writes one zone.update audit row in the same transaction, listing only the edited field', async () => {
    const { repo, executors } = fakeRepo({ [SOURCE]: zoneRow(SOURCE) });
    const after = await createZonesService(repo).update(SCOPE, SOURCE, { description: 'edited' });

    expect(after.description).toBe('edited');
    expect(capture.transactions).toBe(1);
    expect(new Set(executors)).toEqual(new Set([capture.clients[0]]));
    const audits = auditInserts();
    expect(audits).toHaveLength(1);
    expect(audits[0]!.params).toContain('zone.update');
    expect(audits[0]!.params[10]).toEqual(['description']);
  });

  it('BR-240: a taken taluk or code (unique violation) is 409 CONFLICT', async () => {
    const { repo } = fakeRepo({ [SOURCE]: zoneRow(SOURCE) });
    repo.replaceZoneTaluks.mockRejectedValueOnce(
      Object.assign(new Error('duplicate'), { code: '23505', constraint: 'uq_zone_taluks_district_taluk' }),
    );
    await expect(createZonesService(repo).update(SCOPE, SOURCE, { taluks: ['Ooty'] })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });
});

describe('BR-240: create a zone', () => {
  it('BR-240: the code is upper-cased and a zone.create audit row is written in the same transaction', async () => {
    const zones: Record<string, ZoneDetailRow> = {};
    const { repo } = fakeRepo(zones);
    repo.createZone.mockImplementationOnce(async (_db: unknown, data: { code: string; name: string }) => {
      zones[SOURCE] = zoneRow(SOURCE, { code: data.code, name: data.name });
      return SOURCE;
    });
    const created = await createZonesService(repo).create(SCOPE, { code: 'ze-east', name: 'East', isActive: true });

    expect(repo.createZone).toHaveBeenCalledWith(capture.clients[0], expect.objectContaining({ code: 'ZE-EAST' }));
    expect(created.code).toBe('ZE-EAST');
    expect(capture.transactions).toBe(1);
    expect(auditInserts()).toHaveLength(1);
    expect(auditInserts()[0]!.params).toContain('zone.create');
  });

  it('BR-240: an inactive or unknown warehouse is 422 and nothing is inserted', async () => {
    const { repo } = fakeRepo({});
    repo.isActiveWarehouse.mockResolvedValueOnce(false);
    await expect(
      createZonesService(repo).create(SCOPE, {
        code: 'ZE-W',
        name: 'West',
        warehouseId: '10000000-0000-4000-8000-000000000009',
        isActive: true,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(repo.createZone).not.toHaveBeenCalled();
  });
});
