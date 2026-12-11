#!/usr/bin/env tsx
/**
 * HTTP entrypoint. Boots the app, then drains cleanly on SIGTERM so in-flight
 * requests finish before the container goes away.
 */

import { createApp } from './app.js';
import { config } from './config.js';
import { closePool, pool } from './db/pool.js';
import { logger } from './logger.js';
import { initSentry, reportError } from './obs/sentry.js';
import { closeRedis } from './redis.js';
import { enableGrantOverrides, grantOverridesStatus, pgGrantOverrideSource } from './rbac/grantOverrides.js';
import { loadRbac } from './rbac/loadRbac.js';

// Load and validate docs/rbac.json before accepting traffic: a malformed
// permission matrix must stop the deploy, not fail the first request.
const rbac = loadRbac();

// BR-265: in-app grant overrides (role_permissions.is_override) overlay rbac.json at runtime. Load
// them before accepting traffic; if they cannot be read the process must not serve (fail closed:
// serving from rbac.json alone would silently restore every grant a Super Admin removed).
await enableGrantOverrides(pgGrantOverrideSource(pool));

// Start Sentry before the app so the first request is already reportable.
initSentry();

const app = createApp();

const server = app.listen(config.PORT, '0.0.0.0', () => {
  console.warn(`[API] 🚀 Tohfa API listening on http://localhost:${config.PORT} (${config.NODE_ENV})`);
  logger.info(
    {
      port: config.PORT,
      env: config.NODE_ENV,
      rbacVersion: rbac.version,
      grantOverrides: grantOverridesStatus(),
      permissions: rbac.byCode.size,
      paymentProvider: config.PAYMENT_PROVIDER,
      smsProvider: config.SMS_PROVIDER,
    },
    'tohfa api listening',
  );
});

// Slightly above the typical 60s load-balancer idle timeout, so the LB closes
// connections first and we never race it.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');

  const forceExit = setTimeout(() => {
    logger.error('graceful shutdown timed out; forcing exit');
    process.exit(1);
  }, 15_000);
  forceExit.unref();

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closePool();
  await closeRedis();

  logger.info('shutdown complete');
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'unhandled promise rejection');
  reportError({ error: reason, tags: { source: 'unhandledRejection', env: config.NODE_ENV } });
});

export { app, server };
