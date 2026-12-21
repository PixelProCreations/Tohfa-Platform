import { z } from 'zod';

/** Matches `Money` in docs/openapi.yaml; positive-only checks happen in the service. */
const moneySchema = z.string().regex(/^[0-9]{1,10}(\.[0-9]{1,2})?$/);
/** E.164, same rule as users_mobile_e164_chk (0002). */
const mobileSchema = z.string().regex(/^\+[1-9][0-9]{7,14}$/);

/**
 * BR-327a: the public wallet ID. 'TOHFA' + 9 digits; the 9th digit is the Luhn check digit of the
 * first 8 (migration 0266 `app_new_wallet_code()`), so one mistyped or two swapped digits are
 * caught here as a 422 instead of reaching the lookup (and its rate limit).
 */
export const WALLET_CODE_RE = /^TOHFA[0-9]{9}$/;

export function isValidWalletCode(code: string): boolean {
  if (!WALLET_CODE_RE.test(code)) return false;
  const digits = code.slice(5);
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

const walletCodeSchema = z
  .string()
  .regex(WALLET_CODE_RE, { message: 'Must be a TOHFA wallet ID: TOHFA followed by 9 digits.' })
  .refine(isValidWalletCode, { message: 'This wallet ID is not valid. Check the digits.' });

/** BR-327b: exactly one recipient identifier, reported on the body path the client sent. */
function exactlyOne(a: string, b: string) {
  return (v: Record<string, unknown>, ctx: z.RefinementCtx): void => {
    const n = (v[a] !== undefined ? 1 : 0) + (v[b] !== undefined ? 1 : 0);
    if (n !== 1) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [a], message: `Send exactly one of ${a} or ${b}.` });
    }
  };
}

/** BR-150g lookup by mobile, or BR-327 lookup by wallet ID: exactly one. */
export const transferLookupBody = z
  .object({ mobile: mobileSchema.optional(), walletCode: walletCodeSchema.optional() })
  .strict()
  .superRefine(exactlyOne('mobile', 'walletCode'));
export type TransferLookupBody = z.infer<typeof transferLookupBody>;

/**
 * Lookup / create counterparty. BR-150g: `displayName` is the MASKED name (`maskName`, e.g. "B*** K***")
 * everywhere a customer sees it (lookup, create, history). The mobile is always masked too: the
 * caller never learns a number they did not type. Admins read the full name through the admin list.
 */
export const transferRecipientSchema = z
  .object({
    displayName: z.string(),
    mobileMasked: z.string(),
  })
  .strict();
export type TransferRecipient = z.infer<typeof transferRecipientSchema>;

/** BR-327: GET /wallets/me/transfers/config, everything the app needs to enable "Send Money". */
export const transferConfigResponse = z
  .object({
    minAmount: z.string().regex(/^[0-9]{1,10}\.[0-9]{2}$/),
    maxPerTxn: z.string().regex(/^[0-9]{1,10}\.[0-9]{2}$/),
    fee: z.string().regex(/^[0-9]{1,10}\.[0-9]{2}$/),
    otpRequired: z.boolean(),
    noteMaxLength: z.number().int().positive(),
  })
  .strict();
export type TransferConfigResponse = z.infer<typeof transferConfigResponse>;

/** BR-327: GET /wallets/me/transfers/recipients. */
export const recentRecipientsQuery = z
  .object({ limit: z.coerce.number().int().min(1).max(50).default(20) })
  .strict();
export type RecentRecipientsQuery = z.infer<typeof recentRecipientsQuery>;

export const recentRecipientSchema = z
  .object({
    displayName: z.string(),
    /** E.164: only ever a number the CALLER sent money to (BR-327). */
    mobile: mobileSchema,
    walletCode: z.string().regex(WALLET_CODE_RE),
  })
  .strict();
export const recentRecipientsResponse = z.object({ items: z.array(recentRecipientSchema) }).strict();
export type RecentRecipientsResponse = z.infer<typeof recentRecipientsResponse>;

/** BR-327: POST /wallets/me/transfers/otp, the recipient and amount the OTP is bound to. */
export const transferOtpBody = z
  .object({
    recipientMobile: mobileSchema.optional(),
    recipientWalletCode: walletCodeSchema.optional(),
    amount: moneySchema,
  })
  .strict()
  .superRefine(exactlyOne('recipientMobile', 'recipientWalletCode'));
export type TransferOtpBody = z.infer<typeof transferOtpBody>;

export const transferOtpResponse = z
  .object({
    otpRequired: z.boolean(),
    challengeId: z.string().nullable(),
    expiresAt: z.string().nullable(),
    resendAvailableAt: z.string().nullable(),
    attemptsRemaining: z.number().int().nullable(),
    amount: moneySchema,
    fee: moneySchema,
    total: moneySchema,
    /** Only under the local provider over the mock SMS transport, exactly like the auth OTPs. */
    _mockCode: z.string().optional(),
  })
  .strict();
export type TransferOtpResponse = z.infer<typeof transferOtpResponse>;

export const TRANSFER_NOTE_MAX = 100;

/**
 * BR-150k: the note is shown to the recipient, so it is plain text only. Control, zero-width and
 * bidi-override characters and angle brackets are removed, whitespace runs collapse to one space,
 * and a note that is empty after that is treated as absent.
 */
export function sanitizeTransferNote(raw: string): string | undefined {
  const cleaned = raw
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length === 0 ? undefined : cleaned;
}

export const createTransferBody = z
  .object({
    recipientMobile: mobileSchema.optional(),
    recipientWalletCode: walletCodeSchema.optional(),
    amount: moneySchema,
    // Sanitising only ever shortens, so the 100-char limit holds before and after.
    note: z.string().max(TRANSFER_NOTE_MAX).transform(sanitizeTransferNote).optional(),
    /** BR-327: required while system_config wallet.transfer_otp_required is true. */
    otp: z
      .object({ challengeId: z.string().uuid(), code: z.string().regex(/^[0-9]{4,8}$/) })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine(exactlyOne('recipientMobile', 'recipientWalletCode'));
export type CreateTransferBody = z.infer<typeof createTransferBody>;

export const walletTransferSchema = z
  .object({
    id: z.string().uuid(),
    direction: z.enum(['SENT', 'RECEIVED']),
    amount: moneySchema,
    counterparty: transferRecipientSchema,
    note: z.string().nullable(),
    status: z.literal('COMPLETED'),
    createdAt: z.string(),
  })
  .strict();
export type WalletTransfer = z.infer<typeof walletTransferSchema>;

/** POST response: the transfer plus the sender's balance after the debit. */
export const createTransferResponse = walletTransferSchema
  .extend({
    balanceAfter: moneySchema,
    /** BR-327 / BR-197: display code of the sender's debit ledger row. */
    txnCode: z.string(),
    /** BR-327: fee from system_config; the debit is exactly total = amount + fee. */
    fee: moneySchema,
    total: moneySchema,
  })
  .strict();
export type CreateTransferResponse = z.infer<typeof createTransferResponse>;

export const listTransfersQuery = z
  .object({
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export type ListTransfersQuery = z.infer<typeof listTransfersQuery>;

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** GET /admin/wallet-transfers (BR-150l). Dates are inclusive Asia/Kolkata calendar days. */
export const adminListTransfersQuery = z
  .object({
    customerId: z.string().uuid().optional(),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    minAmount: moneySchema.optional(),
    maxAmount: moneySchema.optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export type AdminListTransfersQuery = z.infer<typeof adminListTransfersQuery>;

const adminTransferPartySchema = z
  .object({ customerId: z.string().uuid(), fullName: z.string(), mobile: z.string() })
  .strict();

export const adminWalletTransferSchema = z
  .object({
    id: z.string().uuid(),
    amount: moneySchema,
    note: z.string().nullable(),
    status: z.literal('COMPLETED'),
    createdAt: z.string(),
    sender: adminTransferPartySchema,
    recipient: adminTransferPartySchema,
    debitTxnId: z.string().uuid(),
    creditTxnId: z.string().uuid(),
  })
  .strict();
export type AdminWalletTransfer = z.infer<typeof adminWalletTransferSchema>;

export const adminListTransfersResponse = z
  .object({
    items: z.array(adminWalletTransferSchema),
    page: z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() }).strict(),
  })
  .strict();
export type AdminListTransfersResponse = z.infer<typeof adminListTransfersResponse>;

export const listTransfersResponse = z
  .object({
    items: z.array(walletTransferSchema),
    page: z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() }).strict(),
  })
  .strict();
export type ListTransfersResponse = z.infer<typeof listTransfersResponse>;
