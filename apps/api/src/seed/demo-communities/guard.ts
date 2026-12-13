/**
 * The demo-communities seed writes communities and moves standalone learning groups into them, so
 * it is opt-in the same way the crop-detail seed is (crop-details/guard.ts): an explicit
 * SEED_DEMO_COMMUNITIES=true, never NODE_ENV=production, and an explicit DATABASE_URL whose target
 * the CLI prints before writing. Kept free of imports so the CLI can check it BEFORE config.ts or
 * the pool load.
 */
export function demoCommunitiesSeedRefusal(env: NodeJS.ProcessEnv): string | null {
  if (env['NODE_ENV'] === 'production') {
    return 'Refusing to run the demo-communities seed when NODE_ENV=production.';
  }
  if (env['SEED_DEMO_COMMUNITIES'] !== 'true') {
    return 'The demo-communities seed is opt-in: set SEED_DEMO_COMMUNITIES=true to run it (and check DATABASE_URL first).';
  }
  const url = env['DATABASE_URL'];
  if (url === undefined || url.length === 0) {
    return 'DATABASE_URL is required.';
  }
  return null;
}
