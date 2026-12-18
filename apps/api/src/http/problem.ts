/**
 * RFC 9457 problem+json construction.
 *
 * There is exactly ONE way to fail a request in this codebase: throw an
 * `AppError`. The error middleware turns it into `application/problem+json`.
 * Never `res.status(400).json({ message })` — clients switch on `code`, and an
 * ad-hoc shape breaks every one of them.
 */
import { type ErrorCode, type Problem, type ProblemCode } from '@tohfa/shared-types';
import { currentTraceId } from '../logger.js';

/** Stable URI namespace for problem types. Do not change once published. */
export const PROBLEM_TYPE_BASE = 'https://docs.tohfa.in/problems';

export function problemType(code: ProblemCode): string {
  return `${PROBLEM_TYPE_BASE}/${code.toLowerCase().replace(/_/g, '-')}`;
}

export type ProblemExtensions = Pick<Problem, 'shortfall' | 'balance' | 'required'>;

export interface AppErrorOptions {
  status?: number;
  detail?: string;
  /** Field-level failures keyed by dotted path, e.g. `{ 'body.pricePerKg': [...] }`. */
  errors?: Record<string, string[]>;
  /** Extra machine-readable context clients may use, e.g. `{ ceiling: '120.00' }`. */
  meta?: Record<string, unknown>;
  /**
   * RFC 9457 extension members, serialised at the TOP LEVEL of the problem (not under `meta`).
   * Only members documented on the `Problem` schema in docs/openapi.yaml may be used
   * (today: `shortfall`, `balance`, `required` on WALLET_INSUFFICIENT, BR-192).
   */
  extensions?: ProblemExtensions;
  /** Original error, logged but never serialised to the client. */
  cause?: unknown;
}

/**
 * Default HTTP status for each domain error code. Handlers may override via
 * `options.status`, but the default should be right often enough that they
 * rarely need to.
 */
const DEFAULT_STATUS: Record<ProblemCode, number> = {
  BAD_REQUEST: 400,
  VALIDATION_FAILED: 422,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  INTERNAL: 500,

  CERT_EXPIRED: 409,
  CERT_UNVERIFIED: 409,
  CERT_MISSING: 422,
  PRICE_ABOVE_CEILING: 422,
  RETAIL_ABOVE_CEILING: 422,
  FREE_TIER_LIMIT: 402,
  COUNTER_LIMIT_REACHED: 409,
  COUNTER_OFFER_EXPIRED: 409,
  LISTING_NOT_PENDING: 409,
  LISTING_CROP_NOT_GROWN: 422,
  SELF_APPROVAL_FORBIDDEN: 403,
  WAREHOUSE_SCOPE_VIOLATION: 403,
  WAREHOUSE_REQUIRED: 422,
  WALLET_INSUFFICIENT: 402,
  CASH_LIMIT_EXCEEDED: 422,
  FISCAL_TAG_REQUIRED: 422,
  DUAL_APPROVAL_REQUIRED: 403,
  SAME_ACTOR_APPROVAL: 403,
  STOCK_UNAVAILABLE: 409,
  INSUFFICIENT_ALLOCATION: 409,
  ALLOCATION_SUM_INVALID: 422,
  CART_LOCK_EXPIRED: 410,
  SLOT_FULL: 409,
  SLOT_CUTOFF_PASSED: 409,
  OTP_INVALID: 422,
  OTP_EXPIRED: 410,
  OTP_LOCKED: 429,
  OTP_RESEND_TOO_SOON: 429,
  OTP_SMS_DELIVERY_FAILED: 502,
  OTP_PROVIDER_RATE_LIMITED: 429,
  OTP_DESTINATION_INVALID: 422,
  OTP_PROVIDER_UNAVAILABLE: 503,
  EMAIL_NOT_CONFIGURED: 503,
  EMAIL_DELIVERY_FAILED: 502,
  AUDIT_QUARTER_TAKEN: 409,
  STAFF_EMPLOYEE_ID_TAKEN: 409,
  ATTENDANCE_PAST_DAY_LOCKED: 403,
  ATTENDANCE_CORRECTION_LOCKED: 403,
  ADMIN_EMAIL_TAKEN: 409,
  SCORE_OUT_OF_RANGE: 422,
  AUDIT_INCOMPLETE: 422,
  FIELD_LOCKED: 403,
  INVALID_STATE_TRANSITION: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  WEATHER_PROVIDER_ERROR: 502,
  OAUTH_TOKEN_INVALID: 401,
  OAUTH_IDENTITY_ALREADY_LINKED: 409,
  OAUTH_LINK_TOKEN_INVALID: 401,
  DIARY_INVALID_SUB_ACTIVITY: 422,
  DIARY_NO_ACTIVE_CROP: 422,
  DIARY_MINUTES_REQUIRED: 422,
  DIARY_WORKER_HOURS_INVALID: 422,
  DIARY_WAGE_RATE_INVALID: 422,
  CROP_PLOT_ALREADY_GROWING: 409,
  LIVESTOCK_ALREADY_EXITED: 409,
  TRAINING_FULL: 409,
  SALE_PRICE_CHANGED: 409,
  SALE_STOCK_CHANGED: 409,
  WALKIN_WALLET_NOT_ALLOWED: 422,
  PAYMENT_PENDING: 409,
  PAYMENT_METHOD_DISABLED: 422,
  PAYMENT_GATEWAY_UNAVAILABLE: 503,
  PAYMENT_SIGNATURE_INVALID: 422,
  PAYMENT_AMOUNT_MISMATCH: 409,
  ORDER_PAYMENT_EXPIRED: 409,
  ORDER_NOT_AWAITING_PAYMENT: 409,
  PAYMENT_AMOUNT_INSUFFICIENT: 422,
  SALE_CHANNEL_NOT_SUPPORTED: 501,
  COUNTER_SALE_NOT_REASSIGNABLE: 409,
  ROLE_NOT_FOUND: 422,
  ZONE_NOT_RESOLVED: 422,
  ZONE_NOT_FOUND: 422,
  COMMUNITY_PLANTING_NOT_CONFIGURED: 503,
  ROLE_NOT_HELD: 403,
  PASSWORD_ALREADY_SET: 409,
  WALLET_TRANSFER_DISABLED: 403,
  WALLET_TRANSFER_LIMIT_EXCEEDED: 422,
  WALLET_TRANSFER_SELF: 422,
  APPLICATION_DOCUMENTS_NOT_VERIFIED: 409,
  APPLICATION_FMB_NOT_VERIFIED: 409,
  ROLE_LOCKED: 409,
  ROLE_GRANT_NOT_ALLOWED: 422,
  AUTHORIZATION_UNAVAILABLE: 503,
};

/** Short, stable, human-readable titles. Localisation happens client-side. */
const DEFAULT_TITLE: Record<ProblemCode, string> = {
  BAD_REQUEST: 'Malformed request',
  VALIDATION_FAILED: 'Request validation failed',
  UNAUTHENTICATED: 'Authentication required',
  FORBIDDEN: 'Not permitted',
  NOT_FOUND: 'Resource not found',
  CONFLICT: 'Conflicting request',
  PAYLOAD_TOO_LARGE: 'Request body is too large',
  RATE_LIMITED: 'Too many requests',
  INTERNAL: 'Internal server error',

  CERT_EXPIRED: 'Certification has expired',
  CERT_UNVERIFIED: 'Certification is not verified',
  CERT_MISSING: 'No qualifying certificate on file',
  PRICE_ABOVE_CEILING: 'Price exceeds the fair price ceiling',
  RETAIL_ABOVE_CEILING: 'Retail price exceeds the fair price ceiling',
  FREE_TIER_LIMIT: 'Free tier limit reached',
  COUNTER_LIMIT_REACHED: 'No counter-offer rounds remain',
  COUNTER_OFFER_EXPIRED: 'Counter-offer has expired',
  LISTING_NOT_PENDING: 'Listing is not pending review',
  LISTING_CROP_NOT_GROWN: 'Crop is not grown on your farm',
  SELF_APPROVAL_FORBIDDEN: 'You cannot approve your own submission',
  WAREHOUSE_SCOPE_VIOLATION: 'Outside your assigned scope',
  WAREHOUSE_REQUIRED: 'A warehouse assignment is required',
  WALLET_INSUFFICIENT: 'Insufficient wallet balance',
  CASH_LIMIT_EXCEEDED: 'Cash top-up cap exceeded',
  FISCAL_TAG_REQUIRED: 'Fiscal cash tag is required',
  DUAL_APPROVAL_REQUIRED: 'A second approver is required',
  SAME_ACTOR_APPROVAL: 'You cannot approve what you initiated',
  STOCK_UNAVAILABLE: 'Requested stock is unavailable',
  INSUFFICIENT_ALLOCATION: 'Channel allocation exhausted',
  ALLOCATION_SUM_INVALID: 'Allocation percentages must sum to 100',
  CART_LOCK_EXPIRED: 'Cart reservation expired',
  SLOT_FULL: 'Delivery slot is full',
  SLOT_CUTOFF_PASSED: 'Delivery slot ordering cutoff has passed',
  OTP_INVALID: 'Invalid OTP',
  OTP_EXPIRED: 'OTP has expired',
  OTP_LOCKED: 'OTP challenge is locked',
  OTP_RESEND_TOO_SOON: 'OTP resend requested too soon',
  OTP_SMS_DELIVERY_FAILED: 'Could not send OTP SMS',
  OTP_PROVIDER_RATE_LIMITED: 'Too many OTP requests for this number',
  OTP_DESTINATION_INVALID: 'This number cannot receive an OTP',
  OTP_PROVIDER_UNAVAILABLE: 'OTP verification is temporarily unavailable',
  EMAIL_NOT_CONFIGURED: 'Email delivery is not configured',
  EMAIL_DELIVERY_FAILED: 'Could not send email',
  AUDIT_QUARTER_TAKEN: 'That quarter already has an audit',
  STAFF_EMPLOYEE_ID_TAKEN: 'That employee id is already in use',
  ATTENDANCE_PAST_DAY_LOCKED: 'Attendance for a past day cannot be changed by this account',
  ATTENDANCE_CORRECTION_LOCKED: 'Recorded attendance cannot be corrected by this account',
  ADMIN_EMAIL_TAKEN: 'That email address is already in use',
  SCORE_OUT_OF_RANGE: 'Score is outside the allowed range',
  AUDIT_INCOMPLETE: 'Audit is missing category scores',
  FIELD_LOCKED: 'That field is locked',
  INVALID_STATE_TRANSITION: 'Invalid state transition',
  IDEMPOTENCY_KEY_REUSED: 'Idempotency key reused with a different body',
  WEATHER_PROVIDER_ERROR: 'Weather provider unavailable',
  OAUTH_TOKEN_INVALID: 'Social login token is invalid',
  OAUTH_IDENTITY_ALREADY_LINKED: 'Social account already linked elsewhere',
  OAUTH_LINK_TOKEN_INVALID: 'Link token is invalid or expired',
  DIARY_INVALID_SUB_ACTIVITY: 'Sub-activity does not belong to that category',
  DIARY_NO_ACTIVE_CROP: 'Plot has no actively growing crop',
  DIARY_MINUTES_REQUIRED: 'Time spent must be greater than zero',
  DIARY_WORKER_HOURS_INVALID: 'Worker hours must be greater than 0 and at most 24',
  DIARY_WAGE_RATE_INVALID: 'Wage rate must be a positive whole number of paise',
  CROP_PLOT_ALREADY_GROWING: 'Plot already has a crop in progress',
  LIVESTOCK_ALREADY_EXITED: 'Animal has already left the herd',
  TRAINING_FULL: 'Training workshop capacity reached',
  SALE_PRICE_CHANGED: 'Price changed since the quote',
  SALE_STOCK_CHANGED: 'Stock changed since the quote',
  WALKIN_WALLET_NOT_ALLOWED: 'Walk-in sales cannot be paid by wallet',
  PAYMENT_PENDING: 'Payment is not yet confirmed',
  PAYMENT_METHOD_DISABLED: 'This payment method is not available',
  PAYMENT_GATEWAY_UNAVAILABLE: 'Online payment is temporarily unavailable',
  PAYMENT_SIGNATURE_INVALID: 'Payment could not be verified',
  PAYMENT_AMOUNT_MISMATCH: 'Paid amount does not match the order total',
  ORDER_PAYMENT_EXPIRED: 'The order is no longer awaiting payment',
  ORDER_NOT_AWAITING_PAYMENT: 'The order is not awaiting payment',
  PAYMENT_AMOUNT_INSUFFICIENT: 'Amount received is less than the total',
  SALE_CHANNEL_NOT_SUPPORTED: 'Sales channel not supported yet',
  COUNTER_SALE_NOT_REASSIGNABLE: 'Counter sales cannot be moved to another warehouse',
  ROLE_NOT_FOUND: 'Role is not defined',
  ZONE_NOT_RESOLVED: 'Taluk could not be mapped to an active zone',
  ZONE_NOT_FOUND: 'Taluk could not be mapped to an active zone',
  COMMUNITY_PLANTING_NOT_CONFIGURED: 'Community planting summary is not configured',
  ROLE_NOT_HELD: 'This account does not hold that role',
  PASSWORD_ALREADY_SET: 'A password is already set for this account',
  WALLET_TRANSFER_DISABLED: 'Wallet transfers are not available',
  WALLET_TRANSFER_LIMIT_EXCEEDED: 'Wallet transfer limit exceeded',
  WALLET_TRANSFER_SELF: 'Cannot send money to your own wallet',
  APPLICATION_DOCUMENTS_NOT_VERIFIED: 'Application documents are not all verified',
  APPLICATION_FMB_NOT_VERIFIED: 'Application land boundaries are not all verified',
  ROLE_LOCKED: "This role's access cannot be edited",
  ROLE_GRANT_NOT_ALLOWED: 'That access cannot be granted to this role',
  AUTHORIZATION_UNAVAILABLE: 'Access rights could not be verified',
};

/**
 * The only error type application code should throw.
 *
 * ```ts
 * throw new AppError('PRICE_ABOVE_CEILING', {
 *   detail: 'Asking price 145.00 exceeds the 120.00 ceiling for Carrot / Grade A.',
 *   meta: { ceiling: '120.00', asking: '145.00' },
 * });
 * ```
 */
export class AppError extends Error {
  readonly code: ProblemCode;
  readonly status: number;
  readonly detail: string | undefined;
  readonly errors: Record<string, string[]> | undefined;
  readonly meta: Record<string, unknown> | undefined;
  readonly extensions: ProblemExtensions | undefined;

  constructor(code: ProblemCode, options: AppErrorOptions = {}) {
    super(options.detail ?? DEFAULT_TITLE[code]);
    this.name = 'AppError';
    this.code = code;
    this.status = options.status ?? DEFAULT_STATUS[code];
    this.detail = options.detail;
    this.errors = options.errors;
    this.meta = options.meta;
    this.extensions = options.extensions;
    if (options.cause !== undefined) {
      // `cause` is standard on Error in ES2022 but not in the lib typings path
      // we use, so assign it explicitly.
      Object.defineProperty(this, 'cause', { value: options.cause, enumerable: false });
    }
    Error.captureStackTrace?.(this, AppError);
  }

  /** Convenience for the very common domain-error case. */
  static domain(code: ErrorCode, options: AppErrorOptions = {}): AppError {
    return new AppError(code, options);
  }

  toProblem(instance?: string): Problem {
    const traceId = currentTraceId();
    return {
      type: problemType(this.code),
      title: DEFAULT_TITLE[this.code],
      status: this.status,
      code: this.code,
      ...(this.detail === undefined ? {} : { detail: this.detail }),
      ...(instance === undefined ? {} : { instance }),
      ...(this.errors === undefined ? {} : { errors: this.errors }),
      ...(this.extensions ?? {}),
      ...(this.meta === undefined ? {} : { meta: this.meta }),
      ...(traceId === undefined ? {} : { traceId }),
    };
  }
}

/** Build a Problem for something that is not an AppError (last-resort 500). */
export function internalProblem(instance?: string): Problem {
  const traceId = currentTraceId();
  return {
    type: problemType('INTERNAL'),
    title: DEFAULT_TITLE.INTERNAL,
    status: 500,
    code: 'INTERNAL',
    ...(instance === undefined ? {} : { instance }),
    ...(traceId === undefined ? {} : { traceId }),
  };
}

export const notFound = (detail?: string): AppError =>
  new AppError('NOT_FOUND', detail === undefined ? {} : { detail });

export const forbidden = (detail?: string): AppError =>
  new AppError('FORBIDDEN', detail === undefined ? {} : { detail });

export const unauthenticated = (detail?: string): AppError =>
  new AppError('UNAUTHENTICATED', detail === undefined ? {} : { detail });
