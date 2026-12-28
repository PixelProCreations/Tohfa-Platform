/** The Audit Management home: KPI tiles, the Monday-first IST calendar and the day rows (mobile AuditManagementFormat). */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  auditBadge,
  auditKpiTiles,
  auditRowDetails,
  auditRowTitle,
  auditsOnDay,
  dayHeading,
  dayMarkers,
  daysInMonth,
  istToday,
  monthCells,
  monthRange,
  monthTitle,
  shiftMonth,
} from '../src/app/features/audits/audits-calendar.logic';
import { formatDay, formatTime, istDay } from '../src/app/features/audits/audits-dates.logic';
import { COUNTS, summary } from './audits-fixtures';

describe('IST dates', () => {
  it('formats an instant on its IST day, whatever the UTC day is', () => {
    assert.equal(formatDay('2026-10-08T19:00:00Z'), '9 Oct 2026');
    assert.equal(formatTime('2026-10-08T19:00:00Z'), '12:30 AM');
    assert.equal(formatTime('2026-10-08T06:30:00Z'), '12:00 PM');
    assert.equal(istDay(new Date('2026-12-31T18:30:00Z')), '2027-01-01');
  });

  it('returns nothing for a value that is not a date', () => {
    assert.equal(formatDay('soon'), '');
    assert.equal(formatTime(''), '');
  });
});

describe('audit KPI tiles', () => {
  it('draws the six designed tiles as dashes without data', () => {
    const tiles = auditKpiTiles(undefined);
    assert.deepEqual(
      tiles.map((t) => t.id),
      ['upcoming', 'inProgress', 'pendingReview', 'completed', 'correctiveOpen', 'complianceAlerts'],
    );
    assert.ok(tiles.every((t) => t.value === '—'));
  });

  it('fills only the tiles the compliance counts can answer, and shows 0 as 0', () => {
    const by = Object.fromEntries(auditKpiTiles({ ...COUNTS, redFlaggedAudits: 0 }).map((t) => [t.id, t.value]));
    assert.equal(by['correctiveOpen'], '17');
    assert.equal(by['complianceAlerts'], '0');
    for (const id of ['upcoming', 'inProgress', 'pendingReview', 'completed']) assert.equal(by[id], '—');
  });
});

describe('audit calendar', () => {
  it('lays October 2026 out Monday first (1 Oct is a Thursday)', () => {
    const cells = monthCells({ year: 2026, month: 10 });
    assert.deepEqual(cells.slice(0, 4), [null, null, null, 1]);
    assert.equal(cells.length % 7, 0);
    assert.equal(cells.filter((c) => c !== null).length, 31);
    assert.equal(daysInMonth({ year: 2028, month: 2 }), 29);
  });

  it('shifts months across a year boundary', () => {
    assert.deepEqual(shiftMonth({ year: 2026, month: 12 }, 1), { year: 2027, month: 1 });
    assert.deepEqual(shiftMonth({ year: 2026, month: 1 }, -1), { year: 2025, month: 12 });
  });

  it('asks for one IST month as UTC instants', () => {
    assert.deepEqual(monthRange({ year: 2026, month: 10 }), {
      scheduledFrom: '2026-09-30T18:30:00.000Z',
      scheduledTo: '2026-10-31T18:29:59.999Z',
    });
  });

  it('reads today in IST', () => {
    assert.deepEqual(istToday(new Date('2026-10-08T19:00:00Z')), { year: 2026, month: 10, day: 9 });
  });

  it('marks days by status on the IST day', () => {
    const markers = dayMarkers(
      [
        summary({ id: '1', scheduledFor: '2026-10-08T19:00:00Z' }),
        summary({ id: '2', status: 'IN_PROGRESS', scheduledFor: '2026-10-09T05:00:00Z' }),
        summary({ id: '3', status: 'COMPLETED', scheduledFor: '2026-10-20T05:00:00Z' }),
        summary({ id: '4', scheduledFor: '2026-11-02T05:00:00Z' }),
      ],
      { year: 2026, month: 10 },
    );
    assert.deepEqual(markers[9], { scheduled: true, inProgress: true, completed: false });
    assert.deepEqual(markers[20], { scheduled: false, inProgress: false, completed: true });
    assert.equal(markers[2], undefined);
  });

  it('lists one IST day, earliest first', () => {
    const rows = auditsOnDay(
      [
        summary({ id: 'late', scheduledFor: '2026-10-09T10:00:00Z' }),
        summary({ id: 'early', scheduledFor: '2026-10-08T20:00:00Z' }),
        summary({ id: 'other', scheduledFor: '2026-10-10T05:00:00Z' }),
      ],
      { year: 2026, month: 10, day: 9 },
    );
    assert.deepEqual(rows.map((r) => r.id), ['early', 'late']);
  });

  it('titles the month and the selected day', () => {
    assert.equal(monthTitle({ year: 2026, month: 10 }), 'October 2026');
    assert.equal(dayHeading({ year: 2026, month: 10, day: 9 }), '09 Oct 2026');
  });
});

describe('audit rows', () => {
  const now = new Date('2026-10-09T06:00:00Z');

  it('badges by status; a past SCHEDULED audit reads past scheduled date', () => {
    assert.deepEqual(auditBadge(summary(), now), { label: 'Scheduled', tone: 'info' });
    assert.deepEqual(auditBadge(summary({ scheduledFor: '2026-10-08T04:00:00Z' }), now), { label: 'Past scheduled date', tone: 'danger' });
    assert.deepEqual(auditBadge(summary({ status: 'IN_PROGRESS' }), now), { label: 'In Progress', tone: 'warning' });
    assert.deepEqual(auditBadge(summary({ status: 'COMPLETED' }), now), { label: 'Completed', tone: 'success' });
    assert.deepEqual(auditBadge(summary({ status: 'CANCELLED' }), now), { label: 'Cancelled', tone: 'danger' });
  });

  it('shows a dash for the audit code the API does not have', () => {
    assert.equal(auditRowTitle(summary()), '— · Selvi (TOHFA-F-2026-0131)');
  });

  it('names the agency of an EXTERNAL audit and dashes what is missing', () => {
    assert.equal(
      auditRowDetails(summary({ auditType: 'EXTERNAL', externalAgencyName: 'AgriCert', auditorName: null })),
      'Coonoor farm · Zone A · External · 15 Oct 2026, 10:00 AM · Auditor: AgriCert',
    );
    assert.equal(
      auditRowDetails(summary({ farmName: null, zoneName: ' ', auditorName: null })),
      '— · — · Internal · 15 Oct 2026, 10:00 AM · Auditor: —',
    );
  });
});
