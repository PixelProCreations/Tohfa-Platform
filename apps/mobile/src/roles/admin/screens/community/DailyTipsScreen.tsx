/**
 * Tips of the Day: the admin's list (thumbnail, title, active badge) with Add,
 * Edit and Delete. Reads need `daily_tips.manage`; the server decides (root
 * CLAUDE.md 2.1), the screen only skips the request it knows will be refused.
 */
import React, { useState } from 'react';
import { FlatList, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { adminColors, adminOverlay, adminRadius, adminShadow, adminSpacing, adminType } from '../../theme';
import { t } from '../../i18n';
import { adminErrorKey } from '../../api/errors';
import { useDailyTips, useDeleteDailyTip } from '../../api/dailyTipsHooks';
import type { DailyTipAdminDto } from '../../api/dailyTips';
import { AdminConfirmDialog, AdminStatusBadge } from '../../components';
import { BackArrowWhiteIcon } from '../../components/AdminIcons';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { canManageDailyTips } from './dailyTipsLogic';

export interface DailyTipsScreenProps {
  onBack: () => void;
  can?: ((code: string) => boolean) | undefined;
  onAdd: () => void;
  onEdit: (tip: DailyTipAdminDto) => void;
}

type Dialog = { kind: 'none' } | { kind: 'confirm'; tip: DailyTipAdminDto } | { kind: 'error'; message: string };

export function DailyTipsScreen({ onBack, can, onAdd, onEdit }: DailyTipsScreenProps) {
  const allowed = canManageDailyTips(can);
  const query = useDailyTips({ enabled: allowed });
  const remove = useDeleteDailyTip();
  const [dialog, setDialog] = useState<Dialog>({ kind: 'none' });
  const [failedThumbs, setFailedThumbs] = useState<ReadonlySet<string>>(new Set());

  const runDelete = (tip: DailyTipAdminDto) => {
    remove.mutate(tip.id, {
      onSuccess: () => setDialog({ kind: 'none' }),
      onError: (err) => setDialog({ kind: 'error', message: t(adminErrorKey(err)) }),
    });
  };

  const items = query.data?.items ?? [];

  const renderBody = () => {
    if (!allowed) {
      return <AdminEmptyState title={t('dailyTips.denied.title')} subtitle={t('dailyTips.denied.subtitle')} />;
    }
    if (query.isLoading) return <AdminLoadingState screenName="dailyTips" />;
    if (query.isError) return <AdminErrorState error={query.error} onRetry={() => void query.refetch()} />;
    if (items.length === 0) {
      return <AdminEmptyState title={t('dailyTips.empty.title')} subtitle={t('dailyTips.empty.subtitle')} />;
    }
    return (
      <FlatList
        data={items}
        keyExtractor={(tip) => tip.id}
        contentContainerStyle={styles.listContent}
        refreshing={query.isRefetching}
        onRefresh={() => void query.refetch()}
        renderItem={({ item }) => (
          <View style={styles.row} testID={`dailyTips.row.${item.id}`}>
            {item.imageUrl !== null && !failedThumbs.has(item.id) ? (
              <Image
                source={{ uri: item.imageUrl }}
                style={styles.thumb}
                resizeMode="cover"
                onError={() => setFailedThumbs((prev) => new Set(prev).add(item.id))}
              />
            ) : (
              <View style={[styles.thumb, styles.thumbEmpty]}>
                <Text style={styles.thumbEmptyText}>{t('dailyTips.noPicture')}</Text>
              </View>
            )}
            <View style={styles.rowMain}>
              <Text style={styles.rowTitle} numberOfLines={2}>
                {item.title}
              </Text>
              <Text style={styles.rowBody} numberOfLines={2}>
                {item.body}
              </Text>
              <View style={styles.rowFooter}>
                <AdminStatusBadge
                  tone={item.isActive ? 'success' : 'default'}
                  label={item.isActive ? t('dailyTips.badge.active') : t('dailyTips.badge.inactive')}
                />
                <View style={styles.rowActions}>
                  <TouchableOpacity onPress={() => onEdit(item)} accessibilityRole="button" testID={`dailyTips.edit.${item.id}`}>
                    <Text style={styles.actionText}>{t('dailyTips.edit')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setDialog({ kind: 'confirm', tip: item })}
                    accessibilityRole="button"
                    testID={`dailyTips.delete.${item.id}`}
                  >
                    <Text style={[styles.actionText, styles.actionDanger]}>{t('dailyTips.delete')}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </View>
        )}
      />
    );
  };

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity style={styles.backBtn} onPress={onBack} accessibilityRole="button" accessibilityLabel={t('dailyTips.cancel')}>
            <BackArrowWhiteIcon size={20} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t('dailyTips.title')}</Text>
        </View>
        {allowed ? (
          <TouchableOpacity style={styles.addBtn} onPress={onAdd} accessibilityRole="button" testID="dailyTips.add">
            <Text style={styles.addBtnText}>{t('dailyTips.add')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <View style={styles.body}>{renderBody()}</View>

      {dialog.kind === 'confirm' ? (
        <AdminConfirmDialog
          visible
          title={t('dailyTips.delete.title')}
          message={t('dailyTips.delete.message', { title: dialog.tip.title })}
          confirmLabel={remove.isPending ? t('dailyTips.delete.deleting') : t('dailyTips.delete.confirm')}
          cancelLabel={t('dailyTips.cancel')}
          destructive
          variant="danger"
          onConfirm={() => runDelete(dialog.tip)}
          onCancel={() => setDialog({ kind: 'none' })}
        />
      ) : null}
      {dialog.kind === 'error' ? (
        <AdminConfirmDialog
          visible
          title={t('dailyTips.errorTitle')}
          message={dialog.message}
          confirmLabel={t('dailyTips.ok')}
          hideCancel
          variant="danger"
          onConfirm={() => setDialog({ kind: 'none' })}
        />
      ) : null}
    </SafeAreaView>
  );
}

const THUMB = adminSpacing.page + adminSpacing.xxl;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: adminColors.canvas },
  header: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.sm,
    paddingBottom: adminSpacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.sm, flex: 1 },
  backBtn: { width: adminSpacing.xl + adminSpacing.sm, height: adminSpacing.xl + adminSpacing.sm, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { ...adminType.title, color: adminColors.onBrand },
  addBtn: {
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    borderRadius: adminRadius.full,
    backgroundColor: adminOverlay.whitePill,
  },
  addBtnText: { ...adminType.rowTitle, color: adminColors.onBrand },
  body: { flex: 1 },
  listContent: { padding: adminSpacing.lg, gap: adminSpacing.md, paddingBottom: adminSpacing.page * 2 },
  row: {
    flexDirection: 'row',
    gap: adminSpacing.md,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    ...adminShadow.sm,
  },
  thumb: { width: THUMB, height: THUMB, borderRadius: adminRadius.md, backgroundColor: adminColors.canvas },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center', padding: adminSpacing.xs },
  thumbEmptyText: { ...adminType.caption, color: adminColors.muted, textAlign: 'center' },
  rowMain: { flex: 1, gap: adminSpacing.xs },
  rowTitle: { ...adminType.rowTitle, color: adminColors.ink },
  rowBody: { ...adminType.rowMeta, color: adminColors.muted },
  rowFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: adminSpacing.xs },
  rowActions: { flexDirection: 'row', gap: adminSpacing.lg },
  actionText: { ...adminType.rowTitle, color: adminColors.brand },
  actionDanger: { color: adminColors.danger.text },
});
