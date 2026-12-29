/**
 * BR-245 (GAP 2b): a farmer is reminded once when an admin counter-offer has under four hours left.
 *
 * Real PostgreSQL: the reminder query named a column counter_offers does not have, and the sweep's
 * catch hid the 42703, so a mocked repo could never see it. Rows are committed (the sweep opens its
 * own transactions); run it against a throwaway / CI database only. Everything is removed after.
 */
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { pool, withTransaction } from '../../db/pool.js';
import { eventBus } from '../../events/bus.js';
import { insertCrop, insertUser, randomMobile } from '../../test/dbFixtures.js';
import { databaseReady, describeIfDatabase, newId } from '../../test/factories.js';
import { notificationsService } from '../notifications/notifications.service.js';
import { counterOffersService } from './counter-offers.service.js';

const HOUR = 3_600_000;

describeIfDatabase('BR-245: counter-offer expiry reminder (PostgreSQL)', () => {
  let userId = '';
  let farmerId = '';
  let adminId = '';
  let cropId = '';
  let fairPriceId = '';
  const listings: string[] = [];

  async function offer(actor: 'ADMIN' | 'FARMER', msLeft: number, status = 'PENDING'): Promise<string> {
    const id = newId();
    await pool.query(
      `INSERT INTO produce_listings
         (id, listing_number, farmer_id, crop_id, grade, quantity_kg, price_per_kg, fair_price_id, status)
       VALUES ($1, $2, $3, $4, 'GRADE_1', '100.000', '40.00', $5, 'COUNTER_OFFERED')`,
      [id, `LST-245-${id.slice(0, 8)}`, farmerId, cropId, fairPriceId],
    );
    listings.push(id);
    await pool.query(
      `INSERT INTO counter_offers (listing_id, round, actor, actor_user_id, price_per_kg, quantity_kg, status, expires_at, created_at)
       VALUES ($1, 1, $2::counter_actor, $3, '35.00', '100.000', $4::counter_offer_status, $5, now() - interval '20 hours')`,
      [id, actor, actor === 'ADMIN' ? adminId : userId, status, new Date(Date.now() + msLeft)],
    );
    return id;
  }
  async function offerId(listingId: string): Promise<string> {
    return (await pool.query<{ id: string }>('SELECT id FROM counter_offers WHERE listing_id = $1', [listingId])).rows[0]!.id;
  }
  /** Runs the sweep and returns this test's reminders: other rows in the database are not ours. */
  async function sweep() {
    const publish = vi.spyOn(eventBus, 'publish').mockResolvedValue(undefined as never);
    await counterOffersService.sweepExpiredOffers();
    const sent = publish.mock.calls
      .filter(([name, p]) => name === 'counter_offer.expiring' && listings.includes((p as { listingId: string }).listingId))
      .map(([, p]) => p);
    publish.mockRestore();
    return sent;
  }

  beforeAll(async () => {
    // Fail loudly, never pass quietly, when the schema is missing.
    expect(await databaseReady('counter_offers')).toBe(true);
    adminId = await insertUser(pool, 'ADMIN', 'BR-245 Admin');
    cropId = await insertCrop(pool);
    userId = newId();
    farmerId = newId();
    await pool.query(
      `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'BR-245 Farmer', 'FARMER', 'ACTIVE')`,
      [userId, randomMobile()],
    );
    await pool.query(
      `INSERT INTO farmers (id, user_id, tohfa_farmer_id, kyc_status, application_status) VALUES ($1, $2, $3, 'VERIFIED', 'APPROVED')`,
      [farmerId, userId, `TF-245-${farmerId.slice(0, 8)}`],
    );
    fairPriceId = (
      await pool.query<{ id: string }>(
        `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by)
         VALUES ($1, 'GRADE_1', '100.00', '2020-01-01', $2) RETURNING id`,
        [cropId, adminId],
      )
    ).rows[0]!.id;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await pool.query(`DELETE FROM notifications WHERE user_id = $1`, [userId]);
    await pool.query(`DELETE FROM produce_listings WHERE id = ANY($1::uuid[])`, [listings]);
    listings.length = 0;
  });

  afterAll(async () => {
    await withTransaction(async (tx) => {
      // fair_prices is append-only: the only way to remove committed fixtures (as the BR-335 test does).
      await tx.query('SET LOCAL session_replication_role = replica');
      const users = (await tx.query<{ id: string }>(`SELECT id FROM users WHERE full_name IN ('BR-245 Farmer', 'BR-245 Admin')`)).rows.map((r) => r.id);
      await tx.query('DELETE FROM fair_prices WHERE set_by = ANY($1::uuid[])', [users]);
      await tx.query('DELETE FROM crop_master WHERE id = $1', [cropId]);
      await tx.query('DELETE FROM farmers WHERE user_id = ANY($1::uuid[])', [users]);
      await tx.query('DELETE FROM notifications WHERE user_id = ANY($1::uuid[])', [users]);
      await tx.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [users]);
    });
  });

  it('BR-245: reminds the farmer of an admin offer with under 4 hours left, and of no other offer', async () => {
    const due = await offer('ADMIN', 3 * HOUR);
    await offer('ADMIN', 6 * HOUR);
    await offer('FARMER', 3 * HOUR);
    await offer('ADMIN', 3 * HOUR, 'ACCEPTED');
    expect(await sweep()).toEqual([
      { userId, listingId: due, listingNumber: `LST-245-${due.slice(0, 8)}`, counterOfferId: await offerId(due), hoursRemaining: 3 },
    ]);
  });

  it('BR-245: once the reminder is delivered, the next sweeps do not send it again', async () => {
    const due = await offer('ADMIN', 3 * HOUR);
    expect(await sweep()).toHaveLength(1);
    // Delivered for real, so the key under test is the one the notification service writes.
    // BR-350: that key names the offer, not the listing.
    const row = await notificationsService.handleDomainEvent('counter_offer.expiring', {
      userId,
      listingId: due,
      listingNumber: `LST-245-${due.slice(0, 8)}`,
      counterOfferId: await offerId(due),
      hoursRemaining: 3,
    });
    expect(row).not.toBeNull();
    expect(await sweep()).toEqual([]);
  });
});
