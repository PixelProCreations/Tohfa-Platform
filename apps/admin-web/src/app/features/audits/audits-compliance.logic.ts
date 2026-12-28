/** Audit History & Compliance: the headline counts and the completed audit cards. */
import { NO_VALUE, istDay, orDash } from './audits-dates.logic';
import { includesText } from './audits-schedule.logic';
import { at } from './audits.strings';
import type { AuditComplianceCountsDto, AuditSummaryDto, AuditType } from './audits.types';

/** Without the compliance summary, "completed" counts the loaded rows. */
export function complianceHeadline(counts: AuditComplianceCountsDto | undefined, loadedRows: number): string {
  return at('admin.audits.compliance.count', {
    completed: counts?.compliant ?? (loadedRows > 0 ? loadedRows : NO_VALUE),
    redFlagged: orDash(counts?.redFlaggedAudits),
  });
}

export interface ComplianceCard {
  id: string;
  title: string;
  badge: string;
  redFlagged: boolean;
  details: string;
}

export function complianceCard(a: AuditSummaryDto): ComplianceCard {
  return {
    id: a.id,
    title: at('admin.audits.compliance.cardTitle', { code: a.id, farmer: orDash(a.farmerName) }),
    badge: at(a.redFlagged ? 'admin.audits.compliance.badge.redFlag' : 'admin.audits.compliance.badge.completed'),
    redFlagged: a.redFlagged,
    details: at('admin.audits.compliance.details', {
      type: at(`admin.audits.management.type.${a.auditType}`),
      date: orDash(istDay(a.scheduledFor)),
      score: a.totalScore === null ? NO_VALUE : `${a.totalScore}/${a.maxScore}`,
      major: a.findingCounts.major,
      minor: a.findingCounts.minor,
      tier: a.tier === null ? at('admin.audits.compliance.tierPending') : at('admin.audits.compliance.tier', { tier: a.tier }),
    }),
  };
}

export function filterCompliance(audits: readonly AuditSummaryDto[], type: AuditType | null, query: string): AuditSummaryDto[] {
  return audits.filter((a) => (type === null || a.auditType === type) && includesText([a.id, a.farmerName], query));
}
