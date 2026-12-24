/**
 * Admin Promotion Requests (BR-114 / BR-117): the PENDING requests to move an
 * admin to a higher role, from GET /admin/promotions.
 *
 * Three separate codes: admin.promotion.view lists (SA, TA), .approve and
 * .reject decide (SA only). Each button is drawn only for its holder and the
 * server checks again. Approval changes a role binding; it never creates an
 * account or a credential, so nothing here shows or generates a password. The
 * server revokes the target's sessions on approval (BR-114 rule 5), and the
 * success message says so.
 */
import React, { useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { ADMIN_PALETTE, AdminBackChevronIcon } from './CreateAdminAccountScreen';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { adminColors, adminRadius, adminSpacing, adminType, ADMIN_BUTTON_HEIGHT } from '../../theme';
import { formatAdminDate } from '../../utils/datetime';
import { useAdminMutation, useAdminQuery, useCursorList } from '../../api/hooks';
import { adminKeys, ADMIN_ACCOUNTS_MODULE } from '../../api/queryKeys';
import { getAdminAccount } from '../../api/adminAccounts';
import {
  approvePromotionRequest,
  listPromotionRequests,
  rejectPromotionRequest,
  type PromotionRequestDto,
} from '../../api/promotions';
import { AdminEmptyState, AdminErrorState, AdminLoadingState, AdminStateButton } from '../warehouse/shared/AsyncStates';
import { useRoleDefinitions } from '../warehouse/staff-attendance/useStaffData';
import type { RoleDefinitionLike } from './admin-accounts/adminAccountsModel';
import {
  DECISION_NOTE_MAX,
  decisionErrorKey,
  matrixGate,
  normalizeDecisionNote,
  promotionCardModel,
  requestDecisionButtons,
  requestsGate,
  targetLookupEnabled,
} from './admin-accounts/governanceModel';

export interface AdminRequestsApprovalScreenProps {
  can: Can;
  onBack?: (() => void) | undefined;
  onRequestHandled?: (() => void) | undefined;
  /**
   * Show only this request (opened from the Super Admin Approvals Inbox). The
   * API has no single-request read, so it is picked from the pending list.
   */
  focusRequestId?: string | undefined;
}

/** The rows to draw: all, or only the focused request. */
export function focusedRequests<T extends { id: string }>(items: readonly T[], focusRequestId: string | undefined): T[] {
  return focusRequestId === undefined ? [...items] : items.filter((i) => i.id === focusRequestId);
}

/** The pending list. Under the admin-accounts module so an account write refetches it too. */
const PENDING_KEY = adminKeys.scoped(ADMIN_ACCOUNTS_MODULE, undefined, { resource: 'promotions', status: 'PENDING' });
const PAGE_LIMIT = 100;
/** The Super Admin approvals inbox lists PENDING promotions too (ApprovalsInboxScreen). */
const SA_APPROVALS_MODULE = 'saApprovals';
const DECISION_INVALIDATES = [PENDING_KEY, adminKeys.module(ADMIN_ACCOUNTS_MODULE), adminKeys.module(SA_APPROVALS_MODULE)] as const;

const identity = (dto: PromotionRequestDto) => dto;

type Decision = 'approve' | 'reject';

interface DecisionVars {
  id: string;
  decision: Decision;
  note: string | undefined;
}

export function AdminRequestsApprovalScreen({ can, onBack, onRequestHandled, focusRequestId }: AdminRequestsApprovalScreenProps) {
  const gate = requestsGate(can);
  const buttons = requestDecisionButtons(can);
  const lookupTargets = targetLookupEnabled(can);
  // Role names are a nicety: without role.definition.view the codes are shown.
  const { roles } = useRoleDefinitions(gate.available && matrixGate(can).available);
  const list = useCursorList(
    PENDING_KEY,
    (cursor, signal) => listPromotionRequests({ status: 'PENDING', cursor, limit: PAGE_LIMIT }, signal),
    identity,
    { enabled: gate.available },
  );
  const decide = useAdminMutation<DecisionVars, PromotionRequestDto>({
    mutationFn: ({ id, decision, note }) =>
      decision === 'approve' ? approvePromotionRequest(id, { note }) : rejectPromotionRequest(id, { note }),
    invalidates: DECISION_INVALIDATES,
  });
  const [busyId, setBusyId] = useState<string | null>(null);

  const run = async (vars: DecisionVars, name: string, toRole: string) => {
      setBusyId(vars.id);
      try {
        await decide.mutateAsync(vars);
        if (vars.decision === 'approve') {
          Alert.alert(t('adminGovernance.requests.approved.title'), t('adminGovernance.requests.approved.message', { name, to: toRole }), [
            { text: t('adminGovernance.requests.ok') },
          ]);
        } else {
          Alert.alert(t('adminGovernance.requests.rejected.title'), t('adminGovernance.requests.rejected.message'), [
            { text: t('adminGovernance.requests.ok') },
          ]);
        }
        onRequestHandled?.();
      } catch (err) {
        Alert.alert(t('adminGovernance.requests.failed.title'), t(decisionErrorKey(err)), [{ text: t('adminGovernance.requests.ok') }]);
        // A 409 means the row changed under us; refetch so the card goes away or updates.
        list.refresh();
      } finally {
        setBusyId(null);
      }
  };

  let body: React.ReactNode;
  if (!gate.available) {
    body = (
      <AdminEmptyState
        variant="screen"
        iconName="lock"
        title={t('adminGovernance.requests.unavailable.title')}
        subtitle={t('adminGovernance.requests.unavailable.message')}
      />
    );
  } else if (list.isLoading) {
    body = <AdminLoadingState label={t('adminGovernance.requests.loading')} variant="cards" />;
  } else if (list.error && list.items.length === 0) {
    body = <AdminErrorState error={list.error} onRetry={list.refresh} title={t('adminGovernance.requests.loadError.title')} />;
  } else {
    body = (
      <FlatList
        data={focusedRequests(list.items, focusRequestId)}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        refreshing={list.isRefreshing}
        onRefresh={list.refresh}
        renderItem={({ item }) => (
          <PromotionCard
            dto={item}
            roles={roles}
            lookupTarget={lookupTargets}
            canApprove={buttons.approve}
            canReject={buttons.reject}
            busy={busyId !== null}
            onDecide={run}
          />
        )}
        ListFooterComponent={
          list.hasMore ? (
            <View style={styles.footer}>
              <AdminStateButton label={t('adminGovernance.requests.loadMore')} onPress={list.loadMore} variant="secondary" />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <AdminEmptyState
            variant="screen"
            iconName="inbox"
            title={t('adminGovernance.requests.empty.title')}
            subtitle={t('adminGovernance.requests.empty.message')}
          />
        }
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={ADMIN_PALETTE.pageBg} />
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('adminGovernance.back')}
        >
          <AdminBackChevronIcon />
        </TouchableOpacity>
      </View>
      <View style={styles.titleBlock}>
        <Text style={styles.screenTitle}>{t('adminGovernance.requests.title')}</Text>
        <Text style={styles.screenSubtitle}>{t('adminGovernance.requests.subtitle')}</Text>
      </View>
      <View style={styles.body}>{body}</View>
    </SafeAreaView>
  );
}

interface PromotionCardProps {
  dto: PromotionRequestDto;
  roles: readonly RoleDefinitionLike[];
  lookupTarget: boolean;
  canApprove: boolean;
  canReject: boolean;
  busy: boolean;
  onDecide: (vars: DecisionVars, name: string, toRole: string) => Promise<void>;
}

function PromotionCard({ dto, roles, lookupTarget, canApprove, canReject, busy, onDecide }: PromotionCardProps) {
  const target = useAdminQuery(
    adminKeys.scoped(ADMIN_ACCOUNTS_MODULE, undefined, { resource: 'detail', id: dto.targetUserId }),
    (signal) => getAdminAccount(dto.targetUserId, signal),
    { enabled: lookupTarget },
  );
  const card = promotionCardModel(dto, roles, target.data?.fullName);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState(false);

  const ask = (decision: Decision) => {
    const parsed = normalizeDecisionNote(note);
    if (!parsed.ok) {
      setNoteError(true);
      return;
    }
    setNoteError(false);
    const approve = decision === 'approve';
    Alert.alert(
      t(approve ? 'adminGovernance.requests.confirmApprove.title' : 'adminGovernance.requests.confirmReject.title'),
      approve
        ? t('adminGovernance.requests.confirmApprove.message', { name: card.targetName, from: card.fromRoleLabel, to: card.toRoleLabel })
        : t('adminGovernance.requests.confirmReject.message', { name: card.targetName, from: card.fromRoleLabel }),
      [
        { text: t('adminGovernance.requests.cancel'), style: 'cancel' },
        {
          text: t(approve ? 'adminGovernance.requests.approve' : 'adminGovernance.requests.reject'),
          style: approve ? 'default' : 'destructive',
          onPress: () => {
            void onDecide({ id: dto.id, decision, note: parsed.note }, card.targetName, card.toRoleLabel);
          },
        },
      ],
    );
  };

  const showActions = canApprove || canReject;

  return (
    <View style={styles.requestCard}>
      <Text style={styles.candidateName}>{card.targetName}</Text>
      <View style={styles.roleBadge}>
        <Text style={styles.roleBadgeText}>
          {t('adminGovernance.requests.card.roleChange', { from: card.fromRoleLabel, to: card.toRoleLabel })}
        </Text>
      </View>

      <View style={styles.reasonCard}>
        <Text style={styles.reasonLabel}>{t('adminGovernance.requests.card.reasonLabel')}</Text>
        <Text style={styles.reasonText}>{card.reason ?? t('adminGovernance.requests.card.noReason')}</Text>
      </View>

      <Text style={styles.submittedByText}>
        {t('adminGovernance.requests.card.requested', {
          who: card.requestedByShort,
          when: formatAdminDate(card.requestedAt, new Date()),
        })}
      </Text>

      {showActions ? (
        <>
          <TextInput
            style={[styles.noteInput, noteError ? styles.noteInputError : null]}
            value={note}
            onChangeText={(v) => {
              setNote(v);
              if (noteError) setNoteError(false);
            }}
            placeholder={t('adminGovernance.requests.note.placeholder', { max: DECISION_NOTE_MAX })}
            placeholderTextColor={adminColors.placeholder}
            multiline
            editable={!busy}
            accessibilityLabel={t('adminGovernance.requests.note.placeholder', { max: DECISION_NOTE_MAX })}
          />
          {noteError ? <Text style={styles.noteErrorText}>{t('adminGovernance.requests.note.tooLong', { max: DECISION_NOTE_MAX })}</Text> : null}
          <View style={styles.actionRow}>
            {canReject ? (
              <TouchableOpacity
                style={[styles.rejectBtn, busy ? styles.disabled : null]}
                onPress={() => ask('reject')}
                disabled={busy}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <Text style={styles.rejectBtnText}>{t('adminGovernance.requests.reject')}</Text>
              </TouchableOpacity>
            ) : null}
            {canApprove ? (
              <TouchableOpacity
                style={[styles.approveBtn, busy ? styles.disabled : null]}
                onPress={() => ask('approve')}
                disabled={busy}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                <Text style={styles.approveBtnText}>{t('adminGovernance.requests.approve')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: ADMIN_PALETTE.pageBg },
  body: { flex: 1 },
  header: { paddingHorizontal: adminSpacing.lg, paddingTop: adminSpacing.sm, marginBottom: adminSpacing.sm },
  backButton: {
    width: adminSpacing.xxl + adminSpacing.xs,
    height: adminSpacing.xxl + adminSpacing.xs,
    borderRadius: adminRadius.sm,
    backgroundColor: ADMIN_PALETTE.cardBg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: ADMIN_PALETTE.borderSoft,
  },
  titleBlock: { paddingHorizontal: adminSpacing.lg, marginBottom: adminSpacing.md },
  screenTitle: { ...adminType.title, color: ADMIN_PALETTE.textHeading, marginBottom: adminSpacing.xs },
  screenSubtitle: { ...adminType.body, color: ADMIN_PALETTE.textSecondary },
  listContent: { paddingHorizontal: adminSpacing.lg, paddingBottom: adminSpacing.xxl, gap: adminSpacing.md },
  footer: { paddingVertical: adminSpacing.md },
  requestCard: {
    backgroundColor: ADMIN_PALETTE.cardBg,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.lg,
    borderWidth: 1,
    borderColor: ADMIN_PALETTE.borderSoft,
  },
  candidateName: { ...adminType.rowTitle, color: ADMIN_PALETTE.textPrimary, marginBottom: adminSpacing.xs },
  roleBadge: {
    alignSelf: 'flex-start',
    backgroundColor: adminColors.warning.bg,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.xs,
    borderRadius: adminRadius.xs,
    marginBottom: adminSpacing.sm,
  },
  roleBadgeText: { ...adminType.caption, color: adminColors.warning.text },
  reasonCard: {
    backgroundColor: ADMIN_PALETTE.pageBg,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: ADMIN_PALETTE.borderSoft,
    marginBottom: adminSpacing.sm,
  },
  reasonLabel: { ...adminType.caption, color: ADMIN_PALETTE.textSecondary, textTransform: 'uppercase', marginBottom: adminSpacing.xs },
  reasonText: { ...adminType.body, color: ADMIN_PALETTE.textPrimary },
  submittedByText: { ...adminType.rowMeta, color: ADMIN_PALETTE.textSecondary, marginBottom: adminSpacing.md },
  noteInput: {
    ...adminType.body,
    color: ADMIN_PALETTE.textPrimary,
    borderWidth: 1,
    borderColor: ADMIN_PALETTE.borderSoft,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.sm,
    marginBottom: adminSpacing.sm,
  },
  noteInputError: { borderColor: ADMIN_PALETTE.dangerBorder },
  noteErrorText: { ...adminType.rowMeta, color: ADMIN_PALETTE.dangerText, marginBottom: adminSpacing.sm },
  actionRow: { flexDirection: 'row', gap: adminSpacing.sm },
  rejectBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: ADMIN_BUTTON_HEIGHT,
    borderRadius: adminRadius.md,
    backgroundColor: ADMIN_PALETTE.dangerBg,
    borderWidth: 1,
    borderColor: ADMIN_PALETTE.dangerBorder,
  },
  rejectBtnText: { ...adminType.rowTitle, color: ADMIN_PALETTE.dangerText },
  approveBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: ADMIN_BUTTON_HEIGHT,
    borderRadius: adminRadius.md,
    backgroundColor: ADMIN_PALETTE.primaryOrange,
  },
  approveBtnText: { ...adminType.rowTitle, color: adminColors.onBrand },
  disabled: { opacity: 0.5 },
});
