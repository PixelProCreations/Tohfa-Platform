/**
 * "Schedule next audit" inside step 10: the normal POST /admin/audits, so the
 * one-audit-a-quarter rule (BR-03) is the server's. The new audit is then
 * linked to the step by the caller.
 */
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import type { AuditDetailDto } from '../../../api/audits';
import { adminErrorKey } from '../../../api/errors';
import { t } from '../../../i18n';
import { buildCreateBody, draftFromAudit, ts } from '../auditScheduleFormat';
import { useCreateAudit } from '../useAuditsData';
import { TextField } from './InspectionFields';
import { inspectionStyles as styles } from './inspectionStyles';

const INPUT_MAX = 20;

export function ScheduleNextAudit({ audit, onCreated }: { audit: AuditDetailDto; onCreated: (created: AuditDetailDto) => void }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [error, setError] = useState<string | null>(null);
  const create = useCreateAudit();

  if (!open) {
    return (
      <TouchableOpacity testID="step10.schedule" style={styles.addBtn} onPress={() => setOpen(true)} accessibilityRole="button">
        <Text style={styles.link}>{t('auditFlow.step10.schedule')}</Text>
      </TouchableOpacity>
    );
  }
  const submit = () => {
    const result = buildCreateBody({
      ...draftFromAudit(audit),
      auditType: 'INTERNAL',
      auditorUserId: null,
      externalAgencyName: '',
      date,
      startTime: time,
    });
    if (!result.ok) {
      setError(ts(result.errorKey));
      return;
    }
    setError(null);
    create.mutate(result.body, {
      onSuccess: (created) => {
        setOpen(false);
        onCreated(created);
      },
      onError: (err: unknown) => setError(t(adminErrorKey(err))),
    });
  };
  return (
    <View style={styles.card}>
      <TextField id="next.date" label={ts('admin.audits.form.field.date')} help={ts('admin.audits.form.placeholder.date')} max={INPUT_MAX} value={date} onChange={setDate} />
      <TextField id="next.time" label={ts('admin.audits.form.field.startTime')} help={ts('admin.audits.form.placeholder.time')} max={INPUT_MAX} value={time} onChange={setTime} />
      {error !== null ? <Text style={styles.error}>{error}</Text> : null}
      <View style={styles.rowBetween}>
        <TouchableOpacity testID="step10.close" onPress={() => setOpen(false)} accessibilityRole="button">
          <Text style={styles.link}>{t('auditFlow.close')}</Text>
        </TouchableOpacity>
        <TouchableOpacity testID="step10.create" onPress={submit} disabled={create.isPending} accessibilityRole="button">
          <Text style={styles.link}>{ts('admin.audits.form.submit')}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
