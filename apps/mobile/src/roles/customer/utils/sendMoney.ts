/**
 * BR-316 "Send Money" (owner Figma designs 2026-12-17): the pure rules behind the screen, so they
 * can be tested in plain Node. Money goes through integer paise (@tohfa/shared-types), never
 * floats. The limits and the fee come from GET /wallets/me/transfers/config (system_config); the
 * server re-checks everything, these rules only decide what the screen enables and shows.
 */
import { add, compare, type Money } from '@tohfa/shared-types';
import { checkAmount, formatInr, normalizeIndianMobile } from '../api/walletMoney';

export type RecipientMode = 'mobile' | 'wallet';

/** `GET /wallets/me/transfers/config`. */
export interface TransferConfig {
  minAmount: Money;
  maxPerTxn: Money;
  fee: Money;
  otpRequired: boolean;
  noteMaxLength: number;
}

// ── Display ───────────────────────────────────────────────────────────────────

/** "Ramesh Kumar" -> "RK"; one part -> one letter; blank -> "". */
export function initialsOf(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  const first = parts[0]!.charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1]!.charAt(0) : '';
  return `${first}${last}`.toUpperCase();
}

/** Pastel avatar families, in the order the "Search person" list cycles through them. */
export const AVATAR_TONES = ['green', 'orange', 'pink', 'blue', 'teal'] as const;
export type AvatarTone = (typeof AVATAR_TONES)[number];

export function avatarToneFor(index: number): AvatarTone {
  return AVATAR_TONES[((index % AVATAR_TONES.length) + AVATAR_TONES.length) % AVATAR_TONES.length]!;
}

/** "+919876543210" -> "+91 98765 43210"; anything else is returned unchanged. */
export function formatIndianMobile(e164: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return m === null ? e164 : `+91 ${m[1]} ${m[2]}`;
}

/** The small grey line on the resolved-recipient card. */
export function recipientDetailLine(r: { mode: RecipientMode; mobile?: string | undefined; walletCode?: string | undefined }):
  | { text: string }
  | { key: 'customer.wallet.send.walletLine'; params: { code: string } } {
  if (r.mode === 'wallet') return { key: 'customer.wallet.send.walletLine', params: { code: r.walletCode ?? '' } };
  return { text: formatIndianMobile(r.mobile ?? '') };
}

// ── Wallet ID ─────────────────────────────────────────────────────────────────

const WALLET_CODE_RE = /^TOHFA[0-9]{9}$/;

/** Same rule as the API (BR-316a): TOHFA + 9 digits, the last a Luhn check digit of the first 8. */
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

/** Upper-case, drop spaces and separators, at most 14 characters (the length of a wallet ID). */
export function normalizeWalletCodeInput(text: string): string {
  return text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 14);
}

/** The lookup body for a complete, valid entry, or null (no request is made). */
export function lookupIdentifier(mode: RecipientMode, input: string): { mobile: string } | { walletCode: string } | null {
  if (mode === 'mobile') {
    const mobile = normalizeIndianMobile(input);
    return mobile === null ? null : { mobile };
  }
  const code = normalizeWalletCodeInput(input);
  return isValidWalletCode(code) ? { walletCode: code } : null;
}

// ── Amount and button ─────────────────────────────────────────────────────────

export type SendAmountCheck =
  | { ok: true; amount: Money; fee: Money; total: Money }
  | { ok: false; reason: 'empty' | 'invalid' | 'below_min' | 'above_max' | 'exceeds_balance' | 'no_config' };

/** Amount within [minAmount, maxPerTxn] and amount + fee not above the balance (all in paise). */
export function checkSendAmount(text: string, config: TransferConfig | null | undefined, balance: string | null | undefined): SendAmountCheck {
  const basic = checkAmount(text, config ? { min: config.minAmount, max: config.maxPerTxn } : null);
  if (!basic.ok) return basic;
  if (!config) return { ok: false, reason: 'no_config' };
  const total = add(basic.amount, config.fee);
  if (balance !== null && balance !== undefined && compare(total, balance as Money) > 0) {
    return { ok: false, reason: 'exceeds_balance' };
  }
  return { ok: true, amount: basic.amount, fee: config.fee, total };
}

export function canSendMoney(s: { recipientResolved: boolean; amount: SendAmountCheck; busy: boolean }): boolean {
  return s.recipientResolved && s.amount.ok && !s.busy;
}

/** Eye icon: the OTP is hidden (secure) by default; each press flips it. */
export function toggleOtpVisibility(secure: boolean): boolean {
  return !secure;
}

// ── Payloads ──────────────────────────────────────────────────────────────────

export type TransferTarget = { recipientMobile: string } | { recipientWalletCode: string };

/** Exactly one identifier, chosen by the mode the user sent with (null when it is missing). */
export function buildTransferTarget(r: { mode: RecipientMode; mobile?: string | undefined; walletCode?: string | undefined }): TransferTarget | null {
  if (r.mode === 'mobile') return r.mobile ? { recipientMobile: r.mobile } : null;
  return r.walletCode ? { recipientWalletCode: r.walletCode } : null;
}

/** "₹ 500.00 has been sent to / Ramesh Kumar / (+91 98765 43210)." pieces. */
export function successMessage(
  created: { amount: Money; displayName: string },
  r: { mode: RecipientMode; mobile?: string | undefined; walletCode?: string | undefined },
): { amount: string; name: string; contact: string } {
  return {
    amount: formatInr(created.amount),
    name: created.displayName,
    contact: r.mode === 'wallet' ? (r.walletCode ?? '') : formatIndianMobile(r.mobile ?? ''),
  };
}

// ── Search person ─────────────────────────────────────────────────────────────

export interface RecentRecipient {
  displayName: string;
  mobile: string;
  walletCode: string;
}

/** Name contains the text (any case), or the typed digits appear in the mobile or the wallet ID. */
export function filterRecipients<T extends RecentRecipient>(people: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...people];
  const digits = q.replace(/\D/g, '');
  return people.filter((p) =>
    p.displayName.toLowerCase().includes(q)
    || (digits.length > 0 && (p.mobile.replace(/\D/g, '').includes(digits) || p.walletCode.includes(digits))),
  );
}
