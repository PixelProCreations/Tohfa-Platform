/**
 * BR-335: what both sides agreed on a listing, and the farmer's delivery token.
 *
 * Counter-offers record an acceptance here, goods-receipts looks a token up and consumes it, the
 * farmer's listing read shows it, and the expiry job closes what was never delivered.
 */
import { config } from '../../config.js';
import type { Executor } from '../../db/pool.js';
import { pool, withTransaction } from '../../db/pool.js';
import { eventBus, type EventBus } from '../../events/bus.js';
import { AppError } from '../../http/problem.js';
import { counterOffersRepo } from './counter-offers.repo.js';
import { deriveDeliveryToken, digestDeliveryToken } from './deliveryToken.js';
import {
  listingAcceptancesRepo,
  type DueToken,
  type InsertAcceptanceData,
  type ListingAcceptance,
  type OpenDelivery,
} from './listing-acceptances.repo.js';
import type { FarmerDelivery } from './listings.schema.js';

/** Collisions among the open tokens of one warehouse: with a thousand open, 8 misses is 1 in 10^24. */
const MAX_TOKEN_TRIES = 8;

export type RecordAcceptanceInput = Omit<InsertAcceptanceData, 'tokenNonce' | 'tokenDigest' | 'ttlHours'>;

/** The caller's locked attempt row, and whether it is locked out now. */
export interface TokenGate {
  userId: string;
  failedCount: number;
  maxAttempts: number;
  locked: boolean;
}

export class ListingAcceptancesService {
  constructor(
    private readonly repo = listingAcceptancesRepo,
    private readonly runTx: <T>(fn: (tx: Executor) => Promise<T>) => Promise<T> = withTransaction,
    private readonly db: Executor = pool,
    private readonly events: Pick<EventBus, 'publish'> = eventBus,
    private readonly secret: string = config.JWT_SECRET,
  ) {}

  private async requireConfig(db: Executor, key: string): Promise<number> {
    const value = await this.repo.getConfigNumber(db, key);
    if (Number.isNaN(value)) throw new AppError('INTERNAL', { detail: `system_config.${key} is missing or invalid.` });
    return value;
  }

  find(db: Executor, listingId: string): Promise<ListingAcceptance | null> {
    return this.repo.find(db, listingId);
  }

  /** On the acceptance's own transaction: the agreed terms and one new open token. */
  async record(tx: Executor, input: RecordAcceptanceInput): Promise<void> {
    const ttlHours = await this.requireConfig(tx, 'delivery_token_ttl_hours');
    for (let nonce = 0; nonce < MAX_TOKEN_TRIES; nonce += 1) {
      const token = deriveDeliveryToken(this.secret, input.listingId, nonce);
      const tokenDigest = digestDeliveryToken(this.secret, token);
      if (await this.repo.insert(tx, { ...input, tokenNonce: nonce, tokenDigest, ttlHours })) return;
    }
    throw new AppError('INTERNAL', { detail: 'No free delivery token for this warehouse.' });
  }

  /** What an idempotency record binds a token-carrying request to: never the token itself. */
  digest(token: string): string {
    return digestDeliveryToken(this.secret, token);
  }

  // ------------------------------------------------- the lockout (as BR-32)

  /** Take the caller's attempt row FIRST: its lock makes parallel guesses count one by one. */
  async openGate(tx: Executor, userId: string): Promise<TokenGate> {
    const maxAttempts = await this.requireConfig(tx, 'otp_max_attempts');
    const lockMinutes = await this.requireConfig(tx, 'delivery_token_lock_minutes');
    const attempts = await this.repo.lockAttempts(tx, userId);
    const recent =
      attempts.lastFailedAt !== null && attempts.lastFailedAt.getTime() + lockMinutes * 60_000 > Date.now();
    const failedCount = recent ? attempts.failedCount : 0;
    return { userId, failedCount, maxAttempts, locked: failedCount >= maxAttempts };
  }

  assertNotLocked(gate: TokenGate): void {
    if (!gate.locked) return;
    throw new AppError('OTP_LOCKED', {
      status: 429,
      detail: 'Too many wrong delivery tokens. Try again later.',
    });
  }

  /** Counts the miss (the caller must COMMIT it) and builds the one answer every bad token gets. */
  async refuse(tx: Executor, gate: TokenGate): Promise<AppError> {
    const failedCount = gate.failedCount + 1;
    await this.repo.setAttempts(tx, gate.userId, failedCount);
    const remaining = Math.max(0, gate.maxAttempts - failedCount);
    return new AppError('OTP_INVALID', {
      status: 422,
      detail: `This delivery token is not valid. ${remaining} attempts remaining.`,
      meta: { remainingAttempts: remaining },
    });
  }

  // --------------------------------------------------------- lookup and use

  findOpen(tx: Executor, token: string, warehouseIds: readonly string[] | null): Promise<OpenDelivery[]> {
    return this.repo.findOpenByDigest(tx, this.digest(token), warehouseIds, false);
  }

  /** The open delivery of exactly this listing and warehouse, locked; null for anything else. */
  async claim(tx: Executor, token: string, listingId: string, warehouseId: string): Promise<OpenDelivery | null> {
    const [open] = await this.repo.findOpenByDigest(tx, this.digest(token), [warehouseId], true);
    return open?.listingId === listingId ? open : null;
  }

  async markUsed(tx: Executor, listingId: string, gate: TokenGate): Promise<void> {
    await this.repo.markUsed(tx, listingId, gate.userId);
    await this.repo.setAttempts(tx, gate.userId, 0);
  }

  // ------------------------------------------------------------ farmer read

  /** Call only for the caller's own listing. Null for a listing with no token (BR-335.6). */
  async farmerDelivery(db: Executor, listingId: string): Promise<FarmerDelivery | null> {
    const row = await this.repo.findFarmerDelivery(db, listingId);
    if (row === null) return null;
    const open = row.tokenStatus === 'OPEN' && !row.expired;
    const token = open ? deriveDeliveryToken(this.secret, listingId, row.tokenNonce) : null;
    // A changed server secret derives other digits; showing them would send the farmer with a wrong token.
    // BR-335.13: the check passed some of it, yet the receipt was closed with nothing bought.
    const returned = row.returned === true;
    const readable = token !== null && this.digest(token) === row.tokenDigest;
    return {
      status: open ? 'AWAITING_DELIVERY' : row.receiptStatus === null ? 'EXPIRED' : returned ? 'RETURNED' : row.checked ? 'CHECKED' : 'DELIVERED',
      token: readable ? token : null,
      expiresAt: row.expiresAt.toISOString(),
      warehouseName: row.warehouseName,
      agreedQuantityKg: row.quantityKg,
      agreedPricePerKg: row.pricePerKg,
      receivedQtyKg: row.grossQtyKg,
      shortfallQtyKg: row.shortfallQtyKg,
      shortfallReason: row.shortfallReason,
      passedQtyKg: row.checked ? row.acceptedQtyKg : null,
      rejectedQtyKg: row.checked ? row.rejectedQtyKg : null,
      rejectionReasonCode: row.rejectionReasonCode,
      returnReasonCode: returned ? row.returnReasonCode : null,
    };
  }

  // ------------------------------------------------------- notices and job

  /** After commit, best effort: a failing subscriber never undoes the business change. */
  async notify(name: 'listing.offer_accepted' | 'listing.token_expiring' | 'listing.token_expired', due: DueToken): Promise<void> {
    try {
      await this.events.publish(name, { userId: due.ownerUserId, listingId: due.listingId, produceName: due.produceName });
    } catch {
      // Best effort (the BR-163 pattern).
    }
  }

  /** BR-335.11: close listings whose token ran out, and remind farmers whose token soon will. Idempotent. */
  async sweep(batchSize: number): Promise<{ scanned: number; expired: number; reminded: number }> {
    const ids = await this.repo.findExpired(this.db, batchSize);
    let expired = 0;
    for (const listingId of ids) {
      const due = await this.runTx(async (tx) => {
        const closed = await this.repo.expire(tx, listingId);
        if (closed === null) return null;
        const listing = await counterOffersRepo.findAdminListing(tx, listingId, null);
        // A listing closed some other way keeps its status; only its token is retired.
        if (listing === null || listing.status !== 'ACCEPTED') return null;
        const updated = await counterOffersRepo.transitionListingStatus(tx, listingId, 'EXPIRED', ['ACCEPTED'], listing.version);
        if (updated === null) throw new AppError('CONFLICT', { detail: 'The listing was modified by another request.' });
        await counterOffersRepo.recordAudit(tx, {
          actorId: null,
          actorType: 'JOB',
          actionCode: 'listing.delivery_token.expire',
          entityType: 'listing',
          entityId: listingId,
          before: { status: listing.status, version: listing.version },
          after: { status: updated.status, version: updated.version },
          changedFields: ['status', 'version'],
        });
        return closed;
      });
      if (due !== null) {
        expired += 1;
        await this.notify('listing.token_expired', due);
      }
    }

    const reminderHours = await this.requireConfig(this.db, 'delivery_token_reminder_hours');
    const reminders = await this.repo.claimReminders(this.db, reminderHours, batchSize);
    for (const due of reminders) await this.notify('listing.token_expiring', due);
    return { scanned: ids.length, expired, reminded: reminders.length };
  }
}

export const listingAcceptancesService = new ListingAcceptancesService();
