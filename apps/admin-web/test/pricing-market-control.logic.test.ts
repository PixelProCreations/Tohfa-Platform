/** Dashboard Market Control: overall status, schedules, validation and the fan-out over warehouses (BR-296). */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  closeReasonError,
  fanOutFeedbackMessage,
  groupUpcomingSchedules,
  istDateChoices,
  istTimeChoices,
  marketStatusBody,
  marketToggleAction,
  marketUrl,
  nextOccurrenceMs,
  runFanOut,
  scheduleBody,
  scheduleDateTimeError,
  scheduleRowText,
  summarizeMarketStatus,
} from '../src/app/features/dashboard/market-control/market-control.logic';

/** 27 Dec 2026, 10:00 IST. */
const NOW = new Date('2026-12-27T04:30:00Z');
const schedule = (over: object = {}) => ({ id: 's1', warehouseId: 'w1', mode: 'OPEN' as const, scheduleDate: '2026-12-28', scheduleTime: '06:00', repeatRule: 'ONE_TIME' as const, isActive: true, notes: null, ...over });

describe('status', () => {
  it('summarises every warehouse and offers one action', () => {
    const s = (...open: boolean[]) => summarizeMarketStatus(open.map((isMarketOpen) => ({ isMarketOpen })));
    assert.deepEqual([s(), s(true, true), s(false), s(true, false)], ['NONE', 'OPEN', 'CLOSED', 'PARTIAL']);
    assert.deepEqual([marketToggleAction('NONE'), marketToggleAction('OPEN'), marketToggleAction('PARTIAL'), marketToggleAction('CLOSED')], [null, 'CLOSE', 'CLOSE', 'OPEN']);
  });
});

describe('payloads', () => {
  it('needs a trimmed 3 to 500 character reason to close, none to open', () => {
    assert.equal(closeReasonError(' ab '), 'TOO_SHORT');
    assert.equal(closeReasonError('abc'), null);
    assert.equal(closeReasonError('x'.repeat(501)), 'TOO_LONG');
    assert.deepEqual(marketStatusBody('CLOSE', ' holiday '), { isMarketOpen: false, reason: 'holiday' });
    assert.deepEqual(marketStatusBody('OPEN', ''), { isMarketOpen: true });
  });
  it('builds a schedule, notes only when written', () => {
    const form = { mode: 'CLOSE' as const, date: '2026-12-28', time: '18:00', repeat: 'WEEKLY' as const, notes: ' ' };
    assert.deepEqual(scheduleBody(form), { mode: 'CLOSE', scheduleDate: '2026-12-28', scheduleTime: '18:00', repeatRule: 'WEEKLY' });
    assert.equal(scheduleBody({ ...form, notes: ' n ' }).notes, 'n');
  });
  it('addresses a warehouse', () => {
    assert.equal(marketUrl('w1', 'market-status'), '/v1/admin/warehouses/w1/market-status');
    assert.equal(marketUrl('w1', 'market-schedules', 's/1'), '/v1/admin/warehouses/w1/market-schedules/s%2F1');
  });
});

describe('schedule form', () => {
  it('refuses a missing time, and a past one unless it repeats', () => {
    assert.equal(scheduleDateTimeError('', '', 'ONE_TIME', NOW), 'MISSING');
    assert.equal(scheduleDateTimeError('2026-12-27', '10:00', 'ONE_TIME', NOW), 'PAST');
    assert.equal(scheduleDateTimeError('2026-12-27', '10:00', 'CUSTOM', NOW), 'PAST');
    assert.equal(scheduleDateTimeError('2026-12-27', '10:00', 'DAILY', NOW), null);
    assert.equal(scheduleDateTimeError('2026-12-27', '11:00', 'ONE_TIME', NOW), null);
  });
  it('offers the next seven IST days and hourly slots 06:00 to 22:00', () => {
    const days = istDateChoices(NOW, 7);
    assert.deepEqual([days[0], days[6]?.value], [{ value: '2026-12-27', label: '27 Dec 2026' }, '2027-01-02']);
    const times = istTimeChoices();
    assert.deepEqual([times.length, times[0]?.label, times[16]?.value], [17, '06:00 AM', '22:00']);
  });
});

describe('upcoming schedules', () => {
  it('finds the next occurrence of a repeat', () => {
    assert.equal(nextOccurrenceMs(schedule({ scheduleDate: '2026-12-01', repeatRule: 'DAILY' }), NOW), Date.parse('2026-12-28T00:30:00Z'));
    assert.equal(nextOccurrenceMs(schedule({ scheduleDate: '2026-12-01' }), NOW), null);
  });
  it('shows the same schedule of several warehouses once, soonest first', () => {
    const groups = groupUpcomingSchedules([schedule({ id: 'late', scheduleDate: '2026-12-30' }), schedule(), schedule({ id: 's2', warehouseId: 'w2' }), schedule({ id: 'off', isActive: false })], NOW);
    assert.deepEqual(groups.map((g) => g.members.map((m) => m.scheduleId)), [['s1', 's2'], ['late']]);
    assert.ok(groups[0]);
    assert.deepEqual(scheduleRowText(groups[0]), { title: 'Market opens', when: '28 Dec 2026 at 06:00 AM · One Time' });
  });
});

describe('fan-out', () => {
  it('reports which warehouses failed instead of hiding them', async () => {
    const summary = await runFanOut(['a', 'b', 'c'], (id) => (id === 'b' ? Promise.reject(new Error('no')) : Promise.resolve(id)));
    assert.deepEqual([summary.outcome, summary.succeeded, summary.failedWarehouseIds], ['PARTIAL', 2, ['b']]);
    assert.equal(fanOutFeedbackMessage(summary), 'Done for 2 of 3 warehouses. Try again for the rest.');
    assert.equal((await runFanOut(['a'], () => Promise.reject(new Error('no')))).outcome, 'NONE');
    assert.equal(fanOutFeedbackMessage(await runFanOut(['a'], () => Promise.resolve())), 'Done for all 1 warehouses.');
  });
});
