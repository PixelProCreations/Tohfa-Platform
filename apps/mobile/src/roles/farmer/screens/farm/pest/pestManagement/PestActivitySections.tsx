import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { EmptyState, ErrorState, Skeleton } from '@tohfa/mobile-ui';
import { t } from '../../../../../../i18n/farmer';
import { authPalette as P, spacing, typography } from '../../../../theme';
import {
  applicationTitle,
  applicationTypeLabel,
  dueLabel,
  formatApplicationCost,
  formatAppliedDate,
  type DueReminder,
  type InputApplicationsState,
} from '../../crops/inputApplications';
import { PestTreatmentIcon } from './icons';
import { styles } from './styles';

/**
 * The pest content that used to sit on Input Management -- the "Pest check due" reminders
 * (with their zone-carrying "Log now") and the pest-treatment rows of RECENT APPLICATIONS --
 * moved here unchanged (owner decision 2026-12-15: each module is one topic). Same fields,
 * same order, same loading / error / empty / partial-data states; the data comes from the
 * same `useInputApplications` hook, asked for kind 'pest'.
 */

/** The zone a pest reminder belongs to, so Log Pest Treatment saves against it. */
export interface PestLogContext {
  farmId: string;
  plotId: string;
}

interface PestActivitySectionsProps {
  activity: InputApplicationsState;
  onLogTreatment: (context?: PestLogContext) => void;
}

export function PestActivitySections({ activity, onLogTreatment }: PestActivitySectionsProps): React.JSX.Element {
  const { state, data, retry } = activity;

  // Dev's "Pest check due" card, filled from a farmer-created pest treatment
  // reminder. Overdue uses Dev's orange line with the bold overdue span.
  const renderReminder = (reminder: DueReminder) => {
    const overdue = reminder.daysUntilDue < 0;
    return (
      <View key={reminder.id} testID={`pestHub.reminder.${reminder.id}`} style={local.reminderCard}>
        <View style={[local.reminderIconBadge, { backgroundColor: P.twPurple100 }]}>
          <PestTreatmentIcon size={20} color={P.deepPurple600} />
        </View>

        <View style={local.reminderInfo}>
          <Text testID={`pestHub.reminder.${reminder.id}.title`} style={local.reminderTitle}>
            {t('farmer.inputManagement.reminder.pestTitle', { title: reminder.title })}
          </Text>
          {overdue ? (
            <Text testID={`pestHub.reminder.${reminder.id}.zone`} style={local.reminderSubtitleOrange}>
              {`${reminder.zoneName} · `}
              <Text style={local.reminderOverdueText}>{dueLabel(reminder.daysUntilDue)}</Text>
            </Text>
          ) : (
            <Text testID={`pestHub.reminder.${reminder.id}.zone`} style={local.reminderSubtitleGray}>
              {`${reminder.zoneName} · ${dueLabel(reminder.daysUntilDue)}`}
            </Text>
          )}
        </View>

        <TouchableOpacity
          testID={`pestHub.reminder.${reminder.id}.logNow`}
          style={[local.reminderLogBtn, { backgroundColor: P.deepPurple600 }]}
          onPress={() => onLogTreatment({ farmId: reminder.farmId, plotId: reminder.plotId })}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.inputManagement.reminder.logNowFor', { title: reminder.title })}
        >
          <Text style={local.reminderLogBtnText}>{t('farmer.inputManagement.logNow')}</Text>
        </TouchableOpacity>
      </View>
    );
  };

  // While loading or on error the RECENT TREATMENTS section below shows the
  // state; reminders render nothing rather than a guess.
  const renderRemindersBody = () => {
    if (state !== 'ready' || data === null) return null;
    return (
      <View style={local.remindersList}>
        {data.reminders.length === 0 ? (
          <Text testID="pestHub.reminders.empty" style={local.reminderSubtitleGray}>
            {t('farmer.inputManagement.reminders.empty')}
          </Text>
        ) : (
          data.reminders.map(renderReminder)
        )}
        {/* Some zone's pest data failed to load: what did load is shown, and this says so. */}
        {data.partial ? (
          <Text testID="pestHub.partial" style={local.reminderSubtitleGray}>
            {t('farmer.inputManagement.partial')}
          </Text>
        ) : null}
      </View>
    );
  };

  const renderRecentBody = () => {
    if (state === 'loading') {
      return (
        <View testID="pestHub.recent.loading" style={local.stateBox}>
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </View>
      );
    }
    if (state === 'error' || data === null) {
      return (
        <View testID="pestHub.recent.error" style={local.stateBox}>
          <ErrorState
            message={t('farmer.pestManagement.hub.recentLoadError')}
            onRetry={retry}
            retryTitle={t('farmer.common.retry')}
          />
        </View>
      );
    }
    if (data.applications.length === 0) {
      return (
        <View testID="pestHub.recent.empty" style={local.stateBox}>
          <EmptyState title={t('farmer.pestManagement.hub.recentEmpty')} />
        </View>
      );
    }
    return (
      <View style={local.recentListCard}>
        {data.applications.map((item, index) => {
          const isLast = index === data.applications.length - 1;
          return (
            <View
              key={item.key}
              testID={`pestHub.app.${item.key}`}
              style={[local.recentItemRow, !isLast && local.recentItemBorder]}
            >
              <View
                testID={`pestHub.app.${item.key}.icon.${item.icon}`}
                style={[local.recentIconBadge, { backgroundColor: P.twPurple100 }]}
              >
                <PestTreatmentIcon size={20} color={P.deepPurple600} />
              </View>

              <View style={local.recentInfoCol}>
                <Text testID={`pestHub.app.${item.key}.title`} style={local.recentItemTitle}>
                  {applicationTitle(item)}
                </Text>
                <Text testID={`pestHub.app.${item.key}.subtitle`} style={local.recentItemSubtitle}>
                  {`${formatAppliedDate(item.appliedOn)} · ${applicationTypeLabel(item.kind)}`}
                </Text>
              </View>

              <Text testID={`pestHub.app.${item.key}.cost`} style={local.recentItemCost}>
                {formatApplicationCost(item.cost)}
              </Text>
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <View style={local.sections}>
      <Text style={styles.sectionHeaderTitle}>{t('farmer.pestManagement.hub.remindersTitle')}</Text>
      {renderRemindersBody()}

      <Text style={[styles.sectionHeaderTitle, local.sectionTitleSpaced]}>
        {t('farmer.pestManagement.hub.recentTitle')}
      </Text>
      {renderRecentBody()}
    </View>
  );
}

// Card and row styles are Input Management's, moved with the content so it looks the same
// here; only the outer horizontal margin is dropped (the hub's scroll content already pads).
const local = StyleSheet.create({
  // Space between these sections and the FEATURES list that follows them.
  sections: {
    marginBottom: spacing.xl,
  },
  sectionTitleSpaced: {
    marginTop: spacing.xl,
  },
  remindersList: {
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
  reminderSubtitleGray: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    marginTop: 3,
  },
  reminderLogBtn: {
    paddingHorizontal: 15,
    paddingVertical: 8.5,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reminderLogBtnText: {
    color: P.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
  recentListCard: {
    backgroundColor: P.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: P.twGray100,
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
  stateBox: {
    gap: spacing.sm,
  },
});
