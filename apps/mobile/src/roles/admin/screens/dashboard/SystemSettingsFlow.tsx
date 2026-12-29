/**
 * Super Admin "System Settings & Audit Log" flow, ported from the design
 * (origin/Superadmin-main apps/mobile/src/roles/admin/screens/dashboard/
 * SystemSettingsFlow.tsx). This file only hosts navigation between the
 * sub-screens in ./system-settings/ and owns the audit-log query; each
 * sub-screen's docblock says what is live and what is the dash.
 *
 * Live: the Audit Log list, its detail and its filters (GET /admin/audit-log,
 * auditlog.view). Everything else has no endpoint yet and is drawn in full
 * with the dash and disabled writes: System Configuration, Integration Keys
 * (list / add / detail / edit) and Emergency Database Export.
 *
 * Export Audit Log is live: GET /admin/audit-log/export (auditlog.export) with
 * the applied filters, handed to the phone as a CSV file (useAuditLogExport +
 * native/shareCsvFile). It used to be a host callback that no host passed, so
 * the row was always disabled. A host may still pass onExportAuditLog to take
 * the export over (tests do).
 *
 * Opened at a screen other than the hub (e.g. Home's Recent Activity opens the
 * Audit Log, or one entry with `initialLog`), back from that screen leaves the
 * flow instead of landing on a hub the admin never saw.
 *
 * Clipboard, single-entry download and the raw export are still host
 * concerns: each control runs the matching optional callback and is disabled
 * without it.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';
import type { Can } from '../../permissions/can';
import { t, type TranslationKey } from '../../i18n';
import type { AuditLogEntryDto } from '../../api/auditLog';
import { shareCsvFile } from '../../native/shareCsvFile';
import { useAuditLogExport } from './system-settings/useAuditLogExport';
import {
  AuditLogDetailScreen,
  AuditLogFilterScreen,
  AuditLogListScreen,
  EmergencyExportScreen,
  IntegrationDetailView,
  IntegrationFormScreen,
  IntegrationKeysScreen,
  SYSTEM_SETTINGS_CODES,
  SystemConfigurationScreen,
  SystemSettingsHubScreen,
  applyAuditFilters,
  DEFAULT_APPLIED_AUDIT_FILTERS,
  distinctValues,
  useAuditLogList,
  toAuditLogRow,
  type AppliedAuditFilters,
  type AuditDownloadFormat,
  type AuditLogRow,
  type EmergencyExportRequest,
  type HubRowId,
  type IntegrationKeyView,
  type SystemSettingsEntryScreen,
  type SystemSettingsScreen,
} from './system-settings';
import { BackPage } from '../warehouse/BackPage';

export type AuditExportFormat = 'csv' | 'pdf' | 'json';

export interface SystemSettingsFlowProps {
  onBack: () => void;
  can: Can;
  role?: string | undefined;
  initialScreen?: SystemSettingsEntryScreen | undefined;
  /** Open straight at this entry's detail (Home's Recent Activity row); back goes to the Audit Log list. */
  initialLog?: AuditLogEntryDto | undefined;
  /** Copy a value (log id, sender id, endpoint) to the clipboard. */
  onCopyText?: ((text: string) => void) | undefined;
  /**
   * Take the export over from the built-in one (GET /admin/audit-log/export as
   * a CSV file). Only CSV has a route.
   */
  onExportAuditLog?: ((format: AuditExportFormat, filters: AppliedAuditFilters) => void) | undefined;
  /** Download one audit entry. No route exists for either format. */
  onDownloadLog?: ((entryId: string, format: AuditDownloadFormat) => void) | undefined;
  /** Run the raw database export (system.db_export.raw). No route exists. */
  onEmergencyExport?: ((request: EmergencyExportRequest) => void) | undefined;
}

const ENTRY_CODE: Record<SystemSettingsEntryScreen, string | null> = {
  hub: null,
  config: SYSTEM_SETTINGS_CODES.config,
  audit_logs: SYSTEM_SETTINGS_CODES.auditView,
  integration_keys: SYSTEM_SETTINGS_CODES.integrationKeys,
  emergency_export: SYSTEM_SETTINGS_CODES.dbExport,
};

/** No integration-keys endpoint: the list is always empty until one exists. */
const NO_INTEGRATIONS: readonly IntegrationKeyView[] = [];

const AUDIT_SCREENS: readonly SystemSettingsScreen[] = ['audit_logs', 'log_details', 'filter_logs'];

export function SystemSettingsFlow({
  onBack,
  can,
  initialScreen = 'hub',
  initialLog,
  onCopyText,
  onExportAuditLog,
  onDownloadLog,
  onEmergencyExport,
}: SystemSettingsFlowProps): React.JSX.Element {
  const entryCode = ENTRY_CODE[initialScreen];
  const entryAllowed = entryCode === null || can(entryCode);
  const openAtLog = initialLog !== undefined && can(SYSTEM_SETTINGS_CODES.auditView);
  const [screen, setScreen] = useState<SystemSettingsScreen>(
    openAtLog ? 'log_details' : entryAllowed ? initialScreen : 'hub',
  );
  // Where back from the screen the flow was opened at goes: out of the flow when that was not the hub.
  const enteredOutsideHub = openAtLog || (entryAllowed && initialScreen !== 'hub');
  const [filters, setFilters] = useState<AppliedAuditFilters>(DEFAULT_APPLIED_AUDIT_FILTERS);
  const [selectedLog, setSelectedLog] = useState<AuditLogRow | null>(
    openAtLog && initialLog !== undefined ? toAuditLogRow(initialLog) : null,
  );
  const [selectedIntegration, setSelectedIntegration] = useState<IntegrationKeyView | null>(null);
  const [seenActions, setSeenActions] = useState<string[]>([]);
  const [seenModules, setSeenModules] = useState<string[]>([]);

  const canAudit = can(SYSTEM_SETTINGS_CODES.auditView);
  const auditList = useAuditLogList(filters, canAudit && AUDIT_SCREENS.includes(screen));

  useEffect(() => {
    if (auditList.items.length === 0) return;
    setSeenActions((prev) => distinctValues([...prev, ...auditList.items.map((r) => r.dto.action)]));
    setSeenModules((prev) => distinctValues([...prev, ...auditList.items.map((r) => r.dto.entityType)]));
  }, [auditList.items]);

  const toHub = () => setScreen('hub');
  /** Back from the Audit Log list: the hub, or out when the flow was opened at the list or an entry. */
  const backFromAuditList = enteredOutsideHub ? onBack : toHub;

  const shareCsv = useCallback(
    (csv: string, fileName: string) => shareCsvFile(csv, fileName, t('saSettings.exportAudit.chooserTitle')),
    [],
  );
  const alertExportFailed = useCallback((messageKey: TranslationKey) => {
    Alert.alert(t('saSettings.exportAudit.failedTitle'), t(messageKey));
  }, []);
  const builtInExport = useAuditLogExport(shareCsv, alertExportFailed);
  const exportCsv = onExportAuditLog === undefined ? builtInExport.run : (f: AppliedAuditFilters) => onExportAuditLog('csv', f);

  // Only CSV has a route: the design's PDF / JSON choices exported nothing and are gone.
  const exportAuditLog =
    !can(SYSTEM_SETTINGS_CODES.auditExport) || builtInExport.exporting
      ? undefined
      : () =>
          Alert.alert(t('saSettings.hub.exportAuditLog.title'), t('saSettings.exportAudit.prompt'), [
            { text: t('saSettings.common.cancel'), style: 'cancel' },
            { text: t('saSettings.exportAudit.csv'), onPress: () => exportCsv(filters) },
          ]);

  const hubTarget = (id: HubRowId): (() => void) | undefined => {
    if (id === 'config') return () => setScreen('config');
    if (id === 'auditLog') return () => setScreen('audit_logs');
    if (id === 'exportAuditLog') return exportAuditLog;
    if (id === 'integrationKeys') return () => setScreen('integration_keys');
    return () => setScreen('emergency_export');
  };

  const openLog = (row: AuditLogRow) => {
    setSelectedLog(row);
    setScreen('log_details');
  };

  const renderScreen = () => {
    switch (screen) {
      case 'config':
        return <SystemConfigurationScreen onBack={toHub} />;
      case 'audit_logs':
        return (
          <AuditLogListScreen
            list={auditList}
            onBack={backFromAuditList}
            onOpenFilter={() => setScreen('filter_logs')}
            onClearFilters={() => setFilters(DEFAULT_APPLIED_AUDIT_FILTERS)}
            onOpenDetail={openLog}
            onCopyText={onCopyText}
            onDownloadLog={onDownloadLog}
          />
        );
      case 'log_details':
        return (
          <AuditLogDetailScreen
            row={selectedLog}
            onBack={() => setScreen('audit_logs')}
            onCopyText={onCopyText}
            onDownloadLog={onDownloadLog}
          />
        );
      case 'filter_logs':
        return (
          <AuditLogFilterScreen
            initial={filters}
            actionOptions={seenActions}
            moduleOptions={seenModules}
            onBack={() => setScreen('audit_logs')}
            onApply={(draft) => {
              setFilters(applyAuditFilters(draft, new Date()));
              setScreen('audit_logs');
            }}
          />
        );
      case 'integration_keys':
        return (
          <IntegrationKeysScreen
            items={NO_INTEGRATIONS}
            onBack={toHub}
            onAdd={() => setScreen('add_integration')}
            onOpen={(item) => {
              setSelectedIntegration(item);
              setScreen('integration_detail');
            }}
          />
        );
      case 'add_integration':
        return <IntegrationFormScreen key="add" mode="add" integration={null} onBack={() => setScreen('integration_keys')} />;
      case 'integration_detail':
        return (
          <IntegrationDetailView
            integration={selectedIntegration}
            onBack={() => setScreen('integration_keys')}
            onEdit={() => setScreen('edit_integration')}
            onCopyText={onCopyText}
          />
        );
      case 'edit_integration':
        return (
          <IntegrationFormScreen
            key="edit"
            mode="edit"
            integration={selectedIntegration}
            onBack={() => setScreen('integration_detail')}
          />
        );
      case 'emergency_export':
        return <EmergencyExportScreen onBack={toHub} onExport={onEmergencyExport} />;
      case 'hub':
      default:
        return (
          <SystemSettingsHubScreen
            can={can}
            onBack={onBack}
            onOpen={hubTarget}
            busyRow={builtInExport.exporting ? 'exportAuditLog' : null}
          />
        );
    }
  };

  // Android Back does what the shown screen's own arrow does.
  return <BackPage>{renderScreen()}</BackPage>;
}
