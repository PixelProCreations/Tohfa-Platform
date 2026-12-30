#!/usr/bin/env tsx
/**
 * BullMQ worker process. Run with `pnpm dev:worker`.
 *
 * Deliberately a SEPARATE process from the API: a runaway job must not be able
 * to starve HTTP request handling, and the two scale independently.
 */
import { Worker, type Job } from 'bullmq';
import { closePool, pool, withTransaction } from '../db/pool.js';
import { logger, newTraceId, runWithContext } from '../logger.js';
import { closeRedis, queueRedis } from '../redis.js';
import {
  JOB_TRACE_FIELD,
  QUEUE_NAME,
  closeQueue,
  registerRepeatableJobs,
  type JobName,
  type JobPayloads,
} from './queue.js';
import { initSentry, reportError } from '../obs/sentry.js';

import { certificationsRepo } from '../modules/certifications/certifications.repo.js';
import { counterOffersService } from '../modules/listings/counter-offers.service.js';
import { listingAcceptancesService } from '../modules/listings/listing-acceptances.service.js';
import { topupRepo } from '../modules/topup/topup.repo.js';
import { cartRepo } from '../modules/cart/cart.repo.js';
import { executeDueMarketSchedules } from '../modules/warehouses/market-control.js';
import { pollProcessingPayouts } from '../modules/payouts/payouts.service.js';
import { orderPaymentService } from '../modules/orders/orders.payment.service.js';

type Handler<N extends JobName> = (payload: JobPayloads[N], job: Job) => Promise<void>;

/**
 * BR-01, BR-38: Sweeps farm certificates, evaluates market block state using
 * the single shared recompute function in Asia/Kolkata timezone, logs audit
 * transitions, and records run metrics into job_runs.
 */
export const certificateExpirySweep: Handler<'certificate-expiry-sweep'> = async (payload) => {
  logger.info({ horizonDays: payload.horizonDays }, 'certificate-expiry-sweep: starting');

  // 1. Create job_runs tracking record
  const runResult = await pool.query<{ id: string }>(
    `INSERT INTO job_runs (job_name, status, started_at)
     VALUES ('certificate-expiry-sweep', 'RUNNING', now())
     RETURNING id`,
  );
  const runId = runResult.rows[0]?.id;

  try {
    // 2. Fetch all active farmers
    const farmerIds = await certificationsRepo.getAllActiveFarmerIds(pool);
    let itemsProcessed = 0;

    // 3. Recompute each farmer's market block status
    for (const farmerId of farmerIds) {
      const result = await withTransaction(async (tx) => {
        return certificationsRepo.recomputeFarmerMarketBlock(
          tx,
          farmerId,
          null,
          'SYSTEM',
          'JOB',
        );
      });

      if (result.changed) {
        itemsProcessed += 1;
      }
    }

    // 4. Mark job_run as succeeded
    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs
            SET status = 'SUCCEEDED',
                finished_at = now(),
                items_scanned = $2,
                items_processed = $3,
                updated_at = now()
          WHERE id = $1`,
        [runId, farmerIds.length, itemsProcessed],
      );
    }

    logger.info(
      { itemsScanned: farmerIds.length, itemsProcessed },
      'certificate-expiry-sweep: completed',
    );
  } catch (error) {
    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs
            SET status = 'FAILED',
                finished_at = now(),
                error = $2,
                updated_at = now()
          WHERE id = $1`,
        [runId, (error as Error).message],
      );
    }
    throw error;
  }
};

export const counterOfferExpirySweep: Handler<'counter-offer-expiry-sweep'> = async (
  payload,
) => {
  logger.info({ batchSize: payload.batchSize }, 'counter-offer-expiry-sweep: starting');

  const runResult = await pool.query<{ id: string }>(
    `INSERT INTO job_runs (job_name, status, started_at)
     VALUES ('counter-offer-expiry-sweep', 'RUNNING', now())
     RETURNING id`,
  );
  const runId = runResult.rows[0]?.id;

  try {
    const result = await counterOffersService.sweepExpiredOffers();

    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs
            SET status = 'SUCCEEDED',
                finished_at = now(),
                items_scanned = $2,
                items_processed = $3,
                updated_at = now()
          WHERE id = $1`,
        [runId, result.scanned, result.offersLapsed],
      );
    }

    logger.info(
      {
        scanned: result.scanned,
        offersLapsed: result.offersLapsed,
        listingsReverted: result.listingsReverted,
      },
      'counter-offer-expiry-sweep: completed',
    );
  } catch (error) {
    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs
            SET status = 'FAILED',
                finished_at = now(),
                error = $2,
                updated_at = now()
          WHERE id = $1`,
        [runId, (error as Error).message],
      );
    }
    throw error;
  }
};

/** BR-335: see listing-acceptances.service sweep. */
export const deliveryTokenExpirySweep: Handler<'delivery-token-expiry-sweep'> = async (
  payload,
) => {
  logger.info({ batchSize: payload.batchSize }, 'delivery-token-expiry-sweep: starting');

  const runResult = await pool.query<{ id: string }>(
    `INSERT INTO job_runs (job_name, status, started_at)
     VALUES ('delivery-token-expiry-sweep', 'RUNNING', now())
     RETURNING id`,
  );
  const runId = runResult.rows[0]?.id;

  try {
    const result = await listingAcceptancesService.sweep(payload.batchSize);

    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs
            SET status = 'SUCCEEDED',
                finished_at = now(),
                items_scanned = $2,
                items_processed = $3,
                updated_at = now()
          WHERE id = $1`,
        [runId, result.scanned, result.expired],
      );
    }

    logger.info(
      {
        scanned: result.scanned,
        expired: result.expired,
        reminded: result.reminded,
      },
      'delivery-token-expiry-sweep: completed',
    );
  } catch (error) {
    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs
            SET status = 'FAILED',
                finished_at = now(),
                error = $2,
                updated_at = now()
          WHERE id = $1`,
        [runId, (error as Error).message],
      );
    }
    throw error;
  }
};

export const dailyCashReconciliation: Handler<'daily-cash-reconciliation'> = async (payload) => {
  logger.info({ payload }, 'daily-cash-reconciliation: starting');

  const runResult = await pool.query<{ id: string }>(
    `INSERT INTO job_runs (job_name, status, started_at)
     VALUES ('daily-cash-reconciliation', 'RUNNING', now())
     RETURNING id`,
  );
  const runId = runResult.rows[0]?.id;

  try {
    let targetDate = payload.targetDate;
    if (!targetDate) {
      const dateRes = await pool.query<{ yest: string }>(
        `SELECT (CURRENT_DATE - interval '1 day')::text AS yest`,
      );
      targetDate = dateRes.rows[0]!.yest;
    }

    const reconciliationRows = await topupRepo.getDailyCashReconciliation(pool, targetDate);

    for (const row of reconciliationRows) {
      if (row.topupTotal !== row.ledgerTotal) {
        logger.error(
          { warehouseId: row.warehouseId, topupTotal: row.topupTotal, ledgerTotal: row.ledgerTotal, date: targetDate },
          'daily-cash-reconciliation: DISCREPANCY DETECTED between cash topups and ledger',
        );
      } else {
        logger.info(
          { warehouseId: row.warehouseId, total: row.topupTotal, count: row.count, date: targetDate },
          'daily-cash-reconciliation: warehouse cash reconciled successfully',
        );
      }
    }

    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs
            SET status = 'SUCCEEDED',
                finished_at = now(),
                items_scanned = $2,
                items_processed = $2,
                updated_at = now()
          WHERE id = $1`,
        [runId, reconciliationRows.length],
      );
    }

    logger.info({ warehousesReconciled: reconciliationRows.length, targetDate }, 'daily-cash-reconciliation: completed');
  } catch (error) {
    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs
            SET status = 'FAILED',
                finished_at = now(),
                error = $2,
                updated_at = now()
          WHERE id = $1`,
        [runId, (error as Error).message],
      );
    }
    throw error;
  }
};

export const cartLockReaper: Handler<'cart-lock-reaper'> = async (payload) => {
  logger.info({ payload }, 'cart-lock-reaper: starting');

  const runResult = await pool.query<{ id: string }>(
    `INSERT INTO job_runs (job_name, status, started_at)
     VALUES ('cart-lock-reaper', 'RUNNING', now())
     RETURNING id`,
  );
  const runId = runResult.rows[0]?.id;

  try {
    const result = await cartRepo.reapExpiredCarts(pool, payload.batchSize ?? 500);

    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs
            SET status = 'SUCCEEDED',
                finished_at = now(),
                items_scanned = $2,
                items_processed = $3,
                updated_at = now()
          WHERE id = $1`,
        [runId, result.scanned, result.releasedLines],
      );
    }

    logger.info(
      {
        scanned: result.scanned,
        expiredCarts: result.expiredCarts,
        releasedLines: result.releasedLines,
      },
      'cart-lock-reaper: completed',
    );
  } catch (error) {
    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs
            SET status = 'FAILED',
                finished_at = now(),
                error = $2,
                updated_at = now()
          WHERE id = $1`,
        [runId, (error as Error).message],
      );
    }
    throw error;
  }
};

import { notificationsRepo } from '../modules/notifications/notifications.repo.js';
import { smsTransport } from '../modules/notifications/sms/index.js';
import { isPushProviderConfigured, PUSH_SKIP_REASON, pushTransport, resolveDeepLink } from '../modules/notifications/push/index.js';
import { dispatchEmailNotification } from '../modules/notifications/email/email.dispatch.js';
import { emailSender } from '../email/index.js';
import { enqueue } from './queue.js';

export const notificationDispatch: Handler<'notification-dispatch'> = async (payload, job) => {
  logger.info(
    {
      notificationId: payload.notificationId,
      channel: payload.channel,
      userId: payload.userId,
      attempt: job.attemptsMade + 1,
    },
    'notification-dispatch: starting',
  );

  try {
    if (payload.channel === 'SMS') {
      let mobile = payload.recipient;
      if (!mobile) {
        mobile = (await notificationsRepo.getUserMobile(pool, payload.userId)) ?? undefined;
      }

      if (!mobile) {
        logger.warn(
          { userId: payload.userId, notificationId: payload.notificationId },
          'notification-dispatch: user has no mobile number for SMS dispatch',
        );
        await notificationsRepo.updateNotificationDelivery(pool, payload.notificationId, {
          status: 'FAILED',
          error: 'No valid recipient phone number found for user.',
        });
        return;
      }

      const result = await smsTransport.sendSms({
        to: mobile,
        message: payload.body,
        templateId: payload.templateCode,
      });

      await notificationsRepo.updateNotificationDelivery(pool, payload.notificationId, {
        status: result.status,
        providerMessageId: result.providerMessageId,
        error: result.error,
      });

      if (result.status === 'FAILED') {
        const error = new Error(result.error ?? 'SMS dispatch provider error');
        if (job.attemptsMade + 1 >= (job.opts.attempts ?? 3)) {
          await enqueue('notification-dead-letter', {
            notificationId: payload.notificationId,
            jobId: job.id,
            channel: 'SMS',
            userId: payload.userId,
            error: error.message,
            attempts: job.attemptsMade + 1,
            failedAt: new Date().toISOString(),
          });
        }
        throw error;
      }
    } else if (payload.channel === 'PUSH') {
      // BR-353: the mock transport reaches no phone; a push "sent" through it is SKIPPED, not DELIVERED.
      if (!isPushProviderConfigured()) {
        logger.info(
          { userId: payload.userId, notificationId: payload.notificationId },
          'notification-dispatch: no push provider configured; push skipped',
        );
        await notificationsRepo.updateNotificationDelivery(pool, payload.notificationId, {
          status: 'SKIPPED',
          error: PUSH_SKIP_REASON.providerNotConfigured,
        });
        return;
      }
      const tokens = await notificationsRepo.findActiveDeviceTokens(pool, payload.userId);
      if (tokens.length === 0) {
        logger.info(
          { userId: payload.userId, notificationId: payload.notificationId },
          'notification-dispatch: no active device tokens found for push',
        );
        await notificationsRepo.updateNotificationDelivery(pool, payload.notificationId, {
          status: 'SKIPPED',
          error: PUSH_SKIP_REASON.noDeviceToken,
        });
        return;
      }

      const deepLink = payload.templateCode
        ? (resolveDeepLink(payload.templateCode, payload.data ?? {}) ?? undefined)
        : undefined;

      let lastMessageId: string | undefined;
      let hasSuccess = false;
      let lastError: string | undefined;

      for (const token of tokens) {
        const result = await pushTransport.sendPush({
          token: token.token,
          title: payload.title ?? 'TOHFA Notification',
          body: payload.body,
          deepLink,
          data: payload.data,
        });

        if (result.unregistered) {
          await notificationsRepo.revokeDeviceToken(pool, token.token, payload.userId);
        }

        if (result.status === 'SENT' || result.status === 'DELIVERED') {
          hasSuccess = true;
          lastMessageId = result.providerMessageId;
        } else {
          lastError = result.error;
        }
      }

      const finalStatus = hasSuccess ? 'DELIVERED' : 'FAILED';
      await notificationsRepo.updateNotificationDelivery(pool, payload.notificationId, {
        status: finalStatus,
        providerMessageId: lastMessageId,
        error: lastError,
      });

      if (!hasSuccess && lastError) {
        const error = new Error(lastError);
        if (job.attemptsMade + 1 >= (job.opts.attempts ?? 3)) {
          await enqueue('notification-dead-letter', {
            notificationId: payload.notificationId,
            jobId: job.id,
            channel: 'PUSH',
            userId: payload.userId,
            error: error.message,
            attempts: job.attemptsMade + 1,
            failedAt: new Date().toISOString(),
          });
        }
        throw error;
      }
    } else if (payload.channel === 'EMAIL') {
      const attempt = job.attemptsMade + 1;
      await dispatchEmailNotification(
        {
          notificationId: payload.notificationId,
          userId: payload.userId,
          title: payload.title,
          body: payload.body,
          attempt,
          maxAttempts: job.opts.attempts ?? 3,
        },
        {
          sender: emailSender,
          getDeliveryStatus: (id) => notificationsRepo.getDeliveryStatus(pool, id),
          getVerifiedEmail: (userId) => notificationsRepo.getUserVerifiedEmail(pool, userId),
          markDelivery: (id, outcome) =>
            notificationsRepo.updateNotificationDelivery(pool, id, outcome),
          deadLetter: async (message) => {
            await enqueue('notification-dead-letter', {
              notificationId: payload.notificationId,
              jobId: job.id,
              channel: 'EMAIL',
              userId: payload.userId,
              error: message,
              attempts: attempt,
              failedAt: new Date().toISOString(),
            });
          },
        },
      );
    } else {
      // IN_APP or others
      await notificationsRepo.updateNotificationDelivery(pool, payload.notificationId, {
        status: 'DELIVERED',
      });
    }

    logger.info(
      { notificationId: payload.notificationId, channel: payload.channel },
      'notification-dispatch: completed successfully',
    );
  } catch (error) {
    logger.error(
      { notificationId: payload.notificationId, channel: payload.channel, err: error },
      'notification-dispatch: failed attempt',
    );
    throw error;
  }
};

export const notificationDeadLetter: Handler<'notification-dead-letter'> = async (payload) => {
  logger.warn(
    {
      notificationId: payload.notificationId,
      channel: payload.channel,
      userId: payload.userId,
      error: payload.error,
      attempts: payload.attempts,
    },
    'notification-dead-letter: recording permanently failed notification',
  );

  await notificationsRepo.updateNotificationDelivery(pool, payload.notificationId, {
    status: 'FAILED',
    error: `Exhausted ${payload.attempts} attempts: ${payload.error}`,
  });
};

export const marketScheduleExecutor: Handler<'market-schedule-executor'> = async (payload) => {
  const asOf = payload.asOf ? new Date(payload.asOf) : new Date();
  const runResult = await pool.query<{ id: string }>(
    `INSERT INTO job_runs (job_name, status, started_at)
     VALUES ('market-schedule-executor', 'RUNNING', now())
     RETURNING id`,
  );
  const runId = runResult.rows[0]?.id;
  try {
    const res = await executeDueMarketSchedules(asOf);
    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs
            SET status = 'SUCCEEDED', finished_at = now(), items_scanned = $2, items_processed = $3, updated_at = now()
          WHERE id = $1`,
        [runId, res.scanned, res.executed],
      );
    }
  } catch (error) {
    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs SET status = 'FAILED', finished_at = now(), error = $2, updated_at = now() WHERE id = $1`,
        [runId, (error as Error).message],
      );
    }
    throw error;
  }
};

export const payoutSettlementPoll: Handler<'payout-settlement-poll'> = async (payload) => {
  const runResult = await pool.query<{ id: string }>(
    `INSERT INTO job_runs (job_name, status, started_at)
     VALUES ('payout-settlement-poll', 'RUNNING', now())
     RETURNING id`,
  );
  const runId = runResult.rows[0]?.id;
  try {
    const res = await pollProcessingPayouts(payload.batchSize ?? 50);
    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs
            SET status = 'SUCCEEDED', finished_at = now(), items_scanned = $2, items_processed = $3, updated_at = now()
          WHERE id = $1`,
        [runId, res.scanned, res.settled + res.failed],
      );
    }
  } catch (error) {
    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs SET status = 'FAILED', finished_at = now(), error = $2, updated_at = now() WHERE id = $1`,
        [runId, (error as Error).message],
      );
    }
    throw error;
  }
};

/**
 * BR-317: expire unpaid gateway orders. The decision (window passed, still PENDING_PAYMENT, under
 * the row lock) lives in the order payment service; this only records the run.
 */
export const orderPaymentExpirySweep: Handler<'order-payment-expiry-sweep'> = async (payload) => {
  const runResult = await pool.query<{ id: string }>(
    `INSERT INTO job_runs (job_name, status, started_at)
     VALUES ('order-payment-expiry-sweep', 'RUNNING', now())
     RETURNING id`,
  );
  const runId = runResult.rows[0]?.id;
  try {
    const res = await orderPaymentService.expireUnpaidOrders(payload.batchSize ?? 200);
    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs
            SET status = 'SUCCEEDED', finished_at = now(), items_scanned = $2, items_processed = $3, updated_at = now()
          WHERE id = $1`,
        [runId, res.scanned, res.expired],
      );
    }
    logger.info({ scanned: res.scanned, expired: res.expired }, 'order-payment-expiry-sweep: completed');
  } catch (error) {
    if (runId !== undefined) {
      await pool.query(
        `UPDATE job_runs SET status = 'FAILED', finished_at = now(), error = $2, updated_at = now() WHERE id = $1`,
        [runId, (error as Error).message],
      );
    }
    throw error;
  }
};

const HANDLERS: { [N in JobName]: Handler<N> } = {
  'certificate-expiry-sweep': certificateExpirySweep,
  'counter-offer-expiry-sweep': counterOfferExpirySweep,
  'delivery-token-expiry-sweep': deliveryTokenExpirySweep,
  'daily-cash-reconciliation': dailyCashReconciliation,
  'cart-lock-reaper': cartLockReaper,
  'order-payment-expiry-sweep': orderPaymentExpirySweep,
  'notification-dispatch': notificationDispatch,
  'notification-dead-letter': notificationDeadLetter,
  'market-schedule-executor': marketScheduleExecutor,
  'payout-settlement-poll': payoutSettlementPoll,
};

// Start Sentry before any job can fail so worker errors are reportable.
initSentry();

async function dispatch(job: Job): Promise<void> {
  const name = job.name as JobName;
  const handler = HANDLERS[name] as ((payload: unknown, job: Job) => Promise<void>) | undefined;

  if (handler === undefined) {
    // Unknown job names are a deploy-skew symptom; fail so BullMQ retries after
    // the new worker rolls out rather than silently dropping the work.
    throw new Error(`No handler registered for job "${job.name}"`);
  }

  // Strip the reserved tracing field so handlers only ever see their payload.
  const data = { ...(job.data as Record<string, unknown>) };
  delete data[JOB_TRACE_FIELD];
  await handler(data, job);
}

export const worker: Worker | null =
  process.env['TOHFA_WORKER_AUTOSTART'] === 'false'
    ? null
    : new Worker(
        QUEUE_NAME,
        async (job: Job) => {
          // Re-establish the correlation context carried from the enqueueing request
          // (or start a fresh one for repeatable/scheduled work). Every log line the
          // job emits then carries the same traceId that returned to the client.
          const carried = (job.data as Record<string, unknown>)[JOB_TRACE_FIELD];
          const traceId = typeof carried === 'string' && carried.length > 0 ? carried : newTraceId();

          await runWithContext({ traceId }, async () => {
            const startedAt = Date.now();
            logger.info({ job: job.name, jobId: job.id }, 'job started');
            try {
              await dispatch(job);
              logger.info(
                { job: job.name, jobId: job.id, ms: Date.now() - startedAt },
                'job completed',
              );
            } catch (error) {
              reportError({ error, tags: { job: job.name, env: 'worker' } });
              throw error;
            }
          });
        },
        { connection: queueRedis, concurrency: 4 },
      );

worker?.on('failed', (job, error) => {
  logger.error({ err: error, job: job?.name, jobId: job?.id }, 'job failed');
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'worker shutting down');
  await worker?.close();
  await closeQueue();
  await closePool();
  await closeRedis();
  process.exit(0);
}

// `import.meta.url` check keeps this file importable from tests without
// spawning a worker as a side effect.
if (process.env['TOHFA_WORKER_AUTOSTART'] !== 'false') {
  initSentry();
  registerRepeatableJobs()
    .then((names) => logger.info({ jobs: names }, 'repeatable jobs registered'))
    .catch((error: unknown) => logger.error({ err: error }, 'failed to register repeatable jobs'));

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}
