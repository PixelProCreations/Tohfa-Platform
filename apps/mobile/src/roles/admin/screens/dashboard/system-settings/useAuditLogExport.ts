/**
 * "Export Audit Log": GET /admin/audit-log/export (auditlog.export, SUPER_ADMIN
 * only, BR-35) with the filters applied on the Audit Log screen, handed to the
 * phone as a CSV file (native/shareCsvFile). A read: no Idempotency-Key.
 *
 * The server refuses (422) a file over system_config.export_max_rows rather
 * than truncating it, so that case gets its own "narrow the filters" message;
 * every other failure uses the admin catalogue's message for its code.
 */
import { useCallback, useRef, useState } from 'react';
import { ApiError } from '../../../../../shell/api/client';
import { exportAuditLogCsv, type ExportAuditLogParams } from '../../../api/auditLog';
import { adminErrorKey } from '../../../api/errors';
import type { TranslationKey } from '../../../i18n';
import type { AppliedAuditFilters } from './systemSettingsLogic';

/** docs/openapi.yaml: `Content-Disposition: attachment; filename="audit-log.csv"`. */
export const AUDIT_EXPORT_FILE_NAME = 'audit-log.csv';

/** The applied filters as the export's query (the same ones the list sends, without paging). */
export function auditExportParams(filters: AppliedAuditFilters): ExportAuditLogParams {
  return {
    from: filters.from,
    to: filters.to,
    action: filters.action ?? undefined,
    entityType: filters.entityType ?? undefined,
  };
}

/** The message a failed export shows. */
export function auditExportErrorKey(error: unknown): TranslationKey {
  if (error instanceof ApiError && error.status === 422) return 'saSettings.exportAudit.tooMany';
  return adminErrorKey(error);
}

export interface AuditLogExportDeps {
  fetchCsv: (params: ExportAuditLogParams) => Promise<string>;
  share: (csv: string, fileName: string) => Promise<unknown>;
  onFailed: (messageKey: TranslationKey) => void;
}

/** One export run: fetch, then share. Resolves true when the file was handed over. */
export async function runAuditLogExport(filters: AppliedAuditFilters, deps: AuditLogExportDeps): Promise<boolean> {
  let csv: string;
  try {
    csv = await deps.fetchCsv(auditExportParams(filters));
  } catch (error) {
    deps.onFailed(auditExportErrorKey(error));
    return false;
  }
  try {
    await deps.share(csv, AUDIT_EXPORT_FILE_NAME);
    return true;
  } catch {
    deps.onFailed('saSettings.exportAudit.shareFailed');
    return false;
  }
}

export interface AuditLogExport {
  exporting: boolean;
  run: (filters: AppliedAuditFilters) => void;
}

/** `share` and `onFailed` come from the screen (native sheet, Alert), so this hook stays testable. */
export function useAuditLogExport(
  share: AuditLogExportDeps['share'],
  onFailed: AuditLogExportDeps['onFailed'],
): AuditLogExport {
  const [exporting, setExporting] = useState(false);
  const running = useRef(false);
  const run = useCallback(
    (filters: AppliedAuditFilters) => {
      if (running.current) return;
      running.current = true;
      setExporting(true);
      void runAuditLogExport(filters, { fetchCsv: (params) => exportAuditLogCsv(params), share, onFailed }).finally(() => {
        running.current = false;
        setExporting(false);
      });
    },
    [share, onFailed],
  );
  return { exporting, run };
}
