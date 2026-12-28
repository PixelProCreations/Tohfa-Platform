/** Audit detail, timeline, history, inspection overview, farmer records and compliance history. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { complianceCard, complianceHeadline, filterCompliance } from '../src/app/features/audits/audits-compliance.logic';
import { trendText, toHistoryRecord } from '../src/app/features/audits/audits-farmer.logic';
import { completedSectionIds, overviewActions, overviewProgress, sectionSubtitle, AUDIT_SECTIONS } from '../src/app/features/audits/audits-inspection.logic';
import {
  canClearRedFlagNow,
  canRaiseRedFlagNow,
  categoryScoreRows,
  certificationRows,
  correctiveActionCards,
  documentRows,
  farmLandRows,
  farmerRows,
  previousAuditCards,
  redFlagRows,
  summaryRows,
  type RecordRow,
} from '../src/app/features/audits/audits-records.logic';
import {
  auditCode,
  canDownloadReport,
  defaultHistoryFilters,
  historyListQuery,
  historyYears,
  matchesHistorySearch,
  previousAudit,
  scoreText,
  timelineEntries,
} from '../src/app/features/audits/audits-visit.logic';
import { COUNTS, detail, summary } from './audits-fixtures';

const NOW = new Date('2026-12-31T19:00:00Z');
const values = (rows: readonly RecordRow[]): Record<string, string> => Object.fromEntries(rows.map((r) => [r.id, r.value]));

describe('audit history', () => {
  it('shortens the uuid as the reference', () => assert.equal(auditCode('ab12cd34-0000-4000-8000-000000000001'), 'AB12CD34'));

  it('defaults to the IST year and asks for whole IST years', () => {
    assert.deepEqual(historyYears(NOW), [2027, 2026, 2025]);
    assert.deepEqual(historyListQuery({ ...defaultHistoryFilters(NOW), year: 2026 }), {
      sort: '-scheduledFor',
      limit: 50,
      scheduledFrom: '2025-12-31T18:30:00.000Z',
      scheduledTo: '2026-12-31T18:29:59.999Z',
    });
    assert.deepEqual(historyListQuery({ type: 'external', year: 2026, status: 'cancelled' })?.status, ['CANCELLED']);
  });

  it('has no query for what the API cannot answer', () => {
    assert.equal(historyListQuery({ type: 'fieldVisit', year: 2026, status: 'all' }), null);
    assert.equal(historyListQuery({ type: 'all', year: 2026, status: 'rescheduled' }), null);
  });

  it('searches the short reference too', () => {
    assert.equal(matchesHistorySearch(summary(), 'ab12cd'), true);
    assert.equal(matchesHistorySearch(summary(), 'zone b'), false);
  });

  it('takes the first earlier audit that is not this one', () => {
    const a = summary();
    assert.equal(previousAudit(a, [a, summary({ id: 'p' })])?.id, 'p');
    assert.equal(previousAudit(a, [a]), undefined);
  });

  it('shows a score only once there is one, and the timeline in IST', () => {
    assert.equal(scoreText(summary()), '—');
    assert.equal(scoreText(summary({ totalScore: 78 })), '78/100');
    assert.deepEqual(timelineEntries(detail({ startedAt: '2026-10-15T05:00:00Z' })).map((e) => e.when), ['1 Oct 2026, 05:30 AM', '15 Oct 2026, 10:30 AM', '—']);
  });

  it('downloads the report of a COMPLETED audit with audit.report.generate only', () => {
    assert.equal(canDownloadReport(() => true, 'COMPLETED', false), true);
    assert.equal(canDownloadReport(() => true, 'SCHEDULED', false), false);
    assert.equal(canDownloadReport(() => true, 'COMPLETED', true), false);
    assert.equal(canDownloadReport((c) => c !== 'audit.report.generate', 'COMPLETED', false), false);
  });
});

describe('inspection overview', () => {
  it('has 12 sections; only a COMPLETED audit reads as done', () => {
    assert.equal(AUDIT_SECTIONS.length, 12);
    const none = overviewProgress(completedSectionIds('IN_PROGRESS'));
    assert.deepEqual([none.heading, none.subtext, none.percent], ['0 of 12 sections complete', '— required fields are still missing', 4]);
    const all = overviewProgress(completedSectionIds('COMPLETED'));
    assert.deepEqual([all.heading, all.subtext, all.percent], ['12 of 12 sections complete', 'All required fields are completed and verified', 100]);
    assert.equal(sectionSubtitle(AUDIT_SECTIONS[0]!, false), '— required fields left');
    assert.equal(sectionSubtitle(AUDIT_SECTIONS[11]!, false), 'Rate the farmer based on the audit inspection.');
  });

  it('submits IN_PROGRESS only; Save Draft starts a SCHEDULED audit', () => {
    const run = (status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | undefined, canConduct = true, busy = false) => overviewActions({ status, canConduct, busy });
    assert.deepEqual(run('SCHEDULED'), { canSubmit: false, canSaveDraft: true, draftStartsAudit: true });
    assert.deepEqual(run('IN_PROGRESS'), { canSubmit: true, canSaveDraft: true, draftStartsAudit: false });
    assert.deepEqual(run('COMPLETED'), { canSubmit: false, canSaveDraft: false, draftStartsAudit: false });
    assert.equal(run('IN_PROGRESS', false).canSubmit, false);
    assert.equal(run('IN_PROGRESS', true, true).canSaveDraft, false);
    assert.equal(run(undefined).canSaveDraft, false);
  });
});

describe('farmer records', () => {
  const location = { id: 'l', name: 'Hill farm', village: 'Coonoor', taluk: null, district: 'Nilgiris', isPrimary: true, plots: [{ id: 'p', name: 'A', areaAcres: 1.5 }] };
  const farmer = { id: 'f-1', fullName: 'Selvi K', tohfaFarmerId: 'T-1', mobile: '98xxxxxx10', zone: { name: 'Zone A' }, landLocations: [location], createdAt: '2026-01-05T00:00:00Z' };
  const cert = { id: 'c', certType: 'OTHER' as const, customTypeName: 'Local', certNumber: 'N-1', issuedOn: '2026-01-01', expiresOn: '2026-06-01', verificationStatus: 'VERIFIED' as const, daysToExpiry: -3 };

  it('dashes what no endpoint supplies', () => {
    const v = values(summaryRows(detail()));
    assert.equal(v['summary.farmer'], 'Selvi · TOHFA-F-2026-0131');
    assert.equal(v['summary.scheduled'], '15 Oct 2026, 10:00 AM');
    assert.equal(v['summary.participants'], '—');
    assert.ok(summaryRows(undefined).every((r) => r.value === '—'));
  });

  it('shows the contact exactly as the API returned it, and a dash without the farmer read', () => {
    assert.equal(values(farmerRows(detail(), farmer))['farmer.contact'], '98xxxxxx10');
    assert.equal(values(farmerRows(detail(), undefined))['farmer.contact'], '—');
    assert.equal(values(farmerRows(detail(), undefined))['farmer.name'], 'Selvi');
  });

  it('lists the primary farm and its plots', () => {
    const v = values(farmLandRows(detail(), farmer));
    assert.equal(v['farmLand.location'], 'Hill farm, Coonoor');
    assert.equal(v['farmLand.plot.p'], '1.5 acre');
    assert.equal(values(farmLandRows(detail(), undefined))['farmLand.location'], 'Coonoor farm');
  });

  it('reads a certificate past its expiry as expired, on calendar dates', () => {
    const v = values(certificationRows(cert));
    assert.equal(v['cert.type'], 'Local');
    assert.equal(v['cert.status'], 'Expired');
    assert.equal(v['cert.certifiedDate'], '1 Jan 2026');
    assert.equal(v['cert.verification'], 'Verified');
  });

  it('says which documents are on file; the soil report never is', () => {
    const v = values(documentRows([{ id: 'd', docType: 'ID_PROOF', mimeType: 'image/png', readUrl: null }]));
    assert.deepEqual(v, { 'documents.identity': 'On file', 'documents.land': '—', 'documents.soil': '—' });
  });

  it('leaves the open audit out of the previous ones', () => {
    const a = summary({ id: 'old', totalScore: 80, findingCounts: { major: 1, minor: 2, observation: 0, openMajor: 0 } });
    assert.deepEqual(previousAuditCards([summary(), a], summary().id), [
      { id: 'old', title: '— · Internal', meta: '15 Oct 2026 · 1 major, 2 minor', score: '80/100' },
    ]);
  });

  it('names categories and never counts a missing score as zero (BR-06)', () => {
    const rows = categoryScoreRows(detail({ categoryScores: [{ categoryCode: 'SOIL_LAND', score: null, maxScore: 10 }, { categoryCode: 'FINANCIAL', score: 0, maxScore: 10, remarks: 'ok' }] }));
    assert.deepEqual(rows.map((r) => [r.label, r.score, r.remarks]), [['Soil & Land Management', '—', '—'], ['Financial & Operational', '0/10', 'ok']]);
  });

  it('draws a corrective card only for a finding with an action', () => {
    const f = { id: 'x', auditId: 'a', severity: 'MAJOR' as const, categoryCode: null, description: 'd', correctiveAction: 'Fix it', dueDate: '2026-11-01', resolvedAt: null, createdAt: '' };
    const cards = correctiveActionCards(detail({ findings: [f, { ...f, id: 'y', correctiveAction: null }] }));
    assert.equal(cards.length, 1);
    assert.equal(cards[0]?.statusText, 'Open');
    assert.equal(cards[0]?.lines[2], 'Responsible — · Due 1 Nov 2026');
  });

  it('BR-05: a flag is raised on a COMPLETED audit only, and cleared only while set', () => {
    assert.equal(canRaiseRedFlagNow(detail(), true), false);
    assert.equal(canRaiseRedFlagNow(detail({ status: 'COMPLETED' }), true), true);
    assert.equal(canRaiseRedFlagNow(detail({ status: 'COMPLETED' }), false), false);
    assert.equal(canRaiseRedFlagNow(detail({ status: 'COMPLETED', redFlagged: true }), true), false);
    assert.equal(canClearRedFlagNow(detail({ redFlagged: true }), true), true);
    assert.equal(canClearRedFlagNow(detail(), true), false);
    assert.equal(values(redFlagRows(detail({ redFlagged: true, redFlagReason: 'Residue' })))['redFlag.reason'], 'Residue');
  });
});

describe('history & compliance', () => {
  it('uses the compliance counts, falling back to the loaded rows', () => {
    assert.equal(complianceHeadline(COUNTS, 3), '20 completed · 4 red-flagged');
    assert.equal(complianceHeadline(undefined, 3), '3 completed · — red-flagged');
    assert.equal(complianceHeadline(undefined, 0), '— completed · — red-flagged');
  });

  it('writes the card on the IST day', () => {
    const card = complianceCard(summary({ id: 'a-1', status: 'COMPLETED', scheduledFor: '2026-10-08T19:00:00Z', totalScore: 78, tier: 'GOOD', redFlagged: true }));
    assert.equal(card.title, 'a-1 · Selvi');
    assert.equal(card.badge, 'Red flag');
    assert.equal(card.details, 'Internal · 2026-10-09 · Score 78/100 · 0 major, 0 minor · Tier GOOD');
    assert.match(complianceCard(summary()).details, /Score — · 0 major, 0 minor · Tier not calculated$/);
  });

  it('filters by type and by audit or farmer', () => {
    const rows = [summary({ id: 'one' }), summary({ id: 'two', auditType: 'EXTERNAL', farmerName: 'Anbu' })];
    assert.deepEqual(filterCompliance(rows, 'EXTERNAL', '').map((r) => r.id), ['two']);
    assert.deepEqual(filterCompliance(rows, null, 'SELVI').map((r) => r.id), ['one']);
    assert.deepEqual(filterCompliance(rows, null, 'tw').map((r) => r.id), ['two']);
  });
});

describe('farmer audit history tab', () => {
  it('titles the record by quarter and score', () => {
    const r = toHistoryRecord(summary({ totalScore: 78, majorViolationsCount: 1, completedAt: '2026-10-16T20:00:00Z' }));
    assert.equal(r.title, 'Q3 2026-27 Audit — 78/100');
    assert.equal(r.meta, '17 Oct 2026 · Auditor: S. Mohan');
    assert.equal(r.type, 'Internal');
    assert.equal(r.violations, '1 major violation');
  });

  it('compares the last two scored audits', () => {
    const at = (totalScore: number | null, completedAt: string) => summary({ totalScore, completedAt });
    assert.equal(trendText([at(80, '2026-10-01T00:00:00Z')]), null);
    assert.equal(trendText([at(80, '2026-10-01T00:00:00Z'), at(70, '2026-07-01T00:00:00Z')]), 'Score has improved every audit — latest 80/100.');
    assert.equal(trendText([at(70, '2026-10-01T00:00:00Z'), at(80, '2026-07-01T00:00:00Z')]), 'Latest score 70/100 (-10 since the previous audit).');
  });
});
