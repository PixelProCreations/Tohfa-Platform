#!/usr/bin/env tsx
/**
 * `pnpm --filter @tohfa/api seed:crop-details` — fill the 30 reference crops' detail fields and
 * growth-stage templates (cropDetailsSeed.ts) in the database named by DATABASE_URL.
 *
 *   SEED_CROP_DETAILS=true DATABASE_URL=postgres://.../<db> pnpm --filter @tohfa/api seed:crop-details
 *
 * Opt-in and production-refusing (guard.ts). Unlike `pnpm seed:demo`, DATABASE_URL must be set
 * explicitly: the guard runs BEFORE the root .env is read (config.ts reads it later but never
 * overrides a variable that is already set), so the developer's default database is never written
 * by accident. The resolved target is printed before anything is written. Idempotent: a second run
 * writes nothing; the row counts printed at the end make that easy to check.
 */
/* eslint-disable no-console */
import { describeDatabaseTarget } from '../demo/guard.js';
import { cropDetailsSeedRefusal } from './guard.js';

const REPORTED_TABLES = ['crop_master', 'crop_milestone_templates', 'farm_crops', 'farm_crop_milestones', 'audit_log'];

async function main(): Promise<void> {
  const refusal = cropDetailsSeedRefusal(process.env);
  if (refusal !== null) throw new Error(refusal);
  console.log(`crop-detail seed -> ${describeDatabaseTarget(process.env['DATABASE_URL']!)}`);

  // Loaded only after the guard: these read config.ts and open the pool.
  const { pool } = await import('../../db/pool.js');
  const { runCropDetailsSeed } = await import('./cropDetailsSeed.js');
  try {
    const db = await pool.query<{ name: string }>('SELECT current_database() AS name');
    console.log(`connected to database "${db.rows[0]?.name ?? '?'}"`);
    const report = await runCropDetailsSeed();
    if (report.missingSlugs.length > 0) console.log(`missing crops: ${report.missingSlugs.join(', ')}`);
    const counts: Record<string, number> = {};
    for (const table of REPORTED_TABLES) {
      const res = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`);
      counts[table] = res.rows[0]!.n;
    }
    console.log(`row counts: ${JSON.stringify(counts)}`);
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
