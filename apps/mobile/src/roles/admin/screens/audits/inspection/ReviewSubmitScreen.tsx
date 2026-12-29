/**
 * Review & Submit (BR-06, BR-336): the server's list of unfinished sections
 * and of categories without a score, then POST /complete and its result.
 * Unfinished sections only warn; the ten scores are the one completion rule.
 */
import React, { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { RATING_STEP } from '../../../api/auditInspection';
import type { AuditDetailDto } from '../../../api/audits';
import { adminErrorKey } from '../../../api/errors';
import { ApiError } from '../../../../../shell/api/client';
import { AdminConfirmDialog } from '../../../components/AdminConfirmDialog';
import { t } from '../../../i18n';
import type { Can } from '../../../permissions/can';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { AdminErrorState, AdminLoadingState } from '../../warehouse/shared/AsyncStates';
import { useFlowBack } from '../../warehouse/useFlowBack';
import { useAuditDetail, useCompleteAudit } from '../useAuditsData';
import { BottomButton, InspectionHeader, InspectionScreen, MetaLine } from './InspectionFields';
import { canConductAudit, categoryLabel, stepTitle, tierLabel } from './inspectionForm';
import { inspectionStyles as styles } from './inspectionStyles';
import { readOnlyReason } from './SectionShell';
import { useAuditInspection } from './useInspection';

/** docs/openapi.yaml AuditCompleteRequest.summary. */
const SUMMARY_MAX = 4000;

function missingFrom(error: unknown): string[] | null {
  if (!(error instanceof ApiError) || error.problem.code !== 'AUDIT_INCOMPLETE') return null;
  const codes = error.problem.meta?.['missingCategoryCodes'];
  return Array.isArray(codes) ? codes.filter((c): c is string => typeof c === 'string') : null;
}

export function ReviewSubmitScreen({ auditId, can, onBack }: { auditId: string; can?: Can | undefined; onBack: () => void }) {
  const detail = useAuditDetail(auditId);
  const inspection = useAuditInspection(auditId);
  const complete = useCompleteAudit();
  /** null until typed: the summary on record shows meanwhile. */
  const [summary, setSummary] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [refused, setRefused] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AuditDetailDto | null>(null);
  useFlowBack(() => {
    onBack();
    return true;
  });

  const audit = result ?? detail.data;
  const header = (
    <InspectionHeader
      title={t(result === null ? 'auditFlow.review.title' : 'auditFlow.result.title')}
      subtitle={t('auditFlow.header.subtitle', { farmer: audit?.farmerName ?? ADMIN_NO_VALUE, code: audit?.tohfaFarmerId ?? ADMIN_NO_VALUE })}
      onBack={onBack}
    />
  );

  if (audit === undefined || inspection.data === undefined) {
    const loadError = detail.error ?? inspection.error;
    return (
      <InspectionScreen>
        {header}
        {loadError !== null ? (
          <AdminErrorState
            error={loadError}
            onRetry={() => {
              void detail.refetch();
              void inspection.refetch();
            }}
          />
        ) : (
          <AdminLoadingState />
        )}
      </InspectionScreen>
    );
  }

  if (result !== null) {
    return (
      <InspectionScreen>
        {header}
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad}>
          <View style={styles.card}>
            <Text style={styles.meta}>{t('auditFlow.rating.overall')}</Text>
            <Text style={styles.bigValue}>
              {result.totalScore === null ? ADMIN_NO_VALUE : t('auditFlow.rating.total', { total: result.totalScore, max: result.maxScore })}
            </Text>
            <Text style={styles.cardTitle}>{t('auditFlow.rating.tier', { tier: result.tier === null ? ADMIN_NO_VALUE : tierLabel(result.tier) })}</Text>
            <Text style={styles.meta}>{t('auditFlow.result.major', { count: result.majorViolationsCount })}</Text>
          </View>
        </ScrollView>
        <View style={styles.bottomBar}>
          <BottomButton testID="review.done" label={t('auditFlow.result.done')} onPress={onBack} />
        </View>
      </InspectionScreen>
    );
  }

  const { steps } = inspection.data;
  const missing = refused ?? steps[RATING_STEP - 1]?.missingFields ?? [];
  const readOnly = readOnlyReason(audit.status, canConductAudit(can));

  const submit = () => {
    setConfirming(false);
    setError(null);
    const text = summary?.trim() ?? '';
    complete.mutate(
      { auditId, ...(text !== '' ? { body: { summary: text } } : {}) },
      {
        onSuccess: setResult,
        onError: (err: unknown) => {
          const codes = missingFrom(err);
          if (codes !== null) setRefused(codes);
          else setError(t(adminErrorKey(err)));
        },
      },
    );
  };

  return (
    <InspectionScreen>
      {header}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad} keyboardShouldPersistTaps="handled">
        {readOnly !== null ? <Text style={styles.notice}>{readOnly}</Text> : null}
        {missing.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t('auditFlow.review.missingCategories')}</Text>
            {missing.map((code) => (
              <Text key={code} style={styles.value}>
                {categoryLabel(code)}
              </Text>
            ))}
          </View>
        ) : null}
        {inspection.data.unfinishedSteps.some((n) => n !== RATING_STEP) ? <Text style={styles.notice}>{t('auditFlow.review.unfinished')}</Text> : null}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{t('auditFlow.review.sections')}</Text>
          {steps.map((s) => (
            <MetaLine key={s.step} label={`${s.step} - ${stepTitle(s.step)}`} value={t(`auditFlow.review.state.${s.state}`)} />
          ))}
        </View>
        {readOnly === null ? (
          <>
            <Text style={styles.label}>{t('auditFlow.review.summary')}</Text>
            <TextInput
              testID="review.summary"
              style={[styles.input, styles.textarea]}
              value={summary ?? audit.summary ?? ''}
              onChangeText={setSummary}
              multiline
              maxLength={SUMMARY_MAX}
              accessibilityLabel={t('auditFlow.review.summary')}
            />
          </>
        ) : null}
      </ScrollView>
      {readOnly === null ? (
        <View style={styles.bottomBar}>
          {error !== null ? <Text style={styles.error}>{error}</Text> : null}
          <BottomButton
            testID="review.submit"
            label={t(complete.isPending ? 'auditFlow.saving' : 'auditFlow.review.submit')}
            onPress={() => setConfirming(true)}
            disabled={complete.isPending || missing.length > 0}
          />
        </View>
      ) : null}
      {confirming ? (
        <AdminConfirmDialog
          visible
          title={t('auditFlow.review.confirmTitle')}
          message={t('auditFlow.review.confirmBody')}
          confirmLabel={t('auditFlow.review.submit')}
          cancelLabel={t('auditFlow.review.cancel')}
          onConfirm={submit}
          onCancel={() => setConfirming(false)}
        />
      ) : null}
    </InspectionScreen>
  );
}
