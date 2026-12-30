import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { formKeyboardBehavior } from '../../utils/formKeyboard';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Path } from 'react-native-svg';
import { authPalette as P, colors, typography } from '../../theme';
import { changePassword } from '../../api/auth';
import { useFieldValidation } from '../../utils/validation';
import { PASSWORD_MAX_LENGTH, passwordRules, type PasswordField } from './profileValidation';

const PASSWORD_ORDER: readonly PasswordField[] = ['currentPassword', 'newPassword', 'confirmPassword'];
import { formatErrorMessage } from '../../../../shell/api/client';

// ── SVG Icons ────────────────────────────────────────────────────────────────

function ArrowBackIcon({ size = 20, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18L9 12L15 6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function EyeIcon({ size = 20, color = P.twGray400 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="12" cy="12" r="3" stroke={color} strokeWidth="1.8" />
    </Svg>
  );
}

function EyeOffIcon({ size = 20, color = P.twGray400 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M1 1l22 22" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

function CheckCircleIcon({ size = 15, color = colors.brandGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="2" />
      <Path
        d="M8 12l2.5 2.5L16 9.5"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// ── Types & Props ────────────────────────────────────────────────────────────

interface ChangePasswordScreenProps {
  onBack: () => void;
  onSuccess?: (() => void) | undefined;
}

export function ChangePasswordScreen({ onBack, onSuccess }: ChangePasswordScreenProps): React.JSX.Element {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isAtLeast10 = newPassword.length >= 10;

  // Rules mirror the change-password body (newPassword 10..128); `confirm` must equal the new one.
  const rules = useMemo(() => passwordRules(() => newPassword), [newPassword]);
  const passwordValues = useMemo(
    () => ({ currentPassword, newPassword, confirmPassword }),
    [currentPassword, newPassword, confirmPassword],
  );
  const validation = useFieldValidation<PasswordField>({ values: passwordValues, rules, order: PASSWORD_ORDER });

  const handleSaveChanges = async () => {
    if (!validation.validateAll().valid) return;

    setErrorMsg(null);
    setSubmitting(true);
    try {
      // changePassword() clears this device's tokens itself once the server confirms the
      // change -- the server revokes every session for this user, including this very
      // request's, so there is nothing left here to be logged in with. See its docblock.
      await changePassword({ currentPassword, newPassword });
      if (onSuccess) {
        onSuccess();
      } else {
        onBack();
      }
    } catch (err) {
      // A failed change-password call must surface to the farmer, never navigate away as if
      // it had succeeded -- the old password is still the active one in this case.
      setErrorMsg(formatErrorMessage(err, 'Failed to change password. Please try again.'));
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.weatherCloudWhite} />
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={formKeyboardBehavior(Platform.OS)}
      >
        {/* ── Top Header ── */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backCircleBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ArrowBackIcon size={20} color={P.greenDeep1} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Password change</Text>
        </View>

        <ScrollView
          style={styles.scrollArea}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* ── Subtitle / Explanatory Note ── */}
          <Text style={styles.subText}>
            Your current password confirms it's really you — required even for a full session.
          </Text>

          {/* ── Field 1: Current password ── */}
          <Text style={styles.fieldLabel}>Current password</Text>
          <View style={styles.inputBox}>
            <TextInput
              style={styles.textInput}
              value={currentPassword}
              onChangeText={setCurrentPassword}
              onBlur={() => validation.onBlur('currentPassword')}
              maxLength={PASSWORD_MAX_LENGTH + 1}
              placeholder="Enter current password"
              placeholderTextColor={P.twGray400}
              secureTextEntry={!showCurrent}
              autoCapitalize="none"
            />
            <TouchableOpacity
              onPress={() => setShowCurrent(!showCurrent)}
              activeOpacity={0.7}
              style={styles.eyeBtn}
              accessibilityRole="button"
              accessibilityLabel={showCurrent ? 'Hide current password' : 'Show current password'}
            >
              {showCurrent ? <EyeIcon size={20} color={P.twGray400} /> : <EyeOffIcon size={20} color={P.twGray400} />}
            </TouchableOpacity>
          </View>

          {validation.messageFor('currentPassword') ? (
            <Text style={styles.fieldErrorText}>{validation.messageFor('currentPassword')}</Text>
          ) : null}

          {/* ── Field 2: New password ── */}
          <Text style={styles.fieldLabel}>New password</Text>
          <View style={styles.inputBox}>
            <TextInput
              style={styles.textInput}
              value={newPassword}
              onChangeText={setNewPassword}
              onBlur={() => validation.onBlur('newPassword')}
              maxLength={PASSWORD_MAX_LENGTH + 1}
              placeholder="Enter at least 10 characters"
              placeholderTextColor={P.twGray400}
              secureTextEntry={!showNew}
              autoCapitalize="none"
            />
            <TouchableOpacity
              onPress={() => setShowNew(!showNew)}
              activeOpacity={0.7}
              style={styles.eyeBtn}
              accessibilityRole="button"
              accessibilityLabel={showNew ? 'Hide new password' : 'Show new password'}
            >
              {showNew ? <EyeIcon size={20} color={P.twGray400} /> : <EyeOffIcon size={20} color={P.twGray400} />}
            </TouchableOpacity>
          </View>

          {validation.messageFor('newPassword') ? (
            <Text style={styles.fieldErrorText}>{validation.messageFor('newPassword')}</Text>
          ) : null}

          {/* Requirement indicator */}
          <View style={styles.requirementRow}>
            <CheckCircleIcon size={16} color={isAtLeast10 ? colors.brandGreen : P.twGray400} />
            <Text
              style={[
                styles.requirementText,
                isAtLeast10 ? styles.requirementTextActive : styles.requirementTextInactive,
              ]}
            >
              At least 10 characters
            </Text>
          </View>

          {/* ── Field 3: Confirm new password ── */}
          <Text style={styles.fieldLabel}>Confirm new password</Text>
          <View style={styles.inputBox}>
            <TextInput
              style={styles.textInput}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              onBlur={() => validation.onBlur('confirmPassword')}
              maxLength={PASSWORD_MAX_LENGTH + 1}
              placeholder="Re-enter new password"
              placeholderTextColor={P.twGray400}
              secureTextEntry={!showConfirm}
              autoCapitalize="none"
            />
            <TouchableOpacity
              onPress={() => setShowConfirm(!showConfirm)}
              activeOpacity={0.7}
              style={styles.eyeBtn}
              accessibilityRole="button"
              accessibilityLabel={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
            >
              {showConfirm ? <EyeIcon size={20} color={P.twGray400} /> : <EyeOffIcon size={20} color={P.twGray400} />}
            </TouchableOpacity>
          </View>
          {validation.messageFor('confirmPassword') ? (
            <Text style={styles.fieldErrorText}>{validation.messageFor('confirmPassword')}</Text>
          ) : null}
        </ScrollView>

        {/* ── Bottom Save Button ── */}
        <View style={styles.bottomBar}>
          {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
          <TouchableOpacity
            style={[styles.saveBtn, submitting ? styles.saveBtnDisabled : null]}
            onPress={handleSaveChanges}
            activeOpacity={0.85}
            disabled={submitting}
            accessibilityRole="button"
            accessibilityLabel="Save changes"
          >
            <Text style={styles.saveBtnText}>{submitting ? 'Saving...' : 'Save changes'}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.weatherCloudWhite,
  },
  keyboardContainer: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'android' ? 14 : 10,
    paddingBottom: 14,
    backgroundColor: P.weatherCloudWhite,
    borderBottomWidth: 1,
    borderBottomColor: P.tanTint1,
  },
  backCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.twGray200,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '800',
    color: P.nearBlackDark2,
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 24,
  },
  subText: {
    fontSize: typography.body,
    lineHeight: 18.5,
    color: P.greyMid1,
    marginBottom: 24,
  },
  fieldLabel: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.textDark,
    marginBottom: 8,
    marginTop: 14,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.twGray200,
    borderRadius: 14,
    height: 52,
    paddingHorizontal: 16,
  },
  textInput: {
    flex: 1,
    fontSize: typography.bodyLarge,
    color: colors.textDark,
    paddingVertical: 0,
  },
  eyeBtn: {
    padding: 6,
    marginLeft: 8,
  },
  requirementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    marginBottom: 4,
  },
  requirementText: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
  },
  requirementTextActive: {
    color: colors.brandGreen,
  },
  requirementTextInactive: {
    color: P.twGray400,
  },
  bottomBar: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 16 : 20,
    backgroundColor: P.weatherCloudWhite,
    borderTopWidth: 1,
    borderTopColor: P.tanTint1,
  },
  fieldErrorText: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: colors.danger,
    marginTop: 6,
  },
  errorText: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: colors.danger,
    marginBottom: 10,
  },
  saveBtn: {
    backgroundColor: P.greenDeep2,
    borderRadius: 14,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnDisabled: {
    opacity: 0.7,
  },
  saveBtnText: {
    fontSize: typography.bodyLarge,
    fontWeight: '800',
    color: P.weatherCloudWhite,
  },
});
