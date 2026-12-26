/**
 * The external audit's report (step 11): pick, sign with the existing
 * AUDIT_REPORT purpose, upload. The file is attached by the step's save, which
 * sends the storage key.
 */
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { t } from '../../../i18n';
import { pickAuditReport, readReportBytes } from '../../../native/auditReportPicker';
import { uploadSignedFile } from '../../../../../shell/uploads/signedUpload';
import { normaliseStaffUploadType, STAFF_UPLOAD_MAX_BYTES } from '../../warehouse/staff-attendance/staffUploads';
import { inspectionStyles as styles } from './inspectionStyles';

export interface UploadedReport {
  storageKey: string;
  fileName: string;
}

export function ExternalReportUpload({ attached, uploaded, onUploaded }: {
  /** The audit already has a report. */
  attached: boolean;
  uploaded: UploadedReport | null;
  /** Absent: read only. */
  onUploaded?: ((report: UploadedReport) => void) | undefined;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setError(null);
    setBusy(true);
    try {
      const picked = await pickAuditReport();
      if (picked.kind === 'cancelled') return;
      if (picked.kind !== 'picked') throw new Error(picked.kind);
      const { uri, type, name } = picked.file;
      const contentType = normaliseStaffUploadType('OTHER', type, name ?? uri);
      if (contentType === null) {
        setError(t('auditFlow.report.badType'));
        return;
      }
      const bytes = await readReportBytes(uri);
      if (bytes.byteLength > STAFF_UPLOAD_MAX_BYTES) {
        setError(t('auditFlow.report.tooLarge'));
        return;
      }
      const fileName = name ?? t('auditFlow.card.report');
      const target = await uploadSignedFile({ purpose: 'AUDIT_REPORT', contentType, sizeBytes: bytes.byteLength, fileName, data: bytes });
      onUploaded?.({ storageKey: target.storageKey, fileName });
    } catch {
      setError(t('auditFlow.report.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>{t('auditFlow.card.report')}</Text>
      {uploaded !== null ? <Text style={styles.value}>{t('auditFlow.report.ready', { name: uploaded.fileName })}</Text> : null}
      {uploaded === null && attached ? <Text style={styles.value}>{t('auditFlow.report.attached')}</Text> : null}
      {uploaded === null && !attached && onUploaded === undefined ? <Text style={styles.meta}>{t('auditFlow.notOnRecord')}</Text> : null}
      {onUploaded !== undefined ? (
        <TouchableOpacity testID="step11.pickReport" style={styles.addBtn} onPress={() => void run()} disabled={busy} accessibilityRole="button">
          <Text style={styles.link}>{t(busy ? 'auditFlow.report.uploading' : 'auditFlow.report.pick')}</Text>
          <Text style={styles.meta}>{t('auditFlow.report.formats')}</Text>
        </TouchableOpacity>
      ) : null}
      {error !== null ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}
