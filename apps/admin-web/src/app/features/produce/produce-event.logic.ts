/**
 * Create / Edit platform event (BR-58), ported from the mobile CreateEventScreen.tsx and produceLogic.ts (origin/Dev).
 * Creating PUBLISHES at once, so the audience must be confirmed. The end date and register link are on the form but the
 * API has no field for them, so (like mobile) they are never sent.
 */
import { daysInMonth, formatProduceDate } from './produce.logic';
import { pt, type ProduceStringKey } from './produce.strings';
import {
  PLATFORM_EVENT_AUDIENCES,
  PLATFORM_EVENT_TYPES,
  type CreatePlatformEventBody,
  type PlatformEventAudience,
  type PlatformEventDto,
  type PlatformEventType,
  type UpdatePlatformEventBody,
} from './produce.types';

export const EVENT_TYPE_LABEL: Readonly<Record<PlatformEventType, ProduceStringKey>> = {
  WORKSHOP: 'produce.eventType.WORKSHOP',
  TRAINING: 'produce.eventType.TRAINING',
  COMMUNITY_MEET: 'produce.eventType.COMMUNITY_MEET',
  MARKET_DAY: 'produce.eventType.MARKET_DAY',
  OTHER: 'produce.eventType.OTHER',
};

export const AUDIENCE_LABEL: Readonly<Record<PlatformEventAudience, ProduceStringKey>> = {
  ALL: 'produce.audience.ALL',
  FARMER: 'produce.audience.FARMER',
  CUSTOMER: 'produce.audience.CUSTOMER',
};

/** DD-MM-YYYY (the design's date format) to YYYY-MM-DD, or null when not a real day. */
export function parseDdMmYyyy(input: string): string | null {
  const m = /^\s*(\d{1,2})[-/](\d{1,2})[-/](\d{4})\s*$/.exec(input);
  if (!m) return null;
  const d = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (year < 1 || month < 1 || month > 12 || d < 1 || d > daysInMonth({ year, month })) return null;
  return `${m[3]}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** "10:00", "10:00 AM", "1:30 pm" to 24-hour HH:MM, or null. */
export function parseClock(input: string): string | null {
  const m = /^\s*(\d{1,2}):(\d{2})\s*([AaPp][Mm])?\s*$/.exec(input);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const meridiem = m[3]?.toUpperCase();
  if (min > 59) return null;
  if (meridiem !== undefined) {
    if (h < 1 || h > 12) return null;
    if (meridiem === 'AM' && h === 12) h = 0;
    if (meridiem === 'PM' && h !== 12) h += 12;
  } else if (h > 23) {
    return null;
  }
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** A server date (YYYY-MM-DD, or an ISO timestamp) as the DD-MM-YYYY the form reads; '' when it is not a date. */
export function isoToDdMmYyyy(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

export function eventWhen(event: PlatformEventDto, time: string | null): string {
  const date = formatProduceDate(event.eventDate);
  return time === null ? date : `${date}, ${time}`;
}

export interface EventForm {
  title: string;
  eventType: PlatformEventType;
  description: string;
  location: string;
  registerLink: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  audience: PlatformEventAudience;
  audienceConfirmed: boolean;
}

export function emptyEventForm(): EventForm {
  return {
    title: '', eventType: PLATFORM_EVENT_TYPES[0], description: '', location: '', registerLink: '', startDate: '', endDate: '',
    startTime: '', endTime: '', audience: PLATFORM_EVENT_AUDIENCES[0], audienceConfirmed: false,
  };
}

/** The server may send HH:MM:SS; the form reads HH:MM. */
const shortTime = (time: string | null): string | null => time?.slice(0, 5) ?? null;

export function eventFormFrom(event: PlatformEventDto): EventForm {
  return {
    ...emptyEventForm(),
    title: event.title,
    eventType: event.eventType,
    description: event.description ?? '',
    location: event.locationName ?? '',
    startDate: isoToDdMmYyyy(event.eventDate),
    startTime: shortTime(event.startTime) ?? '',
    endTime: shortTime(event.endTime) ?? '',
    audience: event.targetAudience,
  };
}

export interface EventValues {
  title: string;
  eventType: PlatformEventType;
  eventDate: string;
  description: string | null;
  startTime: string | null;
  endTime: string | null;
  locationName: string | null;
  targetAudience: PlatformEventAudience;
}

export type EventFormCheck = { ok: true; values: EventValues } | { ok: false; title: string; message: string };

/** The first problem in mobile's order (permission, title, date, times, audience confirmation), or what to send. */
export function checkEventForm(form: EventForm, canManage: boolean): EventFormCheck {
  const fail = (title: ProduceStringKey, message: ProduceStringKey): EventFormCheck => ({ ok: false, title: pt(title), message: pt(message) });
  if (!canManage) return fail('produce.permissionDenied.title', 'produce.permissionDenied.platformEvents');
  if (form.title.trim() === '') return fail('produce.required.title', 'produce.required.eventTitle');
  const eventDate = parseDdMmYyyy(form.startDate);
  if (eventDate === null) return fail('produce.required.title', 'produce.required.eventDate');
  const startTime = form.startTime.trim() === '' ? null : parseClock(form.startTime);
  const endTime = form.endTime.trim() === '' ? null : parseClock(form.endTime);
  if ((startTime === null && form.startTime.trim() !== '') || (endTime === null && form.endTime.trim() !== '')) {
    return fail('produce.required.title', 'produce.required.eventTime');
  }
  if (!form.audienceConfirmed) return fail('produce.event.confirmTitle', 'produce.event.confirmBody');
  const orNull = (text: string): string | null => (text.trim() === '' ? null : text.trim());
  return {
    ok: true,
    values: {
      title: form.title.trim(), eventType: form.eventType, eventDate, description: orNull(form.description), startTime, endTime,
      locationName: orNull(form.location), targetAudience: form.audience,
    },
  };
}

/** Absent optionals are left out; `isPublished: true` because the only button is "Save & Publish". */
export function createEventBody(v: EventValues): CreatePlatformEventBody {
  return {
    title: v.title,
    ...(v.description === null ? {} : { description: v.description }),
    eventType: v.eventType,
    eventDate: v.eventDate,
    ...(v.startTime === null ? {} : { startTime: v.startTime }),
    ...(v.endTime === null ? {} : { endTime: v.endTime }),
    ...(v.locationName === null ? {} : { locationName: v.locationName }),
    targetAudience: v.targetAudience,
    isPublished: true,
  };
}

/** Only what changed; null clears an optional field. {} means nothing to send. */
export function updateEventBody(v: EventValues, event: PlatformEventDto): UpdatePlatformEventBody {
  const body: UpdatePlatformEventBody = {};
  if (v.title !== event.title) body.title = v.title;
  if (v.eventType !== event.eventType) body.eventType = v.eventType;
  if ((v.description ?? '') !== (event.description ?? '')) body.description = v.description;
  if (v.eventDate !== event.eventDate.slice(0, 10)) body.eventDate = v.eventDate;
  if (v.startTime !== shortTime(event.startTime)) body.startTime = v.startTime;
  if (v.endTime !== shortTime(event.endTime)) body.endTime = v.endTime;
  if ((v.locationName ?? '') !== (event.locationName ?? '')) body.locationName = v.locationName;
  if (v.targetAudience !== event.targetAudience) body.targetAudience = v.targetAudience;
  return body;
}
