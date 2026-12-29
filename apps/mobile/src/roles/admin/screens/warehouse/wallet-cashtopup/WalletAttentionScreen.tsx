// Design id: M8-S01A
/**
 * Needs Attention: the wallets the server flags (GET /admin/wallets/flagged), one
 * card per flag. Read only: no API resolves a flag from here, so no card offers
 * to. The one link is a pending reconciliation, which opens the daily cash
 * summary where the day is really closed (hidden when the host cannot open it).
 */
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAdminQuery } from '../../../api/hooks';
import { adminKeys } from '../../../api/queryKeys';
import { listFlaggedWallets } from '../../../api/walletAdmin';
import { t, type TranslationKey } from '../../../i18n';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../../theme';
import { AdminErrorState } from '../shared/AsyncStates';
import { warehouseNameOf } from './fixtures';
import { toAttentionIssues } from './mappers';
import type { AttentionCategory, AttentionIssue, WarehouseScreenBaseProps } from './types';
import {
  ChipGroup,
  EmptyState,
  StatusBadge,
  WalletButton,
  WalletScreen,
  inScope,
  isAllWarehouses,
  walletLayout,
} from './WalletParts';

export interface WalletAttentionScreenProps extends WarehouseScreenBaseProps {
  initialCategory?: AttentionCategory | undefined;
  /** Host override (tests, previews). Left unset, the screen reads GET /admin/wallets/flagged. */
  issues?: readonly AttentionIssue[] | undefined;
  /** Open the daily cash summary (reconciliation items). */
  onOpenDailyCash?: (() => void) | undefined;
}

/** One page of flagged wallets (the server caps a page at 100). */
const FLAGGED_LIMIT = 100;

const CATEGORIES: readonly AttentionCategory[] = ['all', 'pending', 'failed', 'fiscal', 'reconciliation'];
/** The chips name the server's flags; the category keys are only this screen's own. */
const CATEGORY_LABEL: Record<AttentionCategory, TranslationKey> = {
  all: 'moduleWiring.attention.all',
  pending: 'moduleWiring.attention.frozen',
  failed: 'moduleWiring.attention.belowZero',
  fiscal: 'moduleWiring.attention.unusual',
  reconciliation: 'moduleWiring.attention.reconciliation',
};

export function WalletAttentionScreen({
  scope,
  onBack,
  initialCategory = 'all',
  issues: sourceIssues,
  onOpenDailyCash,
}: WalletAttentionScreenProps) {
  const [category, setCategory] = useState<AttentionCategory>(initialCategory);
  const hasOverride = sourceIssues !== undefined;
  const flagged = useAdminQuery(
    adminKeys.scoped('wallet', scope.warehouseId, { resource: 'flagged' }),
    (signal) => listFlaggedWallets({ limit: FLAGGED_LIMIT }, signal),
    { enabled: !hasOverride },
  );
  const liveIssues = useMemo(() => flagged.data?.items.flatMap(toAttentionIssues), [flagged.data]);
  // No sample fallback: a pending or failed read shows its own state below, never invented items.
  const rows: readonly AttentionIssue[] = sourceIssues ?? liveIssues ?? [];
  const isLoading = !hasOverride && flagged.isPending;
  const loadError = hasOverride ? null : flagged.error;

  const issues = useMemo(
    () => rows.filter((item) => inScope(scope, item.warehouseId)),
    [rows, scope],
  );
  const filtered = category === 'all' ? issues : issues.filter((item) => item.category === category);
  const countOf = (c: AttentionCategory) => (c === 'all' ? issues.length : issues.filter((i) => i.category === c).length);

  return (
    <WalletScreen title="Needs Attention" onBack={onBack}>
      <View style={styles.filterBar}>
        <ChipGroup
          options={CATEGORIES}
          value={category}
          onChange={setCategory}
          labelOf={(c) => `${t(CATEGORY_LABEL[c])} (${countOf(c)})`}
        />
      </View>
      <ScrollView contentContainerStyle={walletLayout.scrollContent} showsVerticalScrollIndicator={false}>
        {isLoading ? (
          <View style={styles.loading}>
            <ActivityIndicator size="small" color={adminColors.brand} />
          </View>
        ) : loadError !== null && loadError !== undefined ? (
          <AdminErrorState error={loadError} onRetry={() => void flagged.refetch()} />
        ) : filtered.length === 0 ? (
          <EmptyState iconName="check_circle" title={t('wallet.attention.empty.title')} subtitle={t('wallet.attention.empty.message')} />
        ) : (
          filtered.map((item) => {
            const openDailyCash = item.secondaryAction !== undefined ? onOpenDailyCash : undefined;
            return (
              <View key={item.id} style={styles.issueCard}>
                <View style={styles.cardHeader}>
                  <StatusBadge label={item.badgeLabel} tone={item.severity === 'error' ? 'danger' : 'warning'} />
                  <Text style={styles.time}>{item.time}</Text>
                </View>
                <Text style={styles.issueTitle}>{item.title}</Text>
                <View style={styles.targetRow}>
                  <Text style={styles.customer}>{item.customer}</Text>
                  <Text style={styles.meta}>· {item.customerId}</Text>
                  <View style={styles.amountPill}>
                    <Text style={styles.amountText}>{item.amount}</Text>
                  </View>
                </View>
                {isAllWarehouses(scope) && item.warehouseId !== undefined ? <Text style={styles.meta}>{warehouseNameOf(item.warehouseId)}</Text> : null}
                <View style={styles.descriptionBox}>
                  <Text style={styles.description}>{item.description}</Text>
                </View>
                <View style={styles.diagnosticsBox}>
                  <Text style={styles.diagnosticsLabel}>Diagnostic Info:</Text>
                  <Text style={styles.diagnostics}>{item.diagnostics}</Text>
                </View>
                {openDailyCash ? (
                  <View style={styles.actions}>
                    <WalletButton label={item.secondaryAction ?? ''} variant="outline" onPress={openDailyCash} />
                  </View>
                ) : null}
              </View>
            );
          })
        )}
      </ScrollView>
    </WalletScreen>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: adminSpacing.lg, alignItems: 'center' },
  filterBar: {
    backgroundColor: adminColors.card,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
    paddingVertical: adminSpacing.sm,
    paddingHorizontal: adminSpacing.lg,
  },
  issueCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    marginTop: adminSpacing.md,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  time: { ...adminType.rowMeta, color: adminColors.muted },
  issueTitle: { ...adminType.sectionHead, color: adminColors.ink, marginTop: adminSpacing.sm },
  targetRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: adminSpacing.xs, marginTop: adminSpacing.xs },
  customer: { ...adminType.rowTitle, color: adminColors.ink },
  meta: { ...adminType.rowMeta, color: adminColors.muted },
  amountPill: {
    backgroundColor: adminColors.brandTint,
    borderRadius: adminRadius.full,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: 2,
    marginLeft: 'auto',
  },
  amountText: { ...adminType.caption, color: adminColors.brandDeep },
  descriptionBox: { backgroundColor: adminColors.canvas, borderRadius: adminRadius.sm, padding: adminSpacing.sm, marginTop: adminSpacing.sm },
  description: { ...adminType.rowMeta, color: adminColors.ink },
  diagnosticsBox: {
    borderLeftWidth: 3,
    borderLeftColor: adminColors.border,
    paddingLeft: adminSpacing.sm,
    marginTop: adminSpacing.sm,
  },
  diagnosticsLabel: { ...adminType.caption, color: adminColors.muted },
  diagnostics: { ...adminType.rowMeta, color: adminColors.muted, marginTop: 2 },
  actions: { gap: adminSpacing.sm, marginTop: adminSpacing.md },
});
