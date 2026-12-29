// Design id: M13-S10 Payment methods & Save changes popup (Active & Disabled)
import React, { useEffect, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';

import { adminErrorKey } from '../../api/errors';
import {
  usePaymentMethods,
  useSavePaymentMethods,
  type ConfiguredPaymentMethodDto,
  type PaymentMethodType,
} from '../../api/paymentMethods';
import { t } from '../../i18n';
import { adminColors, adminOverlay, adminRadius, adminSpacing, adminType } from '../../theme';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';

// ─── SVG Icons ───────────────────────────────────────────────────────────────

function BackArrowIcon() {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 12H5M12 19l-7-7 7-7"
        stroke={adminColors.onBrand}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CloseCircleIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={adminColors.muted} strokeWidth="1.8" />
      <Path d="M15 9l-6 6M9 9l6 6" stroke={adminColors.muted} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

function CheckmarkCircleGreen() {
  return (
    <Svg width={44} height={44} viewBox="0 0 44 44" fill="none">
      <Circle cx="22" cy="22" r="22" fill={adminColors.success.bg} />
      <Circle cx="22" cy="22" r="14" stroke={adminColors.success.text} strokeWidth="2" />
      <Path d="M18 22l3 3 5-5" stroke={adminColors.success.text} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CategoryCashIcon({ color }: { color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Rect x="2" y="6" width="20" height="12" rx="2" stroke={color} strokeWidth="2" />
      <Circle cx="12" cy="12" r="3" stroke={color} strokeWidth="2" />
      <Path d="M6 9h.01M18 15h.01" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function CategoryUpiIcon({ color }: { color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="3" width="7" height="7" rx="1.5" stroke={color} strokeWidth="2" />
      <Rect x="14" y="3" width="7" height="7" rx="1.5" stroke={color} strokeWidth="2" />
      <Rect x="3" y="14" width="7" height="7" rx="1.5" stroke={color} strokeWidth="2" />
      <Path d="M14 14h3v3h-3zM17 17h4v4h-4zM14 20h3v1h-3z" fill={color} />
    </Svg>
  );
}

function CategoryCardIcon({ color }: { color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Rect x="2" y="5" width="20" height="14" rx="2" stroke={color} strokeWidth="2" />
      <Line x1="2" y1="10" x2="22" y2="10" stroke={color} strokeWidth="2" />
      <Line x1="6" y1="15" x2="10" y2="15" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function CategoryWalletIcon({ color }: { color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Rect x="2" y="6" width="20" height="13" rx="2" stroke={color} strokeWidth="2" />
      <Path d="M2 10h20M16 14h4" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Circle cx="14" cy="14" r="1" fill={color} />
    </Svg>
  );
}

function MethodUpiIcon() {
  return (
    <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: adminColors.success.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={36} height={20} viewBox="0 0 72 28" fill="none">
        <Path d="M4 4v12c0 4 3 7 7 7s7-3 7-7V4" stroke={adminColors.success.text} strokeWidth="4.5" strokeLinecap="round" />
        <Path d="M26 23V4h8c4.5 0 7.5 3 7.5 7s-3 7-7.5 7h-8" stroke={adminColors.success.text} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M49 4v19" stroke={adminColors.success.text} strokeWidth="4.5" strokeLinecap="round" />
        <Path d="M57 7l7 7-7 7" stroke={adminColors.success.text} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M64 7l7 7-7 7" stroke={adminColors.brand} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

function MethodCardIcon() {
  return (
    <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: adminColors.success.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
        <Rect x="2" y="5" width="20" height="14" rx="2.5" stroke={adminColors.success.text} strokeWidth="1.8" />
        <Line x1="2" y1="10" x2="22" y2="10" stroke={adminColors.success.text} strokeWidth="1.8" />
        <Rect x="5" y="13" width="4" height="3" rx="0.5" fill={adminColors.success.text} />
      </Svg>
    </View>
  );
}

function MethodNetBankingIcon() {
  return (
    <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: adminColors.success.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
        <Path d="M3 9.5L12 4l9 5.5v1H3v-1z" stroke={adminColors.success.text} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <Line x1="6" y1="11" x2="6" y2="17" stroke={adminColors.success.text} strokeWidth="1.8" strokeLinecap="round" />
        <Line x1="12" y1="11" x2="12" y2="17" stroke={adminColors.success.text} strokeWidth="1.8" strokeLinecap="round" />
        <Line x1="18" y1="11" x2="18" y2="17" stroke={adminColors.success.text} strokeWidth="1.8" strokeLinecap="round" />
        <Line x1="3" y1="17.5" x2="21" y2="17.5" stroke={adminColors.success.text} strokeWidth="1.8" strokeLinecap="round" />
        <Line x1="2" y1="20" x2="22" y2="20" stroke={adminColors.success.text} strokeWidth="1.8" strokeLinecap="round" />
      </Svg>
    </View>
  );
}

function MethodCashIcon() {
  return (
    <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: adminColors.canvas, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={26} height={22} viewBox="0 0 28 24" fill="none">
        <Rect x="5" y="2" width="21" height="13" rx="2" stroke={adminColors.muted} strokeWidth="1.5" strokeDasharray="3 1" />
        <Rect x="2" y="6" width="22" height="14" rx="2" stroke={adminColors.ink} strokeWidth="1.8" fill={adminColors.canvas} />
        <Circle cx="13" cy="13" r="3.5" stroke={adminColors.ink} strokeWidth="1.4" />
        <Path d="M12 11h2M12 12.2h2M12 11v3.5c.8 0 1.2-.4 1.2-.9s-.4-.8-1.2-.8M13 13.5l1.2 1.8" stroke={adminColors.ink} strokeWidth="1" strokeLinecap="round" />
      </Svg>
    </View>
  );
}

function StackLayersIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" stroke={adminColors.brandDeep} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// ─── Component ───────────────────────────────────────────────────────────────

const METHOD_TYPES: readonly PaymentMethodType[] = ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'];

const TILE_ICONS: Record<PaymentMethodType, (p: { color: string }) => React.JSX.Element> = {
  CASH: CategoryCashIcon,
  UPI: CategoryUpiIcon,
  CARD: CategoryCardIcon,
  BANK_TRANSFER: CategoryWalletIcon,
};

const METHOD_ICONS: Record<PaymentMethodType, () => React.JSX.Element> = {
  CASH: MethodCashIcon,
  UPI: MethodUpiIcon,
  CARD: MethodCardIcon,
  BANK_TRANSFER: MethodNetBankingIcon,
};

export interface PaymentMethodsScreenProps {
  onBack: () => void;
  /** Permission check from /auth/me. Missing denies everything (fail closed). */
  can?: ((perm: string) => boolean) | undefined;
}

/**
 * The methods stored on the server (GET /admin/payment-methods). Save sends one
 * PATCH per switch the admin changed; success is shown only after the server
 * accepted all of them.
 */
export function PaymentMethodsScreen({ onBack, can }: PaymentMethodsScreenProps) {
  const allowed = can?.('payment.method.configure') === true;
  const query = usePaymentMethods({ enabled: allowed });
  const save = useSavePaymentMethods();
  const [typeFilter, setTypeFilter] = useState<PaymentMethodType | null>(null);
  /** Switches moved since the last save, by method id. */
  const [draft, setDraft] = useState<Readonly<Record<string, boolean>>>({});
  const [showSaveModal, setShowSaveModal] = useState<boolean>(false);

  const methods = query.data ?? [];
  const isOn = (m: ConfiguredPaymentMethodDto) => draft[m.id] ?? m.isActive;
  const changed = methods.filter((m) => isOn(m) !== m.isActive);
  const shown = typeFilter === null ? methods : methods.filter((m) => m.type === typeFilter);
  const activeCount = methods.filter((m) => m.isActive).length;
  const saveDisabled = changed.length === 0 || save.isPending;

  const setMethod = (id: string, on: boolean) => {
    save.reset();
    setDraft((d) => ({ ...d, [id]: on }));
  };

  const handleConfirmSave = () => {
    setShowSaveModal(false);
    save.mutate(changed.map((m) => ({ id: m.id, isActive: isOn(m) })));
  };

  // The saved values are the server's again once the refetch lands.
  const savedAt = save.isSuccess ? query.dataUpdatedAt : 0;
  useEffect(() => {
    if (savedAt > 0) setDraft({});
  }, [savedAt]);

  const renderBody = () => {
    if (!allowed) return <AdminEmptyState title={t('moduleWiring.payment.notAllowed')} />;
    if (query.isPending) return <AdminLoadingState />;
    if (query.error) return <AdminErrorState error={query.error} onRetry={() => void query.refetch()} />;
    if (methods.length === 0) {
      return <AdminEmptyState title={t('moduleWiring.payment.empty')} testID="paymentMethods.empty" />;
    }
    return (
      <>
        {/* Top 2 KPI Cards */}
        <View style={styles.kpiRow}>
          <View style={styles.kpiCardActive}>
            <Text style={styles.kpiBigNumber}>{activeCount}</Text>
            <Text style={styles.kpiSubtitle}>{t('moduleWiring.payment.active')}</Text>
          </View>
          <View style={styles.kpiCardDisabled}>
            <Text style={styles.kpiBigNumber}>{methods.length - activeCount}</Text>
            <Text style={styles.kpiSubtitle}>{t('moduleWiring.payment.disabledCount')}</Text>
          </View>
        </View>

        <Text style={styles.sectionHeading}>{t('moduleWiring.payment.heading')}</Text>

        {/* Type tiles: tap to show one type, tap again for all. */}
        <View style={styles.categoryTilesRow}>
          {METHOD_TYPES.map((type) => {
            const active = typeFilter === type;
            const TileIcon = TILE_ICONS[type];
            return (
              <TouchableOpacity
                key={type}
                testID={`paymentMethods.type.${type}`}
                style={[styles.categoryTile, active && styles.categoryTileActive]}
                onPress={() => setTypeFilter(active ? null : type)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <TileIcon color={active ? adminColors.onBrand : adminColors.ink} />
                <Text style={[styles.categoryTileText, active && styles.categoryTileTextActive]}>
                  {t(`moduleWiring.payment.type.${type}`)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.methodsList}>
          {shown.length === 0 ? <AdminEmptyState variant="compact" title={t('moduleWiring.payment.emptyType')} /> : null}
          {shown.map((method) => {
            const on = isOn(method);
            const MethodIcon = METHOD_ICONS[method.type];
            return (
              <View key={method.id} style={styles.methodCard}>
                <View style={styles.methodIconBox}>
                  <MethodIcon />
                </View>
                <View style={styles.methodInfo}>
                  <Text style={styles.methodTitle}>{method.label}</Text>
                  <Text style={styles.methodSubtext}>{t(`moduleWiring.payment.type.${method.type}`)}</Text>
                </View>
                <View style={styles.methodRight}>
                  <Switch
                    testID={`paymentMethods.switch.${method.id}`}
                    accessibilityLabel={method.label}
                    value={on}
                    disabled={save.isPending}
                    onValueChange={(next) => setMethod(method.id, next)}
                    trackColor={{ false: adminColors.border, true: adminColors.brand }}
                    thumbColor={adminColors.card}
                  />
                  <View style={[styles.statusPill, on ? styles.statusPillActive : styles.statusPillDisabled]}>
                    <Text style={[styles.statusPillText, on ? styles.statusPillTextActive : styles.statusPillTextDisabled]}>
                      {t(on ? 'moduleWiring.payment.on' : 'moduleWiring.payment.off')}
                    </Text>
                  </View>
                </View>
              </View>
            );
          })}
          {save.isSuccess && changed.length === 0 ? (
            <Text style={styles.savedText} accessibilityLiveRegion="polite">{t('moduleWiring.payment.saved')}</Text>
          ) : null}
          {save.error ? (
            <Text style={styles.errorText} accessibilityLiveRegion="polite">{t(adminErrorKey(save.error))}</Text>
          ) : null}
          <Text style={styles.methodSubtext}>{t('moduleWiring.payment.note')}</Text>
        </View>
      </>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* Branded Terracotta Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={onBack}
          style={styles.backButton}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('moduleWiring.payment.back')}
        >
          <BackArrowIcon />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('moduleWiring.payment.title')}</Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {renderBody()}
      </ScrollView>

      {allowed && methods.length > 0 ? (
        <View style={styles.bottomBar}>
          <TouchableOpacity style={styles.cancelButton} onPress={onBack} activeOpacity={0.7} accessibilityRole="button">
            <Text style={styles.cancelButtonText}>{t('moduleWiring.payment.cancel')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="paymentMethods.save"
            style={[styles.saveButton, saveDisabled && styles.saveButtonDisabled]}
            onPress={() => setShowSaveModal(true)}
            disabled={saveDisabled}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityState={{ disabled: saveDisabled }}
          >
            <Text style={styles.saveButtonText}>
              {t(save.isPending ? 'moduleWiring.payment.saving' : 'moduleWiring.payment.save')}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Save changes popup */}
      <Modal visible={showSaveModal} transparent animationType="fade" onRequestClose={() => setShowSaveModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <TouchableOpacity style={styles.modalCloseBtn} onPress={() => setShowSaveModal(false)} activeOpacity={0.7}>
              <CloseCircleIcon />
            </TouchableOpacity>
            <View style={styles.modalIconWrap}>
              <CheckmarkCircleGreen />
            </View>
            <Text style={styles.modalTitle}>{t('moduleWiring.payment.confirmTitle')}</Text>
            <Text style={styles.modalSubtitle}>{t('moduleWiring.payment.confirmBody')}</Text>

            <View style={styles.summaryBox}>
              <View style={styles.summaryHeader}>
                <StackLayersIcon />
                <Text style={styles.summaryHeaderText}>{t('moduleWiring.payment.summary')}</Text>
              </View>
              {changed.map((method) => {
                const on = isOn(method);
                return (
                  <View key={method.id} style={styles.summaryRow}>
                    <Text style={styles.summaryRowLabel}>{method.label}</Text>
                    <View style={[styles.summaryBadge, on ? styles.badgeEnabled : styles.badgeDisabled]}>
                      <Text style={[styles.summaryBadgeText, on ? styles.badgeTextEnabled : styles.badgeTextDisabled]}>
                        {t(on ? 'moduleWiring.payment.on' : 'moduleWiring.payment.off')}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>

            <View style={styles.modalActionsRow}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setShowSaveModal(false)} activeOpacity={0.7}>
                <Text style={styles.modalCancelBtnText}>{t('moduleWiring.payment.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="paymentMethods.confirm"
                style={styles.modalConfirmBtn}
                onPress={handleConfirmSave}
                activeOpacity={0.8}
              >
                <Text style={styles.modalConfirmBtnText}>{t('moduleWiring.payment.save')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  header: {
    backgroundColor: adminColors.brand,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.md,
    gap: adminSpacing.sm,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: adminRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
    fontWeight: '700',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: adminSpacing.md,
    paddingBottom: 90,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: adminSpacing.md,
    marginBottom: adminSpacing.lg,
  },
  kpiCardActive: {
    flex: 1,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  kpiCardDisabled: {
    flex: 1,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.danger.border,
  },
  kpiBigNumber: {
    ...adminType.title,
    fontWeight: '800',
    color: adminColors.ink,
  },
  kpiSubtitle: {
    ...adminType.caption,
    color: adminColors.muted,
    marginTop: 2,
  },
  sectionHeading: {
    ...adminType.sectionHead,
    color: adminColors.brandDeep,
    marginBottom: adminSpacing.sm,
  },
  categoryTilesRow: {
    flexDirection: 'row',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.lg,
  },
  categoryTile: {
    flex: 1,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: adminSpacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  categoryTileActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  categoryTileText: {
    ...adminType.caption,
    fontWeight: '600',
    color: adminColors.ink,
  },
  categoryTileTextActive: {
    color: adminColors.onBrand,
  },
  methodsList: {
    gap: adminSpacing.md,
  },
  methodCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.md,
  },
  methodIconBox: {
    width: 44,
    height: 44,
    borderRadius: adminRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodInfo: {
    flex: 1,
  },
  methodTitle: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
    marginBottom: 2,
  },
  methodSubtext: {
    ...adminType.caption,
    color: adminColors.muted,
    lineHeight: 14,
  },
  methodRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: adminRadius.xs,
  },
  statusPillActive: {
    backgroundColor: adminColors.success.bg,
  },
  statusPillDisabled: {
    backgroundColor: adminColors.canvas,
  },
  statusPillText: {
    ...adminType.caption,
    fontWeight: '700',
  },
  statusPillTextActive: {
    color: adminColors.success.text,
  },
  statusPillTextDisabled: {
    color: adminColors.muted,
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: adminColors.card,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    flexDirection: 'row',
    gap: adminSpacing.md,
    padding: adminSpacing.md,
  },
  cancelButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButtonText: {
    ...adminType.body,
    fontWeight: '600',
    color: adminColors.ink,
  },
  saveButton: {
    flex: 2,
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.md,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonDisabled: {
    opacity: 0.45,
  },
  savedText: {
    ...adminType.body,
    color: adminColors.success.text,
  },
  errorText: {
    ...adminType.body,
    color: adminColors.danger.text,
  },
  saveButtonText: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.onBrand,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    padding: adminSpacing.lg,
  },
  modalCard: {
    width: '100%',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.lg,
    alignItems: 'center',
    position: 'relative',
  },
  modalCloseBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
  },
  modalIconWrap: {
    marginBottom: adminSpacing.sm,
    marginTop: adminSpacing.xs,
  },
  modalTitle: {
    ...adminType.title,
    color: adminColors.ink,
    fontWeight: '800',
    marginBottom: 4,
    textAlign: 'center',
  },
  modalSubtitle: {
    ...adminType.caption,
    color: adminColors.muted,
    textAlign: 'center',
    marginBottom: adminSpacing.md,
    paddingHorizontal: adminSpacing.md,
  },
  summaryBox: {
    width: '100%',
    backgroundColor: adminColors.brandTint,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.lg,
    overflow: 'hidden',
    marginBottom: adminSpacing.lg,
  },
  summaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.xs,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  summaryHeaderText: {
    ...adminType.caption,
    fontWeight: '700',
    color: adminColors.brandDeep,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: adminSpacing.md,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  summaryRowLabel: {
    flex: 1,
    ...adminType.caption,
    fontWeight: '600',
    color: adminColors.ink,
  },
  summaryBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: adminRadius.xs,
  },
  badgeEnabled: {
    backgroundColor: adminColors.success.bg,
  },
  badgeDisabled: {
    backgroundColor: adminColors.canvas,
  },
  summaryBadgeText: {
    ...adminType.caption,
    fontWeight: '700',
  },
  badgeTextEnabled: {
    color: adminColors.success.text,
  },
  badgeTextDisabled: {
    color: adminColors.muted,
  },
  modalActionsRow: {
    flexDirection: 'row',
    gap: adminSpacing.md,
    width: '100%',
  },
  modalCancelBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelBtnText: {
    ...adminType.body,
    fontWeight: '600',
    color: adminColors.ink,
  },
  modalConfirmBtn: {
    flex: 1.5,
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.md,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalConfirmBtnText: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.onBrand,
  },
});
