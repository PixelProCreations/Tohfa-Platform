import React, { useEffect } from 'react';
import {
  BackHandler,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { EmptyState, ErrorState, SafeAreaView, ScreenStatusBar, Skeleton } from '@tohfa/mobile-ui';
import Svg, { Line, Path } from 'react-native-svg';
import { t } from '../../../../../i18n/farmer';
import { authPalette as P, spacing, typography } from '../../../theme';
import type { CropItem } from './ProduceCalendarScreen';
import { PestTreatmentIcon } from '../pest/pestManagement/icons';
import {
  applicationTitle,
  applicationTypeLabel,
  fertigationDueLabel,
  formatApplicationCost,
  formatAppliedDate,
  useFertigationReminders,
  useInputApplications,
  type ApplicationIcon,
  type FertigationReminder,
} from './inputApplications';

// ─────────────────────────────────────────────
// Vector Icons (Strictly no emojis, theme tokens only)
// ─────────────────────────────────────────────

function ArrowBackIcon({ size = 20, color = P.deepGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18L9 12L15 6"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function DropletIcon({ size = 20, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ArrowRightIcon({ size = 15, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M5 12h14M13 6l6 6-6 6"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function OrganicSproutIcon({ size = 22, color = P.forestGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 21V12M12 12C12 7.5 8 4.5 4 4.5c0 5.5 3.5 9.5 8 9.5zM12 12c0-4 3.5-7.5 8-7.5 0 5-3.5 8.5-8 8.5z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function FlaskIcon({ size = 22, color = P.forestGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M10 3v4.5L5 18a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3L14 7.5V3"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line x1="8.5" y1="3" x2="15.5" y2="3" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="7" y1="15.5" x2="17" y2="15.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

function LeafIcon({ size = 22, color = P.forestGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M11 20A7 7 0 0 1 4 13C4 7 11 3 20 3c0 9-4 16-9 17Z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M4 13c5 0 9 4 9 7"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function SeedlingIcon({ size = 22, color = P.forestGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 11v10M12 11a4.5 4.5 0 0 1-4.5-4.5c3.5 0 4.5 2.5 4.5 4.5zM12 14.5a4.5 4.5 0 0 0 4.5-4.5c-3.5 0-4.5 2.5-4.5 4.5z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M4 21h16" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function HistoryRotateIcon({ size = 18, color = P.forestGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M3 3v5h5"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M12 7v5l3 3"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// ─────────────────────────────────────────────
// Types & Props
// ─────────────────────────────────────────────

/**
 * Input Management is "what I put on my crops" (owner decision, 2026-12-15): fertigation and
 * other crop inputs. Everything about pests -- the old "Pest Mgmt" card, the "Pest check due"
 * reminders and pest-treatment rows -- moved, unchanged, to the Pest Management hub; this
 * screen keeps one link there so a farmer who looks for it here still finds it.
 */
/** What an upcoming-application reminder's Log-now button hands to Log Fertigation. */
export interface FertigationLogTarget {
  farmCropId: string;
  cropName: string;
  inputName: string;
}

export interface InputManagementScreenProps {
  onBack?: (() => void) | undefined;
  onNavigateToLogInput?: ((crop?: CropItem | null | undefined, inputType?: ('Fertigation' | 'Pest Treatment') | undefined) => void) | undefined;
  onNavigateToLogFertigation?: ((crop?: CropItem | null | undefined) => void) | undefined;
  /** A reminder's Log-now button: opens Log Fertigation for that crop, with the input pre-selected when it can be. */
  onNavigateToLogFertigationFor?: ((target: FertigationLogTarget) => void) | undefined;
  onNavigateToFullHistory?: (() => void) | undefined;
  /** Opens Pest Management, where pest treatments, pest reminders and recent treatments now live. */
  onNavigateToPestManagement?: (() => void) | undefined;
}

export function InputManagementScreen({
  onBack,
  onNavigateToLogInput,
  onNavigateToLogFertigation,
  onNavigateToLogFertigationFor,
  onNavigateToFullHistory,
  onNavigateToPestManagement,
}: InputManagementScreenProps): React.JSX.Element {
  // Android hardware back handler
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (onBack) {
        onBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [onBack]);

  // Recent crop inputs only (BR-56h). Pest treatment logs and pest reminders are shown on the
  // Pest Management hub, which reads them through this same hook with kind 'pest'.
  const { state, data, retry, refreshing, refresh } = useInputApplications('recent', null, 'fertigation');
  // UPCOMING REMINDERS: crop inputs whose farmer-picked next application date is still pending.
  const upcoming = useFertigationReminders();
  const refreshAll = () => {
    refresh();
    upcoming.refresh();
  };

  // No crop is pre-selected: the log screens load the farmer's real crops
  // and let them pick one (the old mock cache pre-picked "carrot"/"tomato").
  const handleLogFertigation = () => {
    if (onNavigateToLogFertigation) {
      onNavigateToLogFertigation(null);
    } else if (onNavigateToLogInput) {
      onNavigateToLogInput(null, 'Fertigation');
    }
  };

  const renderBadgeIcon = (type: ApplicationIcon) => {
    switch (type) {
      case 'organic':
        return <OrganicSproutIcon size={20} color={P.forestGreen} />;
      case 'pest':
        return <PestTreatmentIcon size={20} color={P.deepPurple600} />;
      case 'flask':
        return <FlaskIcon size={20} color={P.forestGreen} />;
      case 'leaf':
        return <LeafIcon size={20} color={P.forestGreen} />;
      case 'seedling':
        return <SeedlingIcon size={20} color={P.forestGreen} />;
    }
  };

  // A reminder's Log-now button: Log Fertigation for that crop, with the input pre-selected when the
  // approved list has it. Without the dedicated route, fall back to the plain Log Fertigation.
  const handleLogReminder = (reminder: FertigationReminder) => {
    if (onNavigateToLogFertigationFor) {
      onNavigateToLogFertigationFor({
        farmCropId: reminder.farmCropId,
        cropName: reminder.cropName,
        inputName: reminder.inputName,
      });
    } else {
      handleLogFertigation();
    }
  };

  // A crop input's own next application date, as the farmer picked it (BR-38: nothing is scheduled
  // for them). Overdue ones stay in the list, in orange, until a later application replaces them.
  const renderFertigationReminder = (reminder: FertigationReminder) => {
    const overdue = reminder.daysUntilDue < 0;
    const due = fertigationDueLabel(reminder.nextApplicationDate, reminder.daysUntilDue);
    return (
      <View key={reminder.id} testID={`inputMgmt.reminder.${reminder.id}`} style={styles.reminderCard}>
        <View style={[styles.reminderIconBadge, { backgroundColor: P.mintTintBg }]}>
          <DropletIcon size={20} color={P.forestGreen} />
        </View>

        <View style={styles.reminderInfo}>
          <Text testID={`inputMgmt.reminder.${reminder.id}.title`} style={styles.reminderTitle}>
            {reminder.inputName}
          </Text>
          {overdue ? (
            <Text testID={`inputMgmt.reminder.${reminder.id}.line`} style={styles.reminderSubtitleOrange}>
              {`${reminder.cropName} · `}
              <Text style={styles.reminderOverdueText}>{due}</Text>
            </Text>
          ) : (
            <Text testID={`inputMgmt.reminder.${reminder.id}.line`} style={styles.reminderSubtitleGray}>
              {`${reminder.cropName} · ${due}`}
            </Text>
          )}
        </View>

        <TouchableOpacity
          testID={`inputMgmt.reminder.${reminder.id}.logNow`}
          style={styles.reminderLogBtn}
          onPress={() => handleLogReminder(reminder)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.inputManagement.fertReminder.logNowFor', {
            title: reminder.inputName,
            crop: reminder.cropName,
          })}
        >
          <Text style={styles.reminderLogBtnText}>{t('farmer.inputManagement.logNow')}</Text>
        </TouchableOpacity>
      </View>
    );
  };

  // Pest reminders are on the Pest Management hub; only crop-input reminders belong here.
  const renderRemindersBody = () => {
    if (upcoming.state === 'loading') {
      return (
        <View testID="inputMgmt.reminders.loading" style={styles.remindersList}>
          <Skeleton />
        </View>
      );
    }
    if (upcoming.state === 'error') {
      return (
        <View testID="inputMgmt.reminders.error" style={styles.stateBox}>
          <ErrorState
            message={t('farmer.inputManagement.fertReminders.loadError')}
            onRetry={upcoming.retry}
            retryTitle={t('farmer.common.retry')}
          />
        </View>
      );
    }
    return (
      <View style={styles.remindersList}>
        {upcoming.reminders.length === 0 ? (
          <Text testID="inputMgmt.reminders.empty" style={styles.reminderSubtitleGray}>
            {t('farmer.inputManagement.fertReminders.empty')}
          </Text>
        ) : (
          upcoming.reminders.map(renderFertigationReminder)
        )}
      </View>
    );
  };

  const renderRecentBody = () => {
    if (state === 'loading') {
      return (
        <View testID="inputMgmt.loading" style={styles.stateBox}>
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </View>
      );
    }
    if (state === 'error' || data === null) {
      return (
        <View testID="inputMgmt.error" style={styles.stateBox}>
          <ErrorState
            message={t('farmer.inputManagement.loadError')}
            onRetry={retry}
            retryTitle={t('farmer.common.retry')}
          />
        </View>
      );
    }
    if (data.applications.length === 0) {
      return (
        <View testID="inputMgmt.empty" style={styles.stateBox}>
          <EmptyState title={t('farmer.inputManagement.recent.emptyInputs')} />
        </View>
      );
    }
    return (
      <View style={styles.recentListCard}>
        {data.applications.map((item, index) => {
          const isLast = index === data.applications.length - 1;
          const isPest = item.kind === 'pest';
          return (
            <View
              key={item.key}
              testID={`inputMgmt.app.${item.key}`}
              style={[styles.recentItemRow, !isLast && styles.recentItemBorder]}
            >
              <View
                testID={`inputMgmt.app.${item.key}.icon.${item.icon}`}
                style={[
                  styles.recentIconBadge,
                  { backgroundColor: isPest ? P.twPurple100 : P.mintTintBg },
                ]}
              >
                {renderBadgeIcon(item.icon)}
              </View>

              <View style={styles.recentInfoCol}>
                <Text testID={`inputMgmt.app.${item.key}.title`} style={styles.recentItemTitle}>
                  {applicationTitle(item)}
                </Text>
                <Text testID={`inputMgmt.app.${item.key}.subtitle`} style={styles.recentItemSubtitle}>
                  {`${formatAppliedDate(item.appliedOn)} · ${applicationTypeLabel(item.kind)}`}
                </Text>
              </View>

              <Text testID={`inputMgmt.app.${item.key}.cost`} style={styles.recentItemCost}>
                {formatApplicationCost(item.cost)}
              </Text>
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.white} />

      {/* Top Header Bar */}
      <View style={styles.headerBar}>
        <TouchableOpacity
          testID="inputMgmt.back"
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.inputManagement.back')}
        >
          <ArrowBackIcon size={20} color={P.deepGreen} />
        </TouchableOpacity>

        <View style={styles.headerTextGroup}>
          <Text style={styles.headerTitle}>{t('farmer.inputManagement.title')}</Text>
          <Text style={styles.headerSubtitle}>{t('farmer.inputManagement.subtitleInputs')}</Text>
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing || upcoming.refreshing} onRefresh={refreshAll} tintColor={P.forestGreen} />
        }
      >
        {/* Action card (the Pest Mgmt card moved to the Pest Management hub as "Log a treatment") */}
        <View style={styles.topCardsRow}>
          {/* Card 1: Fertigation */}
          <TouchableOpacity
            testID="inputMgmt.logFertigation"
            style={[styles.topCard, { backgroundColor: P.forestGreen }]}
            onPress={handleLogFertigation}
            activeOpacity={0.88}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.inputManagement.card.fertigation.a11y')}
          >
            <View style={styles.cardIconCircle}>
              <DropletIcon size={20} color={P.forestGreen} />
            </View>
            <View style={styles.cardTextCol}>
              <Text style={styles.cardTitle}>{t('farmer.inputManagement.card.fertigation.title')}</Text>
              <Text style={styles.cardSubtitle}>{t('farmer.inputManagement.card.fertigation.body')}</Text>
            </View>
            <View style={styles.cardActionRow}>
              <Text style={styles.cardActionText}>{t('farmer.inputManagement.logNow')}</Text>
              <ArrowRightIcon size={15} color={P.white} />
            </View>
          </TouchableOpacity>
        </View>

        {/* Pest treatments moved to Pest Management: one quiet pointer, not a second card. */}
        <TouchableOpacity
          testID="inputMgmt.pestMovedLink"
          style={styles.pestMovedLink}
          onPress={onNavigateToPestManagement}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="link"
          accessibilityLabel={t('farmer.inputManagement.pestMovedLink.a11y')}
        >
          <Text style={styles.pestMovedLinkText}>{t('farmer.inputManagement.pestMovedLink')}</Text>
          <ArrowRightIcon size={15} color={P.forestGreen} />
        </TouchableOpacity>

        {/* Section: UPCOMING REMINDERS */}
        <View style={styles.sectionHeaderWrap}>
          <Text style={styles.sectionTitle}>{t('farmer.inputManagement.reminders.title')}</Text>
        </View>

        {renderRemindersBody()}

        {/* Section: RECENT APPLICATIONS */}
        <View style={styles.recentHeaderRow}>
          <Text style={styles.sectionTitle}>{t('farmer.inputManagement.recent.title')}</Text>
          <TouchableOpacity
            testID="inputMgmt.fullHistoryLink"
            onPress={onNavigateToFullHistory}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.inputManagement.recent.fullHistory')}
          >
            <Text style={styles.fullHistoryLink}>{t('farmer.inputManagement.recent.fullHistory')}</Text>
          </TouchableOpacity>
        </View>

        {/* List of Recent Applications */}
        {renderRecentBody()}

        {/* Bottom Button: View full history */}
        <TouchableOpacity
          testID="inputMgmt.viewFullHistory"
          style={styles.viewFullHistoryBtn}
          onPress={onNavigateToFullHistory}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.inputManagement.recent.viewFullHistory')}
        >
          <HistoryRotateIcon size={18} color={P.forestGreen} />
          <Text style={styles.viewFullHistoryBtnText}>{t('farmer.inputManagement.recent.viewFullHistory')}</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.white,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'android' ? 6 : 4,
    paddingBottom: 10,
    backgroundColor: P.white,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  headerTextGroup: {
    flex: 1,
    justifyContent: 'center',
  },
  headerTag: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.slate400,
    letterSpacing: 0.5,
    marginBottom: 1,
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '700',
    color: P.twGray900,
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: typography.body,
    color: P.twGray500,
    marginTop: 1,
  },
  scrollView: {
    flex: 1,
    backgroundColor: P.white,
  },
  scrollContent: {
    paddingBottom: spacing.xl,
  },
  // Single action card: a one-row layout (icon | text | action), content-sized so no space is wasted.
  topCardsRow: {
    paddingHorizontal: 20,
    marginTop: 10,
  },
  topCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    paddingVertical: 14,
    paddingHorizontal: 16,
    minHeight: 76,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  cardIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: P.paleMintBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  cardTextCol: {
    flex: 1,
  },
  cardTitle: {
    fontSize: typography.title,
    fontWeight: '700',
    color: P.white,
    letterSpacing: -0.2,
  },
  cardSubtitle: {
    fontSize: typography.bodySmall,
    lineHeight: 16,
    color: 'rgba(255, 255, 255, 0.88)',
    marginTop: 2,
  },
  cardActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginLeft: 8,
    minHeight: 44,
  },
  cardActionText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.white,
  },
  sectionHeaderWrap: {
    paddingHorizontal: 20,
    marginTop: 24,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.twGray500,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  remindersList: {
    paddingHorizontal: 20,
    gap: 10,
  },
  reminderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: P.twGray100,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  reminderIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  reminderInfo: {
    flex: 1,
    marginRight: 8,
  },
  reminderTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGray900,
    letterSpacing: -0.1,
  },
  reminderSubtitleOrange: {
    fontSize: typography.bodySmall,
    color: P.twOrange700,
    marginTop: 3,
  },
  reminderOverdueText: {
    fontWeight: '700',
    color: P.twOrange700,
  },
  reminderLogBtn: {
    paddingHorizontal: 15,
    paddingVertical: 8.5,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.forestGreen,
  },
  reminderLogBtnText: {
    color: P.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
  reminderSubtitleGray: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    marginTop: 3,
  },
  recentHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    marginTop: 26,
    marginBottom: 10,
  },
  fullHistoryLink: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.forestGreen,
  },
  recentListCard: {
    backgroundColor: P.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: P.twGray100,
    marginHorizontal: 20,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
    overflow: 'hidden',
  },
  recentItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  recentItemBorder: {
    borderBottomWidth: 1,
    borderBottomColor: P.twGray100,
  },
  recentIconBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  recentInfoCol: {
    flex: 1,
  },
  recentItemTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGray900,
    letterSpacing: -0.1,
  },
  recentItemSubtitle: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    marginTop: 2,
  },
  recentItemCost: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGray900,
    marginLeft: 10,
  },
  viewFullHistoryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 20,
    marginTop: 16,
    height: 48,
    borderRadius: 14,
    borderWidth: 1.2,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    gap: 8,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  viewFullHistoryBtnText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.forestGreen,
  },
  // Pointer to Pest Management under the Fertigation card (owner decision 2026-12-15).
  pestMovedLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.input,
    marginTop: spacing.md,
    minHeight: 44,
  },
  pestMovedLinkText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.forestGreen,
  },
  // New (not on Dev): wrapper for the loading / error / empty states of RECENT APPLICATIONS,
  // aligned to the list card's horizontal margin (spacing.input = Dev's 20).
  stateBox: {
    marginHorizontal: spacing.input,
    gap: spacing.sm,
  },
});
