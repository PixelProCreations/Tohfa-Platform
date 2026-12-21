#!/usr/bin/env tsx
/**
 * `pnpm seed:demo` — run the demo seed (every stage, or `--stage A` for one) against DATABASE_URL.
 *
 *   SEED_DEMO=true DATABASE_URL=postgres://.../<db> pnpm seed:demo
 *
 * Opt-in and production-refusing (guard.ts). DATABASE_URL falls back to the root .env like
 * `pnpm db:seed`, so the resolved target is printed before anything is written. Idempotent: a
 * second run writes nothing. The row counts printed at the end make that easy to check.
 */
/* eslint-disable no-console */
import { config as loadDotenv } from 'dotenv';
import { join } from 'node:path';
import { REPO_ROOT } from '../../paths.js';
import { demoSeedRefusal, describeDatabaseTarget } from './guard.js';

loadDotenv({ path: join(REPO_ROOT, '.env') });

/** The tables the stages write to; printed after the run so two runs can be compared. */
const REPORTED_TABLES = [
  'users',
  'user_roles',
  'farmer_applications',
  'farmer_application_status_history',
  'farmer_application_reviews',
  'uploads',
  'farmers',
  'farms',
  'plots',
  'farm_crops',
  'diary_entries',
  'diary_entry_workers',
  'farm_crop_milestones',
  'crop_inputs',
  'farmer_documents',
  'certifications',
  'farmer_bank_accounts',
  'wallets',
  'wallet_transactions',
  'fair_prices',
  'retail_prices',
  'produce_listings',
  'counter_offers',
  'purchase_orders',
  'goods_receipts',
  'quality_checks',
  'inventory_batches',
  'stock_ledger',
  'allocations',
  'stock_adjustments',
  'customers',
  'customer_addresses',
  'topups',
  'delivery_partners',
  'carts',
  'cart_items',
  'orders',
  'order_items',
  'order_status_history',
  'return_requests',
  'return_request_items',
  'return_request_status_history',
  'invoices',
  'invoice_lines',
  'payouts',
  'payout_items',
  'payout_approvals',
  'expenses',
  'cash_closes',
  'approved_inputs',
  'crop_reference_values',
  'pest_library_crops',
  'treatment_guides',
  'weather_risk_notes',
  'pest_detections',
  'pest_treatment_logs',
  'pest_treatment_reminders',
  'notifications',
  'audit_log',
  'idempotency_keys',
];

async function main(): Promise<void> {
  const refusal = demoSeedRefusal(process.env);
  if (refusal !== null) throw new Error(refusal);
  console.log(`demo seed -> ${describeDatabaseTarget(process.env['DATABASE_URL']!)}`);

  const args = process.argv.slice(2);
  const stageIndex = args.indexOf('--stage');
  const stages = stageIndex >= 0 && args[stageIndex + 1] !== undefined ? [args[stageIndex + 1]!] : undefined;

  // Loaded only after the guard: these read config.ts and open the pool.
  const { pool } = await import('../../db/pool.js');
  const { runDemoSeed } = await import('./index.js');
  try {
    const ran = await runDemoSeed(pool, stages === undefined ? {} : { stages });
    console.log(`demo seed: ran stage(s) ${ran.join(', ')}`);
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
