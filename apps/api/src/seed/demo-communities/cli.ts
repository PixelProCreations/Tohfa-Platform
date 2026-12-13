#!/usr/bin/env tsx
/**
 * `pnpm --filter @tohfa/api seed:demo-communities` — create the two demo communities and put the
 * standalone published learning groups into them (demoCommunitiesSeed.ts), in the database named
 * by DATABASE_URL.
 *
 *   SEED_DEMO_COMMUNITIES=true DATABASE_URL=postgres://.../<db> pnpm --filter @tohfa/api seed:demo-communities
 *
 * Opt-in and production-refusing (guard.ts). DATABASE_URL must be set explicitly: the guard runs
 * BEFORE the root .env is read, so the developer's default database is never written by accident.
 * The resolved target is printed before anything is written. Idempotent: a second run writes
 * nothing; the counts printed before and after make that easy to check.
 */
/* eslint-disable no-console */
import { describeDatabaseTarget } from '../demo/guard.js';
import { demoCommunitiesSeedRefusal } from './guard.js';

const COUNTS_SQL = `
  SELECT (SELECT count(*)::int FROM communities WHERE deleted_at IS NULL) AS communities,
         (SELECT count(*)::int FROM learning_groups) AS groups,
         (SELECT count(*)::int FROM learning_groups WHERE community_id IS NOT NULL) AS groups_in_a_community,
         (SELECT count(*)::int FROM audit_log WHERE action_code LIKE '%.seed_demo_communit%') AS seed_audit_rows`;

async function main(): Promise<void> {
  const refusal = demoCommunitiesSeedRefusal(process.env);
  if (refusal !== null) throw new Error(refusal);
  console.log(`demo-communities seed -> ${describeDatabaseTarget(process.env['DATABASE_URL']!)}`);

  // Loaded only after the guard: these read config.ts and open the pool.
  const { pool } = await import('../../db/pool.js');
  const { runDemoCommunitiesSeed } = await import('./demoCommunitiesSeed.js');
  try {
    const db = await pool.query<{ name: string }>('SELECT current_database() AS name');
    console.log(`connected to database "${db.rows[0]?.name ?? '?'}"`);
    console.log(`before: ${JSON.stringify((await pool.query(COUNTS_SQL)).rows[0])}`);
    await runDemoCommunitiesSeed();
    console.log(`after:  ${JSON.stringify((await pool.query(COUNTS_SQL)).rows[0])}`);
  } finally {
    await pool.end();
  }
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exit(1);
  });
