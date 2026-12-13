/**
 * The demo-communities seed against PostgreSQL. Every test runs inside ONE transaction that is
 * ROLLED BACK; the seed's own transaction is a savepoint of it, so nothing here is committed.
 *
 * "No-op" is proved with ctid as well as counts: inside one transaction now() does not move, so a
 * second UPDATE would stamp the same updated_at, but any UPDATE writes a new row version.
 */
import type pg from 'pg';
import { beforeAll, expect, it } from 'vitest';
import { pool, type Executor } from '../../db/pool.js';
import { requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { describeIfDatabase } from '../../test/factories.js';
import {
  DEMO_COMMUNITIES,
  DEMO_COMMUNITY_CREATE_AUDIT_ACTION,
  DEMO_GROUP_ATTACH_AUDIT_ACTION,
  runDemoCommunitiesSeed,
  type TransactionRunner,
} from './demoCommunitiesSeed.js';
import { demoCommunitiesSeedRefusal } from './guard.js';

let ready = false;

async function inRolledBackTx(fn: (tx: pg.PoolClient) => Promise<void>): Promise<void> {
  const client = await pool.connect();
  try {
    await requireTestDatabaseName(client);
    await client.query('BEGIN');
    await fn(client);
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
}

function savepointRunner(tx: Executor): TransactionRunner {
  let depth = 0;
  return async (fn) => {
    const name = `demo_communities_${depth++}`;
    await tx.query(`SAVEPOINT ${name}`);
    try {
      const result = await fn(tx);
      await tx.query(`RELEASE SAVEPOINT ${name}`);
      return result;
    } catch (error) {
      await tx.query(`ROLLBACK TO SAVEPOINT ${name}`);
      throw error;
    }
  };
}

const seed = (tx: Executor) => runDemoCommunitiesSeed({ runTx: savepointRunner(tx), log: () => undefined });
const NAMES = DEMO_COMMUNITIES.map((c) => c.name);

/**
 * Start from a known state inside the rolled-back transaction: no demo communities, and the only
 * standalone published groups are the ones the test inserts (the others are parked in a holding
 * community so the dealing order is predictable).
 */
async function isolate(tx: Executor): Promise<void> {
  await tx.query(`UPDATE communities SET deleted_at = now() WHERE name = ANY($1::text[]) AND deleted_at IS NULL`, [NAMES]);
  const holding = await tx.query<{ id: string }>(
    `INSERT INTO communities (name, category) VALUES ('seed-test holding', 'Test') RETURNING id`,
  );
  await tx.query(`UPDATE learning_groups SET community_id = $1 WHERE community_id IS NULL`, [holding.rows[0]!.id]);
}

async function insertGroup(tx: Executor, name: string, opts: { communityId?: string; archived?: boolean } = {}): Promise<string> {
  const res = await tx.query<{ id: string }>(
    `INSERT INTO learning_groups (name, category, community_id, archived_at, created_at)
     VALUES ($1, 'Test', $2, CASE WHEN $3 THEN now() END, clock_timestamp()) RETURNING id`,
    [name, opts.communityId ?? null, opts.archived ?? false],
  );
  return res.rows[0]!.id;
}

const demoRows = async (tx: Executor) =>
  (
    await tx.query<{ id: string; name: string; ctid: string; group_ids: string[] }>(
      `SELECT c.id, c.name, c.ctid::text AS ctid,
              COALESCE(ARRAY(SELECT g.id::text FROM learning_groups g WHERE g.community_id = c.id ORDER BY g.created_at, g.id), '{}') AS group_ids
         FROM communities c WHERE c.name = ANY($1::text[]) AND c.deleted_at IS NULL ORDER BY c.name`,
      [NAMES],
    )
  ).rows;

const groupState = async (tx: Executor, ids: string[]) =>
  (
    await tx.query<{ id: string; community_id: string | null; ctid: string }>(
      `SELECT id, community_id, ctid::text AS ctid FROM learning_groups WHERE id = ANY($1::uuid[]) ORDER BY id`,
      [ids],
    )
  ).rows;

const auditCount = async (tx: Executor) =>
  (
    await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log WHERE action_code = ANY($1::text[])`, [
      [DEMO_COMMUNITY_CREATE_AUDIT_ACTION, DEMO_GROUP_ATTACH_AUDIT_ACTION],
    ])
  ).rows[0]!.n;

it('demo-communities guard: opt-in flag, explicit DATABASE_URL, never production', () => {
  const url = 'postgres://u:p@localhost:5432/x_test';
  expect(demoCommunitiesSeedRefusal({ DATABASE_URL: url })).toMatch(/SEED_DEMO_COMMUNITIES=true/);
  expect(demoCommunitiesSeedRefusal({ SEED_DEMO_COMMUNITIES: 'true' })).toMatch(/DATABASE_URL is required/);
  expect(demoCommunitiesSeedRefusal({ SEED_DEMO_COMMUNITIES: 'true', DATABASE_URL: url, NODE_ENV: 'production' })).toMatch(/production/);
  expect(demoCommunitiesSeedRefusal({ SEED_DEMO_COMMUNITIES: 'true', DATABASE_URL: url })).toBeNull();
});

describeIfDatabase('demo-communities seed (rolled back)', () => {
  beforeAll(async () => {
    ready = await requireDatabaseTables('communities', 'learning_groups', 'audit_log');
  });

  it('creates both communities, deals two standalone groups one into each, leaves grouped and archived groups alone, audits every write; a re-run is a no-op', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await isolate(tx);
      const other = await tx.query<{ id: string }>(`INSERT INTO communities (name, category) VALUES ('seed-test other', 'Test') RETURNING id`);
      const a = await insertGroup(tx, 'seed-test A');
      const b = await insertGroup(tx, 'seed-test B');
      const owned = await insertGroup(tx, 'seed-test owned', { communityId: other.rows[0]!.id });
      const archived = await insertGroup(tx, 'seed-test archived', { archived: true });
      const auditBefore = await auditCount(tx);

      const first = await seed(tx);
      expect(first.created).toEqual(NAMES);
      const rows = await demoRows(tx);
      expect(rows.map((r) => r.name).sort()).toEqual([...NAMES].sort());
      const byName = new Map(rows.map((r) => [r.name, r]));
      expect(byName.get(NAMES[0]!)!.group_ids).toEqual([a]);
      expect(byName.get(NAMES[1]!)!.group_ids).toEqual([b]);

      const others = await groupState(tx, [owned, archived]);
      expect(others.find((g) => g.id === owned)!.community_id).toBe(other.rows[0]!.id);
      expect(others.find((g) => g.id === archived)!.community_id).toBeNull();
      expect(await auditCount(tx)).toBe(auditBefore + 2 + 2);

      // Re-run: nothing written at all.
      const groupsBefore = await groupState(tx, [a, b, owned, archived]);
      const auditMid = await auditCount(tx);
      const second = await seed(tx);
      expect(second.created).toEqual([]);
      expect(second.attached).toEqual({});
      expect(second.reused).toEqual(NAMES);
      expect(await demoRows(tx)).toEqual(rows);
      expect(await groupState(tx, [a, b, owned, archived])).toEqual(groupsBefore);
      expect(await auditCount(tx)).toBe(auditMid);
    });
  });

  it('reuses an existing demo community and never fills one that already has a group', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await isolate(tx);
      const existing = await tx.query<{ id: string }>(
        `INSERT INTO communities (name, description, category) VALUES ($1, 'admin wording', 'Admin') RETURNING id`,
        [NAMES[0]],
      );
      const kept = await insertGroup(tx, 'seed-test kept', { communityId: existing.rows[0]!.id });
      const free1 = await insertGroup(tx, 'seed-test free 1');
      const free2 = await insertGroup(tx, 'seed-test free 2');

      const report = await seed(tx);
      expect(report.created).toEqual([NAMES[1]]);
      expect(report.reused).toEqual([NAMES[0]]);
      expect(report.skipped.map((s) => s.name)).toEqual([NAMES[0]]);

      const byName = new Map((await demoRows(tx)).map((r) => [r.name, r]));
      expect(byName.get(NAMES[0]!)!.group_ids).toEqual([kept]);
      expect(byName.get(NAMES[1]!)!.group_ids).toEqual([free1, free2]);
      const desc = await tx.query<{ description: string }>(`SELECT description FROM communities WHERE id = $1`, [existing.rows[0]!.id]);
      expect(desc.rows[0]!.description).toBe('admin wording');
    });
  });
});
