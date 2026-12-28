/** Schedule Audit form: IST date and time, and the POST / PATCH bodies. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  auditorFieldValue,
  buildCreateBody,
  buildUpdateBody,
  draftFromAudit,
  emptyDraft,
  farmOptions,
  farmerOptionLabel,
  parseTimeInput,
  toScheduledFor,
  type ScheduleAuditDraft,
} from '../src/app/features/audits/audits-form.logic';
import { detail } from './audits-fixtures';

const draft = (over: Partial<ScheduleAuditDraft> = {}): ScheduleAuditDraft => ({
  ...emptyDraft(),
  farmerId: 'f-1',
  date: '20/10/2026',
  startTime: '10:00 AM',
  ...over,
});

describe('audit date and time', () => {
  it('reads 12-hour and 24-hour times', () => {
    assert.deepEqual(parseTimeInput('12:05 am'), { hour: 0, minute: 5 });
    assert.deepEqual(parseTimeInput('12:00 PM'), { hour: 12, minute: 0 });
    assert.deepEqual(parseTimeInput('2:30PM'), { hour: 14, minute: 30 });
    assert.deepEqual(parseTimeInput('14:30'), { hour: 14, minute: 30 });
    for (const bad of ['', '25:00', '10:60', '13:00 PM', '10:00 XM']) assert.equal(parseTimeInput(bad), null, bad);
  });

  it('sends the IST wall clock with its offset, so the day cannot drift', () => {
    assert.equal(toScheduledFor('20/10/2026', '01:00 AM'), '2026-10-20T01:00:00+05:30');
    assert.equal(toScheduledFor('31/02/2026', '01:00 AM'), null);
  });
});

describe('POST /admin/audits body', () => {
  it('needs a farmer, a date and a time', () => {
    assert.deepEqual(buildCreateBody(draft({ farmerId: null })), { ok: false, error: 'Choose a farmer.' });
    assert.deepEqual(buildCreateBody(draft({ date: '' })), { ok: false, error: 'Enter the date as DD/MM/YYYY.' });
    assert.deepEqual(buildCreateBody(draft({ startTime: '' })), { ok: false, error: 'Enter the start time as HH:MM AM/PM.' });
  });

  it('BR-03: never sends the fiscal year or quarter; INTERNAL never sends an agency', () => {
    assert.deepEqual(buildCreateBody(draft({ farmId: 'farm-1', externalAgencyName: 'ignored', auditorUserId: 'u-9' })), {
      ok: true,
      body: { farmerId: 'f-1', auditType: 'INTERNAL', scheduledFor: '2026-10-20T10:00:00+05:30', farmId: 'farm-1', auditorUserId: 'u-9' },
    });
  });

  it('EXTERNAL needs an agency of 2 to 200 characters and never sends an auditor', () => {
    const external = (name: string) => buildCreateBody(draft({ auditType: 'EXTERNAL', externalAgencyName: name, auditorUserId: 'u-9' }));
    const invalid = { ok: false, error: 'Enter the external agency name (2 to 200 characters).' };
    assert.deepEqual(external(' a '), invalid);
    assert.deepEqual(external('a'.repeat(201)), invalid);
    assert.deepEqual(external(' AgriCert '), {
      ok: true,
      body: { farmerId: 'f-1', auditType: 'EXTERNAL', scheduledFor: '2026-10-20T10:00:00+05:30', externalAgencyName: 'AgriCert' },
    });
  });
});

describe('PATCH /admin/audits/{id} body', () => {
  it('prefills from the audit in IST', () => {
    const d = draftFromAudit(detail({ scheduledFor: '2026-10-14T20:00:00.000Z' }));
    assert.equal(d.date, '15/10/2026');
    assert.equal(d.startTime, '01:30 AM');
    assert.equal(d.farmerLabel, 'Selvi (TOHFA-F-2026-0131)');
    assert.equal(d.farmLabel, 'Coonoor farm · —, Zone A');
  });

  it('sends only what changed', () => {
    const audit = detail();
    const d = draftFromAudit(audit);
    assert.deepEqual(buildUpdateBody(audit, d), { ok: false, error: 'Change the date, time or farm before saving.' });
    assert.deepEqual(buildUpdateBody(audit, { ...d, startTime: '11:00 AM' }), { ok: true, body: { scheduledFor: '2026-10-15T11:00:00+05:30' } });
    assert.deepEqual(buildUpdateBody(audit, { ...d, farmId: 'farm-2' }), { ok: true, body: { farmId: 'farm-2' } });
  });

  it('refuses an audit that is no longer scheduled', () => {
    const audit = detail({ status: 'IN_PROGRESS' });
    assert.deepEqual(buildUpdateBody(audit, { ...draftFromAudit(audit), startTime: '11:00 AM' }), {
      ok: false,
      error: 'Only a scheduled audit can be changed.',
    });
  });

  it('checks a changed agency name on an EXTERNAL audit', () => {
    const audit = detail({ auditType: 'EXTERNAL', externalAgencyName: 'AgriCert', auditorName: null });
    const d = draftFromAudit(audit);
    assert.deepEqual(buildUpdateBody(audit, { ...d, externalAgencyName: 'x' }), { ok: false, error: 'Enter the external agency name (2 to 200 characters).' });
    assert.deepEqual(buildUpdateBody(audit, { ...d, externalAgencyName: 'Organic India' }), { ok: true, body: { externalAgencyName: 'Organic India' } });
  });
});

describe('form choices', () => {
  it('names farmers and their registered farms', () => {
    assert.equal(farmerOptionLabel({ fullName: 'Selvi', tohfaFarmerId: 'T-1' }), 'Selvi (T-1)');
    const farm = { id: 'l-1', name: 'Hill farm', village: null, taluk: null, district: 'Nilgiris', isPrimary: true, plots: [] };
    assert.deepEqual(farmOptions({ landLocations: [farm], zone: { name: 'Zone A' } }), [{ id: 'l-1', label: 'Hill farm · Nilgiris, Zone A' }]);
    assert.deepEqual(farmOptions({ landLocations: [{ ...farm, village: 'Coonoor' }], zone: null }), [{ id: 'l-1', label: 'Hill farm · Coonoor, —' }]);
  });

  it('shows the auditor only while it is the loaded one', () => {
    const audit = detail();
    assert.equal(auditorFieldValue(audit, draftFromAudit(audit)), 'S. Mohan');
    assert.equal(auditorFieldValue(undefined, draft()), '—');
    assert.equal(auditorFieldValue(undefined, draft({ auditType: 'EXTERNAL', externalAgencyName: 'AgriCert' })), 'AgriCert');
  });
});
