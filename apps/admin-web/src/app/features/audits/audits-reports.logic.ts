/** Generate Audit Report, Report Configuration and Report History. No endpoint backs their lists, so none is invented. */
import { orDash } from './audits-dates.logic';
import type { AuditsStringKey } from './audits.strings';
import type { TierThresholdsDto } from './audits.types';

export type ReportAction = { kind: 'open'; auditId: string } | { kind: 'configure' } | { kind: 'none' };

/** The only report the API renders is one audit's PDF: the audit opened last, as on mobile. Otherwise the button configures. */
export function reportAction(auditId: string | null, canGenerate: boolean): ReportAction {
  if (!canGenerate) return { kind: 'none' };
  const id = auditId?.trim() ?? '';
  return id === '' ? { kind: 'configure' } : { kind: 'open', auditId: id };
}

export const REPORT_TYPES: readonly { id: string; label: AuditsStringKey; icon: string }[] = [
  { id: 'summary', label: 'admin.audits.generateReport.type.summary', icon: 'description' },
  { id: 'farmer', label: 'admin.audits.generateReport.type.farmer', icon: 'agriculture' },
  { id: 'quarterly', label: 'admin.audits.generateReport.type.quarterly', icon: 'calendar_month' },
  { id: 'findings', label: 'admin.audits.generateReport.type.findings', icon: 'error' },
  { id: 'certification', label: 'admin.audits.generateReport.type.certification', icon: 'check_circle' },
  { id: 'tiers', label: 'admin.audits.generateReport.type.tiers', icon: 'workspace_premium' },
];

/** The tiers in effect, in the server's order. */
export function tierOptions(thresholds: TierThresholdsDto | undefined): string[] {
  return (thresholds?.tiers ?? []).map((band) => orDash(band.label));
}

export const REPORT_HISTORY_STATUSES: readonly { id: string; label: AuditsStringKey }[] = [
  { id: 'all', label: 'admin.audits.reportHistory.status.all' },
  { id: 'ready', label: 'admin.audits.reportHistory.status.ready' },
  { id: 'generating', label: 'admin.audits.reportHistory.status.generating' },
  { id: 'failed', label: 'admin.audits.reportHistory.status.failed' },
];
