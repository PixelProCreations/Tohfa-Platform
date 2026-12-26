/** BR-335: SQL for the agreed terms and delivery token of an accepted listing. */
import type { Executor } from '../../db/pool.js';
import type { ProduceGrade, ShortfallReason } from '../purchase-orders/purchase-orders.schema.js';

export type DeliveryTokenStatus = 'OPEN' | 'USED' | 'EXPIRED';

/** The agreed terms, as stored at acceptance. */
export interface ListingAcceptance {
  listingId: string;
  warehouseId: string;
  quantityKg: string;
  pricePerKg: string;
  /** The admin who committed the platform to buy: purchase_orders.issued_by later (BR-334). */
  committedBy: string;
  expectedDeliveryDate: string | null;
  tokenStatus: DeliveryTokenStatus;
}

export interface InsertAcceptanceData {
  listingId: string;
  warehouseId: string;
  quantityKg: string;
  pricePerKg: string;
  committedBy: string;
  expectedDeliveryDate: string | null;
  tokenNonce: number;
  tokenDigest: string;
  ttlHours: number;
}

/** An open, unexpired token with what the receiving screen and the receipt need. */
export interface OpenDelivery {
  listingId: string;
  listingNumber: string;
  warehouseId: string;
  warehouseName: string;
  farmerId: string;
  farmerName: string | null;
  cropId: string;
  cropName: string;
  grade: ProduceGrade;
  quantityKg: string;
  pricePerKg: string;
  expiresAt: Date;
}

export interface FarmerDeliveryRow {
  tokenNonce: number;
  tokenDigest: string;
  tokenStatus: DeliveryTokenStatus;
  expiresAt: Date;
  expired: boolean;
  warehouseName: string;
  quantityKg: string;
  pricePerKg: string;
  receiptStatus: string | null;
  grossQtyKg: string | null;
  acceptedQtyKg: string | null;
  rejectedQtyKg: string | null;
  shortfallQtyKg: string | null;
  shortfallReason: ShortfallReason | null;
  rejectionReasonCode: string | null;
  checked: boolean;
  /** BR-335.13: checked, some of it passed, and the receipt is REJECTED: given back. */
  returned: boolean | null;
  returnReasonCode: string | null;
}

export interface TokenAttempts {
  failedCount: number;
  lastFailedAt: Date | null;
}

export interface DueToken {
  listingId: string;
  ownerUserId: string;
  produceName: string;
}

export const listingAcceptancesRepo = {
  /** A positive number from system_config, or NaN (the service refuses to guess). */
  async getConfigNumber(db: Executor, key: string): Promise<number> {
    const res = await db.query<{ value: unknown }>(`SELECT value FROM system_config WHERE key = $1`, [key]);
    const value = Number(res.rows[0]?.value ?? Number.NaN);
    return value > 0 ? value : Number.NaN;
  },

  async find(db: Executor, listingId: string): Promise<ListingAcceptance | null> {
    const res = await db.query<ListingAcceptance>(
      `SELECT listing_id AS "listingId", warehouse_id AS "warehouseId", quantity_kg::text AS "quantityKg",
              price_per_kg::text AS "pricePerKg", committed_by AS "committedBy",
              expected_delivery_date::text AS "expectedDeliveryDate", token_status AS "tokenStatus"
         FROM listing_acceptances WHERE listing_id = $1`,
      [listingId],
    );
    return res.rows[0] ?? null;
  },

  /**
   * False when an open token of the warehouse already has this digest (the caller tries the next
   * nonce). A second acceptance of one listing is not swallowed: it fails on the primary key.
   */
  async insert(tx: Executor, data: InsertAcceptanceData): Promise<boolean> {
    const res = await tx.query(
      `INSERT INTO listing_acceptances
         (listing_id, warehouse_id, quantity_kg, price_per_kg, committed_by, expected_delivery_date,
          token_nonce, token_digest, expires_at)
       SELECT l.id, $2, $3::numeric, $4::numeric, $5, $6::date, $7, $8,
              -- GREATEST ignores the NULL of a listing with no available_from.
              GREATEST(now(), l.available_from::timestamp AT TIME ZONE 'Asia/Kolkata') + make_interval(hours => $9)
         FROM produce_listings l
        WHERE l.id = $1
       ON CONFLICT (warehouse_id, token_digest) WHERE token_status = 'OPEN' DO NOTHING
       RETURNING listing_id`,
      [
        data.listingId,
        data.warehouseId,
        data.quantityKg,
        data.pricePerKg,
        data.committedBy,
        data.expectedDeliveryDate,
        data.tokenNonce,
        data.tokenDigest,
        data.ttlHours,
      ],
    );
    return res.rows.length === 1;
  },

  /**
   * Usable tokens with this digest: open, not past their time on the database clock (whether or not
   * the job has run) and on a listing that is still ACCEPTED. `warehouseIds` null means every
   * warehouse. `lock` holds the row so that one of two receipts at once finds it used.
   */
  async findOpenByDigest(
    tx: Executor,
    tokenDigest: string,
    warehouseIds: readonly string[] | null,
    lock: boolean,
  ): Promise<OpenDelivery[]> {
    const res = await tx.query<OpenDelivery>(
      `SELECT a.listing_id AS "listingId", l.listing_number AS "listingNumber",
              a.warehouse_id AS "warehouseId", w.name AS "warehouseName",
              l.farmer_id AS "farmerId", u.full_name AS "farmerName",
              l.crop_id AS "cropId", c.name AS "cropName", l.grade,
              a.quantity_kg::text AS "quantityKg", a.price_per_kg::text AS "pricePerKg",
              a.expires_at AS "expiresAt"
         FROM listing_acceptances a
         JOIN produce_listings l ON l.id = a.listing_id AND l.status = 'ACCEPTED' AND l.deleted_at IS NULL
         JOIN warehouses w ON w.id = a.warehouse_id
         JOIN crop_master c ON c.id = l.crop_id
         JOIN farmers f ON f.id = l.farmer_id
         JOIN users u ON u.id = f.user_id
        WHERE a.token_digest = $1 AND a.token_status = 'OPEN' AND a.expires_at > now()
          AND ($2::uuid[] IS NULL OR a.warehouse_id = ANY($2::uuid[]))
        ${lock ? 'FOR UPDATE OF a' : ''}`,
      [tokenDigest, warehouseIds],
    );
    return res.rows;
  },

  async markUsed(tx: Executor, listingId: string, userId: string): Promise<void> {
    await tx.query(
      `UPDATE listing_acceptances
          SET token_status = 'USED', used_at = now(), used_by = $2, updated_at = now()
        WHERE listing_id = $1`,
      [listingId, userId],
    );
  },

  /** Locks the admin's attempt row (created on first use), so parallel guesses are counted one by one. */
  async lockAttempts(tx: Executor, userId: string): Promise<TokenAttempts> {
    await tx.query(`INSERT INTO delivery_token_attempts (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, [userId]);
    const res = await tx.query<TokenAttempts>(
      `SELECT failed_count AS "failedCount", last_failed_at AS "lastFailedAt"
         FROM delivery_token_attempts WHERE user_id = $1 FOR UPDATE`,
      [userId],
    );
    return res.rows[0]!;
  },

  async setAttempts(tx: Executor, userId: string, failedCount: number): Promise<void> {
    await tx.query(
      `UPDATE delivery_token_attempts
          SET failed_count = $2::int, last_failed_at = CASE WHEN $2::int > 0 THEN now() END
        WHERE user_id = $1`,
      [userId, failedCount],
    );
  },

  /** The farmer's view of the delivery; the caller has checked that the listing is their own. */
  async findFarmerDelivery(db: Executor, listingId: string): Promise<FarmerDeliveryRow | null> {
    const res = await db.query<FarmerDeliveryRow>(
      `SELECT a.token_nonce AS "tokenNonce", a.token_digest AS "tokenDigest", a.token_status AS "tokenStatus",
              a.expires_at AS "expiresAt", a.expires_at <= now() AS "expired", w.name AS "warehouseName",
              a.quantity_kg::text AS "quantityKg", a.price_per_kg::text AS "pricePerKg",
              gr.status AS "receiptStatus", gr.gross_qty_kg::text AS "grossQtyKg",
              COALESCE(qc.accepted_qty_kg, gr.accepted_qty_kg)::text AS "acceptedQtyKg",
              COALESCE(qc.rejected_qty_kg, gr.rejected_qty_kg)::text AS "rejectedQtyKg",
              gr.status = 'REJECTED' AND qc.accepted_qty_kg > 0 AS "returned", l.rejection_reason_code AS "returnReasonCode",
              gr.shortfall_qty_kg::text AS "shortfallQtyKg", gr.shortfall_reason AS "shortfallReason",
              qc.rejection_reason_code AS "rejectionReasonCode", qc.id IS NOT NULL AS "checked"
         FROM listing_acceptances a
         JOIN warehouses w ON w.id = a.warehouse_id
         JOIN produce_listings l ON l.id = a.listing_id
         LEFT JOIN goods_receipts gr ON gr.listing_id = a.listing_id
         LEFT JOIN LATERAL (
              SELECT q.id, q.rejection_reason_code, q.accepted_qty_kg, q.rejected_qty_kg FROM quality_checks q
               WHERE q.goods_receipt_id = gr.id ORDER BY q.checked_at DESC, q.created_at DESC LIMIT 1
         ) qc ON true
        WHERE a.listing_id = $1`,
      [listingId],
    );
    return res.rows[0] ?? null;
  },

  // ------------------------------------------------------------------- job

  async findExpired(db: Executor, limit: number): Promise<string[]> {
    const res = await db.query<{ listingId: string }>(
      `SELECT listing_id AS "listingId" FROM listing_acceptances
        WHERE token_status = 'OPEN' AND expires_at <= now()
        ORDER BY expires_at LIMIT $1`,
      [limit],
    );
    return res.rows.map((row) => row.listingId);
  },

  /** Null when the token was used or expired meanwhile: the guard IS the idempotency. */
  async expire(tx: Executor, listingId: string): Promise<DueToken | null> {
    const res = await tx.query<DueToken>(
      `UPDATE listing_acceptances a
          SET token_status = 'EXPIRED', updated_at = now()
         FROM produce_listings l
         JOIN farmers f ON f.id = l.farmer_id
         JOIN crop_master c ON c.id = l.crop_id
        WHERE a.listing_id = $1 AND a.token_status = 'OPEN' AND a.expires_at <= now() AND l.id = a.listing_id
        RETURNING a.listing_id AS "listingId", f.user_id AS "ownerUserId", c.name AS "produceName"`,
      [listingId],
    );
    return res.rows[0] ?? null;
  },

  /** Claims every reminder that is due, so that each is sent once whichever worker runs. */
  async claimReminders(db: Executor, reminderHours: number, limit: number): Promise<DueToken[]> {
    const res = await db.query<DueToken>(
      `UPDATE listing_acceptances a
          SET reminder_sent_at = now(), updated_at = now()
         FROM produce_listings l
         JOIN farmers f ON f.id = l.farmer_id
         JOIN crop_master c ON c.id = l.crop_id
        WHERE l.id = a.listing_id AND l.status = 'ACCEPTED'
          AND a.reminder_sent_at IS NULL
          AND a.listing_id IN (
              SELECT d.listing_id FROM listing_acceptances d
               WHERE d.token_status = 'OPEN' AND d.reminder_sent_at IS NULL
                 AND d.expires_at > now() AND d.expires_at <= now() + make_interval(hours => $1)
               ORDER BY d.expires_at LIMIT $2 FOR UPDATE SKIP LOCKED)
        RETURNING a.listing_id AS "listingId", f.user_id AS "ownerUserId", c.name AS "produceName"`,
      [reminderHours, limit],
    );
    return res.rows;
  },
};

export type ListingAcceptancesRepo = typeof listingAcceptancesRepo;
