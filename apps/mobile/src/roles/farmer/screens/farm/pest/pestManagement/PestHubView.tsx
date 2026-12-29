import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { authPalette as P, colors, MIN_TOUCH_TARGET, radius, spacing, typography } from '../../../../theme';
import { t } from '../../../../../../i18n/farmer';
import type { InputApplicationsState } from '../../crops/inputApplications';
import { SoilFarmPickerModal } from '../../soil/SoilFarmPickerModal';
import type { SoilFarmOption } from '../../soil/soilFarmChoice';
import {
  ArrowBackIcon,
  BookLibraryIcon,
  CalendarScheduleIcon,
  ChevronRightIcon,
  PestBugIcon,
  PestTreatmentIcon,
  WeatherAnalyticsIcon,
} from './icons';
import { PestActivitySections, type PestLogContext } from './PestActivitySections';
import { styles } from './styles';

interface PestHubViewProps {
  onBack?: (() => void) | undefined;
  /** The farmer's farms; the farm card and picker only appear with 2 or more. */
  farms: readonly SoilFarmOption[];
  /** The farm the hub shows (undefined until the farms have loaded). */
  currentFarm: SoilFarmOption | undefined;
  onSelectFarm: (farmId: string) => void;
  contextError: string | null;
  contextLoading: boolean;
  activeCount: number;
  resolvedCount: number;
  nextTreatmentLabel: string | null;
  onOpenLog: () => void;
  onOpenLibrary: () => void;
  onOpenSchedule: () => void;
  onOpenWeatherRisk: () => void;
  onReport: () => void;
  /** Pest reminders + recent pest treatments (moved here from Input Management). */
  pestActivity: InputApplicationsState;
  /** Opens Log Pest Treatment; a reminder's "Log now" passes its zone. */
  onLogTreatment: (context?: PestLogContext) => void;
}

export function PestHubView({
  onBack,
  farms,
  currentFarm,
  onSelectFarm,
  contextError,
  contextLoading,
  activeCount,
  resolvedCount,
  nextTreatmentLabel,
  onOpenLog,
  onOpenLibrary,
  onOpenSchedule,
  onOpenWeatherRisk,
  onReport,
  pestActivity,
  onLogTreatment,
}: PestHubViewProps): React.JSX.Element {
  // Reporting needs the farm/zone context, exactly like the floating Report Detection CTA.
  const reportDisabled = contextLoading || !!contextError;
  const [farmPickerVisible, setFarmPickerVisible] = useState(false);
  /** Same rule as the soil hub: with one farm there is nothing to choose. */
  const canChooseFarm = farms.length > 1 && currentFarm !== undefined;
  const handleSelectFarm = (farmId: string) => {
    setFarmPickerVisible(false);
    onSelectFarm(farmId);
  };
  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.hubScrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={pestActivity.refreshing}
            onRefresh={pestActivity.refresh}
            tintColor={P.forestGreen}
          />
        }
      >
        {/* Header with back button */}
        <View style={styles.hubHeaderRow}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.pestManagement.back')}
          >
            <ArrowBackIcon size={20} color={P.deepGreen} />
          </TouchableOpacity>
        </View>

        {/* Central Icon & Title */}
        <View style={styles.hubTitleSection}>
          <View style={styles.hubIconBadge}>
            <PestBugIcon size={28} color={colors.brandGreen} />
          </View>
          <Text style={styles.hubMainTitle}>{t('farmer.pestManagement.hub.title')}</Text>
          <Text style={styles.hubSubtitle}>{t('farmer.pestManagement.hub.subtitle')}</Text>
        </View>

        {/* Current farm (farmers with 2+ farms only), the soil hub's card and picker.
            Shown even when this farm's pest data failed to load, so the farmer can
            still switch farm. Everything below is for this farm. */}
        {canChooseFarm ? (
          <TouchableOpacity
            testID="pestHub.farmChange"
            style={[styles.featureCard, hub.farmCard]}
            onPress={() => setFarmPickerVisible(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.soil.farm.changeA11y', { name: currentFarm.name })}
          >
            <View style={[styles.featureContent, hub.farmTextGroup]}>
              <Text style={styles.featureDesc}>{t('farmer.soil.farm.label')}</Text>
              <Text style={styles.featureTitle}>{currentFarm.name}</Text>
            </View>
            <Text style={hub.farmChangeText}>{t('farmer.soil.farm.change')}</Text>
            <ChevronRightIcon size={18} color={P.twGreen700} />
          </TouchableOpacity>
        ) : null}

        {/* Primary actions: report a pest (same modal as Report Detection) and log a treatment
            (the old Input Management "Pest Mgmt" card, moved here). */}
        <View style={hub.actionsRow}>
          <TouchableOpacity
            testID="pestHub.reportPest"
            style={[hub.actionButton, { backgroundColor: P.deepGreen }, reportDisabled && styles.reportCtaButtonDisabled]}
            activeOpacity={0.85}
            onPress={onReport}
            disabled={reportDisabled}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.pestManagement.hub.reportPest')}
          >
            <PestBugIcon size={18} color={P.white} />
            <Text style={hub.actionText}>{t('farmer.pestManagement.hub.reportPest')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="pestHub.logTreatment"
            style={[hub.actionButton, { backgroundColor: P.deepPurple600 }]}
            activeOpacity={0.85}
            onPress={() => onLogTreatment()}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.inputManagement.card.pest.body')}
          >
            <PestTreatmentIcon size={18} color={P.white} />
            <Text style={hub.actionText}>{t('farmer.pestManagement.hub.logTreatment')}</Text>
          </TouchableOpacity>
        </View>

        {contextError ? (
          <Text style={styles.loadErrorText}>{contextError}</Text>
        ) : (
          <>
            {/* Stats Row */}
            <View style={styles.statsRow}>
              <View style={styles.statCard}>
                <Text style={styles.statNumber}>{contextLoading ? '—' : activeCount}</Text>
                <Text style={styles.statLabel}>{t('farmer.pestManagement.hub.activeDetections')}</Text>
              </View>
              <View style={styles.statCard}>
                <Text style={styles.statNumber}>{nextTreatmentLabel ?? '—'}</Text>
                <Text style={styles.statLabel}>{t('farmer.pestManagement.hub.nextTreatment')}</Text>
              </View>
              <View style={styles.statCard}>
                <Text style={styles.statNumber}>{contextLoading ? '—' : resolvedCount}</Text>
                <Text style={styles.statLabel}>{t('farmer.pestManagement.hub.resolved')}</Text>
              </View>
            </View>
          </>
        )}

        {/* Pest reminders and recent pest treatments (moved from Input Management) */}
        <PestActivitySections activity={pestActivity} onLogTreatment={onLogTreatment} />

        {/* Features List */}
        <Text style={styles.sectionHeaderTitle}>{t('farmer.pestManagement.hub.features')}</Text>

        <View style={styles.featuresList}>
          {/* Feature 1: Detection Log */}
          <TouchableOpacity style={styles.featureCard} activeOpacity={0.8} onPress={onOpenLog}>
            <View style={[styles.featureIconBox, styles.featureIconBoxForest]}>
              <PestBugIcon size={22} color={P.forestGreen} />
            </View>
            <View style={styles.featureContent}>
              <Text style={styles.featureTitle}>{t('farmer.pestManagement.hub.detectionLogTitle')}</Text>
              <Text style={styles.featureDesc}>{t('farmer.pestManagement.hub.detectionLogDesc')}</Text>
            </View>
            <ChevronRightIcon size={18} color={P.twGray400} />
          </TouchableOpacity>

          {/* Feature 2: Pest Library */}
          <TouchableOpacity style={styles.featureCard} activeOpacity={0.8} onPress={onOpenLibrary}>
            <View style={[styles.featureIconBox, styles.featureIconBoxBrand]}>
              <BookLibraryIcon size={22} color={colors.brandGreen} />
            </View>
            <View style={styles.featureContent}>
              <Text style={styles.featureTitle}>{t('farmer.pestManagement.hub.libraryTitle')}</Text>
              <Text style={styles.featureDesc}>{t('farmer.pestManagement.hub.libraryDesc')}</Text>
            </View>
            <ChevronRightIcon size={18} color={P.twGray400} />
          </TouchableOpacity>

          {/* Feature 3: Treatment Schedule */}
          <TouchableOpacity style={styles.featureCard} activeOpacity={0.8} onPress={onOpenSchedule}>
            <View style={[styles.featureIconBox, styles.featureIconBoxOrange]}>
              <CalendarScheduleIcon size={22} color={P.orange800} />
            </View>
            <View style={styles.featureContent}>
              <Text style={styles.featureTitle}>{t('farmer.pestManagement.hub.scheduleTitle')}</Text>
              <Text style={styles.featureDesc}>{t('farmer.pestManagement.hub.scheduleDesc')}</Text>
            </View>
            <ChevronRightIcon size={18} color={P.twGray400} />
          </TouchableOpacity>

          {/* Feature 4: Weather Risk & Analytics */}
          <TouchableOpacity style={styles.featureCard} activeOpacity={0.8} onPress={onOpenWeatherRisk}>
            <View style={[styles.featureIconBox, styles.featureIconBoxBlue]}>
              <WeatherAnalyticsIcon size={22} color={P.googleBlue} />
            </View>
            <View style={styles.featureContent}>
              <Text style={styles.featureTitle}>{t('farmer.pestManagement.hub.weatherTitle')}</Text>
              <Text style={styles.featureDesc}>{t('farmer.pestManagement.hub.weatherDesc')}</Text>
            </View>
            <ChevronRightIcon size={18} color={P.twGray400} />
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Floating Report Detection CTA */}
      <View style={styles.floatingButtonContainer}>
        <TouchableOpacity
          style={[styles.reportCtaButton, (contextLoading || !!contextError) && styles.reportCtaButtonDisabled]}
          activeOpacity={0.85}
          onPress={onReport}
          disabled={contextLoading || !!contextError}
        >
          <Text style={styles.reportCtaPlus}>+</Text>
          <Text style={styles.reportCtaText}>{t('farmer.pestManagement.reportDetection')}</Text>
        </TouchableOpacity>
      </View>

      {canChooseFarm ? (
        <SoilFarmPickerModal
          visible={farmPickerVisible}
          farms={farms}
          selectedId={currentFarm.id}
          onSelect={handleSelectFarm}
          onClose={() => setFarmPickerVisible(false)}
        />
      ) : null}
    </View>
  );
}

// The two primary hub buttons. Tokens only; colours are the existing deepGreen (Report
// Detection CTA) and deepPurple600 (the old Pest Mgmt card) from the farmer palette.
const hub = StyleSheet.create({
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
  },
  actionText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.white,
  },
  // The current-farm card: the hub's own feature-card look (the soil hub's card
  // is the same shape), with the soil card's "Change farm" link.
  farmCard: {
    marginBottom: spacing.lg,
  },
  farmTextGroup: {
    marginRight: spacing.sm,
  },
  farmChangeText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.twGreen700,
    marginRight: spacing.xs,
  },
});
