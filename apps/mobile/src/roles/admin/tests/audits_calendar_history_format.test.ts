import { describe, expect, it } from 'vitest';
import type { AuditSummaryDto } from '../api/audits';
import { daysUntil, toCalendarEntry, toHistoryRecord, trendText } from '../screens/audits/auditScreensFormat';

function audit(over: Partial<AuditSummaryDto> = {}): AuditSummaryDto {
  return {
    id: 'a1', farmerId: 'f1', tohfaFarmerId: 'TOHFA-F-2026-0234', farmerName: 'Vijay Anand',
    farmId: null, farmName: null, zoneId: null, zoneName: 'Ooty', fiscalYear: '2026-27', quarter: 2,
    auditType: 'INTERNAL', status: 'COMPLETED', scheduledFor: '2026-09-14T04:30:00.000Z',
    startedAt: null, completedAt: '2026-09-14T08:00:00.000Z', auditorUserId: null, auditorName: 'Ravi K.',
    externalAgencyName: null, totalScore: 78, maxScore: 100, tier: 'GOOD', majorViolationsCount: 0,
    findingCounts: { major: 0, minor: 0, observation: 0, openMajor: 0 }, redFlagged: false,
    ...over,
  };
}

describe('audit calendar / history mapping', () => {
  it('maps a calendar row and dashes missing fields', () => {
    const e = toCalendarEntry(audit({ zoneName: null, auditorName: null }));
    expect(e.id).toBe('a1');
    expect(e.farmerId).toBe('f1');
    expect(e.location).toBe('—');
    expect(e.day).toBe('14');
    expect(e.auditorLabel).toContain('—');
  });

  it('maps a history row with score and violations', () => {
    const r = toHistoryRecord(audit({ majorViolationsCount: 2, auditType: 'EXTERNAL', externalAgencyName: 'AgriCert Co.' }));
    expect(r.auditor).toBe('AgriCert Co.');
    expect(r.title).toContain('78/100');
    expect(r.violations).toContain('2');
  });

  it('shows a dash score when not yet scored', () => {
    expect(toHistoryRecord(audit({ totalScore: null })).title).toContain('—');
  });

  it('trend is null with fewer than two scored audits and reports change otherwise', () => {
    expect(trendText([audit()])).toBeNull();
    const older = audit({ id: 'a0', totalScore: 70, completedAt: '2026-06-10T08:00:00.000Z', scheduledFor: '2026-06-10T04:30:00.000Z' });
    expect(trendText([audit(), older])).toContain('78/100');
    const worse = audit({ id: 'a2', totalScore: 60 });
    expect(trendText([worse, older])).toContain('-10');
  });

  it('daysUntil counts IST days and never goes negative', () => {
    expect(daysUntil('2026-09-30', new Date('2026-09-25T06:00:00Z'))).toBe(5);
    expect(daysUntil('2026-09-20', new Date('2026-09-25T06:00:00Z'))).toBe(0);
    expect(daysUntil(null, new Date())).toBeNull();
  });
});
