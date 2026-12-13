import type { Executor } from '../../db/pool.js';
import { MICRO_TS_SQL } from '../../http/microTimestamp.js';
import { CURSOR_TAGS, encodeKeysetCursor, requireKeysetCursor } from '../../http/keysetCursor.js';
import type { ApplicationReviewRow, ReviewDecision, ReviewSubjectType } from './farmer-applications.review.js';

/** The database enum `application_status` (0001, plus INFO_REQUESTED from 0200). */
export type ApplicationStatus =
  | 'SUBMITTED'
  | 'DOCS_REVIEW'
  | 'FARM_VERIFICATION'
  | 'AUDIT'
  | 'INFO_REQUESTED'
  | 'APPROVED'
  | 'REJECTED';

export interface FarmerApplicationRow {
  id: string;
  mobile: string;
  full_name: string;
  preferred_locale: 'en' | 'ta';
  status: ApplicationStatus;
  is_draft: boolean;
  current_step: number;
  completed_steps: number[];
  step1_personal: Record<string, unknown>;
  step2_farm_details: Record<string, unknown>;
  step3_location: Record<string, unknown>;
  step4_documents: Record<string, unknown>;
  user_id: string | null;
  farmer_id: string | null;
  zone_id: string | null;
  submitted_at: Date | null;
  created_at: Date;
  updated_at: Date | null;
  tohfa_farmer_id?: string | null;
  decided_at?: Date | null;
  decided_by?: string | null;
  rejection_reason?: string | null;
  /** BR-218: the reject reason code, from its own history column. */
  rejection_reason_code?: string | null;
  /** BR-217: the newest request-info transition (null when there has never been one). */
  info_request_items?: string[] | null;
  info_request_message?: string | null;
  info_requested_at?: Date | null;
  info_requested_by?: string | null;
  is_info_requested?: boolean;
}

export interface StatusHistoryRow {
  id: string;
  application_id: string;
  from_status: ApplicationStatus | null;
  to_status: ApplicationStatus;
  actor_id: string | null;
  note: string | null;
  created_at: Date;
  /** BR-218: TRANSITION (status moved) or NOTE (review note, from_status = to_status). */
  event_type: 'TRANSITION' | 'NOTE';
  reason_code: string | null;
  requested_items: string[] | null;
}

/** Extra structured fields a transition may record on its history row. */
export interface TransitionDetails {
  /** BR-218: reject reason code. */
  reasonCode?: string | undefined;
  /** BR-217: request-info checklist. */
  requestedItems?: readonly string[] | undefined;
}

export interface ApplicationUploadRow {
  storage_key: string;
  mime_type: string;
  /** bigint arrives from pg as a string. */
  size_bytes: string;
}

export interface NewFarmerDocument {
  farmerId: string;
  docType: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  isMandatory: boolean;
  verificationStatus: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';
  verifiedBy: string | null;
  verifiedAt: Date | null;
  rejectReason: string | null;
}

export interface FarmerProfileRow {
  id: string;
  user_id: string;
  tohfa_farmer_id: string;
  full_name: string;
  mobile: string;
  email: string | null;
  email_verified_at: Date | null;
  /**
   * BR-302: the lower-cased address the farmer proved with a code (0254). `emailVerified` is
   * `lower(email) = verified_email`, so a change to users.email by any path un-verifies it.
   */
  verified_email: string | null;
  alt_mobile: string | null;
  preferred_locale: 'en' | 'ta';
  zone_id: string | null;
  zone_name: string | null;
  farming_experience_years: number | null;
  farming_type: string | null;
  address_line1: string | null;
  village: string | null;
  taluk: string | null;
  district: string;
  aadhaar_last4: string | null;
  kyc_status: string;
  application_status: ApplicationStatus;
  overall_rating: number | null;
  rating_tier_code: string | null;
  is_market_blocked: boolean;
  market_block_reason: string | null;
  /**
   * `farmers.dob` is a DATE. It is selected as `dob::text` (YYYY-MM-DD) rather than
   * left to the pg driver, which would parse it into a local-midnight JS Date -- and
   * `.toISOString()` of that under IST is the previous calendar day.
   */
  dob: string | null;
  /** Mirrors the `farmers.gender` CHECK constraint (0003_farmers_and_farms.sql). */
  gender: 'MALE' | 'FEMALE' | 'OTHER' | 'UNDISCLOSED' | null;
  /**
   * BR-259: storage key of the farmer's own profile photo, or null. Never sent to a
   * client -- the service turns it into a short-lived signed read URL (`photoUrl`).
   */
  photo_key: string | null;
  created_at: Date;
}

export interface FarmerEmailChallenge {
  id: string;
  email: string;
  codeHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: Date;
}

export interface ListAdminApplicationsOptions {
  status?:
    | 'DRAFT'
    | 'SUBMITTED'
    | 'DOCS_REVIEW'
    | 'FARM_VERIFICATION'
    | 'AUDIT'
    | 'INFO_REQUESTED'
    | 'APPROVED'
    | 'REJECTED'
    | undefined;
  zoneId?: string | undefined;
  hasZone?: boolean | undefined;
  zoneIds?: string[] | undefined;
  submittedAfter?: string | undefined;
  q?: string | undefined;
  pendingOnly?: boolean | undefined;
  limit: number;
  cursor?: string | undefined;
}

export interface FarmerApplicationsRepo {
  createApplication(
    db: Executor,
    params: {
      mobile: string;
      fullName: string;
      preferredLocale: 'en' | 'ta';
      userId?: string | undefined;
    },
  ): Promise<FarmerApplicationRow>;
  findById(db: Executor, id: string): Promise<FarmerApplicationRow | null>;
  findByIdForUpdate(db: Executor, id: string): Promise<FarmerApplicationRow | null>;
  findLiveByMobile(db: Executor, mobile: string): Promise<FarmerApplicationRow | null>;
  findZoneByTaluk(db: Executor, taluk: string, district?: string | null): Promise<{ id: string; code: string; name: string } | null>;
  isZoneActive(db: Executor, zoneId: string): Promise<boolean>;
  updateStepData(
    db: Executor,
    id: string,
    step: number,
    stepData: Record<string, unknown>,
    completedSteps: number[],
  ): Promise<FarmerApplicationRow | null>;
  transitionStatus(
    db: Executor,
    id: string,
    fromStatus: ApplicationStatus | null,
    toStatus: ApplicationStatus,
    actorId?: string | undefined,
    note?: string | undefined,
    zoneId?: string | null | undefined,
    details?: TransitionDetails | undefined,
  ): Promise<FarmerApplicationRow>;
  /** BR-218: a review note; a history row that does not move the status. */
  insertNote(
    db: Executor,
    row: { applicationId: string; status: ApplicationStatus; actorId: string; note: string },
  ): Promise<StatusHistoryRow>;
  /** BR-215/BR-216: every review decision on an application, oldest first. */
  listReviews(db: Executor, applicationId: string): Promise<ApplicationReviewRow[]>;
  insertReview(
    db: Executor,
    row: {
      applicationId: string;
      subjectType: ReviewSubjectType;
      subjectKey: string;
      contentFingerprint: string;
      decision: ReviewDecision;
      reason: string | null;
      reviewedBy: string;
    },
  ): Promise<ApplicationReviewRow>;
  /** BR-219: the uploads recorded against this application (the proof a step-4 URL is its own file). */
  findApplicationUploads(db: Executor, applicationId: string): Promise<ApplicationUploadRow[]>;
  /** BR-219: one carried-over document. */
  insertFarmerDocument(db: Executor, row: NewFarmerDocument): Promise<{ id: string }>;
  listAdminApplications(
    db: Executor,
    options: ListAdminApplicationsOptions,
  ): Promise<{ items: FarmerApplicationRow[]; nextCursor: string | null; hasMore: boolean }>;
  getStatusHistory(db: Executor, applicationId: string): Promise<StatusHistoryRow[]>;
  findFarmerByUserId(db: Executor, userId: string): Promise<FarmerProfileRow | null>;
  findFarmerById(db: Executor, farmerId: string): Promise<FarmerProfileRow | null>;
  updateFarmerProfile(
    db: Executor,
    farmerId: string,
    updates: {
      fullName?: string | undefined;
      /**
       * BR-302: only `null` (remove) reaches here from the farmer's PATCH; a new address is
       * written by `setVerifiedFarmerEmail` after a code is checked.
       */
      email?: string | null | undefined;
      /** Clears both email_verified_at and verified_email. */
      clearEmailVerified?: boolean | undefined;
      altMobile?: string | null | undefined;
      dob?: string | null | undefined;
      gender?: 'MALE' | 'FEMALE' | 'OTHER' | null | undefined;
      farmingExperienceYears?: number | undefined;
      farmingType?: string | null | undefined;
      addressLine1?: string | undefined;
      preferredLocale?: 'en' | 'ta' | undefined;
      /** BR-259: undefined leaves the photo unchanged; null removes it. */
      photoKey?: string | null | undefined;
    },
  ): Promise<FarmerProfileRow | null>;
  /** True when a live user OTHER than this farmer's own account holds `email` (any role). */
  emailTakenByOtherUser(db: Executor, farmerId: string, email: string): Promise<boolean>;
  /**
   * BR-302: serialises email-code sends for one farmer until the caller's transaction ends, so
   * two concurrent requests cannot both pass the resend cooldown / hourly cap check.
   */
  lockFarmerEmailChallenges(db: Executor, farmerId: string): Promise<void>;
  getConfigValue(db: Executor, key: string): Promise<unknown>;
  insertFarmerEmailChallenge(
    db: Executor,
    row: { farmerId: string; email: string; codeHash: string; maxAttempts: number; expiresAt: Date },
  ): Promise<void>;
  recentFarmerEmailChallengeTimes(db: Executor, farmerId: string, since: Date): Promise<Date[]>;
  lockLatestFarmerEmailChallenge(db: Executor, farmerId: string): Promise<FarmerEmailChallenge | null>;
  incrementFarmerEmailChallengeAttempts(db: Executor, id: string): Promise<void>;
  consumeFarmerEmailChallenge(db: Executor, id: string): Promise<void>;
  setVerifiedFarmerEmail(db: Executor, farmerId: string, email: string): Promise<FarmerProfileRow | null>;
  allocateNextTohfaFarmerId(db: Executor, year: number): Promise<string>;
  /**
   * BR-135: live role codes of the account approval will make a farmer: `userId` when the
   * application has one, otherwise the live (not soft-deleted) user holding `mobile`. Empty when
   * there is no such account yet.
   */
  findApplicantLiveRoles(db: Executor, lookup: { userId: string | null; mobile: string }): Promise<string[]>;
}

const APPLICATION_SELECT = `
  fa.id, fa.mobile, fa.full_name, fa.preferred_locale, fa.status, fa.is_draft,
  fa.current_step, fa.completed_steps, fa.step1_personal, fa.step2_farm_details,
  fa.step3_location, fa.step4_documents, fa.user_id, fa.farmer_id, fa.zone_id, fa.submitted_at,
  fa.created_at, fa.updated_at,
  f.tohfa_farmer_id,
  dec.created_at AS decided_at,
  dec.actor_id AS decided_by,
  CASE WHEN fa.status = 'REJECTED' THEN dec.note ELSE NULL END AS rejection_reason,
  CASE WHEN fa.status = 'REJECTED' THEN dec.reason_code ELSE NULL END AS rejection_reason_code,
  info.requested_items AS info_request_items,
  info.note AS info_request_message,
  info.created_at AS info_requested_at,
  info.actor_id AS info_requested_by,
  (fa.status = 'INFO_REQUESTED') AS is_info_requested
`;

const APPLICATION_JOINS = `
  LEFT JOIN farmers f ON f.id = fa.farmer_id
  LEFT JOIN LATERAL (
    SELECT created_at, actor_id, note, reason_code
      FROM farmer_application_status_history
     WHERE application_id = fa.id AND to_status IN ('APPROVED', 'REJECTED') AND event_type = 'TRANSITION'
     ORDER BY created_at DESC LIMIT 1
  ) dec ON true
  -- BR-217: the request-info move is a stored transition with a structured checklist; the old
  -- "newest note LIKE 'More info requested:%'" derivation is gone (migration 0201 backfilled it).
  LEFT JOIN LATERAL (
    SELECT note, requested_items, created_at, actor_id
      FROM farmer_application_status_history
     WHERE application_id = fa.id AND to_status = 'INFO_REQUESTED' AND event_type = 'TRANSITION'
     ORDER BY created_at DESC LIMIT 1
  ) info ON true
`;

export const farmerApplicationsRepo: FarmerApplicationsRepo = {
  async createApplication(db, params) {
    const result = await db.query<FarmerApplicationRow>(
      `INSERT INTO farmer_applications (mobile, full_name, preferred_locale, user_id)
       VALUES ($1, $2, $3, $4)
       RETURNING id, mobile, full_name, preferred_locale, status, is_draft,
                 current_step, completed_steps, step1_personal, step2_farm_details,
                 step3_location, step4_documents, user_id, farmer_id, zone_id, submitted_at,
                 created_at, updated_at`,
      [params.mobile, params.fullName, params.preferredLocale, params.userId ?? null],
    );
    return result.rows[0]!;
  },

  async findById(db, id) {
    const result = await db.query<FarmerApplicationRow>(
      `SELECT ${APPLICATION_SELECT}
         FROM farmer_applications fa
         ${APPLICATION_JOINS}
        WHERE fa.id = $1 AND fa.deleted_at IS NULL
        LIMIT 1`,
      [id],
    );
    return result.rows[0] ?? null;
  },

  async findByIdForUpdate(db, id) {
    const result = await db.query<FarmerApplicationRow>(
      `SELECT ${APPLICATION_SELECT}
         FROM farmer_applications fa
         ${APPLICATION_JOINS}
        WHERE fa.id = $1 AND fa.deleted_at IS NULL
        FOR UPDATE OF fa`,
      [id],
    );
    return result.rows[0] ?? null;
  },

  async findLiveByMobile(db, mobile) {
    const result = await db.query<FarmerApplicationRow>(
      `SELECT ${APPLICATION_SELECT}
         FROM farmer_applications fa
         ${APPLICATION_JOINS}
        WHERE fa.mobile = $1 AND fa.status NOT IN ('APPROVED', 'REJECTED') AND fa.deleted_at IS NULL
        LIMIT 1`,
      [mobile],
    );
    return result.rows[0] ?? null;
  },

  async findZoneByTaluk(db, taluk, district) {
    const trimmedTaluk = taluk.trim();
    const query = district
      ? `SELECT gz.zone_id AS id, gz.zone_code AS code, gz.zone_name AS name
           FROM geographic_zones gz
          WHERE lower(gz.taluk) = lower($1)
            AND lower(gz.district) = lower($2)
            AND gz.is_active = true
          LIMIT 1`
      : `SELECT gz.zone_id AS id, gz.zone_code AS code, gz.zone_name AS name
           FROM geographic_zones gz
          WHERE lower(gz.taluk) = lower($1)
            AND gz.is_active = true
          LIMIT 1`;
    const params = district ? [trimmedTaluk, district.trim()] : [trimmedTaluk];
    const res = await db.query<{ id: string; code: string; name: string }>(query, params);
    return res.rows[0] ?? null;
  },

  async isZoneActive(db, zoneId) {
    const res = await db.query<{ count: string }>(
      `SELECT count(*) FROM zones WHERE id = $1 AND is_active = true`,
      [zoneId],
    );
    return parseInt(res.rows[0]?.count ?? '0', 10) > 0;
  },

  async updateStepData(db, id, step, stepData, completedSteps) {
    const columnMap: Record<number, string> = {
      1: 'step1_personal',
      2: 'step2_farm_details',
      3: 'step3_location',
      4: 'step4_documents',
    };

    const targetColumn = columnMap[step];
    if (targetColumn !== undefined) {
      const result = await db.query<FarmerApplicationRow>(
        `UPDATE farmer_applications
            SET ${targetColumn} = $2::jsonb,
                completed_steps = $3::smallint[],
                current_step = CASE WHEN current_step < $4 THEN $4 ELSE current_step END,
                updated_at = now()
          WHERE id = $1 AND deleted_at IS NULL
          RETURNING id, mobile, full_name, preferred_locale, status, is_draft,
                    current_step, completed_steps, step1_personal, step2_farm_details,
                    step3_location, step4_documents, user_id, farmer_id, zone_id, submitted_at,
                    created_at, updated_at`,
        [id, JSON.stringify(stepData), completedSteps, Math.min(step + 1, 5)],
      );
      return result.rows[0] ?? null;
    }

    const result = await db.query<FarmerApplicationRow>(
      `UPDATE farmer_applications
          SET completed_steps = $2::smallint[],
              updated_at = now()
        WHERE id = $1 AND deleted_at IS NULL
        RETURNING id, mobile, full_name, preferred_locale, status, is_draft,
                  current_step, completed_steps, step1_personal, step2_farm_details,
                  step3_location, step4_documents, user_id, farmer_id, zone_id, submitted_at,
                  created_at, updated_at`,
      [id, completedSteps],
    );
    return result.rows[0] ?? null;
  },

  async transitionStatus(db, id, fromStatus, toStatus, actorId, note, zoneId, details) {
    // Only the applicant's FIRST submit (draft SUBMITTED -> DOCS_REVIEW) stamps submitted_at and
    // sets the zone outright (BR-143: it may legitimately clear it when the taluk maps to none).
    // Every other move -- including INFO_REQUESTED -> DOCS_REVIEW on resubmit -- keeps the stored
    // zone unless a value is passed. The old test (`toStatus === 'DOCS_REVIEW'`) also matched
    // request-info, which wiped the zone of every application sent back to the applicant.
    const isSubmitted = fromStatus === 'SUBMITTED' && (toStatus === 'SUBMITTED' || toStatus === 'DOCS_REVIEW');
    const result = await db.query<FarmerApplicationRow>(
      `UPDATE farmer_applications
          SET status = $2,
              is_draft = CASE WHEN $3 = true THEN false ELSE is_draft END,
              submitted_at = CASE WHEN $3 = true AND submitted_at IS NULL THEN now() ELSE submitted_at END,
              zone_id = CASE WHEN $3 = true THEN $4 ELSE COALESCE($4, zone_id) END,
              updated_at = now()
        WHERE id = $1 AND ($5::text IS NULL OR status = $5::application_status)
        RETURNING id, mobile, full_name, preferred_locale, status, is_draft,
                  current_step, completed_steps, step1_personal, step2_farm_details,
                  step3_location, step4_documents, user_id, farmer_id, zone_id, submitted_at,
                  created_at, updated_at`,
      [id, toStatus, isSubmitted, zoneId ?? null, fromStatus ?? null],
    );

    if (result.rowCount === 0) {
      throw new Error(`CONCURRENT_MODIFICATION: Application ${id} was modified concurrently.`);
    }

    // Record in history log (append-only, BR-218)
    await db.query(
      `INSERT INTO farmer_application_status_history
         (application_id, from_status, to_status, actor_id, note, event_type, reason_code, requested_items)
       VALUES ($1, $2, $3, $4, $5, 'TRANSITION', $6, $7::text[])`,
      [
        id,
        fromStatus ?? null,
        toStatus,
        actorId ?? null,
        note ?? null,
        details?.reasonCode ?? null,
        details?.requestedItems !== undefined ? [...details.requestedItems] : null,
      ],
    );

    return result.rows[0]!;
  },

  async insertNote(db, row) {
    const result = await db.query<StatusHistoryRow>(
      `INSERT INTO farmer_application_status_history
         (application_id, from_status, to_status, actor_id, note, event_type)
       VALUES ($1, $2, $2, $3, $4, 'NOTE')
       RETURNING id, application_id, from_status, to_status, actor_id, note, created_at,
                 event_type, reason_code, requested_items`,
      [row.applicationId, row.status, row.actorId, row.note],
    );
    return result.rows[0]!;
  },

  async listReviews(db, applicationId) {
    const result = await db.query<ApplicationReviewRow>(
      `SELECT id, application_id, subject_type, subject_key, content_fingerprint, decision, reason,
              reviewed_by, created_at
         FROM farmer_application_reviews
        WHERE application_id = $1
        ORDER BY created_at ASC, id ASC`,
      [applicationId],
    );
    return result.rows;
  },

  async insertReview(db, row) {
    const result = await db.query<ApplicationReviewRow>(
      `INSERT INTO farmer_application_reviews
         (application_id, subject_type, subject_key, content_fingerprint, decision, reason, reviewed_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, application_id, subject_type, subject_key, content_fingerprint, decision, reason,
                 reviewed_by, created_at`,
      [row.applicationId, row.subjectType, row.subjectKey, row.contentFingerprint, row.decision, row.reason, row.reviewedBy],
    );
    return result.rows[0]!;
  },

  async findApplicationUploads(db, applicationId) {
    const result = await db.query<ApplicationUploadRow>(
      `SELECT storage_key, mime_type, size_bytes::text AS size_bytes
         FROM uploads
        WHERE entity_type = 'farmer_application' AND entity_id = $1 AND deleted_at IS NULL
        ORDER BY created_at ASC, id ASC`,
      [applicationId],
    );
    return result.rows;
  },

  async insertFarmerDocument(db, row) {
    const result = await db.query<{ id: string }>(
      `INSERT INTO farmer_documents
         (farmer_id, doc_type, storage_key, mime_type, size_bytes, is_mandatory,
          verification_status, verified_by, verified_at, reject_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7::verification_status, $8, $9, $10)
       RETURNING id`,
      [
        row.farmerId,
        row.docType,
        row.storageKey,
        row.mimeType,
        row.sizeBytes,
        row.isMandatory,
        row.verificationStatus,
        row.verifiedBy,
        row.verifiedAt,
        row.rejectReason,
      ],
    );
    return result.rows[0]!;
  },

  async listAdminApplications(db, options) {
    const conditions: string[] = ['fa.deleted_at IS NULL'];
    const values: unknown[] = [];
    let paramIndex = 1;

    // Draft and status filtering
    // INFO_REQUESTED is a stored status since migration 0200 (BR-217), so it is filtered like any other.
    if (options.status === 'DRAFT') {
      conditions.push('fa.is_draft = true');
    } else if (options.status !== undefined) {
      conditions.push(`fa.status = $${paramIndex++}`);
      values.push(options.status);
      conditions.push('fa.is_draft = false');
    } else {
      // By default exclude drafts
      conditions.push('fa.is_draft = false');
    }

    if (options.pendingOnly === true) {
      conditions.push(`fa.status NOT IN ('APPROVED', 'REJECTED') AND fa.is_draft = false`);
    }

    if (options.q !== undefined && options.q.trim().length > 0) {
      const term = `%${options.q.trim()}%`;
      conditions.push(`(fa.full_name ILIKE $${paramIndex} OR fa.mobile ILIKE $${paramIndex})`);
      values.push(term);
      paramIndex++;
    }

    if (options.zoneIds !== undefined) {
      if (options.zoneIds.length === 0) {
        conditions.push('FALSE');
      } else {
        conditions.push(`fa.zone_id = ANY($${paramIndex++}::uuid[])`);
        values.push(options.zoneIds);
      }
    } else if (options.zoneId !== undefined) {
      conditions.push(`fa.zone_id = $${paramIndex++}::uuid`);
      values.push(options.zoneId);
    }
    if (options.hasZone === true) {
      conditions.push('fa.zone_id IS NOT NULL');
    } else if (options.hasZone === false) {
      conditions.push('fa.zone_id IS NULL');
    }
    if (options.submittedAfter !== undefined) {
      conditions.push(`fa.submitted_at >= $${paramIndex++}`);
      values.push(options.submittedAfter);
    }
    if (options.cursor !== undefined && options.cursor.length > 0) {
      const after = requireKeysetCursor(CURSOR_TAGS.farmerApplications, options.cursor);
      conditions.push(`(fa.created_at, fa.id) < ($${paramIndex++}::timestamptz, $${paramIndex++}::uuid)`);
      values.push(after.ts, after.id);
    }

    values.push(options.limit + 1);
    const limitParam = paramIndex;

    const result = await db.query<FarmerApplicationRow & { cursor_ts: string }>(
      `SELECT ${APPLICATION_SELECT},
              ${MICRO_TS_SQL('fa.created_at')} AS cursor_ts
         FROM farmer_applications fa
         ${APPLICATION_JOINS}
        WHERE ${conditions.join(' AND ')}
        ORDER BY fa.created_at DESC, fa.id DESC
        LIMIT $${limitParam}`,
      values,
    );

    const hasMore = result.rows.length > options.limit;
    const items = hasMore ? result.rows.slice(0, options.limit) : result.rows;
    const last = items[items.length - 1];
    const nextCursor =
      hasMore && last !== undefined
        ? encodeKeysetCursor(CURSOR_TAGS.farmerApplications, { ts: last.cursor_ts, id: last.id })
        : null;

    return { items, nextCursor, hasMore };
  },

  async getStatusHistory(db, applicationId) {
    const result = await db.query<StatusHistoryRow>(
      `SELECT id, application_id, from_status, to_status, actor_id, note, created_at,
              event_type, reason_code, requested_items
         FROM farmer_application_status_history
        WHERE application_id = $1
        ORDER BY created_at ASC, id ASC`,
      [applicationId],
    );
    return result.rows;
  },

  async findFarmerByUserId(db, userId) {
    const result = await db.query<FarmerProfileRow>(
      `SELECT f.id, f.user_id, f.tohfa_farmer_id, u.full_name, u.mobile, u.email,
              f.email_verified_at, f.verified_email, f.alt_mobile, u.preferred_locale, f.zone_id, z.name AS zone_name,
              f.farming_experience_years, f.farming_type, f.address_line1, f.village,
              f.taluk, f.district, f.aadhaar_last4, f.kyc_status,
              f.application_status, f.overall_rating, f.rating_tier_code, f.is_market_blocked,
              f.market_block_reason, f.dob::text AS dob, f.gender, f.photo_key, f.created_at
         FROM farmers f
         JOIN users u ON u.id = f.user_id
    LEFT JOIN zones z ON z.id = f.zone_id
        WHERE f.user_id = $1 AND f.deleted_at IS NULL
        LIMIT 1`,
      [userId],
    );
    return result.rows[0] ?? null;
  },

  async findFarmerById(db, farmerId) {
    const result = await db.query<FarmerProfileRow>(
      `SELECT f.id, f.user_id, f.tohfa_farmer_id, u.full_name, u.mobile, u.email,
              f.email_verified_at, f.verified_email, f.alt_mobile, u.preferred_locale, f.zone_id, z.name AS zone_name,
              f.farming_experience_years, f.farming_type, f.address_line1, f.village,
              f.taluk, f.district, f.aadhaar_last4, f.kyc_status,
              f.application_status, f.overall_rating, f.rating_tier_code, f.is_market_blocked,
              f.market_block_reason, f.dob::text AS dob, f.gender, f.photo_key, f.created_at
         FROM farmers f
         JOIN users u ON u.id = f.user_id
    LEFT JOIN zones z ON z.id = f.zone_id
        WHERE f.id = $1 AND f.deleted_at IS NULL
        LIMIT 1`,
      [farmerId],
    );
    return result.rows[0] ?? null;
  },

  async updateFarmerProfile(db, farmerId, updates) {
    if (
      updates.fullName !== undefined ||
      updates.preferredLocale !== undefined ||
      updates.email !== undefined
    ) {
      await db.query(
        `UPDATE users
            SET full_name = COALESCE($2, full_name),
                preferred_locale = COALESCE($3, preferred_locale),
                email = CASE WHEN $5::boolean THEN $4::text ELSE email END,
                updated_at = now()
          WHERE id = (SELECT user_id FROM farmers WHERE id = $1)`,
        [
          farmerId,
          updates.fullName ?? null,
          updates.preferredLocale ?? null,
          updates.email ?? null,
          updates.email !== undefined,
        ],
      );
    }

    // Nullable columns (`photo_key`, `alt_mobile`, `dob`, `gender`, `farming_type`) cannot
    // use COALESCE when clearing to NULL; explicit boolean flags distinguish "unset" vs "clear".
    const result = await db.query<FarmerProfileRow>(
      `UPDATE farmers
          SET farming_experience_years = COALESCE($2, farming_experience_years),
              address_line1 = COALESCE($3, address_line1),
              photo_key = CASE WHEN $5::boolean THEN $4::text ELSE photo_key END,
              alt_mobile = CASE WHEN $7::boolean THEN $6::text ELSE alt_mobile END,
              dob = CASE WHEN $9::boolean THEN $8::date ELSE dob END,
              gender = CASE WHEN $11::boolean THEN $10::text ELSE gender END,
              farming_type = CASE WHEN $13::boolean THEN $12::text ELSE farming_type END,
              email_verified_at = CASE WHEN $14::boolean THEN NULL ELSE email_verified_at END,
              verified_email = CASE WHEN $14::boolean THEN NULL ELSE verified_email END,
              updated_at = now()
        WHERE id = $1
        RETURNING id`,
      [
        farmerId,
        updates.farmingExperienceYears ?? null,
        updates.addressLine1 ?? null,
        updates.photoKey ?? null,
        updates.photoKey !== undefined,
        updates.altMobile ?? null,
        updates.altMobile !== undefined,
        updates.dob ?? null,
        updates.dob !== undefined,
        updates.gender ?? null,
        updates.gender !== undefined,
        updates.farmingType ?? null,
        updates.farmingType !== undefined,
        updates.clearEmailVerified === true,
      ],
    );

    if (result.rows[0] === undefined) return null;
    return this.findFarmerById(db, farmerId);
  },

  async emailTakenByOtherUser(db, farmerId, email) {
    const res = await db.query(
      `SELECT 1 FROM users u
        WHERE lower(u.email) = lower($2) AND u.deleted_at IS NULL
          AND u.id <> (SELECT user_id FROM farmers WHERE id = $1)`,
      [farmerId, email],
    );
    return (res.rowCount ?? 0) > 0;
  },

  async lockFarmerEmailChallenges(db, farmerId) {
    // Transaction-scoped: released at COMMIT/ROLLBACK, so it only works inside withTransaction.
    await db.query(`SELECT pg_advisory_xact_lock(hashtextextended('farmer_email_verifications:' || $1::text, 0))`, [
      farmerId,
    ]);
  },

  async getConfigValue(db, key) {
    const res = await db.query<{ value: unknown }>(`SELECT value FROM system_config WHERE key = $1`, [key]);
    return res.rows[0]?.value;
  },

  async insertFarmerEmailChallenge(db, row) {
    await db.query(
      `INSERT INTO farmer_email_verifications (farmer_id, email, code_hash, max_attempts, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [row.farmerId, row.email, row.codeHash, row.maxAttempts, row.expiresAt],
    );
  },

  async recentFarmerEmailChallengeTimes(db, farmerId, since) {
    const res = await db.query<{ createdAt: Date }>(
      `SELECT created_at AS "createdAt" FROM farmer_email_verifications
        WHERE farmer_id = $1 AND created_at > $2`,
      [farmerId, since],
    );
    return res.rows.map((r) => r.createdAt);
  },

  async lockLatestFarmerEmailChallenge(db, farmerId) {
    const res = await db.query<FarmerEmailChallenge>(
      `SELECT id, email, code_hash AS "codeHash", attempts, max_attempts AS "maxAttempts",
              expires_at AS "expiresAt"
         FROM farmer_email_verifications
        WHERE farmer_id = $1 AND consumed_at IS NULL
        ORDER BY created_at DESC
        LIMIT 1
        FOR UPDATE`,
      [farmerId],
    );
    return res.rows[0] ?? null;
  },

  async incrementFarmerEmailChallengeAttempts(db, id) {
    await db.query(`UPDATE farmer_email_verifications SET attempts = attempts + 1 WHERE id = $1`, [id]);
  },

  async consumeFarmerEmailChallenge(db, id) {
    // BR-302: consumes this code AND every other live code of the same farmer. The verify path
    // reads the newest unconsumed row, so consuming only this one would let an OLDER, still
    // unexpired code (possibly for another address) become usable the moment this one is spent.
    await db.query(
      `UPDATE farmer_email_verifications SET consumed_at = now()
        WHERE consumed_at IS NULL
          AND farmer_id = (SELECT farmer_id FROM farmer_email_verifications WHERE id = $1)`,
      [id],
    );
  },

  async setVerifiedFarmerEmail(db, farmerId, email) {
    await db.query(
      `UPDATE users SET email = $2, updated_at = now()
        WHERE id = (SELECT user_id FROM farmers WHERE id = $1)`,
      [farmerId, email],
    );
    // BR-302: the mark records WHICH address was proved; see FarmerProfileRow.verified_email.
    const res = await db.query<{ id: string }>(
      `UPDATE farmers SET email_verified_at = now(), verified_email = lower($2::text), updated_at = now()
        WHERE id = $1 RETURNING id`,
      [farmerId, email],
    );
    if (res.rows[0] === undefined) return null;
    return this.findFarmerById(db, farmerId);
  },

  async findApplicantLiveRoles(db, { userId, mobile }) {
    const result = await db.query<{ role_code: string }>(
      `SELECT DISTINCT ur.role_code
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
        WHERE u.deleted_at IS NULL
          AND (CASE WHEN $1::uuid IS NULL THEN u.mobile = $2 ELSE u.id = $1::uuid END)
          AND ur.valid_from <= now() AND (ur.valid_to IS NULL OR ur.valid_to > now())
        ORDER BY ur.role_code`,
      [userId, mobile],
    );
    return result.rows.map((row) => row.role_code);
  },

  async allocateNextTohfaFarmerId(db, year) {
    // Transactional allocation using lock to guarantee no collisions
    const prefix = `TOHFA-F-${year}-%`;
    const result = await db.query<{ next_val: string }>(
      `SELECT COALESCE(MAX(NULLIF(regexp_replace(tohfa_farmer_id, '^TOHFA-F-\\d{4}-', ''), '')::integer), 0) + 1 AS next_val
         FROM farmers
        WHERE tohfa_farmer_id LIKE $1`,
      [prefix],
    );

    const nextNumber = Number(result.rows[0]?.next_val ?? '1');
    const padded = String(nextNumber).padStart(4, '0');
    return `TOHFA-F-${year}-${padded}`;
  },
};
