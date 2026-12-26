/**
 * The disputes list filter, ported from the design (origin/Superadmin-main
 * screens/dashboard/FarmerDisputesFilterScreen.tsx) onto what
 * GET /admin/disputes can actually filter by: a status and a created-date
 * range (YYYY-MM-DD). The design's keyword search and category chips have no
 * API behind them and are left out, as are its invented statuses ("Under
 * Review", "Awaiting …") and the result count on Apply (the API has no total).
 *
 * Apply validates the dates on the phone (disputesLogic.validateFilterDraft)
 * and hands the flow the filters; a bad range stays here with the reason.
 */
import React, { useState } from 'react';
import { ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { DISPUTE_STATUSES, type DisputeStatus } from '../../api/disputes';
import { t } from '../../i18n';
import { adminColors, adminSpacing } from '../../theme';
import { BackArrowIcon, FunnelIcon } from './DisputeIcons';
import type { DisputesFilterScreenProps } from './disputesFlowTypes';
import { statusLabel } from './disputesLabels';
import { validateFilterDraft, type FilterCheck } from './disputesLogic';
import { styles } from './disputesStyles';

type DraftErrors = Extract<FilterCheck, { ok: false }>['errors'];

export function FarmerDisputesFilterScreen({ initial, onApply, onBack }: DisputesFilterScreenProps) {
  const [status, setStatus] = useState<DisputeStatus | null>(initial.status);
  const [from, setFrom] = useState(initial.from ?? '');
  const [to, setTo] = useState(initial.to ?? '');
  const [errors, setErrors] = useState<DraftErrors>({});

  const reset = () => {
    setStatus(null);
    setFrom('');
    setTo('');
    setErrors({});
  };

  const apply = () => {
    const check = validateFilterDraft({ status, from, to });
    if (!check.ok) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    onApply(check.filters);
  };

  const statusChip = (value: DisputeStatus | null, id: string, label: string) => {
    const selected = status === value;
    return (
      <TouchableOpacity
        key={id}
        testID={`disputesFilter.status.${id}`}
        style={[styles.filterChip, selected && styles.filterChipActive]}
        onPress={() => setStatus(value)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityState={{ selected }}
      >
        <Text style={[styles.filterChipText, selected && styles.filterChipTextActive]}>{label}</Text>
      </TouchableOpacity>
    );
  };

  const fromTrimmed = from.trim();
  const toTrimmed = to.trim();
  const hasErrors = errors.from === true || errors.to === true || errors.range === true;

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <View style={styles.headerRow}>
            <TouchableOpacity
              testID="disputesFilter.back"
              style={styles.backBtn}
              onPress={onBack}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={t('disputesAdmin.back')}
            >
              <BackArrowIcon />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>{t('disputesAdmin.filter.title')}</Text>
          </View>
          <TouchableOpacity testID="disputesFilter.resetHeader" style={styles.headerResetBtn} onPress={reset} activeOpacity={0.75} accessibilityRole="button">
            <Text style={styles.headerResetText}>{t('disputesAdmin.filter.reset')}</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.filterHeaderSubtitle}>{t('disputesAdmin.filter.subtitle')}</Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.filterScrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {/* Status */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>{t('disputesAdmin.filter.status')}</Text>
        </View>
        <View style={styles.chipsWrap}>
          {statusChip(null, 'ALL', t('disputesAdmin.filter.statusAll'))}
          {DISPUTE_STATUSES.map((s) => statusChip(s, s, statusLabel(s)))}
        </View>

        {/* Date raised */}
        <View style={[styles.sectionHeaderRow, { marginTop: adminSpacing.xl }]}>
          <Text style={styles.sectionTitle}>{t('disputesAdmin.filter.dates')}</Text>
        </View>
        <View style={styles.dateRow}>
          <View style={styles.dateCol}>
            <Text style={styles.dateLabel}>{t('disputesAdmin.filter.from')}</Text>
            <TextInput
              testID="disputesFilter.from"
              style={styles.dateInput}
              value={from}
              onChangeText={(v) => {
                setFrom(v);
                if (hasErrors) setErrors({});
              }}
              placeholder={t('disputesAdmin.filter.datePlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              keyboardType="numbers-and-punctuation"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>
          <View style={styles.dateCol}>
            <Text style={styles.dateLabel}>{t('disputesAdmin.filter.to')}</Text>
            <TextInput
              testID="disputesFilter.to"
              style={styles.dateInput}
              value={to}
              onChangeText={(v) => {
                setTo(v);
                if (hasErrors) setErrors({});
              }}
              placeholder={t('disputesAdmin.filter.datePlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              keyboardType="numbers-and-punctuation"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>
        </View>

        {hasErrors && (
          <View testID="disputesFilter.error">
            {errors.from === true && <Text style={styles.fieldError}>{t('disputesAdmin.filter.error.from')}</Text>}
            {errors.to === true && <Text style={styles.fieldError}>{t('disputesAdmin.filter.error.to')}</Text>}
            {errors.range === true && <Text style={styles.fieldError}>{t('disputesAdmin.filter.error.range')}</Text>}
          </View>
        )}

        {/* Selected filters */}
        <View style={styles.summaryCard}>
          <Text style={styles.summaryTitle}>{t('disputesAdmin.filter.summaryTitle')}</Text>
          {status === null && fromTrimmed === '' && toTrimmed === '' && <Text style={styles.summaryItem}>{t('disputesAdmin.filter.summaryNone')}</Text>}
          {status !== null && <Text style={styles.summaryItem}>{t('disputesAdmin.filter.summaryStatus', { status: statusLabel(status) })}</Text>}
          {fromTrimmed !== '' && <Text style={styles.summaryItem}>{t('disputesAdmin.filter.summaryFrom', { date: fromTrimmed })}</Text>}
          {toTrimmed !== '' && <Text style={styles.summaryItem}>{t('disputesAdmin.filter.summaryTo', { date: toTrimmed })}</Text>}
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity testID="disputesFilter.reset" style={styles.resetButton} onPress={reset} activeOpacity={0.8} accessibilityRole="button">
          <Text style={styles.resetButtonText}>{t('disputesAdmin.filter.reset')}</Text>
        </TouchableOpacity>
        <TouchableOpacity testID="disputesFilter.apply" style={styles.applyButton} onPress={apply} activeOpacity={0.85} accessibilityRole="button">
          <FunnelIcon />
          <Text style={styles.applyButtonText}>{t('disputesAdmin.filter.apply')}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}
