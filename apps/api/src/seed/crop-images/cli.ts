#!/usr/bin/env tsx
/**
 * `pnpm --filter @tohfa/api seed:crop-images` — give the reference crops their BR-263 image from
 * db/seed/assets/crop-images/ (cropImagesSeed.ts) in the database named by DATABASE_URL.
 *
 *   SEED_CROP_IMAGES=true DATABASE_URL=postgres://.../<db> pnpm --filter @tohfa/api seed:crop-images
 *
 * The files go to the API's own blob storage: Azure when AZURE_STORAGE_CONNECTION_STRING is set,
 * else apps/api/.local-uploads (git-ignored; the dev API serves it). Run it with the same storage
 * settings as the API that will serve the images, or their signed URLs will 404.
 * SEED_CROP_IMAGES_LOCAL_DIR=/abs/dir points local storage somewhere else (scratch runs).
 *
 * Opt-in and production-refusing (guard.ts). DATABASE_URL must be set explicitly: the guard runs
 * BEFORE the root .env is read, so the developer's default database is never written by accident.
 * The resolved database and storage targets are printed before anything is written. Idempotent:
 * a second run writes nothing; the row counts printed at the end make that easy to check.
 */
/* eslint-disable no-console */
import { describeDatabaseTarget } from '../demo/guard.js';
import { cropImagesSeedRefusal } from './guard.js';

const REPORTED_SQL = {
  crop_master_with_image: `SELECT count(*)::int AS n FROM crop_master WHERE image_key IS NOT NULL AND deleted_at IS NULL`,
  crop_master: `SELECT count(*)::int AS n FROM crop_master`,
  uploads: `SELECT count(*)::int AS n FROM uploads`,
  audit_log_seed_image: `SELECT count(*)::int AS n FROM audit_log WHERE action_code = 'crop_taxonomy.crop_master.seed_image'`,
};

async function main(): Promise<void> {
  const refusal = cropImagesSeedRefusal(process.env);
  if (refusal !== null) throw new Error(refusal);
  console.log(`crop-image seed -> ${describeDatabaseTarget(process.env['DATABASE_URL']!)}`);

  // Loaded only after the guard: these read config.ts and open the pool.
  const { config } = await import('../../config.js');
  const { pool } = await import('../../db/pool.js');
  const { LocalDiskBlobStorage, defaultBlobStorage } = await import('../../storage/blobStorage.js');
  const { LOCAL_UPLOADS_DIR } = await import('../../paths.js');
  const { runCropImagesSeed } = await import('./cropImagesSeed.js');

  const localDir = process.env['SEED_CROP_IMAGES_LOCAL_DIR'];
  const azure = config.AZURE_STORAGE_CONNECTION_STRING.length > 0 && !config.isTest;
  let storage = defaultBlobStorage;
  if (localDir !== undefined && localDir.length > 0) {
    // Re-checked after config.ts: the root .env may have supplied the Azure connection string.
    if (azure) throw new Error('SEED_CROP_IMAGES_LOCAL_DIR cannot be combined with Azure storage.');
    storage = new LocalDiskBlobStorage(undefined, localDir);
    console.log(`storage -> local disk ${localDir} (SEED_CROP_IMAGES_LOCAL_DIR)`);
  } else if (azure) {
    console.log(`storage -> Azure container "${config.AZURE_BLOB_CONTAINER}"`);
  } else {
    console.log(`storage -> local disk ${LOCAL_UPLOADS_DIR}`);
  }

  try {
    const db = await pool.query<{ name: string }>('SELECT current_database() AS name');
    console.log(`connected to database "${db.rows[0]?.name ?? '?'}"`);
    const counts = async () => {
      const out: Record<string, number> = {};
      for (const [label, sql] of Object.entries(REPORTED_SQL)) out[label] = (await pool.query<{ n: number }>(sql)).rows[0]!.n;
      return out;
    };
    console.log(`row counts before: ${JSON.stringify(await counts())}`);
    await runCropImagesSeed({ storage });
    console.log(`row counts after:  ${JSON.stringify(await counts())}`);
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
