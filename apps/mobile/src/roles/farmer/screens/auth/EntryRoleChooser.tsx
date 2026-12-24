/**
 * BR-135: asks an account holding a farmer-side role AND CUSTOMER which side to
 * open after a sign-in on the farmer/staff Login (and its OTP screen). The
 * decision to ask is `needsEntryRoleChoice` (shell/auth/entryRole.ts); this is
 * only the dialog. The options are the sides the server listed for the
 * account; the caller completes the sign-in with the chosen role.
 */
import React from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { hex } from '@tohfa/design-tokens';
import { t } from '../../../../i18n/farmer';
import type { EntryRole } from '../../../../shell/auth/entryRole';
import { authPalette as P, MIN_TOUCH_TARGET, radius, spacing, typography, weights } from '../../theme';

interface EntryRoleChooserProps {
  visible: boolean;
  /** The farmer-side role the farmer option completes with (FARMER or FARMER_ADMIN), for its label. */
  farmerRoleCode: string | null;
  /** The option being completed, while its sign-in runs. */
  busy: EntryRole | null;
  onChoose: (side: EntryRole) => void;
  onCancel: () => void;
}

export function EntryRoleChooser({
  visible,
  farmerRoleCode,
  busy,
  onChoose,
  onCancel,
}: EntryRoleChooserProps): React.JSX.Element | null {
  // Nothing is mounted until a sign-in actually needs the choice, so screens
  // (and their tests) that never ask render exactly as before.
  if (!visible) return null;
  const farmerLabel =
    farmerRoleCode === 'FARMER_ADMIN'
      ? t('farmer.auth.login.chooseSide.farmerAdmin')
      : t('farmer.auth.login.chooseSide.farmer');
  const options: { side: EntryRole; label: string; hint: string }[] = [
    { side: 'FARMER', label: farmerLabel, hint: t('farmer.auth.login.chooseSide.farmerHint') },
    {
      side: 'CUSTOMER',
      label: t('farmer.auth.login.chooseSide.customer'),
      hint: t('farmer.auth.login.chooseSide.customerHint'),
    },
  ];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <View style={styles.card} testID="login-entry-role-chooser">
          <Text style={styles.title}>{t('farmer.auth.login.chooseSide.title')}</Text>
          <Text style={styles.subtitle}>{t('farmer.auth.login.chooseSide.subtitle')}</Text>
          {options.map((o) => (
            <TouchableOpacity
              key={o.side}
              accessibilityRole="button"
              accessibilityLabel={o.label}
              testID={`login-entry-role-${o.side}`}
              disabled={busy !== null}
              activeOpacity={0.8}
              style={styles.option}
              onPress={() => onChoose(o.side)}
            >
              <View style={styles.optionText}>
                <Text style={styles.optionLabel}>{o.label}</Text>
                <Text style={styles.optionHint}>{o.hint}</Text>
              </View>
              {busy === o.side ? <ActivityIndicator size="small" color={P.primary} /> : null}
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t('farmer.auth.login.chooseSide.cancel')}
            testID="login-entry-role-cancel"
            disabled={busy !== null}
            style={styles.cancel}
            onPress={onCancel}
          >
            <Text style={styles.cancelText}>{t('farmer.auth.login.chooseSide.cancel')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: hex('dialogScrim'),
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  card: {
    backgroundColor: P.white,
    borderRadius: radius.xl,
    padding: spacing.xl,
  },
  title: {
    fontSize: typography.title,
    fontWeight: weights.bold,
    color: P.ink,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: typography.bodySmall,
    fontWeight: weights.regular,
    color: P.muted,
    textAlign: 'center',
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderColor: P.border,
    borderRadius: radius.lg,
    backgroundColor: P.lightGreen,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    marginTop: spacing.md,
  },
  optionText: {
    flex: 1,
  },
  optionLabel: {
    fontSize: typography.body,
    fontWeight: weights.bold,
    color: P.primary,
  },
  optionHint: {
    fontSize: typography.caption,
    fontWeight: weights.regular,
    color: P.muted,
    marginTop: spacing.xs,
  },
  cancel: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: MIN_TOUCH_TARGET,
    marginTop: spacing.lg,
  },
  cancelText: {
    fontSize: typography.bodySmall,
    fontWeight: weights.semibold,
    color: P.muted,
  },
});
