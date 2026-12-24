import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { authPalette as P, MIN_TOUCH_TARGET, radius, spacing, typography, weights } from '../../theme';
import { t } from '../../../../i18n/farmer';
import {
  createSupportTicket,
  listSupportTicketCategories,
  SUPPORT_FORM_TEXT_MAX,
  SUPPORT_MAX_ATTACHMENTS,
  SUPPORT_TICKET_SUBJECT_MAX,
  type FarmerTicketPriority,
  type SupportTicketCategory,
  type UploadedSupportAttachment,
} from '../../api/supportTickets';
import { pickAndUploadSupportAttachment } from './support/supportAttachmentPicker';
import {
  CategoryIcon,
  ChevronDownSvg,
  ChevronUpSvg,
  GridCategoryIcon,
  HeadsetIcon,
  SupportAttachmentCard,
  SupportBannerCard,
  SupportFileUploadZone,
  SupportScreenHeader,
} from './support/supportComponents';

export interface CreateSupportTicketScreenProps {
  onBack: () => void;
  onTicketCreated: (ticketId: string) => void;
}

const DEFAULT_CATEGORIES: SupportTicketCategory[] = [
  { id: 'cat-1', code: 'LISTINGS', name: 'Product Listing & Orders', description: null, isActive: true },
  { id: 'cat-2', code: 'PAYMENTS', name: 'Wallet & Payments', description: null, isActive: true },
  { id: 'cat-3', code: 'CROPS_HARVESTING', name: 'Crop & Harvesting', description: null, isActive: true },
  { id: 'cat-4', code: 'INVENTORY_STOCK', name: 'Inventory & Stock', description: null, isActive: true },
  { id: 'cat-5', code: 'ACCOUNT', name: 'Profile & KYC', description: null, isActive: true },
  { id: 'cat-6', code: 'OTHER', name: 'Other / General', description: null, isActive: true },
];

const PRIORITIES: { value: FarmerTicketPriority; labelKey: 'farmer.support.priority.normal' | 'farmer.support.priority.high' | 'farmer.support.priority.urgent' }[] = [
  { value: 'NORMAL', labelKey: 'farmer.support.priority.normal' },
  { value: 'HIGH', labelKey: 'farmer.support.priority.high' },
  { value: 'URGENT', labelKey: 'farmer.support.priority.urgent' },
];

export function CreateSupportTicketScreen({
  onBack,
  onTicketCreated,
}: CreateSupportTicketScreenProps): React.JSX.Element {
  const [categories, setCategories] = useState<SupportTicketCategory[]>(DEFAULT_CATEGORIES);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<SupportTicketCategory | null>(null);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<FarmerTicketPriority>('NORMAL');
  const [attachments, setAttachments] = useState<UploadedSupportAttachment[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void listSupportTicketCategories(controller.signal)
      .then((items) => {
        if (!controller.signal.aborted && items.length > 0) {
          setCategories(items);
        }
      })
      .catch(() => {
        // Fallback categories remain available if the fetch fails transiently.
      });
    return () => controller.abort();
  }, []);

  const handlePickAttachment = async () => {
    if (attachments.length >= SUPPORT_MAX_ATTACHMENTS || uploadingFile) return;
    setFormError(null);
    setUploadingFile(true);
    try {
      const result = await pickAndUploadSupportAttachment(attachments.length + 1);
      if (result.kind === 'ok') {
        setAttachments((prev) => [...prev, result.attachment]);
      } else if (result.kind === 'error') {
        setFormError(result.message);
      }
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSubmit = async () => {
    if (submitting || uploadingFile) return;
    setFormError(null);

    if (!selectedCategory) {
      setFormError(t('farmer.support.create.errorCategory'));
      return;
    }
    const cleanSubject = subject.trim();
    if (!cleanSubject) {
      setFormError(t('farmer.support.create.errorSubject'));
      return;
    }
    const cleanDescription = description.trim();
    if (!cleanDescription) {
      setFormError(t('farmer.support.create.errorDescription'));
      return;
    }

    try {
      setSubmitting(true);
      const res = await createSupportTicket({
        categoryCode: selectedCategory.code,
        subject: cleanSubject,
        description: cleanDescription,
        priority,
        attachments: attachments.map((a) => ({ uploadId: a.uploadId, fileName: a.fileName })),
      });
      onTicketCreated(res.ticket.id);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t('farmer.support.create.submitFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.weatherCloudWhite} />

      <SupportScreenHeader
        title={t('farmer.support.create.title')}
        subtitle={t('farmer.support.create.subtitle')}
        onBack={onBack}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <SupportBannerCard
          icon={<HeadsetIcon size={22} color={P.greenDeep1} />}
          title={t('farmer.support.create.bannerTitle')}
          subtitle={t('farmer.support.create.bannerSubtitle')}
        />

        {/* Issue Category */}
        <Text style={styles.fieldLabel}>
          {t('farmer.support.create.categoryLabel')} <Text style={styles.requiredMark}>*</Text>
        </Text>
        <TouchableOpacity
          style={[styles.dropdownTrigger, categoryOpen && styles.dropdownTriggerActive]}
          onPress={() => setCategoryOpen((prev) => !prev)}
          activeOpacity={0.8}
          accessibilityRole="button"
          testID="farmer-support-category-trigger"
        >
          <View style={styles.dropdownLeft}>
            <View style={styles.dropdownIconBox}>
              {selectedCategory ? (
                <CategoryIcon code={selectedCategory.code} size={18} color={P.greenDeep1} />
              ) : (
                <GridCategoryIcon size={18} color={P.greenDeep1} />
              )}
            </View>
            <Text style={[styles.dropdownValue, !selectedCategory && styles.dropdownPlaceholder]}>
              {selectedCategory ? selectedCategory.name : t('farmer.support.create.categoryPlaceholder')}
            </Text>
          </View>
          {categoryOpen ? (
            <ChevronUpSvg size={18} color={P.twGray600} />
          ) : (
            <ChevronDownSvg size={18} color={P.twGray600} />
          )}
        </TouchableOpacity>

        {categoryOpen ? (
          <View style={styles.dropdownMenu} testID="farmer-support-category-menu">
            {categories.map((cat, idx) => {
              const chosen = selectedCategory?.code === cat.code;
              return (
                <TouchableOpacity
                  key={cat.code}
                  style={[
                    styles.dropdownOption,
                    idx < categories.length - 1 && styles.dropdownOptionBorder,
                    chosen && styles.dropdownOptionSelected,
                  ]}
                  onPress={() => {
                    setSelectedCategory(cat);
                    setCategoryOpen(false);
                    setFormError(null);
                  }}
                  activeOpacity={0.75}
                  testID={`farmer-support-category-option-${cat.code}`}
                >
                  <View style={styles.dropdownIconBox}>
                    <CategoryIcon code={cat.code} size={17} color={P.greenDeep1} />
                  </View>
                  <Text style={styles.dropdownOptionText}>{cat.name}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}

        {/* Subject */}
        <Text style={styles.fieldLabel}>
          {t('farmer.support.create.subjectLabel')} <Text style={styles.requiredMark}>*</Text>
        </Text>
        <TextInput
          value={subject}
          onChangeText={setSubject}
          maxLength={SUPPORT_TICKET_SUBJECT_MAX}
          placeholder={t('farmer.support.create.subjectPlaceholder')}
          placeholderTextColor={P.stoneMuted}
          style={styles.textInput}
          accessibilityLabel={t('farmer.support.create.subjectLabel')}
          testID="farmer-support-subject-input"
        />

        {/* Description */}
        <Text style={styles.fieldLabel}>
          {t('farmer.support.create.descriptionLabel')} <Text style={styles.requiredMark}>*</Text>
        </Text>
        <View style={styles.textAreaWrap}>
          <TextInput
            value={description}
            onChangeText={setDescription}
            maxLength={SUPPORT_FORM_TEXT_MAX}
            multiline
            placeholder={t('farmer.support.create.descriptionPlaceholder')}
            placeholderTextColor={P.stoneMuted}
            style={styles.textArea}
            textAlignVertical="top"
            accessibilityLabel={t('farmer.support.create.descriptionLabel')}
            testID="farmer-support-description-input"
          />
          <Text style={styles.charCounter}>{`${description.length} / ${SUPPORT_FORM_TEXT_MAX}`}</Text>
        </View>

        {/* Add Attachments */}
        <Text style={styles.fieldLabel}>
          {t('farmer.support.attachments.title')}{' '}
          <Text style={styles.optionalTag}>{t('farmer.support.attachments.optional')}</Text>
        </Text>
        <Text style={styles.fieldHelper}>{t('farmer.support.attachments.helper')}</Text>

        <SupportFileUploadZone
          onPress={handlePickAttachment}
          uploading={uploadingFile}
          count={attachments.length}
        />

        {attachments.length > 0 ? (
          <View style={styles.attachedSection}>
            <Text style={styles.attachedHeader}>
              {t('farmer.support.attachments.attachedFilesCount', {
                count: attachments.length,
                max: SUPPORT_MAX_ATTACHMENTS,
              })}
            </Text>
            <View style={styles.attachedList}>
              {attachments.map((att) => (
                <SupportAttachmentCard
                  key={att.uploadId}
                  fileName={att.fileName}
                  mimeType={att.mimeType}
                  sizeBytes={att.sizeBytes}
                  onRemove={() =>
                    setAttachments((prev) => prev.filter((item) => item.uploadId !== att.uploadId))
                  }
                />
              ))}
            </View>
          </View>
        ) : null}

        {/* Priority */}
        <Text style={styles.fieldLabel}>{t('farmer.support.create.priorityLabel')}</Text>
        <View style={styles.priorityList}>
          {PRIORITIES.map((opt) => {
            const active = priority === opt.value;
            return (
              <TouchableOpacity
                key={opt.value}
                style={[styles.priorityRow, active && styles.priorityRowSelected]}
                onPress={() => setPriority(opt.value)}
                activeOpacity={0.8}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                testID={`farmer-support-priority-${opt.value}`}
              >
                <View style={[styles.radioOuter, active && styles.radioOuterSelected]}>
                  {active ? <View style={styles.radioInner} /> : null}
                </View>
                <Text style={[styles.priorityText, active && styles.priorityTextSelected]}>
                  {t(opt.labelKey)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {formError ? (
          <View style={styles.errorBanner} testID="farmer-support-create-error">
            <Text style={styles.errorText}>{formError}</Text>
          </View>
        ) : null}

        <TouchableOpacity
          style={[styles.submitBtn, (submitting || uploadingFile) && styles.submitBtnDisabled]}
          onPress={handleSubmit}
          disabled={submitting || uploadingFile}
          activeOpacity={0.85}
          accessibilityRole="button"
          testID="farmer-support-submit-btn"
        >
          {submitting ? (
            <ActivityIndicator color={P.weatherCloudWhite} />
          ) : (
            <Text style={styles.submitBtnText}>{t('farmer.support.create.submit')}</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.weatherCloudWhite,
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  fieldLabel: {
    fontSize: typography.body,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  requiredMark: {
    color: P.twRed600,
  },
  optionalTag: {
    color: P.greyMid1,
    fontWeight: weights.regular,
  },
  fieldHelper: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
    marginBottom: spacing.smMd,
    marginTop: -2,
    lineHeight: 17,
  },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    minHeight: MIN_TOUCH_TARGET + 6,
  },
  dropdownTriggerActive: {
    borderColor: P.greenDeep1,
  },
  dropdownLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smMd,
    flex: 1,
  },
  dropdownIconBox: {
    width: 32,
    height: 32,
    borderRadius: radius.md,
    backgroundColor: P.greenTint3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropdownValue: {
    fontSize: typography.body,
    color: P.nearBlackDark2,
    fontWeight: weights.medium,
  },
  dropdownPlaceholder: {
    color: P.greyMid1,
    fontWeight: weights.regular,
  },
  dropdownMenu: {
    marginTop: spacing.sm,
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.xl,
    overflow: 'hidden',
  },
  dropdownOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.mdLg,
    paddingVertical: spacing.md,
  },
  dropdownOptionBorder: {
    borderBottomWidth: 1,
    borderBottomColor: P.borderGreyLight,
  },
  dropdownOptionSelected: {
    backgroundColor: P.twGreen50,
  },
  dropdownOptionText: {
    fontSize: typography.body,
    color: P.nearBlackDark2,
    fontWeight: weights.medium,
  },
  textInput: {
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.mdLg,
    paddingVertical: spacing.md,
    fontSize: typography.body,
    color: P.nearBlackDark2,
    minHeight: MIN_TOUCH_TARGET + 4,
  },
  textAreaWrap: {
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.mdLg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  textArea: {
    minHeight: 112,
    fontSize: typography.body,
    color: P.nearBlackDark2,
  },
  charCounter: {
    textAlign: 'right',
    fontSize: typography.bodySmall,
    color: P.greyMid1,
    marginTop: spacing.xs,
  },
  attachedSection: {
    marginTop: spacing.md,
    backgroundColor: P.greenTint3,
    borderRadius: radius.xl,
    padding: spacing.md,
    gap: spacing.sm,
  },
  attachedHeader: {
    fontSize: typography.body,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
  },
  attachedList: {
    gap: spacing.sm,
  },
  priorityList: {
    gap: spacing.sm,
  },
  priorityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.mdLg,
    minHeight: MIN_TOUCH_TARGET + 4,
  },
  priorityRowSelected: {
    backgroundColor: P.greenTint3,
    borderColor: P.green200,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: P.greyMid1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.weatherCloudWhite,
  },
  radioOuterSelected: {
    borderColor: P.greenDeep1,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: radius.pill,
    backgroundColor: P.greenDeep1,
  },
  priorityText: {
    fontSize: typography.body,
    color: P.nearBlackDark2,
    fontWeight: weights.medium,
  },
  priorityTextSelected: {
    color: P.greenDeep1,
    fontWeight: weights.semibold,
  },
  errorBanner: {
    marginTop: spacing.md,
    backgroundColor: P.red50,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: P.twRed200,
  },
  errorText: {
    fontSize: typography.bodySmall,
    color: P.twRed700,
    fontWeight: weights.semibold,
  },
  submitBtn: {
    marginTop: spacing.xl,
    backgroundColor: P.greenDeep1,
    borderRadius: radius.xl,
    minHeight: MIN_TOUCH_TARGET + 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnDisabled: {
    opacity: 0.65,
  },
  submitBtnText: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.weatherCloudWhite,
  },
});
