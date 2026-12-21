import React, { useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar } from '@tohfa/mobile-ui';
import { tokens } from '@tohfa/design-tokens';

import {
  adminColors,
  adminOverlay,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import type { Can } from '../../permissions/can';
import { BackArrowIcon, PencilEditIcon } from './inputsIcons';
import type { ApprovedInputItem } from './ApprovedInputsScreen';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { t } from '../../i18n';
import { useUpdateAdminInput } from '../../api/inputsHooks';
import { adminErrorKey } from '../../api/errors';
import { formatAdminDay } from '../../utils/datetime';
import {
  buildReviewBody,
  canReview,
  formatNpkTotal,
  inputStatusKey,
  inputTypeKey,
  inputUnitKey,
  reviewValuesFromDto,
  type ReviewErrors,
} from './inputFormLogic';

export interface InputDetailScreenProps {
  inputItem?: ApprovedInputItem | undefined;
  onBack: () => void;
  onEdit?: () => void;
  onDeactivate?: () => void;
  onTerminate?: () => void;
  onDelete?: () => void;
  can?: Can | undefined;
}

/**
 * One catalogue input (GET /v1/admin/inputs row, carried in `inputItem.dto`). Every
 * value is the server's or the dash; the status is never defaulted; the registration
 * id is the server's own column, never derived from the code. Documents, approval
 * history and Deactivate / Terminate / Delete are drawn and disabled (no route).
 *
 * A PENDING row is a farmer's request (BR-305). With `inputs.catalog.manage` (Super
 * Admin, Tohfa Admin; a Farmer Admin only views) the review section approves or rejects
 * it through PATCH /v1/admin/inputs/{id}; both need a category and a manufacturer
 * (rule 4), rejecting also needs a reason (rule 5).
 */
export function InputDetailScreen({
  inputItem,
  onBack,
  onEdit,
  can,
}: InputDetailScreenProps): React.JSX.Element {
  const isElevatedAdmin = can ? (can('admin.decision.override') || can('system.config.manage')) : false;
  const canManage = can ? can('inputs.catalog.manage') : false;
  // Editing is PATCH /admin/inputs/{id}: inputs.catalog.manage only (a Farmer Admin views).
  const canEdit = Boolean(onEdit) && canManage;
  const [activeTab, setActiveTab] = useState<'basic' | 'composition' | 'documents' | 'history'>('basic');
  const dto = inputItem?.dto;

  const name = inputItem?.name || ADMIN_NO_VALUE;
  const code = inputItem?.code || ADMIN_NO_VALUE;
  const statusKey = inputStatusKey(dto?.status ?? inputItem?.statusCode);
  const status = statusKey ? t(statusKey) : inputItem?.status || ADMIN_NO_VALUE;
  const isApproved = (dto?.status ?? inputItem?.statusCode) === 'APPROVED' || inputItem?.status === 'Approved';

  const category = inputItem?.category || ADMIN_NO_VALUE;
  const manufacturer = inputItem?.manufacturer || ADMIN_NO_VALUE;
  // The server's registrationId column; never derived from the code.
  const registrationId = dto?.registrationId || ADMIN_NO_VALUE;

  const composition = dto ? dto.composition || ADMIN_NO_VALUE : inputItem?.method || ADMIN_NO_VALUE;
  const applicableCrops = inputItem?.applicableCrops
    ? inputItem.applicableCrops.replace(/^Applicable:\s*/, '')
    : ADMIN_NO_VALUE;

  const dosage = dto ? dto.dosage || ADMIN_NO_VALUE : inputItem?.usage || ADMIN_NO_VALUE;
  const applicationMethod = dto ? dto.applicationMethod || ADMIN_NO_VALUE : inputItem?.frequency || ADMIN_NO_VALUE;

  const num = (v: number | null | undefined) => (v === null || v === undefined ? ADMIN_NO_VALUE : String(v));
  const typeKey = inputTypeKey(dto?.inputType);
  const inputTypeText = typeKey ? t(typeKey) : ADMIN_NO_VALUE;
  const unitKey = inputUnitKey(dto?.defaultUnit);
  const defaultUnitText = unitKey ? t(unitKey) : ADMIN_NO_VALUE;
  const npkParts = [dto?.nitrogenPct, dto?.phosphorusPct, dto?.potassiumPct].filter(
    (v): v is number => typeof v === 'number',
  );
  const npkTotalText =
    npkParts.length > 0 ? formatNpkTotal(npkParts.reduce((sum, v) => sum + Math.round(v * 100), 0) / 100) : ADMIN_NO_VALUE;
  const statusReason = dto?.statusReason || ADMIN_NO_VALUE;
  const requestNote = dto?.referenceNote || ADMIN_NO_VALUE;
  const requestedAt = (dto?.createdAt && formatAdminDay(dto.createdAt)) || ADMIN_NO_VALUE;
  const approvedAt = (dto?.approvedAt && formatAdminDay(dto.approvedAt)) || ADMIN_NO_VALUE;

  // Review of a farmer request (BR-305).
  const showReview = Boolean(dto) && canReview(dto?.status, canManage);
  const review = useUpdateAdminInput(dto?.id ?? '');
  const [reviewValues, setReviewValues] = useState(() => reviewValuesFromDto(dto));
  const [reviewErrors, setReviewErrors] = useState<ReviewErrors>({});
  const submitReview = (kind: 'approve' | 'reject') => {
    const result = buildReviewBody(kind, reviewValues);
    if (!result.ok) {
      setReviewErrors(result.errors);
      return;
    }
    setReviewErrors({});
    review.mutate(result.body, { onSuccess: () => onBack() });
  };
  const reviewError = (field: keyof ReviewErrors) => {
    const key = reviewErrors[field];
    return key ? <Text style={styles.errorText}>{t(key)}</Text> : null;
  };

  return (
    <View style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* Header Banner */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityLabel="Back to catalog"
          >
            <BackArrowIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>

          <View style={styles.headerTextCol}>
            <Text style={styles.headerTitle}>{name}</Text>
            {!isElevatedAdmin && (
              <Text style={styles.headerSubtitle}>
                {code} · {status}
              </Text>
            )}
          </View>

          <TouchableOpacity
            style={[styles.headerPencilBtn, !canEdit && styles.actionUnavailable]}
            onPress={onEdit}
            disabled={!canEdit}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Edit Input"
          >
            <PencilEditIcon size={20} color={adminColors.onBrand} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Scroll Container */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollPad}
        showsVerticalScrollIndicator={false}
      >
        {/* Horizontal Segmented Pills */}
        {!isElevatedAdmin && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.pillsScrollView}
            contentContainerStyle={styles.pillsScrollContent}
          >
            <TouchableOpacity
              style={[
                styles.pillBtn,
                activeTab === 'basic' && styles.pillBtnActive,
              ]}
              onPress={() => setActiveTab('basic')}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.pillText,
                  activeTab === 'basic' && styles.pillTextActive,
                ]}
              >
                Basic Info
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.pillBtn,
                activeTab === 'composition' && styles.pillBtnActive,
              ]}
              onPress={() => setActiveTab('composition')}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.pillText,
                  activeTab === 'composition' && styles.pillTextActive,
                ]}
              >
                Composition & Usage
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.pillBtn,
                activeTab === 'documents' && styles.pillBtnActive,
              ]}
              onPress={() => setActiveTab('documents')}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.pillText,
                  activeTab === 'documents' && styles.pillTextActive,
                ]}
              >
                Documents
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.pillBtn,
                activeTab === 'history' && styles.pillBtnActive,
              ]}
              onPress={() => setActiveTab('history')}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.pillText,
                  activeTab === 'history' && styles.pillTextActive,
                ]}
              >
                Approval & History
              </Text>
            </TouchableOpacity>
          </ScrollView>
        )}

        {(isElevatedAdmin || activeTab === 'basic' || activeTab === 'composition') && (
          <>
            {/* Section 1: Basic Information */}
            <Text style={styles.sectionHeading}>Basic Information</Text>
            <View style={styles.tableCard}>
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Input name</Text>
                <Text style={styles.tableValue}>{name}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.detail.code')}</Text>
                <Text style={styles.tableValue}>{code}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Category</Text>
                <Text style={styles.tableValue}>{category}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Manufacturer / supplier</Text>
                <Text style={styles.tableValue}>{manufacturer}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Registration ID</Text>
                <Text style={styles.tableValue}>{registrationId}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Record status</Text>
                <Text
                  style={[
                    styles.tableValue,
                    isApproved ? styles.statusApprovedText : styles.statusInactiveText,
                  ]}
                >
                  {status}
                </Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.detail.statusReason')}</Text>
                <Text style={styles.tableValue}>{statusReason}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.detail.requestNote')}</Text>
                <Text style={styles.tableValue}>{requestNote}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.detail.requestedAt')}</Text>
                <Text style={styles.tableValue}>{requestedAt}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.detail.approvedAt')}</Text>
                <Text style={styles.tableValue}>{approvedAt}</Text>
              </View>
            </View>

            {/* Section 2: Composition & Usage */}
            <Text style={styles.sectionHeading}>Composition & Usage</Text>
            <View style={styles.tableCard}>
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Composition</Text>
                <Text style={styles.tableValue}>{composition}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Applicable crops</Text>
                <Text style={styles.tableValue}>{applicableCrops}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Dosage</Text>
                <Text style={styles.tableValue}>{dosage}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Application method</Text>
                <Text style={styles.tableValue}>{applicationMethod}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.detail.inputType')}</Text>
                <Text style={styles.tableValue}>{inputTypeText}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.detail.defaultUnit')}</Text>
                <Text style={styles.tableValue}>{defaultUnitText}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.detail.phiDays')}</Text>
                <Text style={styles.tableValue}>{num(dto?.phiDays)}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.detail.nitrogen')}</Text>
                <Text style={styles.tableValue}>{num(dto?.nitrogenPct)}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.detail.phosphorus')}</Text>
                <Text style={styles.tableValue}>{num(dto?.phosphorusPct)}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.detail.potassium')}</Text>
                <Text style={styles.tableValue}>{num(dto?.potassiumPct)}</Text>
              </View>
              <View style={styles.divider} />

              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.detail.npkTotal')}</Text>
                <Text style={styles.tableValue}>{npkTotalText}</Text>
              </View>
            </View>
          </>
        )}

        {showReview && (
          <>
            {/* Farmer request review (BR-305): only with inputs.catalog.manage. */}
            <Text style={styles.sectionHeading}>{t('inputsCatalog.review.title')}</Text>
            <View style={styles.tableCard}>
              <View style={styles.reviewField}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.review.category')}</Text>
                <TextInput
                  style={styles.reviewInput}
                  value={reviewValues.category}
                  onChangeText={(v) => setReviewValues((cur) => ({ ...cur, category: v }))}
                  placeholderTextColor={adminColors.placeholder}
                />
                {reviewError('category')}
              </View>
              <View style={styles.reviewField}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.review.manufacturer')}</Text>
                <TextInput
                  style={styles.reviewInput}
                  value={reviewValues.manufacturer}
                  onChangeText={(v) => setReviewValues((cur) => ({ ...cur, manufacturer: v }))}
                  placeholderTextColor={adminColors.placeholder}
                />
                {reviewError('manufacturer')}
              </View>
              <View style={styles.reviewField}>
                <Text style={styles.tableLabel}>{t('inputsCatalog.review.reason')}</Text>
                <TextInput
                  style={[styles.reviewInput, styles.reviewMultiline]}
                  value={reviewValues.reason}
                  onChangeText={(v) => setReviewValues((cur) => ({ ...cur, reason: v }))}
                  multiline
                  numberOfLines={3}
                  placeholderTextColor={adminColors.placeholder}
                />
                {reviewError('reason')}
              </View>
              {review.error ? <Text style={styles.errorText}>{t(adminErrorKey(review.error))}</Text> : null}
              <View style={styles.reviewActionsRow}>
                <TouchableOpacity
                  style={[styles.editBtn, review.isPending && styles.actionUnavailable]}
                  onPress={() => submitReview('reject')}
                  disabled={review.isPending}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: review.isPending }}
                >
                  <Text style={styles.editBtnText}>{t('inputsCatalog.review.reject')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.reviewApproveBtn, review.isPending && styles.actionUnavailable]}
                  onPress={() => submitReview('approve')}
                  disabled={review.isPending}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: review.isPending }}
                >
                  <Text style={styles.reviewApproveBtnText}>{t('inputsCatalog.review.approve')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </>
        )}

        {activeTab === 'documents' && (
          <>
            <Text style={styles.sectionHeading}>Supporting Documents</Text>
            <View style={styles.tableCard}>
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Safety Data Sheet (MSDS)</Text>
                <TouchableOpacity disabled style={styles.actionUnavailable} accessibilityRole="button" accessibilityState={{ disabled: true }}>
                  <Text style={styles.linkText}>View PDF</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.divider} />
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>NPOP Organic Certificate</Text>
                <TouchableOpacity disabled style={styles.actionUnavailable} accessibilityRole="button" accessibilityState={{ disabled: true }}>
                  <Text style={styles.linkText}>View PDF</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.divider} />
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>Usage Label Spec</Text>
                <TouchableOpacity disabled style={styles.actionUnavailable} accessibilityRole="button" accessibilityState={{ disabled: true }}>
                  <Text style={styles.linkText}>View PDF</Text>
                </TouchableOpacity>
              </View>
            </View>
          </>
        )}

        {activeTab === 'history' && (
          <>
            <Text style={styles.sectionHeading}>Approval & History</Text>
            <View style={styles.tableCard}>
              {/* No approval history endpoint exists. */}
              <View style={styles.tableRow}>
                <Text style={styles.tableLabel}>{ADMIN_NO_VALUE}</Text>
                <Text style={styles.tableValue}>{ADMIN_NO_VALUE}</Text>
              </View>
            </View>
          </>
        )}

        {/* Elevated Actions for Super Admin */}
        {isElevatedAdmin && (
          <View style={styles.superAdminActionsWrap}>
            <Text style={styles.unavailableNote}>{t('wiringFarmers.inputs.actionsUnavailable')}</Text>
            <TouchableOpacity
              style={[styles.deactivateAccountBtn, styles.actionUnavailable]}
              disabled
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ disabled: true }}
            >
              <Text style={styles.deactivateAccountBtnText}>Deactivate account</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.outlineActionBtn, styles.actionUnavailable]}
              disabled
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ disabled: true }}
            >
              <Text style={styles.outlineActionBtnText}>Terminate</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.outlineActionBtn, styles.actionUnavailable]}
              disabled
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ disabled: true }}
            >
              <Text style={styles.outlineActionBtnText}>Delete Information</Text>
            </TouchableOpacity>
          </View>
        )}

        {!isElevatedAdmin && <View style={{ height: 90 }} />}
      </ScrollView>

      {/* Pinned Bottom Edit / Deactivate Bar */}
      {!isElevatedAdmin && (
        <View style={styles.bottomBar}>
          <TouchableOpacity
            style={[styles.editBtn, !canEdit && styles.actionUnavailable]}
            onPress={onEdit}
            disabled={!canEdit}
            activeOpacity={0.8}
          >
            <Text style={styles.editBtnText}>Edit</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.deactivateBtn, styles.actionUnavailable]}
            disabled
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityState={{ disabled: true }}
          >
            <Text style={styles.deactivateBtnText}>Deactivate</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  header: {
    backgroundColor: adminColors.brand,
    paddingTop: adminSpacing.sm,
    paddingBottom: adminSpacing.md,
    paddingHorizontal: adminSpacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.xs,
  },
  backBtn: {
    paddingRight: adminSpacing.xs,
    paddingVertical: adminSpacing.xs,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTextCol: {
    flex: 1,
    justifyContent: 'center',
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
  },
  headerSubtitle: {
    ...adminType.caption,
    color: adminColors.onBrand,
    opacity: 0.9,
    marginTop: 2,
  },
  headerPencilBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: adminOverlay.whitePill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollPad: {
    paddingHorizontal: adminSpacing.md,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.xl,
  },
  pillsScrollView: {
    marginBottom: adminSpacing.md,
  },
  pillsScrollContent: {
    flexDirection: 'row',
    gap: 8,
    paddingRight: adminSpacing.md,
  },
  pillBtn: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  pillBtnActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  pillText: {
    ...adminType.caption,
    color: adminColors.ink,
  },
  pillTextActive: {
    color: adminColors.onBrand,
    fontWeight: '700',
  },
  sectionHeading: {
    ...adminType.sectionHead,
    color: adminColors.brandDeep,
    marginTop: adminSpacing.sm,
    marginBottom: adminSpacing.xs + 2,
    paddingHorizontal: 2,
  },
  tableCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: 10,
    marginBottom: adminSpacing.md,
    ...adminShadow.sm,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  tableLabel: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    flex: 1,
  },
  tableValue: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
    textAlign: 'right',
    flex: 1.3,
  },
  divider: {
    height: 1,
    backgroundColor: adminColors.border,
  },
  statusApprovedText: {
    color: adminColors.success.text,
  },
  statusInactiveText: {
    color: adminColors.muted,
  },
  linkText: {
    ...adminType.rowTitle,
    color: adminColors.brandDeep,
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    gap: adminSpacing.md,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.sm + 2,
    paddingBottom: adminSpacing.lg + 4,
    backgroundColor: adminColors.canvas,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
  },
  editBtn: {
    flex: 1,
    height: 48,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    borderWidth: 1.5,
    borderColor: adminColors.brandDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editBtnText: {
    ...adminType.rowTitle,
    color: adminColors.brandDeep,
  },
  deactivateBtn: {
    flex: 1,
    height: 48,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deactivateBtnText: {
    ...adminType.rowTitle,
    color: adminColors.onBrand,
  },
  superAdminActionsWrap: {
    marginTop: adminSpacing.lg,
    gap: adminSpacing.sm,
    paddingBottom: adminSpacing.xl,
  },
  deactivateAccountBtn: {
    height: 48,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.danger.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deactivateAccountBtnText: {
    ...adminType.rowTitle,
    color: adminColors.onBrand,
  },
  outlineActionBtn: {
    height: 48,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    borderWidth: 1.5,
    borderColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineActionBtnText: {
    ...adminType.rowTitle,
    color: adminColors.brand,
  },
  actionUnavailable: {
    opacity: 0.5,
  },
  unavailableNote: {
    ...adminType.caption,
    color: adminColors.muted,
    marginBottom: adminSpacing.xs,
  },
  // Review section: inputs copy the Add Input form's textInput / multilineInput.
  reviewField: {
    paddingVertical: 10,
  },
  reviewInput: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    minHeight: tokens.size.adminButtonHeight,
    marginTop: adminSpacing.xsSm,
    ...adminType.readableBody,
    color: adminColors.ink,
  },
  reviewMultiline: {
    minHeight: tokens.size.adminButtonHeight * 2 + adminSpacing.sm,
    textAlignVertical: 'top',
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.md,
  },
  reviewActionsRow: {
    flexDirection: 'row',
    gap: adminSpacing.md,
    paddingVertical: 10,
  },
  // Approve: the filled brand button of the Add Input form (saveBtn).
  reviewApproveBtn: {
    flex: 1,
    height: 48,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewApproveBtnText: {
    ...adminType.rowTitle,
    color: adminColors.onBrand,
  },
  // Inline validation / server error: the requiredStar colour on the caption type.
  errorText: {
    ...adminType.caption,
    color: adminColors.danger.text,
    marginTop: adminSpacing.xs,
  },
});
