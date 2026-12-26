/**
 * A farmer dispute's activity, ported from the design (origin/Superadmin-main
 * screens/dashboard/FarmerDisputeTimelineScreen.tsx) onto
 * GET /admin/disputes/{id}.
 *
 * The API keeps no status history, so this is what disputesLogic.disputeTimeline
 * builds: when the dispute was raised, every note, and the latest decision
 * only. It always says so (timeline.notFullHistory) and never draws itself as
 * a full history. The design's Evidence Updates / Status Changes filters, its
 * "Evidence added" events and the attachment viewer have no data behind them
 * and are left out; the filters are All Activity and Notes.
 */
import React, { useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import type { DisputeDetailView } from '../../api/disputes';
import { useAdminDispute } from '../../api/disputesHooks';
import { t } from '../../i18n';
import { adminColors } from '../../theme';
import { roleLabel } from '../dashboard/system-settings/systemSettingsLogic';
import { BackArrowIcon, NoteLinesIcon, SwitchArrowsIcon, TargetBullseyeIcon } from './DisputeIcons';
import type { DisputeTimelineScreenProps } from './disputesFlowTypes';
import { dateTimeLabel, disputeErrorText, moneyLabel, orDash, statusLabel } from './disputesLabels';
import { disputeTimeline, type TimelineEntry } from './disputesLogic';
import { styles } from './disputesStyles';

type TimelineFilter = 'all' | 'notes';

function entryKey(entry: TimelineEntry): string {
  return entry.kind === 'note' ? `note.${entry.id}` : entry.kind;
}

function EntryIcon({ entry }: { entry: TimelineEntry }) {
  if (entry.kind === 'created') return <TargetBullseyeIcon />;
  if (entry.kind === 'note') return <NoteLinesIcon />;
  return <SwitchArrowsIcon />;
}

function EntryBody({ entry, detail }: { entry: TimelineEntry; detail: DisputeDetailView }) {
  switch (entry.kind) {
    case 'created':
      return (
        <>
          <Text style={styles.eventTitle}>{t('disputesAdmin.timeline.created')}</Text>
          {detail.subject !== null && <Text style={styles.eventDescription}>{detail.subject}</Text>}
          <Text style={styles.eventMeta}>{t('disputesAdmin.timeline.createdBy', { name: orDash(detail.farmerName) })}</Text>
          <Text style={styles.eventMeta}>{dateTimeLabel(entry.at)}</Text>
        </>
      );
    case 'note':
      return (
        <>
          <Text style={styles.eventTitle}>{t('disputesAdmin.timeline.note')}</Text>
          <Text style={styles.eventDescription}>{entry.note}</Text>
          <Text style={styles.eventMeta}>{t('disputesAdmin.timeline.noteBy', { name: orDash(entry.authorName), role: roleLabel(entry.authorRole) })}</Text>
          <Text style={styles.eventMeta}>{dateTimeLabel(entry.at)}</Text>
          <View style={styles.noteChipsRow}>
            <View style={entry.internal ? styles.internalChip : styles.neutralChip}>
              <Text style={entry.internal ? styles.internalChipText : styles.neutralChipText}>
                {entry.internal ? t('disputesAdmin.detail.noteInternal') : t('disputesAdmin.detail.noteShared')}
              </Text>
            </View>
          </View>
        </>
      );
    case 'decision':
      return (
        <>
          <Text style={styles.eventTitle}>{t('disputesAdmin.timeline.decision', { status: statusLabel(entry.status) })}</Text>
          {entry.summary !== null && <Text style={styles.eventDescription}>{entry.summary}</Text>}
          {entry.amount !== null && <Text style={styles.eventDescription}>{t('disputesAdmin.timeline.decisionAmount', { amount: moneyLabel(entry.amount) })}</Text>}
          <Text style={styles.eventMeta}>{dateTimeLabel(entry.at)}</Text>
        </>
      );
  }
}

export function FarmerDisputeTimelineScreen({ disputeId, access, onBack }: DisputeTimelineScreenProps) {
  const live = useAdminDispute(disputeId, { enabled: access.mediate });
  const [filter, setFilter] = useState<TimelineFilter>('all');
  const detail = live.detail;

  const chip = (value: TimelineFilter, label: string) => {
    const active = filter === value;
    return (
      <TouchableOpacity
        testID={`disputeTimeline.filter.${value}`}
        style={[styles.timelineChip, active && styles.timelineChipActive]}
        onPress={() => setFilter(value)}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
      >
        <Text style={[styles.timelineChipText, active && styles.timelineChipTextActive]}>{label}</Text>
      </TouchableOpacity>
    );
  };

  const renderTimeline = (d: DisputeDetailView) => {
    const all = disputeTimeline(d);
    const entries = filter === 'notes' ? all.filter((e) => e.kind === 'note') : all;
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.timelineScroll} showsVerticalScrollIndicator={false}>
        <View style={styles.timelineFilterRow}>
          {chip('all', t('disputesAdmin.timeline.all'))}
          {chip('notes', t('disputesAdmin.timeline.notes'))}
        </View>

        <View style={styles.timelineContainer}>
          {entries.length === 0 ? (
            <Text style={styles.emptyText}>{t('disputesAdmin.timeline.noNotes')}</Text>
          ) : (
            entries.map((entry, index) => {
              const isLast = index === entries.length - 1;
              const key = entryKey(entry);
              return (
                <View key={key} testID={`disputeTimeline.entry.${key}`} style={styles.timelineRow}>
                  <View style={styles.timelineLeftCol}>
                    <View style={styles.iconCircleBadge}>
                      <EntryIcon entry={entry} />
                    </View>
                    {!isLast && <View style={styles.verticalConnectingLine} />}
                  </View>
                  <View style={[styles.timelineBody, isLast && styles.timelineBodyLast]}>
                    <EntryBody entry={entry} detail={d} />
                  </View>
                </View>
              );
            })
          )}
        </View>

        <Text style={styles.recordedNotice}>{t('disputesAdmin.timeline.notFullHistory')}</Text>
        <View style={styles.bottomSpacer} />
      </ScrollView>
    );
  };

  let content: React.ReactNode;
  if (!access.mediate) {
    content = (
      <View testID="disputeTimeline.state.noAccess" style={styles.stateBox}>
        <Text style={styles.stateText}>{t('disputesAdmin.detail.noAccess')}</Text>
      </View>
    );
  } else if (detail !== undefined) {
    content = renderTimeline(detail);
  } else if (live.isLoading) {
    content = (
      <View testID="disputeTimeline.state.loading" style={styles.stateBox}>
        <Text style={styles.stateText}>{t('disputesAdmin.detail.loading')}</Text>
      </View>
    );
  } else {
    content = (
      <TouchableOpacity testID="disputeTimeline.state.error" style={styles.stateBox} onPress={live.refresh} activeOpacity={0.8} accessibilityRole="button">
        <Text style={styles.stateText}>{disputeErrorText(live.error) ?? t('disputesAdmin.detail.error')}</Text>
        <Text style={styles.stateRetry}>{t('disputesAdmin.detail.error')}</Text>
      </TouchableOpacity>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            testID="disputeTimeline.back"
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('disputesAdmin.back')}
          >
            <BackArrowIcon />
          </TouchableOpacity>
          <View style={styles.headerTitleBlock}>
            <Text style={styles.headerTitle}>{t('disputesAdmin.timeline.title')}</Text>
            {detail !== undefined && <Text style={styles.headerSubtitle}>{`${orDash(detail.number)} · ${statusLabel(detail.status)}`}</Text>}
          </View>
        </View>
      </View>
      {content}
    </SafeAreaView>
  );
}
