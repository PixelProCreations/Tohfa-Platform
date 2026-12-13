import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { t } from '../../../../i18n/farmer';
import { ApiError, formatErrorMessage } from '../../../../shell/api/client';
import {
  getMyUpiPreference,
  setMyUpiPreference,
  type FarmerUpiPreference,
} from '../../api/payoutDestinations';
import { authPalette as P, colors, typography } from '../../theme';
import { useFieldValidation } from '../../utils/validation';
import { UPI_MAX, upiRules, type UpiField } from './paymentValidation';

function ArrowBackIcon({ size = 20, color = P.twGray800 }: { size?: number; color?: string }) {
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

function CheckmarkIcon({ size = 16, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 12l5 5L20 6"
        stroke={color}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function InfoCircleIcon({ size = 16, color = P.twGray500 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="1.8" />
      <Line x1="12" y1="16" x2="12" y2="12" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Circle cx="12" cy="8" r="1" fill={color} />
    </Svg>
  );
}

export interface UpiIdScreenProps {
  onBack?: () => void;
  onSaveSuccess?: () => void;
}

export function UpiIdScreen({
  onBack,
  onSaveSuccess,
}: UpiIdScreenProps): React.JSX.Element {
  const [upi, setUpi] = useState<FarmerUpiPreference | null | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [upiId, setUpiId] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [switchTouched, setSwitchTouched] = useState(false);
  const [requiredError, setRequiredError] = useState<string | null>(null);

  const validation = useFieldValidation<UpiField>({ values: { upi: upiId }, rules: upiRules });
  const upiError = requiredError ?? validation.messageFor('upi');

  const loadUpi = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setUpi(undefined);
    try {
      const pref = await getMyUpiPreference();
      setUpi(pref);
      setUpiId(pref.upiVpa);
      setIsDefault(pref.isDefault);
      setSwitchTouched(false);
    } catch (err) {
      if (err instanceof ApiError && err.problem.status === 404) {
        setUpi(null);
        setUpiId('');
        setIsDefault(false);
        setSwitchTouched(false);
      } else {
        setLoadError(formatErrorMessage(err, t('farmer.payment.loadFailed')));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUpi();
  }, [loadUpi]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (onBack) {
        onBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [onBack]);

  const handleSave = async () => {
    setSaveError(null);
    const trimmed = upiId.trim();
    if (trimmed.length === 0) {
      setRequiredError(t('farmer.payment.upi.required'));
      return;
    }
    setRequiredError(null);

    setSaving(true);
    try {
      const saved = await setMyUpiPreference({
        upiVpa: trimmed,
        ...(switchTouched ? { isDefault } : {}),
      });
      setUpi(saved);
      setUpiId(saved.upiVpa);
      setIsDefault(saved.isDefault);
      setSwitchTouched(false);
      setSaving(false);
      Alert.alert(
        'UPI ID Saved',
        'Your UPI ID has been submitted for manual admin verification.',
        [
          {
            text: 'OK',
            onPress: () => {
              if (onSaveSuccess) onSaveSuccess();
              else if (onBack) onBack();
            },
          },
        ],
      );
    } catch (err) {
      setSaving(false);
      setSaveError(formatErrorMessage(err, t('farmer.payment.upi.saveFailed')));
    }
  };

  const saveDisabled = loading || loadError !== null || saving;
  const statusLabel =
    upi === null
      ? t('farmer.payment.status.notAdded')
      : upi?.isVerified
      ? t('farmer.payment.status.verified')
      : t('farmer.payment.status.pending');

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.white} />

      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ArrowBackIcon size={20} color={P.twGreen800} />
          </TouchableOpacity>

          <View style={styles.headerTitleGroup}>
            <Text style={styles.headerTitle}>UPI ID</Text>
          </View>
        </View>
      </View>

      <ScrollView
        style={styles.scrollContainer}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.stateCard}>
            <ActivityIndicator size="small" color={P.forestGreen} />
            <Text style={styles.stateText}>{t('farmer.payment.loading')}</Text>
          </View>
        ) : loadError ? (
          <View style={styles.errorCard} accessibilityRole="alert">
            <Text style={styles.errorTitle}>{loadError}</Text>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => {
                void loadUpi();
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.payment.retry')}
            >
              <Text style={styles.retryBtnText}>{t('farmer.payment.retry')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Status Pill */}
        <View style={styles.statusRow}>
          <View style={[styles.pendingPill, upi?.isVerified && styles.verifiedPill]}>
            <Text style={[styles.pendingPillText, upi?.isVerified && styles.verifiedPillText]}>
              {statusLabel}
            </Text>
          </View>
        </View>

        {saveError ? (
          <View style={styles.errorCard} accessibilityRole="alert">
            <Text style={styles.errorTitle}>{saveError}</Text>
          </View>
        ) : null}

        {/* Input */}
        <View style={styles.formContainer}>
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>
              UPI ID <Text style={styles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={styles.input}
              value={upiId}
              editable={!loading && loadError === null}
              onChangeText={(text) => {
                setRequiredError(null);
                setUpiId(text.replace(/\s/g, ''));
              }}
              onBlur={() => validation.onBlur('upi')}
              maxLength={UPI_MAX}
              autoCorrect={false}
              placeholder="e.g. yourname@okhdfcbank"
              placeholderTextColor={P.twGray400}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            {upiError ? (
              <Text accessibilityRole="alert" style={styles.fieldError}>
                {upiError}
              </Text>
            ) : null}
          </View>

          {/* Info note */}
          <View style={styles.infoNote}>
            <View style={styles.infoIconBox}>
              <InfoCircleIcon size={16} color={P.twGray500} />
            </View>
            <Text style={styles.infoText}>
              Entered manually. TOHFA Admin verifies this before it can be used for a payout.
            </Text>
          </View>

          {/* Default Payout Toggle */}
          <View style={styles.toggleCard}>
            <Text style={styles.toggleLabel}>Set as default payout method</Text>
            <Switch
              value={isDefault}
              disabled={loading || loadError !== null}
              onValueChange={(next) => {
                setSwitchTouched(true);
                setIsDefault(next);
              }}
              trackColor={{ false: P.twGray300, true: P.forestGreen }}
              thumbColor={P.white}
            />
          </View>
        </View>
      </ScrollView>

      {/* Bottom Action Buttons */}
      <View style={styles.bottomBar}>
        <TouchableOpacity
          style={styles.cancelBtn}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Cancel"
        >
          <Text style={styles.cancelBtnText}>Cancel</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.saveBtn, saveDisabled && styles.saveBtnDisabled]}
          onPress={() => {
            void handleSave();
          }}
          disabled={saveDisabled}
          activeOpacity={0.88}
          accessibilityRole="button"
          accessibilityLabel="Save Changes"
          accessibilityState={{ disabled: saveDisabled }}
        >
          <CheckmarkIcon size={16} color={P.white} />
          <Text style={styles.saveBtnText}>Save Changes</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.white,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? 6 : 4,
    paddingBottom: 14,
    backgroundColor: P.white,
    borderBottomWidth: 1,
    borderBottomColor: P.twGray100,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  headerTitleGroup: {
    flex: 1,
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '800',
    color: P.twGray900,
    letterSpacing: -0.3,
  },
  scrollContainer: {
    flex: 1,
    backgroundColor: P.white,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 32,
  },
  statusRow: {
    marginBottom: 16,
  },
  pendingPill: {
    alignSelf: 'flex-start',
    backgroundColor: P.twAmber100,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  pendingPillText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.twAmber900,
  },
  formContainer: {
    gap: 16,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGray700,
  },
  requiredStar: {
    color: P.twRed600,
  },
  input: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.twGray300,
    backgroundColor: P.white,
    paddingHorizontal: 14,
    fontSize: typography.body,
    color: P.twGray900,
    fontWeight: '500',
  },
  fieldError: {
    color: P.red700,
    fontSize: typography.caption,
    marginTop: 6,
  },
  infoNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 2,
    paddingRight: 8,
  },
  infoIconBox: {
    marginRight: 8,
    marginTop: 2,
  },
  infoText: {
    flex: 1,
    fontSize: typography.bodySmall,
    lineHeight: 17,
    color: P.twGray500,
    fontWeight: '400',
  },
  toggleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: P.twGray50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: P.twGray200,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 10,
  },
  toggleLabel: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGray800,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'android' ? 16 : 12,
    borderTopWidth: 1,
    borderTopColor: P.twGray100,
    backgroundColor: P.white,
    gap: 12,
  },
  cancelBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.twGray300,
    backgroundColor: P.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: typography.bodyLarge,
    fontWeight: '600',
    color: P.twGray700,
  },
  saveBtn: {
    flex: 2,
    height: 48,
    borderRadius: 12,
    backgroundColor: P.forestGreen,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: P.forestGreen,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  verifiedPill: {
    backgroundColor: colors.brandGreenLight,
  },
  verifiedPillText: {
    color: P.deepGreen,
  },
  stateCard: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    gap: 8,
  },
  stateText: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
  },
  errorCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.twRed50,
    padding: 12,
    marginBottom: 14,
    gap: 8,
  },
  errorTitle: {
    fontSize: typography.bodySmall,
    color: P.red700,
    fontWeight: '600',
  },
  retryBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: P.forestGreen,
  },
  retryBtnText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.white,
  },
  saveBtnDisabled: {
    opacity: 0.55,
  },
  saveBtnText: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.white,
  },
});
