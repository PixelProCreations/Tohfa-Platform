/** The Audit Management home: KPI tiles, the Monday-first IST calendar, its markers and the day rows (mobile AuditManagementFormat). */
import { NO_VALUE, dayAndTime, istClock, istDay, IST_OFFSET_MS, monthLong, monthShort, orDash, pad2 } from './audits-dates.logic';
import { at, type AuditsStringKey } from './audits.strings';
import type { AuditComplianceCountsDto, AuditStatus, AuditSummaryDto } from './audits.types';

// ── KPI tiles ──

interface KpiSpec {
  id: string;
  label: AuditsStringKey;
  icon: string;
  tone: string;
  /** Null: the compliance summary has no such figure, so the tile keeps the dash (mobile). */
  source: keyof AuditComplianceCountsDto | null;
}

const KPIS: readonly KpiSpec[] = [
  { id: 'upcoming', label: 'admin.audits.management.kpi.upcoming', icon: 'assignment', tone: '', source: null },
  { id: 'inProgress', label: 'admin.audits.management.kpi.inProgress', icon: 'pending', tone: 'tone-info', source: null },
  { id: 'pendingReview', label: 'admin.audits.management.kpi.pendingReview', icon: 'rate_review', tone: 'tone-warning', source: null },
  { id: 'completed', label: 'admin.audits.management.kpi.completed', icon: 'task_alt', tone: 'tone-ok', source: null },
  { id: 'correctiveOpen', label: 'admin.audits.management.kpi.correctiveOpen', icon: 'build', tone: 'tone-danger', source: 'openMajorFindings' },
  { id: 'complianceAlerts', label: 'admin.audits.management.kpi.complianceAlerts', icon: 'flag', tone: 'tone-danger', source: 'redFlaggedAudits' },
];

export interface AuditKpiTile extends KpiSpec {
  value: string;
}

export function auditKpiTiles(counts: AuditComplianceCountsDto | undefined): AuditKpiTile[] {
  return KPIS.map((kpi) => ({ ...kpi, value: orDash(kpi.source === null ? null : counts?.[kpi.source]) }));
}

// ── Calendar ──

export interface CalendarMonth {
  year: number;
  /** 1-12 */
  month: number;
}

export interface CalendarDate extends CalendarMonth {
  day: number;
}

export function istToday(now: Date): CalendarDate {
  const d = istClock(now) ?? now;
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export function shiftMonth({ year, month }: CalendarMonth, delta: number): CalendarMonth {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function daysInMonth({ year, month }: CalendarMonth): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Leading nulls, the days, trailing nulls to a full week. */
export function monthCells(m: CalendarMonth): (number | null)[] {
  const lead = (new Date(Date.UTC(m.year, m.month - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (number | null)[] = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= daysInMonth(m); day += 1) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/** scheduledFrom / scheduledTo of one IST month (inclusive instants). */
export function monthRange(m: CalendarMonth): { scheduledFrom: string; scheduledTo: string } {
  const start = Date.UTC(m.year, m.month - 1, 1) - IST_OFFSET_MS;
  const end = Date.UTC(m.year, m.month, 1) - IST_OFFSET_MS - 1;
  return { scheduledFrom: new Date(start).toISOString(), scheduledTo: new Date(end).toISOString() };
}

function dateKey({ year, month, day }: CalendarDate): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export interface DayMarker {
  scheduled: boolean;
  inProgress: boolean;
  completed: boolean;
}

/** By day of the month. */
export function dayMarkers(audits: readonly AuditSummaryDto[], m: CalendarMonth): Record<number, DayMarker> {
  const prefix = `${m.year}-${pad2(m.month)}-`;
  const markers: Record<number, DayMarker> = {};
  for (const audit of audits) {
    const key = istDay(audit.scheduledFor);
    if (!key.startsWith(prefix)) continue;
    const day = Number(key.slice(prefix.length));
    const marker = (markers[day] ??= { scheduled: false, inProgress: false, completed: false });
    if (audit.status === 'SCHEDULED') marker.scheduled = true;
    if (audit.status === 'IN_PROGRESS') marker.inProgress = true;
    if (audit.status === 'COMPLETED') marker.completed = true;
  }
  return markers;
}

export function auditsOnDay(audits: readonly AuditSummaryDto[], date: CalendarDate): AuditSummaryDto[] {
  const key = dateKey(date);
  return audits.filter((a) => istDay(a.scheduledFor) === key).sort((a, b) => Date.parse(a.scheduledFor) - Date.parse(b.scheduledFor));
}

export function monthTitle(m: CalendarMonth): string {
  return at('admin.audits.management.calendar.monthTitle', { month: monthLong(m.month), year: m.year });
}

/** "09 Oct 2026" */
export function dayHeading(date: CalendarDate): string {
  return at('admin.audits.management.calendar.dayHeading', { day: pad2(date.day), month: monthShort(date.month), year: date.year });
}

// ── Rows ──

/** A cancelled audit is not on the schedule. */
export const LIVE_STATUSES: readonly AuditStatus[] = ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED'];

export type Tone = 'info' | 'danger' | 'warning' | 'success';

export const TONE_CLASS: Readonly<Record<Tone, string>> = {
  info: 'badge-info',
  danger: 'badge-err',
  warning: 'badge-warn',
  success: 'badge-ok',
};

export function auditBadge(audit: Pick<AuditSummaryDto, 'status' | 'scheduledFor'>, now: Date): { label: string; tone: Tone } {
  switch (audit.status) {
    case 'COMPLETED':
      return { label: at('admin.audits.management.badge.completed'), tone: 'success' };
    case 'IN_PROGRESS':
      return { label: at('admin.audits.management.badge.inProgress'), tone: 'warning' };
    case 'CANCELLED':
      return { label: at('admin.audits.management.badge.cancelled'), tone: 'danger' };
    case 'SCHEDULED':
      return Date.parse(audit.scheduledFor) < now.getTime()
        ? { label: at('admin.audits.management.badge.pastScheduled'), tone: 'danger' }
        : { label: at('admin.audits.management.badge.scheduled'), tone: 'info' };
  }
}

/** The API has no human audit code, so its place holds the dash. */
export function auditRowTitle(audit: AuditSummaryDto): string {
  return at('admin.audits.management.row.title', { code: NO_VALUE, farmer: orDash(audit.farmerName), farmerCode: orDash(audit.tohfaFarmerId) });
}

export function auditRowDetails(audit: AuditSummaryDto): string {
  const auditor = audit.auditType === 'EXTERNAL' ? audit.externalAgencyName : audit.auditorName;
  return at('admin.audits.management.row.details', {
    farm: orDash(audit.farmName),
    zone: orDash(audit.zoneName),
    type: at(`admin.audits.management.type.${audit.auditType}`),
    when: dayAndTime(audit.scheduledFor),
    auditor: at('admin.audits.management.row.auditor', { name: orDash(auditor) }),
  });
}
