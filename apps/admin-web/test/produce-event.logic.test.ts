/** Create / Edit platform event (BR-58): checks in mobile's order and exact bodies. Run with `npm run test:unit`. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  checkEventForm,
  createEventBody,
  emptyEventForm,
  eventFormFrom,
  eventWhen,
  isoToDdMmYyyy,
  parseClock,
  parseDdMmYyyy,
  updateEventBody,
} from '../src/app/features/produce/produce-event.logic';
import type { PlatformEventDto } from '../src/app/features/produce/produce.types';

const event: PlatformEventDto = {
  id: 'e1', title: 'Soil workshop', description: null, eventType: 'WORKSHOP', eventDate: '2027-01-10', startTime: '10:00:00', endTime: null,
  locationName: 'Ooty', targetAudience: 'FARMER', isPublished: true, createdAt: '2026-12-01T00:00:00Z', updatedAt: null,
};
const form = (over = {}) => ({ ...emptyEventForm(), title: 'Soil workshop', startDate: '10-01-2027', audienceConfirmed: true, ...over });

describe('dates and times', () => {
  it('reads DD-MM-YYYY real days only', () => {
    assert.equal(parseDdMmYyyy('5/1/2027'), '2027-01-05');
    assert.equal(parseDdMmYyyy('30-02-2027'), null);
    assert.equal(parseDdMmYyyy('2027-01-05'), null);
    assert.equal(isoToDdMmYyyy('2027-01-05T00:00:00Z'), '05-01-2027');
  });
  it('reads 24-hour and AM/PM times', () => {
    assert.equal(parseClock('9:05'), '09:05');
    assert.equal(parseClock('12:00 am'), '00:00');
    assert.equal(parseClock('1:30 PM'), '13:30');
    for (const bad of ['24:00', '13:00 PM', '10:60', 'noon']) assert.equal(parseClock(bad), null);
  });
  it('words when an event runs', () => {
    assert.equal(eventWhen(event, '10:00:00'), '10 Jan 2027, 10:00:00');
    assert.equal(eventWhen(event, null), '10 Jan 2027');
  });
});

describe('BR-58: form checks, in order', () => {
  const problem = (over: object, can = true) => { const r = checkEventForm(form(over), can); return r.ok ? null : r.message; };
  it('stops at the first problem', () => {
    assert.equal(problem({}, false), 'You do not have permission to manage platform events.');
    assert.equal(problem({ title: ' ', startDate: '' }), 'Please enter an Event Title.');
    assert.equal(problem({ startDate: '32-01-2027' }), 'Please enter the start date as DD-MM-YYYY.');
    assert.equal(problem({ endTime: '25:00' }), 'Please enter times as HH:MM or HH:MM AM/PM.');
    assert.equal(problem({ audienceConfirmed: false }), 'Please confirm the target audience before publishing.');
    assert.equal(problem({}), null);
  });
});

describe('BR-58: bodies', () => {
  const values = (over = {}) => { const r = checkEventForm(form(over), true); if (!r.ok) throw new Error(r.message); return r.values; };
  it('publishes on create and never sends the end date or register link', () => {
    assert.deepEqual(createEventBody(values({ startTime: '10:00 AM', endDate: '11-01-2027', registerLink: 'https://x' })), {
      title: 'Soil workshop', eventType: 'WORKSHOP', eventDate: '2027-01-10', startTime: '10:00', targetAudience: 'ALL', isPublished: true,
    });
  });
  it('edits only what changed', () => {
    const start = { ...eventFormFrom(event), audienceConfirmed: true };
    const run = (over: object) => { const r = checkEventForm({ ...start, ...over }, true); if (!r.ok) throw new Error(r.message); return updateEventBody(r.values, event); };
    assert.equal(start.startTime, '10:00');
    assert.deepEqual(run({}), {});
    assert.deepEqual(run({ location: ' ', startTime: '', audience: 'ALL', startDate: '11-01-2027' }), {
      eventDate: '2027-01-11', startTime: null, locationName: null, targetAudience: 'ALL',
    });
  });
});
