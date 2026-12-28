/** Daily cash close (BR-74), the wallet customer lookup, top-up history and flagged wallets, as mobile's wallet screens. */
import { dayAndTime, orDash } from '../audits/audits-dates.logic';
import { moneyString, moneyText, paiseOf, parseRupeesToPaise } from './finance-money.logic';
import type { Tone } from './finance-reports.logic';
import { ft } from './finance.strings';
import type { CashCloseCreateDto, FlaggedWalletDto, WalletTxnDto } from './finance.types';

export interface CashCloseForm {
  date: string;
  counted: string;
  note: string;
  warehouseId: string;
}

/** The POST /admin/finance/cash-close body, or null when the count cannot be read or no warehouse is picked. */
export function cashCloseBody(form: CashCloseForm): CashCloseCreateDto | null {
  const counted = parseRupeesToPaise(form.counted);
  if (counted === null || form.warehouseId === '') return null;
  const note = form.note.trim();
  return { date: form.date, warehouseId: form.warehouseId, countedCash: moneyString(counted), ...(note === '' ? {} : { note }) };
}

/** Counted minus expected, in paise. A preview only: the server computes the stored difference. */
export function cashDifference(counted: string, expected: string): number | null {
  const a = parseRupeesToPaise(counted);
  const b = paiseOf(expected);
  return a === null || b === null ? null : a - b;
}

const MOBILE_RE = /^\+?[0-9]{10,15}$/;
/** Digits only: a mobile number still being typed, not a code. */
const PARTIAL_MOBILE_RE = /^\+?[0-9]*$/;
const CODE_MIN = 2;
const CODE_MAX = 40;

/** An exact mobile number or an exact customer code; null asks nothing (the endpoint searches neither part). */
export function lookupQuery(text: string): { mobile: string } | { code: string } | null {
  const trimmed = text.trim();
  const compact = trimmed.replace(/[\s-]/g, '');
  if (MOBILE_RE.test(compact)) return { mobile: compact };
  if (PARTIAL_MOBILE_RE.test(compact) || trimmed.length < CODE_MIN || trimmed.length > CODE_MAX) return null;
  return { code: trimmed };
}

export interface TopUpRow {
  id: string;
  code: string;
  customer: string;
  tag: string;
  amount: string;
  when: string;
  warehouseId: string | null;
}

export function topUpRow(dto: WalletTxnDto): TopUpRow {
  return {
    id: dto.id,
    code: dto.txnCode,
    customer: orDash(dto.customerName),
    tag: orDash(dto.fiscalCashTag),
    amount: moneyText(dto.amount),
    when: dayAndTime(dto.performedAt),
    warehouseId: dto.warehouseId,
  };
}

export const ATTENTION_CATEGORIES = ['all', 'pending', 'failed', 'fiscal', 'reconciliation'] as const;
export type AttentionCategory = (typeof ATTENTION_CATEGORIES)[number];

export interface AttentionCard {
  id: string;
  category: Exclude<AttentionCategory, 'all'>;
  badge: string;
  tone: Tone;
  title: string;
  customer: string;
  amount: string;
  recent: string;
  description: string;
  diagnostics: string;
}

const FLAG_CATEGORY = {
  NEGATIVE_BALANCE: 'failed',
  FROZEN: 'pending',
  UNUSUAL_ACTIVITY: 'fiscal',
  PENDING_RECONCILIATION: 'reconciliation',
} as const;
type KnownFlag = keyof typeof FLAG_CATEGORY;

const isKnownFlag = (flag: string): flag is KnownFlag => Object.prototype.hasOwnProperty.call(FLAG_CATEGORY, flag);

function attentionCard(wallet: FlaggedWalletDto, flag: string): AttentionCard {
  const key = isKnownFlag(flag) ? flag : 'other';
  return {
    id: `${wallet.walletId}:${flag}`,
    category: isKnownFlag(flag) ? FLAG_CATEGORY[flag] : 'reconciliation',
    badge: ft(`finance.web.flag.${key}.badge`),
    tone: flag === 'NEGATIVE_BALANCE' ? 'err' : 'warn',
    title: ft(`finance.web.flag.${key}.title`),
    customer: orDash(wallet.ownerName),
    amount: moneyText(wallet.balance),
    recent: ft('finance.web.flag.recent', { count: wallet.recentTxnCount }),
    description: ft(`finance.web.flag.${key}.body`, { flag }),
    diagnostics: ft('finance.web.flag.diagnostics', { flag, status: wallet.status, owner: wallet.ownerType }),
  };
}

/** One card per flag of each wallet. */
export function attentionCards(wallets: readonly FlaggedWalletDto[]): AttentionCard[] {
  return wallets.flatMap((wallet) => wallet.flags.map((flag) => attentionCard(wallet, flag)));
}

export function attentionCounts(cards: readonly AttentionCard[]): Record<AttentionCategory, number> {
  const count = (category: AttentionCategory): number => cards.filter((c) => category === 'all' || c.category === category).length;
  return { all: count('all'), pending: count('pending'), failed: count('failed'), fiscal: count('fiscal'), reconciliation: count('reconciliation') };
}
