/**
 * The demo seed creates logins with a publicly known password, so it is opt-in and never runs in
 * production. Same convention as 004_demo.js: SEED_DEMO=true is required, NODE_ENV=production is
 * refused. Kept free of imports so the CLI can check it BEFORE config.ts or the pool load.
 */
export function demoSeedRefusal(env: NodeJS.ProcessEnv): string | null {
  if (env['NODE_ENV'] === 'production') {
    return 'Refusing to run the demo seed when NODE_ENV=production: it creates accounts with a publicly known password.';
  }
  if (env['SEED_DEMO'] !== 'true') {
    return 'The demo seed is opt-in: set SEED_DEMO=true to run it (and check DATABASE_URL first).';
  }
  const url = env['DATABASE_URL'];
  if (url === undefined || url.length === 0) {
    return 'DATABASE_URL is required.';
  }
  return null;
}

/** host:port/database of a connection URL, never the credentials. */
export function describeDatabaseTarget(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}:${parsed.port || '5432'}/${parsed.pathname.replace(/^\//, '')}`;
  } catch {
    return '(unparseable DATABASE_URL)';
  }
}
