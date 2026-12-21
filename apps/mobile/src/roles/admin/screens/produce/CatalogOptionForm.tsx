/**
 * Add / Edit one master-list option (Farm Data > Plants / Livestock / Assets): Name, Tamil name, sort order. The
 * same popup for every kind; what it saves into comes from the scope (kind, and the species for a breed). The look
 * is the Farm Data Add Crop popup's (modal card, close X, Cancel / Save), with the form rhythm of the Add Crop
 * Type screen: each label lg below the previous field and sm above its control.
 *
 * Save:
 *   add  -> POST the trimmed values (optional ones only when filled, a breed with its species id);
 *   edit -> PATCH only the fields that changed; with nothing changed it sends nothing and just closes.
 * Then a success dialog (one OK). A failure keeps the popup open and filled with the reason inline under the
 * fields: 409 means the name is already in this list. There is no code field: the server generates the code. For an
 * input purpose (BR-306) one helper line under the name says so (on edit it shows the fixed code).
 *
 * Mounted only while open, so its hooks are only called then.
 */
import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { tokens } from '@tohfa/design-tokens';
import type { CatalogOptionDto } from '../../api/catalogOptions';
import { useCreateCatalogOption, useUpdateCatalogOption } from '../../api/catalogOptionsHooks';
import { AdminConfirmDialog } from '../../components/AdminConfirmDialog';
import { t } from '../../i18n';
import { adminColors, adminOverlay, adminRadius, adminShadow, adminSpacing, adminType } from '../../theme';
import {
  CATALOG_KIND_LABEL,
  CATALOG_NAME_MAX,
  CATALOG_SORT_ORDER_MAX,
  buildCatalogCreateBody,
  buildCatalogPatchBody,
  catalogCodeNote,
  catalogFormErrorKey,
  catalogFormValues,
  validateCatalogForm,
  type CatalogFormValues,
  type CatalogScope,
} from './catalogOptionLogic';
import { CloseIcon } from './produceIcons';

export interface CatalogOptionFormProps {
  /** Where a new option goes (kind, and the species for a breed). In edit mode the option's own kind is used. */
  scope: CatalogScope;
  /** The option being edited; omitted to add a new one. */
  item?: CatalogOptionDto | undefined;
  locale: string;
  /** Called on Cancel / close, and after the success dialog's OK. */
  onClose: () => void;
}

export function CatalogOptionForm({ scope, item, onClose }: CatalogOptionFormProps): React.JSX.Element {
  const create = useCreateCatalogOption();
  const update = useUpdateCatalogOption();
  const [values, setValues] = useState<CatalogFormValues>(() => catalogFormValues(item));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The trimmed name of what was saved; set once the server accepted it, which swaps the popup for the success dialog.
  const [savedName, setSavedName] = useState<string | null>(null);

  const kindLabel = t(CATALOG_KIND_LABEL[item?.kind ?? scope.kind]);
  const codeNote = catalogCodeNote(item?.kind ?? scope.kind, item);
  const set = (field: keyof CatalogFormValues) => (text: string) => setValues((v) => ({ ...v, [field]: text }));

  const save = async () => {
    if (busy) return;
    const invalid = validateCatalogForm(values);
    if (invalid !== null) {
      setError(t(invalid, { max: CATALOG_NAME_MAX, sortMax: CATALOG_SORT_ORDER_MAX }));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      if (item === undefined) {
        await create.mutateAsync(buildCatalogCreateBody(scope, values));
      } else {
        const body = buildCatalogPatchBody(item, values);
        if (Object.keys(body).length === 0) {
          setBusy(false);
          onClose();
          return;
        }
        await update.mutateAsync({ id: item.id, body });
      }
      setSavedName(values.name.trim());
    } catch (err) {
      setError(t(catalogFormErrorKey(err)));
    }
    setBusy(false);
  };

  if (savedName !== null) {
    return (
      <AdminConfirmDialog
        visible
        variant="success"
        hideCancel
        title={t(item === undefined ? 'produce.catalog.addedTitle' : 'produce.catalog.savedTitle')}
        message={t(item === undefined ? 'produce.catalog.addedBody' : 'produce.catalog.savedBody', { name: savedName })}
        confirmLabel={t('produce.ok')}
        onConfirm={onClose}
      />
    );
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.keyboardWrap}>
          <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>
              {t(item === undefined ? 'produce.catalog.form.titleAdd' : 'produce.catalog.form.titleEdit', { kind: kindLabel })}
            </Text>
            <TouchableOpacity
              onPress={onClose}
              activeOpacity={0.7}
              hitSlop={adminSpacing.md}
              accessibilityRole="button"
              accessibilityLabel={t('produce.close')}
              testID="catalogForm.close"
            >
              <CloseIcon size={20} color={adminColors.muted} />
            </TouchableOpacity>
          </View>

          {/* A breed's species is fixed by where the admin opened the form; shown so it is clear where it goes. */}
          {item === undefined && scope.parent !== undefined && (
            <View testID="catalogForm.parent">
              <Text style={styles.fieldLabel}>{t('produce.catalog.form.parent')}</Text>
              <Text style={styles.parentValue}>{scope.parent.name}</Text>
            </View>
          )}

          <Text style={styles.fieldLabel}>{t('produce.catalog.form.name')}</Text>
          <TextInput
            testID="catalogForm.name"
            style={styles.input}
            value={values.name}
            onChangeText={set('name')}
            maxLength={CATALOG_NAME_MAX}
            placeholder={t('produce.catalog.form.namePlaceholder')}
            placeholderTextColor={adminColors.placeholder}
          />
          {codeNote !== null && (
            <Text testID="catalogForm.codeNote" style={styles.helperText}>
              {t(codeNote.key, codeNote.params)}
            </Text>
          )}

          <Text style={styles.fieldLabel}>{t('produce.catalog.form.nameTa')}</Text>
          <TextInput
            testID="catalogForm.nameTa"
            style={styles.input}
            value={values.nameTa}
            onChangeText={set('nameTa')}
            maxLength={CATALOG_NAME_MAX}
            placeholder={t('produce.catalog.form.nameTaPlaceholder')}
            placeholderTextColor={adminColors.placeholder}
          />

          <Text style={styles.fieldLabel}>{t('produce.catalog.form.sortOrder')}</Text>
          <TextInput
            testID="catalogForm.sortOrder"
            style={styles.input}
            value={values.sortOrder}
            onChangeText={set('sortOrder')}
            keyboardType="number-pad"
            placeholder={t('produce.catalog.form.sortOrderPlaceholder')}
            placeholderTextColor={adminColors.placeholder}
          />
          <Text style={styles.helperText}>{t('produce.catalog.form.sortOrderHelper')}</Text>

          {error !== null && (
            <Text testID="catalogForm.error" style={styles.errorText} accessibilityLiveRegion="polite">
              {error}
            </Text>
          )}

          <View style={styles.footer}>
            <TouchableOpacity
              testID="catalogForm.cancel"
              style={styles.cancelBtn}
              onPress={onClose}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <Text style={styles.cancelBtnText}>{t('produce.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="catalogForm.save"
              style={styles.saveBtn}
              onPress={() => void save()}
              activeOpacity={0.8}
              disabled={busy}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
            >
              <Text style={styles.saveBtnText}>{t('produce.save')}</Text>
            </TouchableOpacity>
          </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    padding: adminSpacing.lg,
  },
  keyboardWrap: { width: '100%' },
  card: {
    width: '100%',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    ...adminShadow.md,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: adminSpacing.sm },
  title: { ...adminType.sectionHead, color: adminColors.ink, flexShrink: 1 },
  // The Add Crop Type label: caption weight, read at the small size with the body line box (caption's own 14 line
  // height is too tight once the size is raised).
  fieldLabel: {
    ...adminType.caption,
    fontSize: tokens.typeStyle.small.size,
    lineHeight: adminType.body.lineHeight,
    fontWeight: '600',
    color: adminColors.ink,
    marginTop: adminSpacing.lg,
    marginBottom: adminSpacing.sm,
  },
  parentValue: { ...adminType.body, color: adminColors.ink },
  // minHeight, not height: a fixed height clips the text at large system font scales.
  input: {
    minHeight: tokens.size.minTouchTarget,
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.sm,
    ...adminType.body,
    color: adminColors.ink,
  },
  helperText: { ...adminType.rowMeta, color: adminColors.muted, marginTop: adminSpacing.sm },
  errorText: { ...adminType.body, color: adminColors.danger.text, marginTop: adminSpacing.md },
  footer: { flexDirection: 'row', gap: adminSpacing.md, marginTop: adminSpacing.lg },
  cancelBtn: {
    flex: 1,
    minHeight: tokens.size.minTouchTarget,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: { ...adminType.rowTitle, color: adminColors.ink },
  saveBtn: {
    flex: 1,
    minHeight: tokens.size.minTouchTarget,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { ...adminType.rowTitle, color: adminColors.onBrand },
});
