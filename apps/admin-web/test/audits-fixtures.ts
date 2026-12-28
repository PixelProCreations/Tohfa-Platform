/** Shared builders for the audits*.test.ts files. */
import type { AuditComplianceCountsDto, AuditDetailDto, AuditSummaryDto } from '../src/app/features/audits/audits.types';

export const COUNTS: AuditComplianceCountsDto = {
  farmersInScope: 40,
  compliant: 20,
  pending: 12,
  nonCompliant: 8,
  overdueAudits: 3,
  farmersWithoutCurrentQuarterAudit: 5,
  redFlaggedAudits: 4,
  redFlaggedFarmers: 2,
  openMajorFindings: 17,
  scheduledThisQuarter: 9,
};

export function summary(over: Partial<AuditSummaryDto> = {}): AuditSummaryDto {
  return {
    id: 'ab12cd34-0000-4000-8000-000000000001',
    farmerId: 'f-1',
    tohfaFarmerId: 'TOHFA-F-2026-0131',
    farmerName: 'Selvi',
    farmId: 'farm-1',
    farmName: 'Coonoor farm',
    zoneId: 'z-1',
    zoneName: 'Zone A',
    fiscalYear: '2026-27',
    quarter: 3,
    auditType: 'INTERNAL',
    status: 'SCHEDULED',
    scheduledFor: '2026-10-15T04:30:00.000Z',
    startedAt: null,
    completedAt: null,
    auditorUserId: 'u-1',
    auditorName: 'S. Mohan',
    externalAgencyName: null,
    totalScore: null,
    maxScore: 100,
    tier: null,
    majorViolationsCount: 0,
    findingCounts: { major: 0, minor: 0, observation: 0, openMajor: 0 },
    redFlagged: false,
    ...over,
  };
}

export function detail(over: Partial<AuditDetailDto> = {}): AuditDetailDto {
  return {
    ...summary(),
    summary: null,
    reportUpload: null,
    redFlagReason: null,
    redFlaggedAt: null,
    redFlaggedByName: null,
    cancelledReason: null,
    cancelledAt: null,
    createdByName: 'Admin',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: null,
    categoryScores: [],
    findings: [],
    ...over,
  };
}
