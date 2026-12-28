/** Audit Schedule & Assignment: badges, what each row allows, the filters and the reason rule (mobile auditScheduleFormat). */
import { LIVE_STATUSES, type Tone } from './audits-calendar.logic';
import { IST_OFFSET, NO_VALUE, dayAndTime, orDash, pad2 } from './audits-dates.logic';
import { at } from './audits.strings';
import type { AuditSummaryDto, AuditType, ListAuditsParams } from './audits.types';

/** `pastDue` is a live audit whose time has passed. */
export type ScheduleStatus = 'scheduled' | 'inProgress' | 'completed' | 'pastDue' | 'cancelled';

export function scheduleStatus(audit: Pick<AuditSummaryDto, 'status' | 'scheduledFor'>, now: Date): ScheduleStatus {
  if (audit.status === 'COMPLETED') return 'completed';
  if (audit.status === 'CANCELLED') return 'cancelled';
  if (Date.parse(audit.scheduledFor) < now.getTime()) return 'pastDue';
  return audit.status === 'SCHEDULED' ? 'scheduled' : 'inProgress';
}

const TONES: Readonly<Record<ScheduleStatus, Tone>> = {
  completed: 'success',
  pastDue: 'danger',
  cancelled: 'danger',
  scheduled: 'info',
  inProgress: 'warning',
};

export function statusTone(status: ScheduleStatus): Tone {
  return TONES[status];
}

export interface ScheduleRow {
  id: string;
  title: string;
  details: string;
  statusLabel: string;
  tone: Tone;
  /** COMPLETED. */
  isViewOnly: boolean;
  /** PATCH takes SCHEDULED audits only. */
  isEditable: boolean;
  /** Cancel takes SCHEDULED or IN_PROGRESS. */
  isCancellable: boolean;
}

function auditorText(audit: AuditSummaryDto): string {
  return audit.auditType === 'EXTERNAL'
    ? at('admin.audits.schedule.auditor.external', { name: orDash(audit.externalAgencyName) })
    : at('admin.audits.schedule.auditor.internal', { name: orDash(audit.auditorName) });
}

export function toScheduleRow(audit: AuditSummaryDto, now: Date): ScheduleRow {
  const status = scheduleStatus(audit, now);
  return {
    id: audit.id,
    title: at('admin.audits.schedule.cardTitle', { code: NO_VALUE, farmer: orDash(audit.farmerName) }),
    details: at('admin.audits.schedule.details', {
      farm: orDash(audit.farmName),
      zone: orDash(audit.zoneName),
      type: at(`admin.audits.schedule.type.${audit.auditType}`),
      date: dayAndTime(audit.scheduledFor),
      auditor: auditorText(audit),
    }),
    statusLabel: at(`admin.audits.schedule.status.${status}`),
    tone: statusTone(status),
    isViewOnly: audit.status === 'COMPLETED',
    isEditable: audit.status === 'SCHEDULED',
    isCancellable: audit.status === 'SCHEDULED' || audit.status === 'IN_PROGRESS',
  };
}

export function countText(count: number): string {
  return at(count === 1 ? 'admin.audits.schedule.count.one' : 'admin.audits.schedule.count.other', { count });
}

export function includesText(values: readonly (string | null)[], query: string): boolean {
  const q = query.trim().toLowerCase();
  return q === '' || values.some((v) => v !== null && v.toLowerCase().includes(q));
}

export function matchesSearch(a: AuditSummaryDto, query: string): boolean {
  return includesText([a.farmerName, a.tohfaFarmerId, a.farmName, a.zoneName, a.auditorName, a.externalAgencyName], query);
}

// ── Filters ──

/** Null is All. */
export interface ScheduleFilters {
  farmerId: string | null;
  zoneId: string | null;
  type: AuditType | null;
  dateFrom: string;
  dateTo: string;
  minScore: string;
  maxScore: string;
}

export const EMPTY_SCHEDULE_FILTERS: ScheduleFilters = {
  farmerId: null,
  zoneId: null,
  type: null,
  dateFrom: '',
  dateTo: '',
  minScore: '',
  maxScore: '',
};

export function isAnyFilterActive(f: ScheduleFilters): boolean {
  return Object.values(f).some((v) => v !== null && v !== '');
}

/** '' or not a number is no bound. */
export function parseScoreBound(text: string): number | null {
  const n = Number(text);
  return text.trim() !== '' && Number.isFinite(n) ? n : null;
}

/** GET /admin/audits has no score query, so this runs on the loaded rows. With a bound set, an audit without a score is out. */
export function withinScore({ totalScore }: Pick<AuditSummaryDto, 'totalScore'>, min: number | null, max: number | null): boolean {
  if (min === null && max === null) return true;
  return totalScore !== null && totalScore >= (min ?? -Infinity) && totalScore <= (max ?? Infinity);
}

/** "dd-mm-yyyy" or "dd/mm/yyyy" to "YYYY-MM-DD"; null when it is not a real calendar date. */
export function parseDayInput(text: string): string | null {
  const m = /^\s*(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\s*$/.exec(text);
  if (m === null) return null;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** What the server filters. A date that cannot be read is not sent (mobile). */
export function toListFilters(f: ScheduleFilters): ListAuditsParams {
  const from = parseDayInput(f.dateFrom);
  const to = parseDayInput(f.dateTo);
  return {
    status: LIVE_STATUSES,
    farmerId: f.farmerId ?? undefined,
    zoneId: f.zoneId ?? undefined,
    type: f.type ?? undefined,
    scheduledFrom: from === null ? undefined : `${from}T00:00:00${IST_OFFSET}`,
    scheduledTo: to === null ? undefined : `${to}T23:59:59${IST_OFFSET}`,
  };
}

export interface Choice {
  id: string;
  label: string;
}

export interface FilterChoices {
  farmers: Choice[];
  zones: Choice[];
}

/**
 * The farmers and zones seen so far in the rows, as on mobile: a chosen one must not vanish once the list is filtered
 * by it. The same object comes back when nothing new was seen.
 */
export function mergeOptions(previous: FilterChoices, audits: readonly AuditSummaryDto[]): FilterChoices {
  const farmers = new Map(previous.farmers.map((o) => [o.id, o.label]));
  const zones = new Map(previous.zones.map((o) => [o.id, o.label]));
  for (const a of audits) {
    if (!farmers.has(a.farmerId)) farmers.set(a.farmerId, at('admin.audits.schedule.filters.farmerOption', { code: a.tohfaFarmerId, name: a.farmerName }));
    if (a.zoneId !== null && !zones.has(a.zoneId)) zones.set(a.zoneId, orDash(a.zoneName));
  }
  if (farmers.size === previous.farmers.length && zones.size === previous.zones.length) return previous;
  const sorted = (m: Map<string, string>): Choice[] => [...m].map(([id, label]) => ({ id, label })).sort((x, y) => x.label.localeCompare(y.label));
  return { farmers: sorted(farmers), zones: sorted(zones) };
}

// ── Reason ──

/** docs/openapi.yaml: the reason of a cancel and of a red flag. */
export const REASON_MIN = 3;
export const REASON_MAX = 500;

export function isValidReason(reason: string): boolean {
  const n = reason.trim().length;
  return n >= REASON_MIN && n <= REASON_MAX;
}
