/**
 * The audit's findings (BR-05), inside "Documents, evidence & findings". They
 * have their own endpoints, so each is saved at once and not with the step.
 */
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import type { AuditDetailDto, AuditFindingDto, AuditFindingUpdateBody, AuditFindingSeverity, RatingCategoryCode } from '../../../api/audits';
import { adminErrorKey } from '../../../api/errors';
import { t } from '../../../i18n';
import { useLogAuditFinding, useUpdateAuditFinding } from '../useAuditsData';
import { DateField, SelectField, TextField } from './InspectionFields';
import { categoryLabel, dayLabel } from './inspectionForm';
import { inspectionStyles as styles } from './inspectionStyles';

const SEVERITIES: readonly AuditFindingSeverity[] = ['MAJOR', 'MINOR', 'OBSERVATION'];
/** docs/openapi.yaml AuditFindingCreate. */
const DESCRIPTION_MIN = 3;
const TEXT_MAX = 2000;

interface Draft {
  id: string | null;
  severity: AuditFindingSeverity | null;
  categoryCode: RatingCategoryCode | null;
  description: string;
  correctiveAction: string;
  dueDate: string | null;
}

const EMPTY: Draft = { id: null, severity: null, categoryCode: null, description: '', correctiveAction: '', dueDate: null };

function draftOf(finding: AuditFindingDto): Draft {
  return {
    id: finding.id,
    severity: finding.severity,
    categoryCode: finding.categoryCode,
    description: finding.description,
    correctiveAction: finding.correctiveAction ?? '',
    dueDate: finding.dueDate,
  };
}

/** Only the changed fields: the server refuses an empty change, and nothing else is touched. */
function changesOf(finding: AuditFindingDto, draft: Draft): AuditFindingUpdateBody {
  const action = draft.correctiveAction.trim() === '' ? null : draft.correctiveAction.trim();
  return {
    ...(draft.severity !== null && draft.severity !== finding.severity ? { severity: draft.severity } : {}),
    ...(draft.categoryCode !== finding.categoryCode ? { categoryCode: draft.categoryCode } : {}),
    ...(draft.description.trim() !== finding.description ? { description: draft.description.trim() } : {}),
    ...(action !== finding.correctiveAction ? { correctiveAction: action } : {}),
    ...(draft.dueDate !== finding.dueDate ? { dueDate: draft.dueDate } : {}),
  };
}

export function FindingsSection({ audit, canLog, onEditingChange }: {
  audit: AuditDetailDto;
  /** audit.findings.log. */
  canLog: boolean;
  /** True while an unsaved finding is open, so leaving the section asks first. */
  onEditingChange: (editing: boolean) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const create = useLogAuditFinding();
  const update = useUpdateAuditFinding();
  const busy = create.isPending || update.isPending;
  const editable = canLog && audit.status === 'IN_PROGRESS';
  // After completion the server records only a resolution.
  const resolvable = canLog && (audit.status === 'IN_PROGRESS' || audit.status === 'COMPLETED');

  const open = (next: Draft | null) => {
    setDraft(next);
    setError(null);
    onEditingChange(next !== null);
  };
  const patch = (part: Partial<Draft>) => setDraft((d) => (d === null ? d : { ...d, ...part }));
  const handlers = { onSuccess: () => open(null), onError: (err: unknown) => setError(t(adminErrorKey(err))) };

  const save = () => {
    if (draft === null) return;
    const description = draft.description.trim();
    if (draft.severity === null || description.length < DESCRIPTION_MIN) {
      setError(t('auditFlow.findings.descriptionInvalid'));
      return;
    }
    const existing = audit.findings.find((f) => f.id === draft.id);
    if (existing === undefined) {
      const action = draft.correctiveAction.trim();
      create.mutate(
        {
          auditId: audit.id,
          body: {
            severity: draft.severity,
            description,
            ...(draft.categoryCode !== null ? { categoryCode: draft.categoryCode } : {}),
            ...(action !== '' ? { correctiveAction: action } : {}),
            ...(draft.dueDate !== null ? { dueDate: draft.dueDate } : {}),
          },
        },
        handlers,
      );
      return;
    }
    const body = changesOf(existing, draft);
    if (Object.keys(body).length === 0) open(null);
    else update.mutate({ auditId: audit.id, findingId: existing.id, body }, handlers);
  };

  const setResolved = (finding: AuditFindingDto, resolved: boolean) => {
    setError(null);
    update.mutate(
      { auditId: audit.id, findingId: finding.id, body: { resolved } },
      { onError: (err: unknown) => setError(t(adminErrorKey(err))) },
    );
  };

  const link = (id: string, label: string, onPress: () => void) => (
    <TouchableOpacity testID={id} onPress={onPress} disabled={busy} accessibilityRole="button">
      <Text style={styles.link}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View>
      <Text style={styles.sectionTitle}>{t('auditFlow.findings.title')}</Text>
      {audit.findings.length === 0 ? <Text style={styles.notice}>{t('auditFlow.findings.none')}</Text> : null}
      {audit.findings.map((finding) => (
        <View key={finding.id} style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>{t(`auditFlow.severity.${finding.severity}`)}</Text>
            <Text style={styles.meta}>{t(finding.resolvedAt === null ? 'auditFlow.findings.open' : 'auditFlow.findings.resolved')}</Text>
          </View>
          {finding.categoryCode !== null ? <Text style={styles.meta}>{categoryLabel(finding.categoryCode)}</Text> : null}
          <Text style={styles.value}>{finding.description}</Text>
          {finding.correctiveAction !== null ? <Text style={styles.meta}>{finding.correctiveAction}</Text> : null}
          {finding.dueDate !== null ? <Text style={styles.meta}>{t('auditFlow.findings.due', { date: dayLabel(finding.dueDate) })}</Text> : null}
          {draft === null ? (
            <View style={styles.rowBetween}>
              {editable ? link(`findings.edit.${finding.id}`, t('auditFlow.findings.edit'), () => open(draftOf(finding))) : null}
              {resolvable && finding.resolvedAt === null
                ? link(`findings.resolve.${finding.id}`, t('auditFlow.findings.resolve'), () => setResolved(finding, true))
                : null}
              {editable && finding.resolvedAt !== null
                ? link(`findings.reopen.${finding.id}`, t('auditFlow.findings.reopen'), () => setResolved(finding, false))
                : null}
            </View>
          ) : null}
        </View>
      ))}
      {draft !== null ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{t(draft.id === null ? 'auditFlow.findings.addTitle' : 'auditFlow.findings.editTitle')}</Text>
          <SelectField
            id="finding.severity"
            label={t('auditFlow.findings.severity')}
            required
            selected={draft.severity === null ? [] : [draft.severity]}
            choices={SEVERITIES.map((code) => ({ key: code, value: code, label: t(`auditFlow.severity.${code}`) }))}
            onChange={(picked) => patch({ severity: (picked[0]?.value as AuditFindingSeverity | undefined) ?? null })}
          />
          <SelectField
            id="finding.categoryCode"
            label={t('auditFlow.findings.category')}
            selected={draft.categoryCode === null ? [] : [draft.categoryCode]}
            choices={audit.categoryScores.map((s) => ({ key: s.categoryCode, value: s.categoryCode, label: categoryLabel(s.categoryCode) }))}
            onChange={(picked) => patch({ categoryCode: (picked[0]?.value as RatingCategoryCode | undefined) ?? null })}
          />
          <TextField id="finding.description" label={t('auditFlow.findings.description')} required multiline max={TEXT_MAX} value={draft.description} onChange={(description) => patch({ description })} />
          <TextField id="finding.correctiveAction" label={t('auditFlow.findings.correctiveAction')} multiline max={TEXT_MAX} value={draft.correctiveAction} onChange={(correctiveAction) => patch({ correctiveAction })} />
          <DateField id="finding.dueDate" label={t('auditFlow.findings.dueDate')} value={draft.dueDate} onChange={(dueDate) => patch({ dueDate })} />
          {error !== null ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.rowBetween}>
            {link('findings.close', t('auditFlow.close'), () => open(null))}
            {link('findings.save', t('auditFlow.save'), save)}
          </View>
        </View>
      ) : null}
      {draft === null && error !== null ? <Text style={styles.error}>{error}</Text> : null}
      {editable && draft === null ? (
        <TouchableOpacity testID="findings.add" style={styles.addBtn} onPress={() => open(EMPTY)} accessibilityRole="button">
          <Text style={styles.link}>{t('auditFlow.findings.add')}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
