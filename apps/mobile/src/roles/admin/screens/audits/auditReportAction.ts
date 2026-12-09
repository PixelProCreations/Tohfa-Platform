/**
 * What an audit screen's "report" button may do. The only real report is
 * GET /admin/audits/{id}/report (audit.report.generate, docs/openapi.yaml
 * downloadAuditReport), so a screen previews it only when it holds the id of a
 * real audit; otherwise the action is unavailable. There is no third option:
 * a button that says "downloaded" without fetching anything is how these
 * screens used to mislead admins.
 *
 * React-free so tests/audit_report_no_fake_download.test.ts runs it in plain
 * Node. The server stays the authority on the permission and on the audit's
 * state (409 before COMPLETED, 404 outside the caller's zone); those come back
 * through the Preview's own error handling.
 */
import { getAuditReportUrl, type AuditReportVariant } from '../../api/audits';
import type { TranslationKey } from '../../i18n';

export const AUDIT_REPORT_PREVIEW_KEYS = {
  /** The viewer's title and the Preview button's screen-reader name. */
  title: 'admin.documentPreview.auditReport.title',
  /** Shown beside a disabled Preview when the screen has no audit to fetch. */
  unavailable: 'admin.documentPreview.auditReport.unavailable',
} as const satisfies Record<string, TranslationKey>;

/** The key a screen's single report Preview spins on. */
export const AUDIT_REPORT_PREVIEW_KEY = 'audit-report';

export type AuditReportAction = { kind: 'preview'; auditId: string } | { kind: 'unavailable' };

/**
 * Preview when there is a non-blank audit id and the caller may generate the
 * report; unavailable otherwise. `canGenerate` defaults to true for screens
 * that are not handed a permission check: the server still refuses without
 * audit.report.generate, and the Preview shows that as a failure.
 */
export function auditReportAction(auditId: string | null | undefined, canGenerate = true): AuditReportAction {
  const id = typeof auditId === 'string' ? auditId.trim() : '';
  if (id === '' || !canGenerate) return { kind: 'unavailable' };
  return { kind: 'preview', auditId: id };
}

/**
 * The Preview source for one audit's generated report. getUrl asks the server
 * again on every tap, because the signed link it returns lives only 5 minutes.
 * getAuditReportUrl has its own timeout and takes no signal, so the viewer's
 * signal is not forwarded; a cancelled tap simply ignores the late result.
 */
export function auditReportPreviewSource(
  auditId: string,
  fetchUrl: (auditId: string, variant: AuditReportVariant) => Promise<string> = getAuditReportUrl,
): { getUrl: (signal?: AbortSignal) => Promise<string>; contentType: string } {
  return { getUrl: () => fetchUrl(auditId, 'generated'), contentType: 'application/pdf' };
}
