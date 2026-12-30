import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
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
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { t } from '../../../../i18n/farmer';
import { formatErrorMessage } from '../../../../shell/api/client';
import {
  createMyBankAccount,
  listMyBankAccounts,
  updateMyBankAccount,
  type FarmerBankAccount,
  type UpdateFarmerBankAccountInput,
} from '../../api/payoutDestinations';
import { authPalette as P, colors, typography } from '../../theme';
import { useFieldValidation } from '../../utils/validation';
import {
  ACCOUNT_HOLDER_MAX,
  ACCOUNT_NUMBER_MAX,
  BANK_FIELD_ORDER,
  BANK_NAME_MAX,
  BRANCH_NAME_MAX,
  IFSC_LENGTH,
  bankRules,
  type BankField,
} from './paymentValidation';

// ── SVG Icons ────────────────────────────────────────────────────────────────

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

function PencilEditIcon({ size = 18, color = P.forestGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l10.732-10.73z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M19.5 7.125L16.862 4.487"
        stroke={color}
        strokeWidth="1.8"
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
        d="M4.5 12.75l6 6 9-13.5"
        stroke={color}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function InfoCircleIcon({ size = 15, color = P.twGray400 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth="1.6" />
      <Line x1="12" y1="11" x2="12" y2="16" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Circle cx="12" cy="8" r="1.1" fill={color} />
    </Svg>
  );
}

// ── Screen Props ─────────────────────────────────────────────────────────────

export interface BankAccountScreenProps {
  onBack?: () => void;
  onSaveSuccess?: () => void;
}

export function BankAccountScreen({
  onBack,
  onSaveSuccess,
}: BankAccountScreenProps): React.JSX.Element {
  // Server-backed bank account: undefined = loading, null = none registered, object = loaded
  const [account, setAccount] = useState<FarmerBankAccount | null | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadAccount = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setAccount(undefined);
    try {
      const list = await listMyBankAccounts();
      const banks = list.filter((a) => a.bankName !== null);
      setAccount(banks.find((a) => a.isDefault) ?? banks[0] ?? null);
    } catch (err) {
      setLoadError(formatErrorMessage(err, t('farmer.payment.loadFailed')));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAccount();
  }, [loadAccount]);

  const accountHolder = account?.accountHolderName ?? '';
  const bankName = account?.bankName ?? '';
  const accountNumber = account?.accountNumberLast4
    ? `• • • • • • • • ${account.accountNumberLast4}`
    : '';
  const ifscCode = account?.ifsc ?? '';
  const branch = account?.branchName ?? '';

  // Edit mode toggle
  const [isEditing, setIsEditing] = useState(false);

  // Form draft state during editing
  const [draftHolder, setDraftHolder] = useState('');
  const [draftBank, setDraftBank] = useState('');
  const [draftNumber, setDraftNumber] = useState('');
  const [draftIfsc, setDraftIfsc] = useState('');
  const [draftBranch, setDraftBranch] = useState('');

  // Active focused input for border highlight
  const [focusedField, setFocusedField] = useState<string | null>(null);

  // Only the last 4 digits of an account number ever come back from the server (BR-53a), so
  // leaving the field empty on an existing account keeps the current number without re-validating.
  const accountUnchanged = account !== null && account !== undefined && draftNumber.trim().length === 0;
  const rules = useMemo(() => bankRules(accountUnchanged), [accountUnchanged]);
  const validation = useFieldValidation<BankField>({
    values: {
      holder: draftHolder,
      bank: draftBank,
      account: accountUnchanged ? accountNumber : draftNumber,
      ifsc: draftIfsc,
      branch: draftBranch,
    },
    rules,
    order: BANK_FIELD_ORDER,
  });
  const holderError = validation.messageFor('holder');
  const bankError = validation.messageFor('bank');
  const accountError = validation.messageFor('account');
  const ifscError = validation.messageFor('ifsc');
  const branchError = validation.messageFor('branch');

  const handleCancel = useCallback(() => {
    setDraftHolder(account?.accountHolderName ?? '');
    setDraftBank(account?.bankName ?? '');
    setDraftNumber('');
    setDraftIfsc(account?.ifsc ?? '');
    setDraftBranch(account?.branchName ?? '');
    setSaveError(null);
    validation.reset();
    setIsEditing(false);
  }, [account, validation]);

  // Hardware back press handling
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isEditing) {
        handleCancel();
        return true;
      }
      if (onBack) {
        onBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [isEditing, onBack, handleCancel]);

  const handleStartEditing = () => {
    setDraftHolder(account?.accountHolderName ?? '');
    setDraftBank(account?.bankName ?? '');
    setDraftNumber('');
    setDraftIfsc(account?.ifsc ?? '');
    setDraftBranch(account?.branchName ?? '');
    setSaveError(null);
    validation.reset();
    setIsEditing(true);
  };

  const handleHeaderBack = () => {
    if (isEditing) {
      handleCancel();
    } else if (onBack) {
      onBack();
    }
  };

  const handleSave = async () => {
    setSaveError(null);
    const trimmedHolder = draftHolder.trim();
    const trimmedBank = draftBank.trim();
    const trimmedNumber = draftNumber.trim();
    const trimmedIfsc = draftIfsc.trim().toUpperCase();
    const trimmedBranch = draftBranch.trim();

    if (
      !trimmedHolder ||
      !trimmedBank ||
      (!account && !trimmedNumber) ||
      !trimmedIfsc
    ) {
      validation.validateAll();
      return;
    }

    setSaving(true);
    try {
      if (account) {
        const patch: UpdateFarmerBankAccountInput = {};
        if (trimmedHolder !== account.accountHolderName) patch.accountHolderName = trimmedHolder;
        if (trimmedBank !== (account.bankName ?? '')) patch.bankName = trimmedBank;
        if (trimmedNumber.length > 0) patch.accountNumber = trimmedNumber;
        if (trimmedIfsc !== (account.ifsc ?? '').toUpperCase()) patch.ifsc = trimmedIfsc;
        if (trimmedBranch !== (account.branchName ?? '')) {
          patch.branchName = trimmedBranch.length > 0 ? trimmedBranch : null;
        }

        if (Object.keys(patch).length === 0) {
          setIsEditing(false);
          setSaving(false);
          return;
        }

        const updated = await updateMyBankAccount(account.id, patch);
        setAccount(updated);
        setIsEditing(false);
        setSaving(false);
        Alert.alert(
          'Account Updated',
          'Your bank account details have been updated and submitted to TOHFA Admin for re-verification.',
          [
            {
              text: 'OK',
              onPress: () => {
                if (onSaveSuccess) onSaveSuccess();
              },
            },
          ],
        );
      } else {
        const created = await createMyBankAccount({
          accountHolderName: trimmedHolder,
          accountNumber: trimmedNumber,
          ifsc: trimmedIfsc,
          bankName: trimmedBank,
          ...(trimmedBranch.length > 0 ? { branchName: trimmedBranch } : {}),
        });
        setAccount(created);
        setIsEditing(false);
        setSaving(false);
        Alert.alert(
          t('farmer.payment.bank.addedTitle'),
          t('farmer.payment.bank.addedBody'),
          [
            {
              text: 'OK',
              onPress: () => {
                if (onSaveSuccess) onSaveSuccess();
              },
            },
          ],
        );
      }
    } catch (err) {
      setSaving(false);
      setSaveError(formatErrorMessage(err, t('farmer.payment.bank.saveFailed')));
    }
  };

  const editDisabled = loading || loadError !== null;
  const verificationLabel =
    account === null
      ? t('farmer.payment.status.notAdded')
      : account?.isVerified
      ? t('farmer.payment.status.verified')
      : t('farmer.payment.status.pending');

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.white} />

      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.circleBtn}
            onPress={handleHeaderBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <ArrowBackIcon size={20} color={P.twGray800} />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Bank Account</Text>

          {/* Right Action: Pencil button in View Mode; hidden in Edit Mode */}
          {!isEditing ? (
            <TouchableOpacity
              style={[styles.circleBtn, editDisabled && styles.circleBtnDisabled]}
              onPress={handleStartEditing}
              disabled={editDisabled}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Edit bank account details"
              accessibilityState={{ disabled: editDisabled }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <PencilEditIcon size={18} color={editDisabled ? P.twGray400 : P.forestGreen} />
            </TouchableOpacity>
          ) : (
            <View style={styles.headerPlaceholder} />
          )}
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.flexOne}
        behavior={formKeyboardBehavior(Platform.OS)}
      >
        <ScrollView
          style={styles.scrollContainer}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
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
                  void loadAccount();
                }}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.payment.retry')}
              >
                <Text style={styles.retryBtnText}>{t('farmer.payment.retry')}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {/* Verification Status Badge */}
              <View style={styles.statusRow}>
                <View
                  style={[
                    styles.statusBadge,
                    account?.isVerified
                      ? styles.verifiedBadge
                      : styles.pendingBadge,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusBadgeText,
                      account?.isVerified
                        ? styles.verifiedBadgeText
                        : styles.pendingBadgeText,
                    ]}
                  >
                    {verificationLabel}
                  </Text>
                </View>
              </View>

              {saveError ? (
                <View style={styles.saveErrorBanner} accessibilityRole="alert">
                  <Text style={styles.saveErrorText}>{saveError}</Text>
                </View>
              ) : null}

              {/* Form Fields */}
              <View style={styles.formContainer}>
                {/* Field 1: Account Holder Name */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>
                    Account Holder Name <Text style={styles.requiredStar}>*</Text>
                  </Text>
                  {isEditing ? (
                    <TextInput
                      style={[
                        styles.input,
                        focusedField === 'holder' && styles.inputFocused,
                      ]}
                      value={draftHolder}
                      onChangeText={setDraftHolder}
                      maxLength={ACCOUNT_HOLDER_MAX}
                      placeholder="Full name as on passbook"
                      placeholderTextColor={P.twGray400}
                      onFocus={() => setFocusedField('holder')}
                      onBlur={() => {
                        setFocusedField(null);
                        validation.onBlur('holder');
                      }}
                    />
                  ) : (
                    <View style={styles.viewBox}>
                      <Text style={styles.viewBoxText}>{accountHolder || '—'}</Text>
                    </View>
                  )}
                  {holderError ? (
                    <Text accessibilityRole="alert" style={styles.fieldError}>
                      {holderError}
                    </Text>
                  ) : null}
                </View>

                {/* Field 2: Bank Name */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>
                    Bank Name <Text style={styles.requiredStar}>*</Text>
                  </Text>
                  {isEditing ? (
                    <TextInput
                      style={[
                        styles.input,
                        focusedField === 'bank' && styles.inputFocused,
                      ]}
                      value={draftBank}
                      onChangeText={setDraftBank}
                      maxLength={BANK_NAME_MAX}
                      placeholder="Bank name"
                      placeholderTextColor={P.twGray400}
                      onFocus={() => setFocusedField('bank')}
                      onBlur={() => {
                        setFocusedField(null);
                        validation.onBlur('bank');
                      }}
                    />
                  ) : (
                    <View style={styles.viewBox}>
                      <Text style={styles.viewBoxText}>{bankName || '—'}</Text>
                    </View>
                  )}
                  {bankError ? (
                    <Text accessibilityRole="alert" style={styles.fieldError}>
                      {bankError}
                    </Text>
                  ) : null}
                </View>

                {/* Field 3: Account Number */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>
                    Account Number <Text style={styles.requiredStar}>*</Text>
                  </Text>
                  {isEditing ? (
                    <>
                      <TextInput
                        style={[
                          styles.input,
                          focusedField === 'account' && styles.inputFocused,
                        ]}
                        value={draftNumber}
                        onChangeText={(text) => setDraftNumber(text.replace(/\s/g, ''))}
                        maxLength={ACCOUNT_NUMBER_MAX}
                        keyboardType="number-pad"
                        placeholder={
                          account
                            ? t('farmer.payment.bank.accountNumberChangePlaceholder')
                            : 'Account number'
                        }
                        placeholderTextColor={P.twGray400}
                        onFocus={() => setFocusedField('account')}
                        onBlur={() => {
                          setFocusedField(null);
                          validation.onBlur('account');
                        }}
                      />
                      {account ? (
                        <Text style={styles.fieldHint}>
                          {t('farmer.payment.bank.accountNumberHint')}
                        </Text>
                      ) : null}
                    </>
                  ) : (
                    <View style={styles.viewBox}>
                      <Text style={styles.viewBoxText}>{accountNumber || '—'}</Text>
                    </View>
                  )}
                  {accountError ? (
                    <Text accessibilityRole="alert" style={styles.fieldError}>
                      {accountError}
                    </Text>
                  ) : null}
                </View>

                {/* Field 4: IFSC Code */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>
                    IFSC Code <Text style={styles.requiredStar}>*</Text>
                  </Text>
                  {isEditing ? (
                    <TextInput
                      style={[
                        styles.input,
                        focusedField === 'ifsc' && styles.inputFocused,
                      ]}
                      value={draftIfsc}
                      onChangeText={(text) => setDraftIfsc(text.replace(/\s/g, '').toUpperCase())}
                      maxLength={IFSC_LENGTH}
                      autoCorrect={false}
                      placeholder="IFSC code"
                      placeholderTextColor={P.twGray400}
                      autoCapitalize="characters"
                      onFocus={() => setFocusedField('ifsc')}
                      onBlur={() => {
                        setFocusedField(null);
                        validation.onBlur('ifsc');
                      }}
                    />
                  ) : (
                    <View style={styles.viewBox}>
                      <Text style={styles.viewBoxText}>{ifscCode || '—'}</Text>
                    </View>
                  )}
                  {ifscError ? (
                    <Text accessibilityRole="alert" style={styles.fieldError}>
                      {ifscError}
                    </Text>
                  ) : null}
                </View>

                {/* Field 5: Branch (Optional, no star) */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>Branch</Text>
                  {isEditing ? (
                    <TextInput
                      style={[
                        styles.input,
                        focusedField === 'branch' && styles.inputFocused,
                      ]}
                      value={draftBranch}
                      onChangeText={setDraftBranch}
                      maxLength={BRANCH_NAME_MAX}
                      placeholder="Branch name"
                      placeholderTextColor={P.twGray400}
                      onFocus={() => setFocusedField('branch')}
                      onBlur={() => {
                        setFocusedField(null);
                        validation.onBlur('branch');
                      }}
                    />
                  ) : (
                    <View style={styles.viewBox}>
                      <Text style={styles.viewBoxText}>{branch || '—'}</Text>
                    </View>
                  )}
                  {branchError ? (
                    <Text accessibilityRole="alert" style={styles.fieldError}>
                      {branchError}
                    </Text>
                  ) : null}
                </View>

                {/* Warning / Helper Note */}
                <View style={styles.warningNote}>
                  <View style={styles.warningIconBox}>
                    <InfoCircleIcon size={16} color={P.twGray400} />
                  </View>
                  <Text style={styles.warningText}>
                    Editing any field sets this account back to Pending Verification until TOHFA Admin manually re-checks it.
                  </Text>
                </View>
              </View>
            </>
          )}
        </ScrollView>

        {/* Bottom Action Bar: ONLY visible in Edit Mode */}
        {isEditing && !loading && !loadError && (
          <View style={styles.bottomBar}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={handleCancel}
              disabled={saving}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Cancel editing"
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
              onPress={() => {
                void handleSave();
              }}
              disabled={saving}
              activeOpacity={0.88}
              accessibilityRole="button"
              accessibilityLabel="Save Changes"
              accessibilityState={{ disabled: saving }}
            >
              <CheckmarkIcon size={16} color={P.white} />
              <Text style={styles.saveBtnText}>Save Changes</Text>
            </TouchableOpacity>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fieldError: {
    color: P.red700,
    fontSize: typography.caption,
    marginTop: 6,
  },
  safeArea: {
    flex: 1,
    backgroundColor: P.white,
  },
  flexOne: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? 8 : 6,
    paddingBottom: 14,
    backgroundColor: P.white,
    borderBottomWidth: 1,
    borderBottomColor: P.twGray100,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  circleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  headerTitle: {
    flex: 1,
    fontSize: typography.title,
    fontWeight: '800',
    color: P.ink,
    letterSpacing: -0.3,
    marginLeft: 14,
  },
  headerPlaceholder: {
    width: 40,
    height: 40,
  },
  scrollContainer: {
    flex: 1,
    backgroundColor: P.white,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 36,
  },
  statusRow: {
    marginBottom: 18,
  },
  statusBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3.5,
    borderRadius: 6,
  },
  verifiedBadge: {
    backgroundColor: colors.brandGreenLight,
  },
  pendingBadge: {
    backgroundColor: P.twAmber100,
  },
  statusBadgeText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
  },
  verifiedBadgeText: {
    color: P.deepGreen,
  },
  pendingBadgeText: {
    color: P.twAmber800,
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
    letterSpacing: -0.1,
  },
  requiredStar: {
    color: P.twRed600,
    fontWeight: '700',
  },
  viewBox: {
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  viewBoxText: {
    fontSize: typography.body,
    fontWeight: '500',
    color: P.twGray900,
  },
  input: {
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    paddingHorizontal: 16,
    fontSize: typography.body,
    fontWeight: '500',
    color: P.twGray900,
  },
  inputFocused: {
    borderColor: P.twEmerald800,
    borderWidth: 1.5,
  },
  warningNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 6,
    paddingRight: 10,
  },
  warningIconBox: {
    marginRight: 7,
    marginTop: 1.5,
  },
  warningText: {
    flex: 1,
    fontSize: typography.bodySmall,
    lineHeight: 17,
    color: P.twGray500,
    fontWeight: '400',
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'android' ? 16 : 14,
    borderTopWidth: 1,
    borderTopColor: P.twGray100,
    backgroundColor: P.white,
    gap: 12,
  },
  cancelBtn: {
    flex: 1,
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: P.twGray300,
    backgroundColor: P.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGray800,
  },
  saveBtn: {
    flex: 1.6,
    height: 50,
    borderRadius: 14,
    backgroundColor: P.twEmerald800,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: P.twEmerald800,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  saveBtnDisabled: {
    opacity: 0.6,
  },
  circleBtnDisabled: {
    opacity: 0.45,
  },
  stateCard: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    gap: 10,
  },
  stateText: {
    fontSize: typography.body,
    color: P.twGray500,
    fontWeight: '500',
  },
  errorCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.twRed50,
    padding: 16,
    gap: 12,
  },
  errorTitle: {
    fontSize: typography.body,
    color: P.red700,
    fontWeight: '600',
  },
  retryBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: P.forestGreen,
  },
  retryBtnText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.white,
  },
  saveErrorBanner: {
    marginBottom: 14,
    borderRadius: 12,
    backgroundColor: P.twRed50,
    borderWidth: 1,
    borderColor: P.twGray200,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  saveErrorText: {
    fontSize: typography.bodySmall,
    color: P.red700,
    fontWeight: '600',
  },
  fieldHint: {
    fontSize: typography.caption,
    color: P.twGray500,
    marginTop: 2,
  },
  saveBtnText: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.white,
  },
});
