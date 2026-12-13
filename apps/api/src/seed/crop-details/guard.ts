/**
 * The crop-detail seed writes into crop_master and crop_milestone_templates, the admin-owned
 * crop master data, so it is opt-in the same way the demo seed is (demo/guard.ts): an explicit
 * SEED_CROP_DETAILS=true, never NODE_ENV=production, and an explicit DATABASE_URL whose target the
 * CLI prints before writing. Kept free of imports so the CLI can check it BEFORE config.ts or the
 * pool load.
 */
export function cropDetailsSeedRefusal(env: NodeJS.ProcessEnv): string | null {
  if (env['NODE_ENV'] === 'production') {
    return 'Refusing to run the crop-detail seed when NODE_ENV=production.';
  }
  if (env['SEED_CROP_DETAILS'] !== 'true') {
    return 'The crop-detail seed is opt-in: set SEED_CROP_DETAILS=true to run it (and check DATABASE_URL first).';
  }
  const url = env['DATABASE_URL'];
  if (url === undefined || url.length === 0) {
    return 'DATABASE_URL is required.';
  }
  return null;
}
