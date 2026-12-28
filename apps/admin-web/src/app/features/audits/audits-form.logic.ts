/** The Schedule Audit form: what is typed is an IST calendar date and time, and what is sent (mobile auditScheduleFormat). */
import { IST_OFFSET, NO_VALUE, formatTime, istDay, orDash, pad2 } from './audits-dates.logic';
import { parseDayInput, type Choice } from './audits-schedule.logic';
import { at } from './audits.strings';
import type { AuditCreateBody, AuditDetailDto, AuditFarmerDto, AuditType, AuditUpdateBody, FarmerListItemDto } from './audits.types';

/** "10:00 AM", "10:00pm" or "14:30" as 24-hour parts. */
export function parseTimeInput(text: string): { hour: number; minute: number } | null {
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*([a-z]+)?\s*$/i.exec(text);
  if (m === null) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  const period = m[3]?.toLowerCase();
  if (minute > 59) return null;
  if (period === undefined) return hour > 23 ? null : { hour, minute };
  if (hour < 1 || hour > 12 || (period !== 'am' && period !== 'pm')) return null;
  return { hour: (hour % 12) + (period === 'pm' ? 12 : 0), minute };
}

/** The typed IST date and time with the IST offset, or null. */
export function toScheduledFor(dateText: string, timeText: string): string | null {
  const day = parseDayInput(dateText);
  const time = parseTimeInput(timeText);
  return day === null || time === null ? null : `${day}T${pad2(time.hour)}:${pad2(time.minute)}:00${IST_OFFSET}`;
}

export interface ScheduleAuditDraft {
  farmerId: string | null;
  farmerLabel: string;
  farmId: string | null;
  farmLabel: string;
  auditType: AuditType;
  auditorUserId: string | null;
  /** EXTERNAL only. */
  externalAgencyName: string;
  date: string;
  startTime: string;
}

/** A new form is an INTERNAL audit (the design assigns an internal lead auditor). */
export function emptyDraft(): ScheduleAuditDraft {
  return {
    farmerId: null,
    farmerLabel: NO_VALUE,
    farmId: null,
    farmLabel: NO_VALUE,
    auditType: 'INTERNAL',
    auditorUserId: null,
    externalAgencyName: '',
    date: '',
    startTime: '',
  };
}

export function farmerOptionLabel(f: Pick<FarmerListItemDto, 'fullName' | 'tohfaFarmerId'>): string {
  return at('admin.audits.form.farmerOption', { name: f.fullName, code: f.tohfaFarmerId });
}

function farmLabel(name: string, place: string | null, zone: string | null): string {
  return at('admin.audits.form.farmOption', { name, place: orDash(place), zone: orDash(zone) });
}

/** Only the farmer's registered farms are offered. */
export function farmOptions(farmer: Pick<AuditFarmerDto, 'landLocations' | 'zone'>): Choice[] {
  return farmer.landLocations.map((l) => ({ id: l.id, label: farmLabel(l.name, l.village ?? l.taluk ?? l.district, farmer.zone?.name ?? null) }));
}

export function draftFromAudit(audit: AuditDetailDto): ScheduleAuditDraft {
  const [year, month, day] = istDay(audit.scheduledFor).split('-');
  return {
    farmerId: audit.farmerId,
    farmerLabel: farmerOptionLabel({ fullName: audit.farmerName, tohfaFarmerId: audit.tohfaFarmerId }),
    farmId: audit.farmId,
    farmLabel: audit.farmName === null ? NO_VALUE : farmLabel(audit.farmName, null, audit.zoneName),
    auditType: audit.auditType,
    auditorUserId: audit.auditorUserId,
    externalAgencyName: audit.externalAgencyName ?? '',
    date: day === undefined ? '' : `${day}/${month}/${year}`,
    startTime: formatTime(audit.scheduledFor),
  };
}

export function auditorFieldValue(audit: AuditDetailDto | undefined, draft: ScheduleAuditDraft): string {
  if (draft.auditType === 'EXTERNAL') return orDash(draft.externalAgencyName);
  return orDash(draft.auditorUserId !== null && draft.auditorUserId === audit?.auditorUserId ? audit.auditorName : null);
}

/** docs/openapi.yaml AuditCreate.externalAgencyName. */
const AGENCY_MIN = 2;
const AGENCY_MAX = 200;

export type BodyResult<B> = { ok: true; body: B } | { ok: false; error: string };

const fail = (reason: 'farmerRequired' | 'dateInvalid' | 'timeInvalid' | 'agencyInvalid' | 'noChanges' | 'notEditable'): { ok: false; error: string } => ({
  ok: false,
  error: at(`admin.audits.form.error.${reason}`),
});

function agencyOf(draft: ScheduleAuditDraft): string | null {
  const name = draft.externalAgencyName.trim();
  return name.length < AGENCY_MIN || name.length > AGENCY_MAX ? null : name;
}

/** The fiscal year and quarter are the server's to derive (BR-03). EXTERNAL names an agency, INTERNAL an auditor. */
export function buildCreateBody(draft: ScheduleAuditDraft): BodyResult<AuditCreateBody> {
  if (draft.farmerId === null) return fail('farmerRequired');
  if (parseDayInput(draft.date) === null) return fail('dateInvalid');
  const scheduledFor = toScheduledFor(draft.date, draft.startTime);
  if (scheduledFor === null) return fail('timeInvalid');
  const body: AuditCreateBody = { farmerId: draft.farmerId, auditType: draft.auditType, scheduledFor };
  if (draft.farmId !== null) body.farmId = draft.farmId;
  if (draft.auditType === 'EXTERNAL') {
    const agency = agencyOf(draft);
    if (agency === null) return fail('agencyInvalid');
    body.externalAgencyName = agency;
  } else if (draft.auditorUserId !== null) {
    body.auditorUserId = draft.auditorUserId;
  }
  return { ok: true, body };
}

/** Only the changed fields; the server refuses a body without any. */
export function buildUpdateBody(original: AuditDetailDto, draft: ScheduleAuditDraft): BodyResult<AuditUpdateBody> {
  if (original.status !== 'SCHEDULED') return fail('notEditable');
  if (parseDayInput(draft.date) === null) return fail('dateInvalid');
  const scheduledFor = toScheduledFor(draft.date, draft.startTime);
  if (scheduledFor === null) return fail('timeInvalid');
  const body: AuditUpdateBody = {};
  // The form holds minutes: an audit stored with seconds is unchanged while its minute is.
  const minute = (iso: string): number => Math.floor(Date.parse(iso) / 60_000);
  if (minute(scheduledFor) !== minute(original.scheduledFor)) body.scheduledFor = scheduledFor;
  if (draft.farmId !== original.farmId) body.farmId = draft.farmId;
  if (original.auditType === 'INTERNAL') {
    if (draft.auditorUserId !== original.auditorUserId) body.auditorUserId = draft.auditorUserId;
  } else if (draft.externalAgencyName.trim() !== (original.externalAgencyName ?? '')) {
    const agency = agencyOf(draft);
    if (agency === null) return fail('agencyInvalid');
    body.externalAgencyName = agency;
  }
  return Object.keys(body).length === 0 ? fail('noChanges') : { ok: true, body };
}
