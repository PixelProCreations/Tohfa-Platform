/**
 * Error contract shared by the API and all three clients.
 *
 * Every failure the API returns carries a stable machine-readable `code` from
 * the `ErrorCode` union below. Clients switch on `code` — never on `title` or
 * `detail`, which are human-facing and localisable.
 *
 * The wire format is RFC 9457 `application/problem+json`.
 *
 * CODE NAMES ARE NOT FREE CHOICE: every code named in a `docs/rules.md` test
 * contract (`code: X`) must exist here under exactly that name. `pnpm spec:drift`
 * checks the OpenAPI side of the same contract.
 */

export const ErrorCode = {
  /** The farm's certification lapsed; listing/sale under that claim is blocked. */
  CERT_EXPIRED: 'CERT_EXPIRED',
  /** Certificate document exists but has not been verified by an admin. */
  CERT_UNVERIFIED: 'CERT_UNVERIFIED',
  /** The farmer has no certificate that could qualify: none on file, or only rejected ones (BR-02). */
  CERT_MISSING: 'CERT_MISSING',
  /** Asking price exceeds the Super-Admin-set fair price ceiling for the crop. */
  PRICE_ABOVE_CEILING: 'PRICE_ABOVE_CEILING',
  /** Customer-facing retail price exceeds the ceiling for that crop + grade. */
  RETAIL_ABOVE_CEILING: 'RETAIL_ABOVE_CEILING',
  /** Actor is on the free tier and hit the listing/order quota. */
  FREE_TIER_LIMIT: 'FREE_TIER_LIMIT',
  /** No counter-offer rounds remain for this listing. */
  COUNTER_LIMIT_REACHED: 'COUNTER_LIMIT_REACHED',
  /** The counter-offer's response window has passed. */
  COUNTER_OFFER_EXPIRED: 'COUNTER_OFFER_EXPIRED',
  /** Listing is not in PENDING, so it cannot be approved/rejected/countered. */
  LISTING_NOT_PENDING: 'LISTING_NOT_PENDING',
  /** The farmer has no GROWING or HARVESTED planting of the crop they tried to list (BR-253). */
  LISTING_CROP_NOT_GROWN: 'LISTING_CROP_NOT_GROWN',
  /** An actor tried to approve their own submission (auto-route instead). */
  SELF_APPROVAL_FORBIDDEN: 'SELF_APPROVAL_FORBIDDEN',
  /** Actor attempted to act outside their assigned warehouse/zone scope. */
  WAREHOUSE_SCOPE_VIOLATION: 'WAREHOUSE_SCOPE_VIOLATION',
  /** A warehouse-scoped role was created or used without a warehouse id. */
  WAREHOUSE_REQUIRED: 'WAREHOUSE_REQUIRED',
  /** Wallet balance is below the requested debit. */
  WALLET_INSUFFICIENT: 'WALLET_INSUFFICIENT',
  /** Cash top-up would breach the per-transaction cash ceiling. */
  CASH_LIMIT_EXCEEDED: 'CASH_LIMIT_EXCEEDED',
  /** A cash top-up was submitted without its fiscal cash tag. */
  FISCAL_TAG_REQUIRED: 'FISCAL_TAG_REQUIRED',
  /** Amount crosses the threshold requiring a second, different approver. */
  DUAL_APPROVAL_REQUIRED: 'DUAL_APPROVAL_REQUIRED',
  /** The approver of a payout is also its initiator. */
  SAME_ACTOR_APPROVAL: 'SAME_ACTOR_APPROVAL',
  /** Taluk cannot be mapped to a known warehouse zone (BR-143 / BR-19). */
  ZONE_NOT_RESOLVED: 'ZONE_NOT_RESOLVED',
  ZONE_NOT_FOUND: 'ZONE_NOT_FOUND',
  /** Requested quantity is not physically available in the batch. */
  STOCK_UNAVAILABLE: 'STOCK_UNAVAILABLE',
  /** Requested quantity exceeds the channel's allocation percentage. */
  INSUFFICIENT_ALLOCATION: 'INSUFFICIENT_ALLOCATION',
  /** Saved channel allocation percentages do not sum to exactly 100. */
  ALLOCATION_SUM_INVALID: 'ALLOCATION_SUM_INVALID',
  /** The cart's stock reservation lock lapsed before checkout completed. */
  CART_LOCK_EXPIRED: 'CART_LOCK_EXPIRED',
  /** The chosen delivery slot is fully booked or switched off (BR-201). */
  SLOT_FULL: 'SLOT_FULL',
  /** The slot's order cutoff (start minus delivery_slot_cutoff_minutes) has passed (BR-210). */
  SLOT_CUTOFF_PASSED: 'SLOT_CUTOFF_PASSED',
  /** The supplied OTP did not match the challenge. */
  OTP_INVALID: 'OTP_INVALID',
  /** The OTP challenge is past its validity window. */
  OTP_EXPIRED: 'OTP_EXPIRED',
  /** Three failed attempts; the challenge is locked and a new one is required. */
  OTP_LOCKED: 'OTP_LOCKED',
  /** A resend was requested inside the 60-second window. */
  OTP_RESEND_TOO_SOON: 'OTP_RESEND_TOO_SOON',
  /** The configured SMS provider rejected or failed to dispatch the OTP. */
  OTP_SMS_DELIVERY_FAILED: 'OTP_SMS_DELIVERY_FAILED',
  /** The OTP provider (Twilio Verify) refused: too many sends or checks for this number (BR-225). HTTP 429. */
  OTP_PROVIDER_RATE_LIMITED: 'OTP_PROVIDER_RATE_LIMITED',
  /** The OTP provider cannot deliver an SMS to this number (invalid, landline or not a mobile) (BR-225). HTTP 422. */
  OTP_DESTINATION_INVALID: 'OTP_DESTINATION_INVALID',
  /** The OTP provider could not be reached to verify a code; nothing was consumed (BR-225). HTTP 503. */
  OTP_PROVIDER_UNAVAILABLE: 'OTP_PROVIDER_UNAVAILABLE',
  /** No email transport is configured, so an email cannot be sent. */
  EMAIL_NOT_CONFIGURED: 'EMAIL_NOT_CONFIGURED',
  /** The email transport rejected or failed to deliver the message. */
  EMAIL_DELIVERY_FAILED: 'EMAIL_DELIVERY_FAILED',
  /** A second audit was scheduled for a quarter that already has one. */
  AUDIT_QUARTER_TAKEN: 'AUDIT_QUARTER_TAKEN',
  /** Another ACTIVE warehouse staff member already holds that employee id, case-insensitively (BR-295). */
  STAFF_EMPLOYEE_ID_TAKEN: 'STAFF_EMPLOYEE_ID_TAKEN',
  /**
   * Staff attendance for a day before today (Asia/Kolkata) was marked or corrected by an actor without
   * `admin.staff.attendance.correct` (a Sub Warehouse Admin marks today only; BR-84q).
   */
  ATTENDANCE_PAST_DAY_LOCKED: 'ATTENDANCE_PAST_DAY_LOCKED',
  /**
   * A staff attendance mark would change an already-recorded fact of the day (its status, or a check-in,
   * check-out or note already set) and the actor lacks `admin.staff.attendance.correct`; a first mark and
   * filling in a missing time stay allowed (a Sub Warehouse Admin cannot correct attendance; BR-84t).
   */
  ATTENDANCE_CORRECTION_LOCKED: 'ATTENDANCE_CORRECTION_LOCKED',
  /** Another live user account already holds that email address, case-insensitively (BR-297). */
  ADMIN_EMAIL_TAKEN: 'ADMIN_EMAIL_TAKEN',
  /** A rating/audit category score falls outside its allowed range. */
  SCORE_OUT_OF_RANGE: 'SCORE_OUT_OF_RANGE',
  /** An audit cannot be completed: one or more of the 10 category scores is missing (BR-06). */
  AUDIT_INCOMPLETE: 'AUDIT_INCOMPLETE',
  /** A field only a Super Admin may change (Aadhaar, mobile) was submitted. */
  FIELD_LOCKED: 'FIELD_LOCKED',
  /** Requested state transition is not legal from the current state. */
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  /** Idempotency-Key seen before with a different request body. */
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
  /** The upstream weather provider was unreachable, misconfigured or returned an unusable response. */
  WEATHER_PROVIDER_ERROR: 'WEATHER_PROVIDER_ERROR',
  /** Google/Facebook rejected, could not verify, or returned an unusable token (BR-39). */
  OAUTH_TOKEN_INVALID: 'OAUTH_TOKEN_INVALID',
  /** That provider identity is already linked to a different TOHFA account (BR-39). */
  OAUTH_IDENTITY_ALREADY_LINKED: 'OAUTH_IDENTITY_ALREADY_LINKED',
  /** The `linkToken` passed to `/auth/otp/verify` is expired, malformed or tampered with (BR-39). */
  OAUTH_LINK_TOKEN_INVALID: 'OAUTH_LINK_TOKEN_INVALID',
  /** The sub-activity does not belong to the given activity category (BR-42). */
  DIARY_INVALID_SUB_ACTIVITY: 'DIARY_INVALID_SUB_ACTIVITY',
  /** The plot has no farm_crops row in status GROWING (BR-42). */
  DIARY_NO_ACTIVE_CROP: 'DIARY_NO_ACTIVE_CROP',
  /** Diary entry time-spent minutes is missing or not greater than zero (BR-42). */
  DIARY_MINUTES_REQUIRED: 'DIARY_MINUTES_REQUIRED',
  /** A diary workforce entry's hoursWorked is not greater than 0 and at most 24 (BR-44). */
  DIARY_WORKER_HOURS_INVALID: 'DIARY_WORKER_HOURS_INVALID',
  /** A diary workforce entry's wageRatePaise is not a positive integer number of paise (BR-44). */
  DIARY_WAGE_RATE_INVALID: 'DIARY_WAGE_RATE_INVALID',
  /** The plot already has another live crop in status GROWING (BR-46). */
  CROP_PLOT_ALREADY_GROWING: 'CROP_PLOT_ALREADY_GROWING',
  /** The animal already has a lifecycle event recorded; it cannot leave the herd twice (BR-47). */
  LIVESTOCK_ALREADY_EXITED: 'LIVESTOCK_ALREADY_EXITED',
  /** The training workshop has reached full capacity (BR-59). */
  TRAINING_FULL: 'TRAINING_FULL',
  /** A sale line's price differs from the quote the client echoed back; re-quote and confirm (BR-89). */
  SALE_PRICE_CHANGED: 'SALE_PRICE_CHANGED',
  /** Stock (or the LIVE_MARKET allocation) fell below a sale line's quantity since the quote (BR-89, BR-95). */
  SALE_STOCK_CHANGED: 'SALE_STOCK_CHANGED',
  /** A walk-in sale (no customer record) tried to pay by WALLET (BR-86). */
  WALKIN_WALLET_NOT_ALLOWED: 'WALKIN_WALLET_NOT_ALLOWED',
  /** The sale's UPI payment is not yet confirmed, so this action is not allowed (BR-94). */
  PAYMENT_PENDING: 'PAYMENT_PENDING',
  /** CASH amount received is below the sale total (BR-94). */
  PAYMENT_AMOUNT_INSUFFICIENT: 'PAYMENT_AMOUNT_INSUFFICIENT',
  /** Customer checkout named a payment method that is switched off (CASH, BR-307). HTTP 422. */
  PAYMENT_METHOD_DISABLED: 'PAYMENT_METHOD_DISABLED',
  /** The payment gateway is not configured or did not answer, so a gateway checkout cannot start (BR-304). HTTP 503. */
  PAYMENT_GATEWAY_UNAVAILABLE: 'PAYMENT_GATEWAY_UNAVAILABLE',
  /** The Razorpay checkout signature does not verify for this order's gateway order (BR-305). HTTP 422. */
  PAYMENT_SIGNATURE_INVALID: 'PAYMENT_SIGNATURE_INVALID',
  /** The captured gateway amount differs from the order's server total (BR-305). HTTP 409. */
  PAYMENT_AMOUNT_MISMATCH: 'PAYMENT_AMOUNT_MISMATCH',
  /** The order was cancelled (payment window passed, or stock gone) before the payment was confirmed; a capture is marked REFUND_DUE (BR-305, BR-306). HTTP 409. */
  ORDER_PAYMENT_EXPIRED: 'ORDER_PAYMENT_EXPIRED',
  /** The order is not a gateway order awaiting payment, so it cannot be verified or payment-cancelled (BR-306). HTTP 409. */
  ORDER_NOT_AWAITING_PAYMENT: 'ORDER_NOT_AWAITING_PAYMENT',
  /** HORECA/B2B sale creation is not available in Track 1 — HTTP 501 (BR-13, BR-85). */
  SALE_CHANNEL_NOT_SUPPORTED: 'SALE_CHANNEL_NOT_SUPPORTED',
  /** A DIRECT/MARKET counter sale is bound to the warehouse that made it and cannot be reassigned (BR-85i). HTTP 409. */
  COUNTER_SALE_NOT_REASSIGNABLE: 'COUNTER_SALE_NOT_REASSIGNABLE',
  /** The requested role code is not defined in docs/rbac.json, so it cannot be assigned. HTTP 422. */
  ROLE_NOT_FOUND: 'ROLE_NOT_FOUND',
  /** The community planting summary's minimum group size (system_config.community_planting_min_farmers) is missing or unusable; there is no fallback (BR-136). HTTP 503. */
  COMMUNITY_PLANTING_NOT_CONFIGURED: 'COMMUNITY_PLANTING_NOT_CONFIGURED',
  /** POST /auth/switch-role named a role the signed-in account does not hold (BR-262; FARMER needs a live farmers row). HTTP 403. */
  ROLE_NOT_HELD: 'ROLE_NOT_HELD',
  /** POST /auth/me/set-password only sets a FIRST password; this account already has one (BR-142). HTTP 409. */
  PASSWORD_ALREADY_SET: 'PASSWORD_ALREADY_SET',
  /** Customer-to-customer wallet transfers are switched off (system_config wallet_transfer.enabled, BR-150). HTTP 403. */
  WALLET_TRANSFER_DISABLED: 'WALLET_TRANSFER_DISABLED',
  /** A wallet transfer breaks the per-transfer minimum/maximum or the sender's daily maximum (BR-150). HTTP 422. */
  WALLET_TRANSFER_LIMIT_EXCEEDED: 'WALLET_TRANSFER_LIMIT_EXCEEDED',
  /** A customer tried to send wallet money to themselves (BR-150). HTTP 422. */
  WALLET_TRANSFER_SELF: 'WALLET_TRANSFER_SELF',
  /** A farmer application cannot advance or be approved: a required document (ID_PROOF, FARM_DOC) is missing or not VERIFIED, or a document is REJECTED (BR-214). HTTP 409; `meta.blockers` names each one. */
  APPLICATION_DOCUMENTS_NOT_VERIFIED: 'APPLICATION_DOCUMENTS_NOT_VERIFIED',
  /** A farmer application cannot be approved: a land location's FMB review is not VERIFIED (BR-214, BR-216). HTTP 409; `meta.blockers` names each one. */
  APPLICATION_FMB_NOT_VERIFIED: 'APPLICATION_FMB_NOT_VERIFIED',
  /** The role's grants cannot be edited in-app: SUPER_ADMIN (no lockout, no self-raise), FARMER and CUSTOMER (BR-16, BR-36) (BR-300). HTTP 409. */
  ROLE_LOCKED: 'ROLE_LOCKED',
  /** A requested grant is over the BR-300 privilege ceiling (Super-Admin-only permission, new or dropped `conditional`, a scope no role holds, a warehouse/zone role raised to `all`). HTTP 422; `meta.violations` names each one. */
  ROLE_GRANT_NOT_ALLOWED: 'ROLE_GRANT_NOT_ALLOWED',
  /** The in-app grant overrides could not be verified, so the request is refused rather than authorised against possibly stale grants (BR-300, fail closed). HTTP 503. */
  AUTHORIZATION_UNAVAILABLE: 'AUTHORIZATION_UNAVAILABLE',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/**
 * Transport-level codes that are not domain rules. Kept as a named union so
 * `docs/openapi.yaml`'s `Problem` description can be checked against this file
 * by `pnpm spec:drift`.
 */
export const GenericProblemCode = {
  BAD_REQUEST: 'BAD_REQUEST',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  /** The request body exceeds the configured size limit (HTTP 413). */
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL: 'INTERNAL',
} as const;

export type GenericProblemCode = (typeof GenericProblemCode)[keyof typeof GenericProblemCode];

export const errorCodeValues: readonly ErrorCode[] = Object.values(ErrorCode);

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ErrorCode, value);
}

/**
 * RFC 9457 problem detail, plus TOHFA extensions.
 *
 * `type`     stable URI identifying the problem class.
 * `title`    short, human readable, does not change per occurrence.
 * `status`   HTTP status code, duplicated in the body on purpose.
 * `detail`   occurrence-specific explanation. Safe to show to staff, not
 *            necessarily to end users.
 * `instance` the request path that produced it.
 * `code`     TOHFA machine code — THE field clients branch on.
 * `errors`   field-level validation failures, keyed by dotted JSON pointer.
 * `traceId`  correlation id, echoed from the `x-correlation-id` header.
 */
export interface Problem {
  type: string;
  title: string;
  status: number;
  code: ErrorCode | GenericProblemCode;
  detail?: string;
  instance?: string;
  errors?: Record<string, string[]>;
  traceId?: string;
  /** Extra, problem-specific context (e.g. `{ ceilingPaise: 12000 }`). */
  meta?: Record<string, unknown>;
  /** WALLET_INSUFFICIENT only (BR-192): required - balance, as a decimal money string. */
  shortfall?: string;
  /** WALLET_INSUFFICIENT only: the wallet balance when the debit was refused. */
  balance?: string;
  /** WALLET_INSUFFICIENT only: the amount the debit needed. */
  required?: string;
}

export type ProblemCode = Problem['code'];
