/** Audit Schedule & Assignment: badges, row actions, filters, search and the cancel reason. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EMPTY_SCHEDULE_FILTERS,
  countText,
  isAnyFilterActive,
  isValidReason,
  matchesSearch,
  mergeOptions,
  parseDayInput,
  parseScoreBound,
  scheduleStatus,
  statusTone,
  toListFilters,
  toScheduleRow,
  withinScore,
} from '../src/app/features/audits/audits-schedule.logic';
import { summary } from './audits-fixtures';

const NOW = new Date('2026-10-10T06:00:00.000Z');
const PAST = '2026-10-01T04:30:00Z';

describe('schedule rows', () => {
  it('maps every status, a live audit in the past being past due', () => {
    assert.equal(scheduleStatus(summary(), NOW), 'scheduled');
    assert.equal(scheduleStatus(summary({ status: 'IN_PROGRESS' }), NOW), 'inProgress');
    assert.equal(scheduleStatus(summary({ scheduledFor: PAST }), NOW), 'pastDue');
    assert.equal(scheduleStatus(summary({ status: 'IN_PROGRESS', scheduledFor: PAST }), NOW), 'pastDue');
    assert.equal(scheduleStatus(summary({ status: 'COMPLETED', scheduledFor: PAST }), NOW), 'completed');
    assert.equal(scheduleStatus(summary({ status: 'CANCELLED' }), NOW), 'cancelled');
    assert.deepEqual(
      (['completed', 'pastDue', 'cancelled', 'scheduled', 'inProgress'] as const).map(statusTone),
      ['success', 'danger', 'danger', 'info', 'warning'],
    );
  });

  it('allows edit on SCHEDULED only, cancel on SCHEDULED or IN_PROGRESS, nothing on COMPLETED', () => {
    const flags = (status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED') => {
      const r = toScheduleRow(summary({ status }), NOW);
      return [r.isEditable, r.isCancellable, r.isViewOnly];
    };
    assert.deepEqual(flags('SCHEDULED'), [true, true, false]);
    assert.deepEqual(flags('IN_PROGRESS'), [false, true, false]);
    assert.deepEqual(flags('COMPLETED'), [false, false, true]);
  });

  it('writes the card title and details as mobile does', () => {
    const row = toScheduleRow(summary(), NOW);
    assert.equal(row.title, '— · Selvi');
    assert.equal(row.details, 'Coonoor farm, Zone A · Internal · 15 Oct 2026, 10:00 AM · Auditor S. Mohan');
    const external = toScheduleRow(summary({ auditType: 'EXTERNAL', externalAgencyName: 'AgriCert', farmName: null }), NOW);
    assert.equal(external.details, '—, Zone A · External · 15 Oct 2026, 10:00 AM · Auditor: AgriCert');
  });

  it('counts in the singular and the plural', () => {
    assert.equal(countText(1), '1 active schedule');
    assert.equal(countText(0), '0 active schedules');
  });
});

describe('schedule filters', () => {
  it('searches farmer, code, farm, zone, auditor and agency', () => {
    const a = summary({ externalAgencyName: 'AgriCert' });
    for (const q of ['', ' selvi ', '0131', 'coonoor', 'zone a', 'mohan', 'agricert']) assert.equal(matchesSearch(a, q), true, q);
    assert.equal(matchesSearch(a, 'nobody'), false);
  });

  it('reads score bounds; a scoreless audit is outside any bound', () => {
    assert.equal(parseScoreBound(' '), null);
    assert.equal(parseScoreBound('abc'), null);
    assert.equal(parseScoreBound('40'), 40);
    assert.equal(withinScore({ totalScore: null }, null, null), true);
    assert.equal(withinScore({ totalScore: null }, 10, null), false);
    assert.equal(withinScore({ totalScore: 78 }, 70, 80), true);
    assert.equal(withinScore({ totalScore: 81 }, null, 80), false);
  });

  it('parses only real calendar dates', () => {
    assert.equal(parseDayInput('05-10-2026'), '2026-10-05');
    assert.equal(parseDayInput('5/10/2026'), '2026-10-05');
    assert.equal(parseDayInput('31-02-2026'), null);
    assert.equal(parseDayInput('2026-10-05'), null);
  });

  it('asks for whole IST days and never for cancelled audits', () => {
    const f = { ...EMPTY_SCHEDULE_FILTERS, farmerId: 'f-1', type: 'EXTERNAL' as const, dateFrom: '01-10-2026', dateTo: '02-10-2026' };
    assert.deepEqual(toListFilters(f), {
      status: ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED'],
      farmerId: 'f-1',
      zoneId: undefined,
      type: 'EXTERNAL',
      scheduledFrom: '2026-10-01T00:00:00+05:30',
      scheduledTo: '2026-10-02T23:59:59+05:30',
    });
    assert.equal(toListFilters({ ...EMPTY_SCHEDULE_FILTERS, dateFrom: 'soon' }).scheduledFrom, undefined);
  });

  it('knows when any filter is on', () => {
    assert.equal(isAnyFilterActive(EMPTY_SCHEDULE_FILTERS), false);
    assert.equal(isAnyFilterActive({ ...EMPTY_SCHEDULE_FILTERS, minScore: '1' }), true);
  });

  it('collects farmer and zone choices from the rows and keeps the earlier ones', () => {
    const first = mergeOptions({ farmers: [], zones: [] }, [summary()]);
    assert.deepEqual(first, { farmers: [{ id: 'f-1', label: 'TOHFA-F-2026-0131 · Selvi' }], zones: [{ id: 'z-1', label: 'Zone A' }] });
    assert.equal(mergeOptions(first, [summary({ zoneId: null })]), first);
    const second = mergeOptions(first, [summary({ farmerId: 'f-2', tohfaFarmerId: 'TOHFA-F-2026-0001', farmerName: 'Anbu' })]);
    assert.deepEqual(second.farmers.map((o) => o.id), ['f-2', 'f-1']);
  });
});

describe('cancel / red-flag reason', () => {
  it('needs 3 to 500 characters after trimming', () => {
    assert.equal(isValidReason('  ab '), false);
    assert.equal(isValidReason(' abc '), true);
    assert.equal(isValidReason('x'.repeat(500)), true);
    assert.equal(isValidReason('x'.repeat(501)), false);
  });
});
