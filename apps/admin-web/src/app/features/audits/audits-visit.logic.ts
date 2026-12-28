/** One audit's detail, timeline and report, and the audit history list (mobile audit-schedule/scheduleFormat). */
import { NO_VALUE, dayAndTime, dayOnly, istClock, IST_OFFSET_MS, orDash } from './audits-dates.logic';
import { includesText } from './audits-schedule.logic';
import { PERM, type Can } from './audits-views.logic';
import { at } from './audits.strings';
import type { AuditDetailDto, AuditStatus, AuditSummaryDto, AuditType, ListAuditsParams } from './audits.types';

/** The API has no human audit code: the uuid's first 8 digits stand in for it on these views (mobile). */
export function auditCode(id: string): string {
  return orDash(id.replace(/-/g, '').slice(0, 8).toUpperCase());
}

export function auditorOf(a: Pick<AuditSummaryDto, 'auditorName' | 'externalAgencyName'>): string {
  return orDash(a.auditorName ?? a.externalAgencyName);
}

export function scoreText(a: Pick<AuditSummaryDto, 'totalScore' | 'maxScore'>): string {
  return a.totalScore === null ? NO_VALUE : `${a.totalScore}/${a.maxScore}`;
}

const BADGE: Readonly<Record<AuditStatus, 'completed' | 'scheduled' | 'inProgress' | 'cancelled'>> = {
  COMPLETED: 'completed',
  SCHEDULED: 'scheduled',
  IN_PROGRESS: 'inProgress',
  CANCELLED: 'cancelled',
};

export function statusText(status: AuditStatus | undefined): string {
  return status === undefined ? NO_VALUE : at(`admin.audits.dashSchedule.badge.${BADGE[status]}`);
}

export function typeText(type: AuditType | undefined): string {
  return type === undefined ? NO_VALUE : at(type === 'EXTERNAL' ? 'admin.audits.dashSchedule.type.external' : 'admin.audits.dashSchedule.type.internal');
}

/** Asked for as the two latest completed audits up to this one; the first that is not this one is the previous. */
export function previousAudit(audit: AuditSummaryDto, latest: readonly AuditSummaryDto[]): AuditSummaryDto | undefined {
  return latest.find((a) => a.id !== audit.id);
}

export interface TimelineEntry {
  label: string;
  when: string;
  icon: string;
}

export function timelineEntries(audit: AuditDetailDto | undefined): TimelineEntry[] {
  return [
    { label: at('admin.audits.dashSchedule.timeline.scheduled'), when: dayAndTime(audit?.createdAt), icon: 'event' },
    { label: at('admin.audits.dashSchedule.timeline.inspection'), when: dayAndTime(audit?.startedAt), icon: 'search' },
    { label: at('admin.audits.dashSchedule.timeline.completed'), when: dayAndTime(audit?.completedAt), icon: 'task_alt' },
  ];
}

export function canDownloadReport(can: Can, status: AuditStatus | undefined, pending: boolean): boolean {
  return can(PERM.report) && status === 'COMPLETED' && !pending;
}

// ── History ──

export const TYPE_FILTERS = ['all', 'internal', 'external', 'fieldVisit'] as const;
export const HISTORY_STATUS_FILTERS = ['all', 'completed', 'cancelled', 'rescheduled'] as const;

export interface HistoryFilters {
  type: (typeof TYPE_FILTERS)[number];
  year: number;
  status: (typeof HISTORY_STATUS_FILTERS)[number];
}

/** This IST year and the two before. */
export function historyYears(now: Date): number[] {
  const year = (istClock(now) ?? now).getUTCFullYear();
  return [year, year - 1, year - 2];
}

export function defaultHistoryFilters(now: Date): HistoryFilters {
  return { type: 'all', year: historyYears(now)[0] ?? now.getUTCFullYear(), status: 'all' };
}

const HISTORY_LIMIT = 50;

/** Null: the API has no "Field Visit" type and no "Rescheduled" status, so the result is empty, not unfiltered (mobile). */
export function historyListQuery(f: HistoryFilters): ListAuditsParams | null {
  if (f.type === 'fieldVisit' || f.status === 'rescheduled') return null;
  return {
    sort: '-scheduledFor',
    limit: HISTORY_LIMIT,
    scheduledFrom: new Date(Date.UTC(f.year, 0, 1) - IST_OFFSET_MS).toISOString(),
    scheduledTo: new Date(Date.UTC(f.year + 1, 0, 1) - IST_OFFSET_MS - 1).toISOString(),
    ...(f.type === 'all' ? {} : { type: f.type === 'internal' ? 'INTERNAL' : 'EXTERNAL' }),
    ...(f.status === 'all' ? {} : { status: [f.status === 'completed' ? 'COMPLETED' : 'CANCELLED'] }),
  };
}

export function matchesHistorySearch(a: AuditSummaryDto, query: string): boolean {
  return includesText([a.farmerName, a.tohfaFarmerId, a.id, auditCode(a.id), a.farmName, a.zoneName], query);
}

export function historyFootnote(a: AuditSummaryDto): string {
  return at('admin.audits.dashSchedule.history.cardFootnote', {
    date: dayOnly(a.scheduledFor),
    major: a.findingCounts.major,
    minor: a.findingCounts.minor,
    score: scoreText(a),
  });
}
