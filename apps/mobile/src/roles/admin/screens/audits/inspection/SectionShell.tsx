/**
 * The frame of one inspection section: header with the step pill, why it is
 * read-only when it is, the pinned Save, and the dialogs around saving.
 */
import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import type { AuditDetailDto } from '../../../api/audits';
import { AdminConfirmDialog } from '../../../components/AdminConfirmDialog';
import { t } from '../../../i18n';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { BottomButton, InspectionHeader, InspectionScreen } from './InspectionFields';
import { stepTitle } from './inspectionForm';
import { inspectionStyles as styles } from './inspectionStyles';

/** Why nothing can be saved, or null when it can. */
export function readOnlyReason(status: AuditDetailDto['status'], canConduct: boolean): string | null {
  if (status === 'COMPLETED' || status === 'CANCELLED') return t(`auditFlow.readOnly.${status}`);
  if (!canConduct) return t('auditFlow.readOnly.permission');
  return status === 'SCHEDULED' ? t('auditFlow.readOnly.SCHEDULED') : null;
}

export interface SectionShellProps {
  step: number;
  audit: AuditDetailDto | undefined;
  onBack: () => void;
  /** Shown instead of Save when set. */
  readOnly?: string | null;
  footnote?: string | null;
  error?: string | null;
  save?: { label: string; onPress: () => void; disabled: boolean } | undefined;
  /** Set after a save: the "Section Saved" message. */
  savedMessage?: string | null;
  onSavedClose?: () => void;
  dialog?: React.ReactNode;
  children: React.ReactNode;
}

export function SectionShell(props: SectionShellProps) {
  const { step, audit, readOnly, footnote, error, save, savedMessage } = props;
  return (
    <InspectionScreen>
      <InspectionHeader
        title={stepTitle(step)}
        subtitle={t('auditFlow.header.subtitle', { farmer: audit?.farmerName ?? ADMIN_NO_VALUE, code: audit?.tohfaFarmerId ?? ADMIN_NO_VALUE })}
        pill={t('auditFlow.header.stepPill', { step })}
        onBack={props.onBack}
      />
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad} keyboardShouldPersistTaps="handled">
        {readOnly !== null && readOnly !== undefined ? <Text style={styles.notice}>{readOnly}</Text> : null}
        {props.children}
        {footnote !== null && footnote !== undefined ? <Text style={styles.help}>{footnote}</Text> : null}
      </ScrollView>
      {save !== undefined ? (
        <View style={styles.bottomBar}>
          {error !== null && error !== undefined ? <Text style={styles.error}>{error}</Text> : null}
          <BottomButton testID="inspection.save" label={save.label} onPress={save.onPress} disabled={save.disabled} />
        </View>
      ) : null}
      {savedMessage !== null && savedMessage !== undefined ? (
        <AdminConfirmDialog
          visible
          hideCancel
          variant="success"
          title={t('auditFlow.saved.title')}
          message={savedMessage}
          confirmLabel={t('auditFlow.ok')}
          onConfirm={props.onSavedClose ?? props.onBack}
        />
      ) : null}
      {props.dialog}
    </InspectionScreen>
  );
}
