/** Which view the URL opens, Back, the permission of each view and action, the paths and the list query. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { auditPath, listAuditsQuery, reasonBody } from '../src/app/features/audits/audits-api.logic';
import { REPORT_HISTORY_STATUSES, reportAction, tierOptions } from '../src/app/features/audits/audits-reports.logic';
import { AUDIT_VIEWS, PERM, auditQueryParams, canOpen, parentTarget, parseAuditView } from '../src/app/features/audits/audits-views.logic';

const only = (...codes: string[]) => (code: string) => codes.includes(code);

describe('audit views', () => {
  it('opens the home for no tab or an unknown one', () => {
    assert.equal(parseAuditView(undefined), 'home');
    assert.equal(parseAuditView('findings'), 'home');
    assert.equal(parseAuditView('schedule'), 'schedule');
  });

  it('keeps the audit and its origin in the query', () => {
    assert.deepEqual(auditQueryParams({ view: 'home' }), {});
    assert.deepEqual(auditQueryParams({ view: 'detail', id: 'a', from: 'schedule' }), { tab: 'detail', id: 'a', from: 'schedule' });
  });

  it('goes back the way the mobile flow does', () => {
    const back = (view: (typeof AUDIT_VIEWS)[number], from?: 'schedule' | 'records' | 'report-config') => parentTarget({ view, id: 'a', from });
    assert.equal(back('home'), null);
    assert.deepEqual(back('schedule'), { view: 'home' });
    assert.deepEqual(back('detail'), { view: 'home' });
    assert.deepEqual(back('detail', 'schedule'), { view: 'schedule' });
    assert.deepEqual(back('inspection', 'schedule'), { view: 'detail', id: 'a', from: 'schedule' });
    assert.deepEqual(back('audit-history'), { view: 'detail', id: 'a', from: undefined });
    assert.deepEqual(back('timeline'), { view: 'audit-history', id: 'a', from: undefined });
    assert.deepEqual(back('report'), { view: 'audit-history', id: 'a', from: undefined });
    assert.deepEqual(back('records'), { view: 'history' });
    assert.deepEqual(back('form'), { view: 'schedule' });
    assert.deepEqual(back('form', 'records'), { view: 'records', id: 'a' });
    assert.deepEqual(back('report-config'), { view: 'generate-report' });
    assert.deepEqual(back('report-history'), { view: 'home' });
    assert.deepEqual(back('report-history', 'report-config'), { view: 'report-config' });
  });

  it('needs audit.view everywhere and the action code where the whole view is that action', () => {
    for (const view of AUDIT_VIEWS) {
      assert.equal(canOpen(view, () => true), true);
      assert.equal(canOpen(view, only(PERM.schedule, PERM.report)), false, view);
    }
    assert.equal(canOpen('form', only(PERM.view)), false);
    assert.equal(canOpen('generate-report', only(PERM.view)), false);
    assert.equal(canOpen('inspection', only(PERM.view)), true);
    assert.equal(canOpen('report-config', only(PERM.view, PERM.report)), true);
  });

  it('uses only codes docs/rbac.json has', () => {
    const rbac = readFileSync(new URL('../../../docs/rbac.json', import.meta.url), 'utf8');
    for (const code of Object.values(PERM)) assert.ok(rbac.includes(`"${code}"`), code);
  });
});

describe('audit requests', () => {
  it('encodes the id in the path', () => {
    assert.equal(auditPath('a/b'), '/v1/admin/audits/a%2Fb');
    assert.equal(auditPath('a', 'cancel'), '/v1/admin/audits/a/cancel');
  });

  it('joins the statuses and leaves out what is not set', () => {
    assert.deepEqual(listAuditsQuery({ status: ['SCHEDULED', 'IN_PROGRESS'], farmerId: undefined, limit: 100, cursor: 'c' }), {
      status: 'SCHEDULED,IN_PROGRESS',
      limit: '100',
      cursor: 'c',
    });
  });

  it('trims the reason of a cancel or a red flag', () => assert.deepEqual(reasonBody('  Rain  '), { reason: 'Rain' }));
});

describe('audit reports', () => {
  it('opens the PDF only for a selected audit, else the configuration', () => {
    assert.deepEqual(reportAction('a', true), { kind: 'open', auditId: 'a' });
    assert.deepEqual(reportAction(' ', true), { kind: 'configure' });
    assert.deepEqual(reportAction(null, true), { kind: 'configure' });
    assert.deepEqual(reportAction('a', false), { kind: 'none' });
  });

  it('lists the tiers in effect, a nameless one as a dash', () => {
    assert.deepEqual(tierOptions(undefined), []);
    const band = { code: 'GOOD' as const, label: 'Good', minScore: 60, maxScore: 80, sortOrder: 2 };
    assert.deepEqual(tierOptions({ effectiveFrom: '2026-04-01', tiers: [band, { ...band, label: ' ' }] }), ['Good', '—']);
  });

  it('offers the four mobile status filters', () => assert.equal(REPORT_HISTORY_STATUSES.length, 4));
});
