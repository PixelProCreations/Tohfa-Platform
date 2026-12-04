/**
 * Pure mapping helpers for AuditCalendarScreen and FarmerAuditHistoryScreen:
 * AuditSummaryDto -> the row shapes those screens already draw. No React, so
 * plain-Node vitest can cover it. Every nullable DTO field falls back to
 * ADMIN_NO_VALUE, never to an invented value.
 */
import type { AuditComplianceSummaryDto, AuditSummaryDto } from '../../api/audits';
import { formatAdminDay, istDay } from '../../utils/datetime';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { tm } from './AuditManagementFormat';

export interface CalendarEntry {
  id: string;
  farmerId: string;
  day: string;
  month: string;
  farmerName: string;
  location: string;
  farmId: string;
  auditorLabel: string;
  status: string;
}

export interface HistoryRecord {
  id: string;
  date: string;
  type: string;
  auditor: string;
  title: string;
  violations: string;
}

function auditorName(a: AuditSummaryDto): string {
  const name = a.externalAgencyName ?? a.auditorName;
  return name !== null && name.trim() !== '' ? name : ADMIN_NO_VALUE;
}

/** "25 Sep 2026" -> ['25', 'Sep']; the dash for both when the instant is unparsable. */
function dayAndMonth(iso: string): [string, string] {
  const [day, month] = formatAdminDay(iso).split(' ');
  return [day ?? ADMIN_NO_VALUE, month ?? ADMIN_NO_VALUE];
}

export function toCalendarEntry(a: AuditSummaryDto): CalendarEntry {
  const [day, month] = dayAndMonth(a.scheduledFor);
  return {
    id: a.id,
    farmerId: a.farmerId,
    day,
    month,
    farmerName: a.farmerName,
    location: a.zoneName ?? ADMIN_NO_VALUE,
    farmId: a.tohfaFarmerId,
    auditorLabel: tm('admin.audits.management.calScreen.auditor', { name: auditorName(a) }),
    status: tm('admin.audits.management.calScreen.badge'),
  };
}

export function toHistoryRecord(a: AuditSummaryDto): HistoryRecord {
  const when = a.completedAt ?? a.scheduledFor;
  const score = a.totalScore === null ? ADMIN_NO_VALUE : `${a.totalScore}/${a.maxScore}`;
  const day = formatAdminDay(when);
  return {
    id: a.id,
    date: day === '' ? ADMIN_NO_VALUE : day,
    type:
      a.auditType === 'EXTERNAL'
        ? tm('admin.audits.management.histScreen.typeExternal')
        : tm('admin.audits.management.histScreen.typeInternal'),
    auditor: auditorName(a),
    title: tm('admin.audits.management.histScreen.title', {
      quarter: a.quarter,
      fiscalYear: a.fiscalYear,
      score,
    }),
    violations:
      a.majorViolationsCount === 1
        ? tm('admin.audits.management.histScreen.violationsOne')
        : tm('admin.audits.management.histScreen.violations', { count: a.majorViolationsCount }),
  };
}

/**
 * Trend banner text from the scored audits, or null when fewer than two have a
 * score (nothing to compare). `audits` may be in any order.
 */
export function trendText(audits: readonly AuditSummaryDto[]): string | null {
  const scored = audits
    .filter((a): a is AuditSummaryDto & { totalScore: number } => a.totalScore !== null)
    .sort((x, y) => Date.parse(x.completedAt ?? x.scheduledFor) - Date.parse(y.completedAt ?? y.scheduledFor));
  const latest = scored[scored.length - 1];
  const previous = scored[scored.length - 2];
  if (latest === undefined || previous === undefined) return null;
  const improvedEvery = scored.every((a, i) => i === 0 || a.totalScore > (scored[i - 1]?.totalScore ?? Infinity));
  if (improvedEvery) {
    return tm('admin.audits.management.histScreen.trendUp', { score: latest.totalScore, max: latest.maxScore });
  }
  const diff = latest.totalScore - previous.totalScore;
  return tm('admin.audits.management.histScreen.trendChange', {
    score: latest.totalScore,
    max: latest.maxScore,
    delta: diff > 0 ? `+${diff}` : String(diff),
  });
}

/** Whole IST days from `now` to YYYY-MM-DD `endsOn` (0 on the last day, never negative); null when unparsable. */
export function daysUntil(endsOn: string | null, now: Date): number | null {
  if (endsOn === null) return null;
  const end = Date.parse(`${endsOn}T00:00:00Z`);
  const today = Date.parse(`${istDay(now)}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(today)) return null;
  return Math.max(0, Math.round((end - today) / 86_400_000));
}

/** The overdue banner text, or null when nothing is overdue / the count is unavailable. */
export function overdueBannerText(compliance: AuditComplianceSummaryDto | undefined, now: Date): string | null {
  const count = compliance?.counts.overdueAudits;
  if (compliance === undefined || count === undefined || count <= 0) return null;
  const days = daysUntil(compliance.currentQuarterEndsOn, now);
  return days === null
    ? tm('admin.audits.management.calScreen.overdueNoWindow', { count })
    : tm('admin.audits.management.calScreen.overdue', { count, days });
}

export function subtitleText(compliance: AuditComplianceSummaryDto | undefined): string {
  const count = compliance?.counts.scheduledThisQuarter;
  return tm('admin.audits.management.calScreen.subtitle', { count: count === undefined ? ADMIN_NO_VALUE : count });
}
