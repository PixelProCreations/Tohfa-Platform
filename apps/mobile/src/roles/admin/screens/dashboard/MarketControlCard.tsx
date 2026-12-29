/**
 * Super Admin home "Market Control" card (BR-296).
 *
 * ONE global control over every active warehouse: the badge summarizes each
 * warehouse's EFFECTIVE market state (manual flag plus due schedules, the same
 * state the customer card and checkout see) as Open / Closed / Partially open;
 * Close / Open and schedules fan out to every active warehouse; identical
 * schedules across warehouses are one "Upcoming" row. The warehouse list is the
 * real GET /warehouses list, never the dashboard's display-only fixture codes.
 *
 * Every route here is gated server-side by market.schedule.manage; without it
 * nothing is fetched, the badge is the dash and the toggle is disabled.
 * Decisions live in api/marketControlModel.ts (plain-Node tested); this file
 * only draws them. Feedback uses Alert.alert, the admin screens' usual
 * success/error pattern (TohfaToast's badges are approve/reject wording).
 */
import React, { useState } from 'react';
import { Alert, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { adminColors, adminOverlay, adminRadius, adminShadow, adminSpacing, adminType } from '../../theme';
import {
  CalendarIcon,
  CheckCircleIcon,
  EyeIcon,
  MoreVerticalIcon,
  PauseCircleIcon,
  PencilEditIcon,
  RefreshIcon,
  StoreIcon,
  TrashIcon,
} from '../../components/AdminIcons';
import {
  useDeleteScheduleGroup,
  useMarketOverview,
  useSetAllMarketStatus,
} from '../../api/marketControlHooks';
import {
  MARKET_CLOSE_REASON_MAX,
  MARKET_CLOSE_REASON_MIN,
  MARKET_STATUS_LABEL_KEY,
  REPEAT_LABEL_KEY,
  closeReasonError,
  fanOutFeedbackMessage,
  groupUpcomingSchedules,
  marketToggleAction,
  scheduleRowText,
  scheduleWhenLabel,
  summarizeMarketStatus,
  type FanOutSummary,
  type MarketOverallStatus,
  type UpcomingScheduleGroup,
} from '../../api/marketControlModel';
import { adminErrorKey } from '../../api/errors';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { SCHEDULE_MARKET_CODES } from './ScheduleMarketOpenCloseScreen';

export interface MarketControlCardProps {
  can: Can;
  /** Opens the schedule screen; with a group, prefilled to edit it. */
  onOpenSchedule: (edit?: UpcomingScheduleGroup) => void;
}

const BADGE_TONE: Record<Exclude<MarketOverallStatus, 'NONE'>, { text: string; bg: string }> = {
  OPEN: adminColors.success,
  CLOSED: adminColors.danger,
  PARTIAL: adminColors.warning,
};

export function MarketControlCard({ can, onOpenSchedule }: MarketControlCardProps) {
  const canManage = can(SCHEDULE_MARKET_CODES.manage);
  const overview = useMarketOverview(canManage);
  const setAll = useSetAllMarketStatus();
  const deleteGroup = useDeleteScheduleGroup();

  const [closeOpen, setCloseOpen] = useState(false);
  const [openConfirm, setOpenConfirm] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonTouched, setReasonTouched] = useState(false);
  const [menuGroup, setMenuGroup] = useState<UpcomingScheduleGroup | null>(null);
  const [detailsGroup, setDetailsGroup] = useState<UpcomingScheduleGroup | null>(null);

  const data = canManage && overview.isSuccess ? overview.data : undefined;
  const status = data ? summarizeMarketStatus(data.statuses) : null;
  const action = status ? marketToggleAction(status) : null;
  const groups = data ? groupUpcomingSchedules(data.schedules, new Date()) : [];
  const badge = status && status !== 'NONE' ? { label: t(MARKET_STATUS_LABEL_KEY[status]), tone: BADGE_TONE[status] } : null;
  const loadFailed = canManage && overview.isError;
  // Some warehouses did not load (the rest are shown): name them, with the same retry.
  const failedNames = data && data.failedWarehouses.length > 0 ? data.failedWarehouses.map((w) => w.name).join(', ') : null;
  const toggleDisabled = !canManage || action === null || setAll.isPending;
  const reasonError = closeReasonError(reason);

  const feedback = (title: string) => ({
    onSuccess: (summary: FanOutSummary) => Alert.alert(title, fanOutFeedbackMessage(summary)),
    onError: (err: unknown) => Alert.alert(t('marketControl.feedback.failed'), t(adminErrorKey(err))),
  });

  const submitClose = () => {
    setReasonTouched(true);
    if (!data || reasonError !== null) return;
    setCloseOpen(false);
    setAll.mutate(
      { warehouseIds: data.warehouseIds, body: { isMarketOpen: false, reason: reason.trim() } },
      feedback(t('marketControl.feedback.closed')),
    );
    setReason('');
    setReasonTouched(false);
  };

  const submitOpen = () => {
    if (!data) return;
    setOpenConfirm(false);
    setAll.mutate({ warehouseIds: data.warehouseIds, body: { isMarketOpen: true } }, feedback(t('marketControl.feedback.opened')));
  };

  const confirmDelete = (group: UpcomingScheduleGroup) => {
    Alert.alert(t('marketControl.delete.title'), t('marketControl.delete.body', { count: group.members.length }), [
      { text: t('marketControl.cancel'), style: 'cancel' },
      {
        text: t('marketControl.delete.confirm'),
        style: 'destructive',
        onPress: () => deleteGroup.mutate(group.members, feedback(t('marketControl.feedback.scheduleDeleted'))),
      },
    ]);
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleContainer}>
          <View style={styles.iconBox}>
            <StoreIcon size={20} color={adminColors.brand} />
          </View>
          <View style={styles.titleCol}>
            <Text style={styles.title}>{t('superAdminDashboard.market.title')}</Text>
            <Text style={styles.subtitle}>{t('superAdminDashboard.market.subtitle')}</Text>
          </View>
        </View>
        {/* Loading, failed or no permission: the dash, never a guessed "open". */}
        <View style={[styles.badge, { backgroundColor: badge ? badge.tone.bg : adminColors.canvas }]}>
          <View style={[styles.badgeDot, { backgroundColor: badge ? badge.tone.text : adminColors.muted }]} />
          <Text style={[styles.badgeText, { color: badge ? badge.tone.text : adminColors.muted }]}>
            {badge ? badge.label : ADMIN_NO_VALUE}
          </Text>
        </View>
      </View>

      {loadFailed ? (
        <TouchableOpacity
          style={styles.retryRow}
          onPress={() => void overview.refetch()}
          activeOpacity={0.7}
          accessibilityRole="button"
        >
          <Text style={styles.errorText}>{t('marketControl.status.loadError')}</Text>
          <RefreshIcon size={14} color={adminColors.brandDeep} />
          <Text style={styles.retryText}>{t('marketControl.retry')}</Text>
        </TouchableOpacity>
      ) : null}
      {failedNames !== null ? (
        <TouchableOpacity
          style={styles.retryRow}
          onPress={() => void overview.refetch()}
          activeOpacity={0.7}
          accessibilityRole="button"
        >
          <Text style={styles.errorText}>{t('marketControl.status.partialLoadError', { names: failedNames })}</Text>
          <RefreshIcon size={14} color={adminColors.brandDeep} />
          <Text style={styles.retryText}>{t('marketControl.retry')}</Text>
        </TouchableOpacity>
      ) : null}

      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={[
            styles.toggleButton,
            action === 'OPEN' ? styles.toggleButtonOpen : styles.toggleButtonClose,
            toggleDisabled && styles.disabled,
          ]}
          activeOpacity={0.75}
          disabled={toggleDisabled}
          onPress={() => (action === 'OPEN' ? setOpenConfirm(true) : setCloseOpen(true))}
          accessibilityRole="button"
          accessibilityState={{ disabled: toggleDisabled, busy: setAll.isPending }}
        >
          {action === 'OPEN' ? (
            <CheckCircleIcon size={16} color={adminColors.success.text} />
          ) : (
            <PauseCircleIcon size={16} color={adminColors.danger.text} />
          )}
          <Text style={[styles.toggleText, { color: action === 'OPEN' ? adminColors.success.text : adminColors.danger.text }]}>
            {action === 'OPEN' ? t('marketControl.open') : t('superAdminDashboard.market.close')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.scheduleButton}
          activeOpacity={0.75}
          onPress={() => onOpenSchedule()}
          testID="marketControl.schedule"
          accessibilityRole="button"
        >
          <CalendarIcon size={16} color={adminColors.onBrand} />
          <Text style={styles.scheduleButtonText}>{t('superAdminDashboard.market.schedule')}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.scheduleSection}>
        <Text style={styles.sectionTitle}>{t('superAdminDashboard.market.upcoming')}</Text>
        {data && groups.length === 0 ? <Text style={styles.itemTime}>{t('marketControl.upcoming.empty')}</Text> : null}
        {!data ? <Text style={styles.itemTime}>{ADMIN_NO_VALUE}</Text> : null}
        {groups.map((group) => {
          const row = scheduleRowText(group);
          return (
            <View key={group.key} style={styles.item}>
              <View style={styles.itemLeft}>
                <View style={styles.calendarBox}>
                  <CalendarIcon size={16} color={group.mode === 'OPEN' ? adminColors.success.text : adminColors.danger.text} />
                </View>
                <View style={styles.itemTextCol}>
                  <Text style={styles.itemTitle}>{row.title}</Text>
                  <Text style={styles.itemTime}>{row.when}</Text>
                </View>
              </View>
              <View style={styles.itemRight}>
                <View style={styles.pill}>
                  <Text style={styles.pillText}>{t('superAdminDashboard.market.scheduled')}</Text>
                </View>
                <TouchableOpacity
                  style={styles.menuDotBtn}
                  activeOpacity={0.7}
                  onPress={() => setMenuGroup(group)}
                  accessibilityRole="button"
                >
                  <MoreVerticalIcon size={16} color={adminColors.muted} />
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
      </View>

      {/* Close: a reason is required by the API (BR-296). */}
      <Modal visible={closeOpen} transparent animationType="fade" onRequestClose={() => setCloseOpen(false)}>
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>{t('marketControl.closeModal.title')}</Text>
            <Text style={styles.sheetBody}>{t('marketControl.closeModal.body')}</Text>
            <Text style={styles.fieldLabel}>{t('marketControl.closeModal.reasonLabel')}</Text>
            <TextInput
              style={styles.input}
              value={reason}
              onChangeText={setReason}
              onBlur={() => setReasonTouched(true)}
              placeholder={t('marketControl.closeModal.reasonPlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              maxLength={MARKET_CLOSE_REASON_MAX + 1}
              multiline
            />
            {reasonTouched && reasonError === 'TOO_SHORT' ? (
              <Text style={styles.errorText}>{t('marketControl.closeModal.reasonTooShort', { min: MARKET_CLOSE_REASON_MIN })}</Text>
            ) : null}
            {reasonError === 'TOO_LONG' ? (
              <Text style={styles.errorText}>{t('marketControl.closeModal.reasonTooLong', { max: MARKET_CLOSE_REASON_MAX })}</Text>
            ) : null}
            <View style={styles.sheetActions}>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => setCloseOpen(false)} activeOpacity={0.7}>
                <Text style={styles.secondaryBtnText}>{t('marketControl.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.dangerBtn, reasonError !== null && styles.disabled]}
                onPress={submitClose}
                disabled={reasonError !== null}
                accessibilityState={{ disabled: reasonError !== null }}
                activeOpacity={0.8}
              >
                <Text style={styles.primaryBtnText}>{t('marketControl.closeModal.confirm')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={openConfirm} transparent animationType="fade" onRequestClose={() => setOpenConfirm(false)}>
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>{t('marketControl.openModal.title')}</Text>
            <Text style={styles.sheetBody}>{t('marketControl.openModal.body')}</Text>
            <View style={styles.sheetActions}>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => setOpenConfirm(false)} activeOpacity={0.7}>
                <Text style={styles.secondaryBtnText}>{t('marketControl.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.successBtn} onPress={submitOpen} activeOpacity={0.8}>
                <Text style={styles.primaryBtnText}>{t('marketControl.openModal.confirm')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 3-dots menu of one Upcoming row. */}
      <Modal visible={menuGroup !== null} transparent animationType="fade" onRequestClose={() => setMenuGroup(null)}>
        <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={() => setMenuGroup(null)}>
          <View style={styles.menu}>
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setDetailsGroup(menuGroup);
                setMenuGroup(null);
              }}
              activeOpacity={0.7}
            >
              <EyeIcon size={18} color={adminColors.ink} />
              <Text style={styles.menuText}>{t('scheduleMarket.menu.viewDetails')}</Text>
            </TouchableOpacity>
            <View style={styles.menuDivider} />
            <TouchableOpacity
              style={[styles.menuItem, !canManage && styles.disabled]}
              disabled={!canManage}
              onPress={() => {
                if (menuGroup) onOpenSchedule(menuGroup);
                setMenuGroup(null);
              }}
              activeOpacity={0.7}
            >
              <PencilEditIcon size={18} color={adminColors.ink} />
              <Text style={styles.menuText}>{t('scheduleMarket.menu.editSchedule')}</Text>
            </TouchableOpacity>
            <View style={styles.menuDivider} />
            <TouchableOpacity
              style={[styles.menuItem, (!canManage || deleteGroup.isPending) && styles.disabled]}
              disabled={!canManage || deleteGroup.isPending}
              onPress={() => {
                const group = menuGroup;
                setMenuGroup(null);
                if (group) confirmDelete(group);
              }}
              activeOpacity={0.7}
            >
              <TrashIcon size={18} color={adminColors.danger.text} />
              <Text style={[styles.menuText, styles.menuDanger]}>{t('scheduleMarket.menu.cancelSchedule')}</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal visible={detailsGroup !== null} transparent animationType="fade" onRequestClose={() => setDetailsGroup(null)}>
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>{t('scheduleMarket.details.title')}</Text>
            {detailsGroup ? (
              <View style={styles.detailsBody}>
                <DetailsRow
                  label={t('scheduleMarket.action')}
                  value={detailsGroup.mode === 'OPEN' ? t('scheduleMarket.actionOpen') : t('scheduleMarket.actionClose')}
                />
                <DetailsRow label={t('marketControl.details.next')} value={scheduleWhenLabel(detailsGroup.nextAtMs)} />
                <DetailsRow label={t('saSchedule.summaryRepeat')} value={t(REPEAT_LABEL_KEY[detailsGroup.repeatRule])} />
                <DetailsRow label={t('marketControl.details.warehouses')} value={String(detailsGroup.members.length)} />
                <DetailsRow label={t('marketControl.details.notes')} value={detailsGroup.notes ?? ADMIN_NO_VALUE} />
              </View>
            ) : null}
            <TouchableOpacity style={styles.primaryBtn} onPress={() => setDetailsGroup(null)} activeOpacity={0.8}>
              <Text style={styles.primaryBtnText}>{t('scheduleMarket.details.close')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function DetailsRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailsRow}>
      <Text style={styles.detailsLabel}>{label}</Text>
      <Text style={styles.detailsValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.brand,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.md,
    ...adminShadow.sm,
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: adminSpacing.sm },
  titleContainer: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.sm, flex: 1 },
  iconBox: {
    padding: adminSpacing.sm,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleCol: { flex: 1 },
  title: { ...adminType.sectionHead, color: adminColors.ink },
  subtitle: { ...adminType.rowMeta, color: adminColors.muted },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: adminRadius.full,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.xs,
    gap: adminSpacing.xs,
  },
  badgeDot: { width: adminSpacing.sm, height: adminSpacing.sm, borderRadius: adminRadius.full },
  badgeText: { ...adminType.caption },
  retryRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: adminSpacing.xs, marginTop: adminSpacing.sm },
  retryText: { ...adminType.caption, color: adminColors.brandDeep },
  errorText: { ...adminType.rowMeta, color: adminColors.danger.text },
  actionsRow: { flexDirection: 'row', gap: adminSpacing.sm, marginTop: adminSpacing.md },
  toggleButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: adminSpacing.xs,
    paddingVertical: adminSpacing.md,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    backgroundColor: adminColors.card,
  },
  toggleButtonClose: { borderColor: adminColors.danger.border },
  toggleButtonOpen: { borderColor: adminColors.success.border },
  toggleText: { ...adminType.rowTitle },
  disabled: { opacity: 0.5 },
  scheduleButton: {
    flex: 1.25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: adminSpacing.xs,
    paddingVertical: adminSpacing.md,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.success.text,
  },
  scheduleButtonText: { ...adminType.rowTitle, color: adminColors.onBrand },
  scheduleSection: {
    marginTop: adminSpacing.md,
    paddingTop: adminSpacing.sm,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
  },
  sectionTitle: { ...adminType.caption, color: adminColors.brandDeep, marginBottom: adminSpacing.xs },
  item: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.sm,
    marginTop: adminSpacing.xs,
  },
  itemLeft: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.sm, flex: 1 },
  calendarBox: {
    padding: adminSpacing.xs,
    borderRadius: adminRadius.xs,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  itemTextCol: { flex: 1 },
  itemTitle: { ...adminType.rowTitle, color: adminColors.ink },
  itemTime: { ...adminType.rowMeta, color: adminColors.muted },
  itemRight: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.xs },
  pill: {
    backgroundColor: adminColors.warning.bg,
    borderRadius: adminRadius.full,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.xs,
  },
  pillText: { ...adminType.caption, color: adminColors.warning.text },
  menuDotBtn: { padding: adminSpacing.xs },
  overlay: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    padding: adminSpacing.lg,
  },
  sheet: {
    width: '100%',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.lg,
    gap: adminSpacing.sm,
    ...adminShadow.lg,
  },
  sheetTitle: { ...adminType.sectionHead, color: adminColors.ink },
  sheetBody: { ...adminType.body, color: adminColors.muted },
  fieldLabel: { ...adminType.body, color: adminColors.ink, marginTop: adminSpacing.xs },
  input: {
    ...adminType.body,
    color: adminColors.ink,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    textAlignVertical: 'top',
  },
  sheetActions: { flexDirection: 'row', gap: adminSpacing.sm, marginTop: adminSpacing.sm },
  secondaryBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: adminSpacing.md,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  secondaryBtnText: { ...adminType.rowTitle, color: adminColors.ink },
  dangerBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: adminSpacing.md,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.danger.text,
  },
  successBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: adminSpacing.md,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.success.text,
  },
  primaryBtn: {
    alignItems: 'center',
    paddingVertical: adminSpacing.md,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.brand,
    marginTop: adminSpacing.sm,
  },
  primaryBtnText: { ...adminType.rowTitle, color: adminColors.onBrand },
  menu: {
    minWidth: '60%',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    overflow: 'hidden',
    ...adminShadow.md,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
    paddingVertical: adminSpacing.md,
    paddingHorizontal: adminSpacing.md,
  },
  menuDivider: { height: 1, backgroundColor: adminColors.border },
  menuText: { ...adminType.body, color: adminColors.ink },
  menuDanger: { color: adminColors.danger.text },
  detailsBody: { gap: adminSpacing.sm },
  detailsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: adminSpacing.sm },
  detailsLabel: { ...adminType.body, color: adminColors.muted, flex: 1 },
  detailsValue: { ...adminType.body, color: adminColors.ink, flex: 2 },
});
