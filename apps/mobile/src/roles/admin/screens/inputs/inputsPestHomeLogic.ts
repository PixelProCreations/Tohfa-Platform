/**
 * BR-312: what the Inputs & Pest Management home shows, decided in one pure place so plain-Node
 * vitest can test it (tests/inputsPestHome_logic.test.ts). The screen only renders these values.
 *
 * Nothing here invents a number or a rule: the counts and rows come from the two summary
 * endpoints, "Attention Required" is only the farmer requests waiting for approval, and
 * "Inactive / Expired" is the INACTIVE status only (an input has no expiry date).
 */
import type { InputsSummaryDto, InputsSummaryRecentDto, PestSummaryRecentDto } from '../../api/inputsPestSummary';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { relativeTime } from '../../utils/datetime';

/** The codes docs/rbac.json gives these reads (the summary endpoints use the same ones). */
export const INPUTS_VIEW_PERMISSION = 'inputs.catalog.view';
export const PEST_VIEW_PERMISSION = 'pest.library.view';

/** Fail closed, like the list screens: no `can` means no permission. */
export function canViewInputs(can: Can | undefined): boolean {
  return can ? can(INPUTS_VIEW_PERMISSION) : false;
}
export function canViewPests(can: Can | undefined): boolean {
  return can ? can(PEST_VIEW_PERMISSION) : false;
}

/** A card number: the count as text, or the shared dash while it is loading, failed or not viewable. */
export function countText(value: number | undefined): string {
  return value === undefined ? ADMIN_NO_VALUE : String(value);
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
    badge: t(`inputsCatalog.status.${row.status}`),
    subtitle: t('inputsPestHome.live.updated', { when: relativeTime(row.updatedAt, now) }),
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
    badge: t('inputsPestHome.live.active'),
    subtitle: t(row.cropCount === 1 ? 'inputsPestHome.live.pestMetaOne' : 'inputsPestHome.live.pestMetaMany', {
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
    return { needsAttention: false, title: t('inputsPestHome.live.attentionNone'), badge: null, subtitle: null };
  }
  return {
    needsAttention: true,
    title: t(summary.pending === 1 ? 'inputsPestHome.live.attentionOne' : 'inputsPestHome.live.attentionMany', {
      count: summary.pending,
    }),
    badge: t('inputsPestHome.live.attentionBadge'),
    subtitle:
      summary.latestPending === null
        ? null
        : t('inputsPestHome.live.attentionLatest', { name: summary.latestPending.name }),
  };
}
