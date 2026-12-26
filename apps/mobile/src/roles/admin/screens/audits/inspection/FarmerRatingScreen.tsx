/**
 * Step 12, Farmer Rating (BR-06, BR-336): ten categories, 0 to the category's
 * maximum each, a live total, and the tier the server's bands give the saved
 * total. Saved through the existing score sheet; only changed scores are sent.
 */
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { RATING_STEP } from '../../../api/auditInspection';
import type { AuditDetailDto, RatingCategoryCode } from '../../../api/audits';
import { adminErrorKey } from '../../../api/errors';
import { t } from '../../../i18n';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { useSaveAuditScores } from '../useAuditsData';
import { MetaLine } from './InspectionFields';
import { inspectionStyles as styles } from './inspectionStyles';
import { categoryLabel, changedScores, dayLabel, scoresOf, scoreTotal, tierLabel, type ScoreDraft } from './inspectionForm';
import { useLeaveGuard } from './LeaveGuard';
import { SectionShell } from './SectionShell';

export function FarmerRatingScreen({ audit, provisionalTier, readOnly, onBack }: {
  audit: AuditDetailDto;
  /** The server's tier for the ten saved scores. */
  provisionalTier: string | null;
  readOnly: string | null;
  onBack: () => void;
}) {
  // Only what was tapped here; everything else follows the server, so a colleague's new score is never sent back as an old one.
  const [touched, setTouched] = useState<ScoreDraft>({});
  const [expanded, setExpanded] = useState<RatingCategoryCode | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useSaveAuditScores();

  const saved = scoresOf(audit);
  const draft: ScoreDraft = { ...saved, ...touched };
  const changes = changedScores(saved, touched);
  const guard = useLeaveGuard(readOnly === null && changes.length > 0 && savedMessage === null, onBack);
  const total = scoreTotal(draft);
  const max = audit.maxScore;
  const scored = audit.categoryScores.filter((s) => draft[s.categoryCode] !== undefined).length;
  const complete = scored === audit.categoryScores.length;
  // A completed audit carries its own tier; before that the saved scores' tier only speaks for an unchanged sheet.
  const tier = audit.tier ?? (changes.length === 0 ? provisionalTier : null);

  const onSave = () => {
    setError(null);
    save.mutate(
      { auditId: audit.id, body: { scores: changes } },
      {
        onSuccess: () => setSavedMessage(t('auditFlow.saved.body', { step: RATING_STEP })),
        onError: (err: unknown) => setError(t(adminErrorKey(err))),
      },
    );
  };

  return (
    <SectionShell
      step={RATING_STEP}
      audit={audit}
      onBack={guard.requestLeave}
      readOnly={readOnly}
      error={error}
      save={
        readOnly === null
          ? {
              label: save.isPending ? t('auditFlow.saving') : t('auditFlow.saveDraft'),
              onPress: onSave,
              disabled: save.isPending || changes.length === 0,
            }
          : undefined
      }
      savedMessage={savedMessage}
      onSavedClose={onBack}
      dialog={guard.dialog}
    >
      <Text style={styles.notice}>{t('auditFlow.rating.breadcrumb')}</Text>
      <View style={styles.card}>
        <MetaLine label={t('auditFlow.field.farmerName')} value={audit.farmerName} />
        <MetaLine label={t('auditFlow.field.farmName')} value={audit.farmName ?? ADMIN_NO_VALUE} />
        <MetaLine label={t('auditFlow.field.auditDate')} value={dayLabel(audit.scheduledFor)} />
      </View>
      <View style={styles.card}>
        <Text style={styles.meta}>{t('auditFlow.rating.overall')}</Text>
        <Text style={styles.bigValue}>
          {scored === 0 ? t('auditFlow.rating.pending') : t(complete ? 'auditFlow.rating.total' : 'auditFlow.rating.inProgress', { total, max })}
        </Text>
        <Text style={styles.meta}>{t('auditFlow.rating.scored', { done: scored, total: audit.categoryScores.length })}</Text>
        {tier !== null ? <Text style={styles.cardTitle}>{t('auditFlow.rating.tier', { tier: tierLabel(tier) })}</Text> : null}
        {tier === null && complete ? <Text style={styles.meta}>{t('auditFlow.rating.tierAfterSave')}</Text> : null}
      </View>
      <Text style={styles.sectionTitle}>{t('auditFlow.rating.categories')}</Text>
      {audit.categoryScores.map(({ categoryCode, maxScore }) => {
        const score = draft[categoryCode];
        const label = categoryLabel(categoryCode);
        const open = expanded === categoryCode && readOnly === null;
        return (
          <View key={categoryCode} style={styles.card}>
            <TouchableOpacity
              testID={`rating.toggle.${categoryCode}`}
              style={styles.rowBetween}
              onPress={() => setExpanded(open ? null : categoryCode)}
              disabled={readOnly !== null}
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
            >
              <Text style={[styles.cardTitle, styles.flex]}>{label}</Text>
              <Text style={styles.meta}>
                {score === undefined ? t('auditFlow.rating.notAssessed') : t('auditFlow.rating.score', { score, max: maxScore })}
              </Text>
            </TouchableOpacity>
            {open ? (
              <>
                <Text style={styles.help}>{t('auditFlow.rating.prompt', { min: 0, max: maxScore })}</Text>
                <View style={styles.scoreRow}>
                  {Array.from({ length: maxScore + 1 }, (_, value) => {
                    const active = score === value;
                    return (
                      <TouchableOpacity
                        key={value}
                        testID={`rating.${categoryCode}.${value}`}
                        style={[styles.scoreBtn, active && styles.scoreBtnActive]}
                        onPress={() => setTouched((d) => ({ ...d, [categoryCode]: value }))}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={t('auditFlow.rating.scoreA11y', { category: label, score: value })}
                      >
                        <Text style={[styles.value, active && styles.scoreTextActive]}>{value}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : null}
          </View>
        );
      })}
    </SectionShell>
  );
}
