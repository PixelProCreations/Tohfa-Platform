/**
 * BR-331: SQL for `platform_bank_accounts` (db/migrations/0211_catalog_bank_accounts.sql).
 * The table never holds the full account number: only its last 4 digits and a SHA-256 hash.
 */
import type { Executor } from '../../db/pool.js';

export interface PlatformAccountRow {
  id: string;
  accountName: string;
  bankName: string;
  accountNumberLast4: string;
  ifscCode: string;
  branch: string | null;
  accountType: string;
  purpose: string;
  isPrimary: boolean;
  isActive: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date | null;
}

export interface InsertPlatformAccount {
  accountName: string;
  bankName: string;
  accountNumberLast4: string;
  accountNumberHash: string;
  ifscCode: string;
  branch: string | null;
  accountType: string;
  purpose: string;
  isPrimary: boolean;
  createdBy: string;
}

export interface PlatformAccountPatch {
  isActive?: boolean | undefined;
  isPrimary?: boolean | undefined;
  purpose?: string | undefined;
}

const COLUMNS = `
  id,
  account_name         AS "accountName",
  bank_name            AS "bankName",
  account_number_last4 AS "accountNumberLast4",
  ifsc_code            AS "ifscCode",
  branch,
  account_type         AS "accountType",
  purpose,
  is_primary           AS "isPrimary",
  is_active            AS "isActive",
  created_by           AS "createdBy",
  created_at           AS "createdAt",
  updated_at           AS "updatedAt"`;

export interface PlatformAccountsRepo {
  list(db: Executor): Promise<PlatformAccountRow[]>;
  findByIdForUpdate(db: Executor, id: string): Promise<PlatformAccountRow | null>;
  /** Demotes every primary account except `exceptId` (null = all of them). */
  clearPrimary(db: Executor, exceptId: string | null): Promise<void>;
  insert(db: Executor, data: InsertPlatformAccount): Promise<PlatformAccountRow>;
  update(db: Executor, id: string, patch: PlatformAccountPatch): Promise<PlatformAccountRow>;
}

export const platformAccountsRepo: PlatformAccountsRepo = {
  async list(db) {
    const res = await db.query<PlatformAccountRow>(
      `SELECT ${COLUMNS}
         FROM platform_bank_accounts
        ORDER BY is_primary DESC, is_active DESC, created_at DESC`,
    );
    return res.rows;
  },

  async findByIdForUpdate(db, id) {
    const res = await db.query<PlatformAccountRow>(
      `SELECT ${COLUMNS} FROM platform_bank_accounts WHERE id = $1::uuid FOR UPDATE`,
      [id],
    );
    return res.rows[0] ?? null;
  },

  async clearPrimary(db, exceptId) {
    await db.query(
      `UPDATE platform_bank_accounts
          SET is_primary = false, updated_at = now()
        WHERE is_primary = true AND ($1::uuid IS NULL OR id <> $1::uuid)`,
      [exceptId],
    );
  },

  async insert(db, d) {
    const res = await db.query<PlatformAccountRow>(
      `INSERT INTO platform_bank_accounts (
         account_name, bank_name, account_number_last4, account_number_hash,
         ifsc_code, branch, account_type, purpose, is_primary, is_active, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, $10)
       RETURNING ${COLUMNS}`,
      [
        d.accountName,
        d.bankName,
        d.accountNumberLast4,
        d.accountNumberHash,
        d.ifscCode,
        d.branch,
        d.accountType,
        d.purpose,
        d.isPrimary,
        d.createdBy,
      ],
    );
    return res.rows[0]!;
  },

  async update(db, id, patch) {
    const res = await db.query<PlatformAccountRow>(
      `UPDATE platform_bank_accounts
          SET is_active  = COALESCE($2, is_active),
              is_primary = COALESCE($3, is_primary),
              purpose    = COALESCE($4, purpose),
              updated_at = now()
        WHERE id = $1::uuid
      RETURNING ${COLUMNS}`,
      [id, patch.isActive ?? null, patch.isPrimary ?? null, patch.purpose ?? null],
    );
    return res.rows[0]!;
  },
};
