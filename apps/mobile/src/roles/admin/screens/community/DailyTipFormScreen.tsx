/**
 * Add / Edit a Tip of the Day: title, body, optional Tamil pair, one picture
 * (pick / replace / remove with preview) and an Active switch. The picture goes
 * up first as DAILY_TIP_IMAGE and only its upload id is sent; all decisions
 * live in ./dailyTipsLogic.ts.
 */
import React, { useState } from 'react';
import { Image, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { UPLOAD_MAX_MEBIBYTES } from '@tohfa/shared-types';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../theme';
import { t, type TranslationKey } from '../../i18n';
import { adminErrorKey } from '../../api/errors';
import { useCreateDailyTip, useUpdateDailyTip } from '../../api/dailyTipsHooks';
import type { DailyTipAdminDto } from '../../api/dailyTips';
import { AdminConfirmDialog } from '../../components';
import { BackArrowWhiteIcon } from '../../components/AdminIcons';
import { useCropImage } from '../produce/CropImageField';
import { previewUriOf, type CropImageErrorKind } from '../produce/cropImageUpload';
import {
  buildCreateDailyTipBody,
  buildUpdateDailyTipBody,
  canManageDailyTips,
  emptyDailyTipForm,
  formValuesOf,
  isDailyTipImageUploadIdRejected,
  isEmptyUpdate,
  uploadDailyTipImage,
  validateDailyTipForm,
  type DailyTipFormErrors,
  type DailyTipFormValues,
} from './dailyTipsLogic';

const IMAGE_ERROR_TEXT: Record<CropImageErrorKind, TranslationKey> = {
  tooLarge: 'dailyTips.picture.error.tooLarge',
  wrongType: 'dailyTips.picture.error.wrongType',
  failed: 'dailyTips.picture.error.failed',
};

export interface DailyTipFormScreenProps {
  onBack: () => void;
  can?: ((code: string) => boolean) | undefined;
  /** The tip being edited; undefined creates a new one. */
  tip?: DailyTipAdminDto | undefined;
  onSaved: () => void;
}

export function DailyTipFormScreen({ onBack, can, tip, onSaved }: DailyTipFormScreenProps) {
  const isEdit = tip !== undefined;
  const allowed = canManageDailyTips(can);
  const [initial] = useState<DailyTipFormValues>(() => (tip ? formValuesOf(tip) : emptyDailyTipForm()));
  const [values, setValues] = useState<DailyTipFormValues>(initial);
  const [errors, setErrors] = useState<DailyTipFormErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const image = useCropImage(tip?.imageUrl ?? null, uploadDailyTipImage);
  const create = useCreateDailyTip();
  const update = useUpdateDailyTip();
  const saving = create.isPending || update.isPending;

  const set = <K extends keyof DailyTipFormValues>(key: K, value: DailyTipFormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  const onError = (err: unknown) =>
    setMessage(isDailyTipImageUploadIdRejected(err) ? t('dailyTips.form.imageRejected') : t(adminErrorKey(err)));

  const save = () => {
    if (saving || !allowed) return;
    if (image.isUploading) {
      setMessage(t('dailyTips.form.uploadBusy'));
      return;
    }
    const found = validateDailyTipForm(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const imageField = image.saveField();
    if (tip === undefined) {
      create.mutate(buildCreateDailyTipBody(values, imageField), { onSuccess: onSaved, onError });
      return;
    }
    const body = buildUpdateDailyTipBody(values, initial, imageField);
    if (isEmptyUpdate(body)) {
      onSaved();
      return;
    }
    update.mutate({ id: tip.id, body }, { onSuccess: onSaved, onError });
  };

  const preview = previewUriOf(image.state);
  const uploading = image.state.kind === 'uploading';

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={onBack} accessibilityRole="button" accessibilityLabel={t('dailyTips.cancel')}>
          <BackArrowWhiteIcon size={20} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{isEdit ? t('dailyTips.form.editTitle') : t('dailyTips.form.addTitle')}</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>{t('dailyTips.form.title')}</Text>
        <TextInput
          style={[styles.input, errors.title !== undefined && styles.inputError]}
          value={values.title}
          onChangeText={(v) => set('title', v)}
          testID="dailyTips.form.title"
          placeholderTextColor={adminColors.placeholder}
        />
        {errors.title !== undefined ? <Text style={styles.error}>{t('dailyTips.form.required')}</Text> : null}

        <Text style={styles.label}>{t('dailyTips.form.body')}</Text>
        <TextInput
          style={[styles.input, styles.multiline, errors.body !== undefined && styles.inputError]}
          value={values.body}
          onChangeText={(v) => set('body', v)}
          multiline
          testID="dailyTips.form.body"
          placeholderTextColor={adminColors.placeholder}
        />
        {errors.body !== undefined ? <Text style={styles.error}>{t('dailyTips.form.required')}</Text> : null}

        <Text style={styles.label}>{t('dailyTips.form.titleTa')}</Text>
        <TextInput
          style={styles.input}
          value={values.titleTa}
          onChangeText={(v) => set('titleTa', v)}
          testID="dailyTips.form.titleTa"
          placeholderTextColor={adminColors.placeholder}
        />
        <Text style={styles.label}>{t('dailyTips.form.bodyTa')}</Text>
        <TextInput
          style={[styles.input, styles.multiline]}
          value={values.bodyTa}
          onChangeText={(v) => set('bodyTa', v)}
          multiline
          testID="dailyTips.form.bodyTa"
          placeholderTextColor={adminColors.placeholder}
        />

        <Text style={styles.label}>{t('dailyTips.picture.label')}</Text>
        <View style={styles.pictureBox}>
          {preview !== undefined ? (
            <Image
              source={{ uri: preview }}
              style={[styles.preview, uploading && styles.previewUploading]}
              resizeMode="cover"
              accessibilityLabel={t('dailyTips.picture.preview')}
              testID="dailyTips.picture.preview"
            />
          ) : null}
          <View style={styles.pictureActions}>
            <TouchableOpacity
              style={styles.outlineBtn}
              onPress={image.pickAndUpload}
              disabled={uploading}
              accessibilityRole="button"
              testID="dailyTips.picture.pick"
            >
              <Text style={styles.outlineBtnText}>
                {uploading
                  ? t('dailyTips.picture.uploading', { pct: image.state.kind === 'uploading' ? image.state.pct : 0 })
                  : preview === undefined
                    ? t('dailyTips.picture.add')
                    : t('dailyTips.picture.replace')}
              </Text>
            </TouchableOpacity>
            {preview !== undefined && !uploading ? (
              <TouchableOpacity style={styles.outlineBtn} onPress={image.remove} accessibilityRole="button" testID="dailyTips.picture.remove">
                <Text style={styles.outlineBtnText}>{t('dailyTips.picture.remove')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
        <Text style={styles.hint}>{t('dailyTips.picture.hint', { maxMb: UPLOAD_MAX_MEBIBYTES })}</Text>
        {image.state.kind === 'error' ? (
          <View style={styles.errorRow}>
            <Text style={[styles.error, styles.errorGrow]} testID="dailyTips.picture.error">
              {t(IMAGE_ERROR_TEXT[image.state.error])}
            </Text>
            <TouchableOpacity style={styles.outlineBtn} onPress={image.retry} accessibilityRole="button">
              <Text style={styles.outlineBtnText}>{t('dailyTips.picture.retry')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <View style={styles.switchRow}>
          <View style={styles.errorGrow}>
            <Text style={styles.label}>{t('dailyTips.form.active')}</Text>
            <Text style={styles.hint}>{t('dailyTips.form.activeHint')}</Text>
          </View>
          <Switch
            value={values.isActive}
            onValueChange={(v) => set('isActive', v)}
            trackColor={{ true: adminColors.brand, false: adminColors.border }}
            testID="dailyTips.form.active"
          />
        </View>

        <TouchableOpacity
          style={[styles.saveBtn, (saving || uploading || !allowed) && styles.saveBtnDisabled]}
          onPress={save}
          disabled={saving || uploading || !allowed}
          accessibilityRole="button"
          testID="dailyTips.form.save"
        >
          <Text style={styles.saveBtnText}>{saving ? t('dailyTips.form.saving') : t('dailyTips.form.save')}</Text>
        </TouchableOpacity>
      </ScrollView>

      {message !== null ? (
        <AdminConfirmDialog
          visible
          title={t('dailyTips.errorTitle')}
          message={message}
          confirmLabel={t('dailyTips.ok')}
          hideCancel
          variant="danger"
          onConfirm={() => setMessage(null)}
        />
      ) : null}
    </SafeAreaView>
  );
}

const PREVIEW = adminSpacing.page * 2;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: adminColors.canvas },
  header: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.sm,
    paddingBottom: adminSpacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
  },
  backBtn: { width: adminSpacing.xl + adminSpacing.sm, height: adminSpacing.xl + adminSpacing.sm, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { ...adminType.title, color: adminColors.onBrand },
  content: { padding: adminSpacing.lg, gap: adminSpacing.sm, paddingBottom: adminSpacing.page * 2 },
  label: { ...adminType.rowTitle, color: adminColors.ink, marginTop: adminSpacing.sm },
  input: {
    ...adminType.body,
    color: adminColors.ink,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
  },
  multiline: { minHeight: adminSpacing.page * 2, textAlignVertical: 'top' },
  inputError: { borderColor: adminColors.danger.text },
  error: { ...adminType.rowMeta, color: adminColors.danger.text },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.sm },
  errorGrow: { flex: 1 },
  hint: { ...adminType.rowMeta, color: adminColors.muted },
  pictureBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.md,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
  },
  preview: { width: PREVIEW, height: PREVIEW, borderRadius: adminRadius.md, backgroundColor: adminColors.canvas },
  previewUploading: { opacity: 0.5 },
  pictureActions: { flex: 1, gap: adminSpacing.sm },
  outlineBtn: {
    borderWidth: 1,
    borderColor: adminColors.brand,
    borderRadius: adminRadius.md,
    paddingVertical: adminSpacing.sm,
    paddingHorizontal: adminSpacing.md,
    alignItems: 'center',
  },
  outlineBtnText: { ...adminType.rowTitle, color: adminColors.brand },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.md, marginTop: adminSpacing.sm },
  saveBtn: {
    marginTop: adminSpacing.lg,
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.md,
    paddingVertical: adminSpacing.md,
    alignItems: 'center',
  },
  saveBtnDisabled: { opacity: 0.5 },
  saveBtnText: { ...adminType.rowTitle, color: adminColors.onBrand },
});
