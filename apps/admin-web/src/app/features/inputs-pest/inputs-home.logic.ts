/**
 * BR-312: what the Inputs & Pest Management home shows, ported from the Super Admin mobile inputsPestHomeLogic.ts
 * (origin/Dev). No Angular: test/inputs-pest-home.logic.test.ts runs it in plain Node.
 *
 * Nothing here invents a number or a rule: the counts and rows come from the two summary endpoints, "Attention
 * Required" is only the farmer requests waiting for approval, and "Inactive / Expired" is the INACTIVE status only.
 */
import type { InputsSummaryDto, InputsSummaryRecentDto, PestSummaryRecentDto } from './inputs-pest.types';
import { relativeTime } from '../notifications/notifications.logic';
import { NO_VALUE, ipt } from './inputs-pest.strings';
import { PERM, type Can } from './inputs-pest-views.logic';

export function canViewInputs(can: Can): boolean {
  return can(PERM.inputsView);
}

export function canViewPests(can: Can): boolean {
  return can(PERM.pestView);
}

/** A card number: the count as text, or the shared dash while it is loading, failed or not viewable. */
export function countText(value: number | undefined): string {
  return value === undefined ? NO_VALUE : String(value);
}

export type HomeBadgeTone = 'approved' | 'pending' | 'inactive';

export interface HomeActivityRow {
  id: string;
  title: string;
  tone: HomeBadgeTone;
  badge: string;
  subtitle: string;
}

const STATUS_TONE: Record<InputsSummaryRecentDto['status'], HomeBadgeTone> = {
  APPROVED: 'approved',
  PENDING: 'pending',
  INACTIVE: 'inactive',
};

/** The most recently changed inputs as card rows: name, status badge, "Updated 2 hours ago". */
export function inputActivityRows(recent: readonly InputsSummaryRecentDto[], now: Date): HomeActivityRow[] {
  return recent.map((row) => ({
    id: row.id,
    title: row.name,
    tone: STATUS_TONE[row.status],
    badge: ipt(`inputsCatalog.status.${row.status}`),
    subtitle: ipt('inputsPestHome.live.updated', { when: relativeTime(row.updatedAt, now) }),
  }));
}

export interface HomePestRow {
  id: string;
  title: string;
  badge: string;
  subtitle: string;
}

/** The latest pest records: name, an "Active" badge (only active ones are listed), crop count and last change. */
export function pestActivityRows(recent: readonly PestSummaryRecentDto[], now: Date): HomePestRow[] {
  return recent.map((row) => ({
    id: row.id,
    title: row.name,
    badge: ipt('inputsPestHome.live.active'),
    subtitle: ipt(row.cropCount === 1 ? 'inputsPestHome.live.pestMetaOne' : 'inputsPestHome.live.pestMetaMany', {
      count: row.cropCount,
      when: relativeTime(row.updatedAt, now),
    }),
  }));
}

export interface HomeAttention {
  /** False when nothing waits: the card then shows only the honest "Nothing needs attention" line. */
  needsAttention: boolean;
  title: string;
  badge: string | null;
  subtitle: string | null;
}

/** Attention Required is ONLY the input requests waiting for approval (BR-305 PENDING rows). */
export function attentionView(summary: Pick<InputsSummaryDto, 'pending' | 'latestPending'>): HomeAttention {
  if (summary.pending <= 0) {
    return { needsAttention: false, title: ipt('inputsPestHome.live.attentionNone'), badge: null, subtitle: null };
  }
  return {
    needsAttention: true,
    title: ipt(summary.pending === 1 ? 'inputsPestHome.live.attentionOne' : 'inputsPestHome.live.attentionMany', {
      count: summary.pending,
    }),
    badge: ipt('inputsPestHome.live.attentionBadge'),
    subtitle:
      summary.latestPending === null
        ? null
        : ipt('inputsPestHome.live.attentionLatest', { name: summary.latestPending.name }),
  };
}
