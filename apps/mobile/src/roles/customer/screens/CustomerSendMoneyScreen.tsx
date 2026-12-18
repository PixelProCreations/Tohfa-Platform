/**
 * "Send Money" (BR-150, BR-316; owner Figma designs 2026-12-17, six frames):
 *  1. empty form: From (TOHFA Wallet + real balance), Send to [Mobile Number | Wallet ID], the
 *     recipient field (contacts icon -> frame 2), Amount, Note, disabled Send Money;
 *  2. "Search person": the caller's own recent recipients from the API, filterable;
 *  3./4. filled: the recipient is looked up automatically (debounced) once the entry is complete,
 *     and shown on a green card; Send Money is enabled by the BR-316 rules (utils/sendMoney.ts);
 *  5. Confirm Transfer sheet: server quote (amount, fee, total) and the OTP sent to the caller's
 *     own mobile (hidden by default, eye toggle);
 *  6. Money Sent Successfully!: the real txnCode, IST date-time and balanceAfter.
 * Limits, fee and the OTP switch come from GET /wallets/me/transfers/config, never constants.
 * Vector icons only (BR-313: no pictures).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import type { Money } from '@tohfa/shared-types';
import { ApiError } from '../../../shell/api/client';
import { useWallet } from '../api/wallet';
import { mapProblem } from '../api/problem';
import {
  useLookupRecipient,
  useRecentRecipients,
  useRequestTransferOtp,
  useSendTransfer,
  useTransferConfig,
  type CreatedTransfer,
  type TransferOtpQuote,
} from '../api/transfers';
import { formatInr, formatIstDateTime, normalizeIndianMobile, sanitizeAmountText } from '../api/walletMoney';
import {
  avatarToneFor,
  buildTransferTarget,
  canSendMoney,
  checkSendAmount,
  filterRecipients,
  formatIndianMobile,
  initialsOf,
  lookupIdentifier,
  normalizeWalletCodeInput,
  recipientDetailLine,
  successMessage,
  toggleOtpVisibility,
  type AvatarTone,
  type RecentRecipient,
  type RecipientMode,
} from '../utils/sendMoney';
import { t } from '../../../i18n/customer';
import { customerColors, customerFonts, customerRadius, customerSpacing, customerType } from '../theme';

export interface CustomerSendMoneyScreenProps {
  onBack?: (() => void) | undefined;
  onNavigate?: ((screen: string, params?: Record<string, unknown>) => void) | undefined;
}

/** Wait after the last keystroke before looking a recipient up (UI timing, not a business rule). */
const LOOKUP_DEBOUNCE_MS = 350;

// ── Avatar tones (pastel fill + darker initials) ──────────────────────────────
// green / orange / blue are Field Guide status pairs; pink and teal have no Field Guide pair yet,
// so they use the customer palette swatches (pending design review, see theme/index.ts).
const TONE_COLORS: Record<AvatarTone, { bg: string; fg: string }> = {
  green: { bg: customerColors.status.success.bg, fg: customerColors.status.success.text },
  orange: { bg: customerColors.status.warning.bg, fg: customerColors.status.warning.text },
  pink: { bg: customerColors.palette.red.rose, fg: customerColors.palette.red.raspberry },
  blue: { bg: customerColors.status.info.bg, fg: customerColors.status.info.text },
  teal: { bg: customerColors.palette.blue.skyWash, fg: customerColors.palette.blue.teal },
};

// ── Vector icons ──────────────────────────────────────────────────────────────

type IconProps = { color?: string; size?: number };

const BackArrowIcon = ({ color = customerColors.heading, size = 18 }: IconProps) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M19 12H5M5 12L12 19M5 12L12 5" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

const WalletIcon = ({ color = customerColors.white, size = 20 }: IconProps) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x={3} y={6} width={18} height={14} rx={3} stroke={color} strokeWidth={1.8} />
    <Path d="M3 10h13a2 2 0 0 1 2 2v0a2 2 0 0 1-2 2H3" stroke={color} strokeWidth={1.8} />
    <Path d="M6 6l9-3 1 3" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
  </Svg>
);

const PhoneIcon = ({ color = customerColors.muted, size = 18 }: IconProps) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x={6} y={2} width={12} height={20} rx={2.5} stroke={color} strokeWidth={1.8} />
    <Path d="M10.5 18.5h3" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
  </Svg>
);

const ContactsIcon = ({ color = customerColors.primary, size = 20 }: IconProps) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x={4} y={2} width={16} height={20} rx={2.5} stroke={color} strokeWidth={1.8} />
    <Circle cx={12} cy={10} r={3} stroke={color} strokeWidth={1.8} />
    <Path d="M7.5 17.5c.8-2 2.5-3 4.5-3s3.7 1 4.5 3M2 7h2M2 12h2M2 17h2" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
  </Svg>
);

const ClearIcon = ({ color = customerColors.muted, size = 18 }: IconProps) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={1.6} />
    <Path d="M9 9l6 6M15 9l-6 6" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
  </Svg>
);

const SearchIcon = ({ color = customerColors.muted, size = 18 }: IconProps) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx={11} cy={11} r={7} stroke={color} strokeWidth={1.8} />
    <Path d="M20 20l-4-4" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
  </Svg>
);

const CheckCircleIcon = ({ size = 22 }: { size?: number }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx={12} cy={12} r={10} fill={customerColors.primary} />
    <Path d="M8 12.5l2.5 2.5 5.5-5.5" stroke={customerColors.white} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

const PaperPlaneIcon = ({ color = customerColors.white, size = 18 }: IconProps) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

const CloseIcon = ({ color = customerColors.muted, size = 14 }: IconProps) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M18 6L6 18M6 6l12 12" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

const LockIcon = ({ color = customerColors.heading, size = 16 }: IconProps) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x={4} y={10} width={16} height={11} rx={2.5} stroke={color} strokeWidth={1.8} />
    <Path d="M8 10V7a4 4 0 0 1 8 0v3" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
  </Svg>
);

const EyeIcon = ({ open, color = customerColors.muted, size = 18 }: IconProps & { open: boolean }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
    <Circle cx={12} cy={12} r={3} stroke={color} strokeWidth={1.8} />
    {open ? null : <Path d="M4 4l16 16" stroke={color} strokeWidth={1.8} strokeLinecap="round" />}
  </Svg>
);

const ReceiptIcon = ({ color = customerColors.primary, size = 16 }: IconProps) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" stroke={color} strokeWidth={1.8} />
    <Path d="M14 2v6h6M16 13H8M16 17H8" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
  </Svg>
);

const CalendarIcon = ({ color = customerColors.primary, size = 16 }: IconProps) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x={3} y={4} width={18} height={18} rx={2} stroke={color} strokeWidth={1.8} />
    <Path d="M16 2v4M8 2v4M3 10h18" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
  </Svg>
);

const SuccessPlane = () => (
  <View style={styles.successIconCircle}>
    <PaperPlaneIcon color={customerColors.primary} size={34} />
  </View>
);

// ── Error mapping ─────────────────────────────────────────────────────────────

interface SendProblem {
  message: string;
  /** Shortfall (Money string) when the wallet is too low -> offer "Add money". */
  shortfall?: string | undefined;
  waitSeconds?: number | undefined;
  code?: string | undefined;
}

function describeProblem(err: unknown, mode: RecipientMode): SendProblem | null {
  const p = mapProblem(err);
  if (p.silent) return null;
  if (err instanceof ApiError) {
    if (err.status === 404) {
      return { message: t(mode === 'wallet' ? 'customer.wallet.send.error.noWallet' : 'customer.wallet.send.error.noAccount'), code: 'NOT_FOUND' };
    }
    if (err.is('WALLET_INSUFFICIENT')) return { message: p.message, shortfall: err.walletShortfall?.shortfall, code: err.code };
    if (err.is('WALLET_TRANSFER_LIMIT_EXCEEDED') && err.detail) return { message: err.detail, code: err.code };
    if (p.action === 'wait' && p.retryAfterSeconds !== null) {
      return { message: p.message, waitSeconds: p.retryAfterSeconds, code: err.code };
    }
    return { message: p.message, code: err.code };
  }
  return { message: p.message };
}

// ── Recipient state ───────────────────────────────────────────────────────────

interface ResolvedRecipient {
  mode: RecipientMode;
  displayName: string;
  /** E.164 the user typed or picked (mobile mode), never one returned by lookup. */
  mobile?: string | undefined;
  walletCode?: string | undefined;
}

const Avatar = ({ name, tone, large }: { name: string; tone: AvatarTone; large?: boolean }) => (
  <View style={[large ? styles.avatarTile : styles.avatarCircle, { backgroundColor: TONE_COLORS[tone].bg }]}>
    <Text style={[styles.avatarText, { color: TONE_COLORS[tone].fg }]}>{initialsOf(name)}</Text>
  </View>
);

const RecipientCard = ({ r }: { r: ResolvedRecipient }) => {
  const line = recipientDetailLine(r);
  return (
    <View style={styles.recipientCard}>
      <Avatar name={r.displayName} tone="green" large />
      <View style={styles.flex1}>
        <Text style={styles.recipientName}>{r.displayName}</Text>
        <Text style={styles.recipientDetail}>{'text' in line ? line.text : t(line.key, line.params)}</Text>
      </View>
      <CheckCircleIcon size={22} />
    </View>
  );
};

export const CustomerSendMoneyScreen: React.FC<CustomerSendMoneyScreenProps> = ({ onBack, onNavigate }) => {
  const insets = useSafeAreaInsets();
  const headerTopPadding = insets.top > 0
    ? insets.top + customerSpacing.sm
    : (Platform.OS === 'android' ? (StatusBar.currentHeight ?? customerSpacing.xxl) + customerSpacing.md : customerSpacing.base);

  const walletQuery = useWallet();
  const balance = walletQuery.data?.balance ?? null;
  const configQuery = useTransferConfig();
  const config = configQuery.data ?? null;
  const lookup = useLookupRecipient();
  const otpRequest = useRequestTransferOtp();
  const send = useSendTransfer();

  const [mode, setMode] = useState<RecipientMode>('mobile');
  const [recipientInput, setRecipientInput] = useState<string>('');
  const [recipient, setRecipient] = useState<ResolvedRecipient | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [waitSeconds, setWaitSeconds] = useState<number>(0);
  const [amountInput, setAmountInput] = useState<string>('');
  const [noteInput, setNoteInput] = useState<string>('');
  const [sendError, setSendError] = useState<SendProblem | null>(null);

  const [showSearch, setShowSearch] = useState<boolean>(false);
  const [searchText, setSearchText] = useState<string>('');
  const people = useRecentRecipients(showSearch);

  const [quote, setQuote] = useState<(TransferOtpQuote & { key: string }) | null>(null);
  const [sheetOpen, setSheetOpen] = useState<boolean>(false);
  const [otpCode, setOtpCode] = useState<string>('');
  const [otpSecure, setOtpSecure] = useState<boolean>(true);
  const [now, setNow] = useState<number>(Date.now());
  const [done, setDone] = useState<{ created: CreatedTransfer; recipient: ResolvedRecipient } | null>(null);

  /** The identifier the latest lookup was started for; older answers are ignored. */
  const lookupFor = useRef<string>('');

  useEffect(() => {
    if (waitSeconds <= 0) return undefined;
    const id = setInterval(() => setWaitSeconds((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [waitSeconds > 0]);

  // Resend countdown while the confirm sheet is open.
  useEffect(() => {
    if (!sheetOpen) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [sheetOpen]);

  const identifier = lookupIdentifier(mode, recipientInput);
  const identifierKey = identifier === null ? '' : 'mobile' in identifier ? identifier.mobile : identifier.walletCode;

  // Frames 3/4: look the recipient up by itself once the entry is complete (debounced).
  useEffect(() => {
    if (identifier === null || waitSeconds > 0) return undefined;
    if (recipient !== null && (recipient.mobile === identifierKey || recipient.walletCode === identifierKey)) return undefined;
    const key = identifierKey;
    const timer = setTimeout(() => {
      lookupFor.current = key;
      setLookupError(null);
      lookup
        .mutateAsync(identifier)
        .then((found) => {
          if (lookupFor.current !== key) return;
          setRecipient({
            mode,
            displayName: found.displayName,
            mobile: 'mobile' in identifier ? identifier.mobile : undefined,
            walletCode: 'walletCode' in identifier ? identifier.walletCode : undefined,
          });
          if ('mobile' in identifier) setRecipientInput(formatIndianMobile(identifier.mobile));
        })
        .catch((err: unknown) => {
          if (lookupFor.current !== key) return;
          const problem = describeProblem(err, mode);
          if (problem === null) return;
          setLookupError(problem.message);
          if (problem.waitSeconds !== undefined) setWaitSeconds(problem.waitSeconds);
        });
    }, LOOKUP_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [identifierKey, mode, waitSeconds > 0]);

  const amountCheck = checkSendAmount(amountInput, config, balance);
  const target = recipient === null ? null : buildTransferTarget(recipient);
  const busy = otpRequest.isPending || send.isPending;
  const canSend = canSendMoney({ recipientResolved: target !== null, amount: amountCheck, busy });
  const fingerprint = target === null || !amountCheck.ok ? '' : `${JSON.stringify(target)}|${amountCheck.amount}`;

  const amountHint = (() => {
    if (amountCheck.ok || amountInput.trim() === '' || config === null) return null;
    if (amountCheck.reason === 'below_min') return t('customer.wallet.send.error.belowMin', { amount: formatInr(config.minAmount) });
    if (amountCheck.reason === 'above_max') return t('customer.wallet.send.error.aboveMax', { amount: formatInr(config.maxPerTxn) });
    if (amountCheck.reason === 'exceeds_balance') return t('customer.wallet.send.error.exceedsBalance');
    return null;
  })();

  const resetRecipient = () => {
    lookupFor.current = '';
    setRecipient(null);
    setLookupError(null);
    setSendError(null);
  };

  const switchMode = (next: RecipientMode) => {
    if (next === mode) return;
    setMode(next);
    setRecipientInput('');
    resetRecipient();
  };

  const pickPerson = (p: RecentRecipient) => {
    lookupFor.current = '';
    setRecipient({ mode, displayName: p.displayName, mobile: p.mobile, walletCode: p.walletCode });
    setRecipientInput(mode === 'mobile' ? formatIndianMobile(p.mobile) : p.walletCode);
    setLookupError(null);
    setSendError(null);
    setShowSearch(false);
    setSearchText('');
  };

  /** Frame 5: get the server quote (and the OTP) for exactly this recipient and amount. */
  const requestQuote = async (): Promise<boolean> => {
    if (target === null || !amountCheck.ok) return false;
    try {
      const q = await otpRequest.mutateAsync({ target, amount: amountCheck.amount });
      setQuote({ ...q, key: fingerprint });
      // The mock SMS transport (dev only) returns the code in the reply, so the field is pre-filled like the
      // login OTP screen does; a real SMS transport never sends `_mockCode`, and the field starts empty.
      setOtpCode(q._mockCode !== undefined && /^\d{4,8}$/.test(q._mockCode) ? q._mockCode : '');
      setNow(Date.now());
      return true;
    } catch (err) {
      const problem = describeProblem(err, mode);
      if (problem !== null) setSendError(problem);
      return false;
    }
  };

  const openConfirm = async () => {
    if (!canSend) return;
    setSendError(null);
    const stillValid = quote !== null && quote.key === fingerprint
      && (quote.expiresAt === null || Date.parse(quote.expiresAt) > Date.now());
    if (stillValid || (await requestQuote())) setSheetOpen(true);
  };

  const handleConfirmTransfer = async () => {
    if (target === null || !amountCheck.ok || quote === null) return;
    setSendError(null);
    if (quote.otpRequired && otpCode.trim() === '') {
      setSendError({ message: t('customer.wallet.send.otp.required') });
      return;
    }
    try {
      const created = await send.mutateAsync({
        target,
        amount: amountCheck.amount,
        note: noteInput,
        otp: quote.otpRequired && quote.challengeId !== null ? { challengeId: quote.challengeId, code: otpCode.trim() } : undefined,
      });
      setSheetOpen(false);
      setQuote(null);
      setOtpCode('');
      setDone({ created, recipient: recipient! });
    } catch (err) {
      const problem = describeProblem(err, mode);
      if (problem === null) return;
      setSendError(problem);
      // A spent, expired or locked code cannot be retried: the user needs a new one.
      if (problem.code === 'OTP_EXPIRED' || problem.code === 'OTP_LOCKED') setOtpCode('');
      // Problems only an edit can fix (limits, self, unknown recipient) close the sheet.
      const keepSheet = problem.code !== undefined && problem.code.startsWith('OTP_');
      if (!keepSheet && problem.shortfall === undefined) {
        setSheetOpen(false);
        setQuote(null);
      }
    }
  };

  const handleCloseSuccess = () => {
    setDone(null);
    onBack?.();
  };

  const resendInSeconds = quote?.resendAvailableAt ? Math.max(0, Math.ceil((Date.parse(quote.resendAvailableAt) - now) / 1000)) : 0;
  const filteredPeople = useMemo(() => filterRecipients(people.data?.items ?? [], searchText), [people.data, searchText]);
  const noteMax = config?.noteMaxLength;
  const success = done === null ? null : successMessage(
    { amount: done.created.amount as Money, displayName: done.created.counterparty.displayName },
    done.recipient,
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      {/* ── HEADER ──────────────────────────────────────────────────────────── */}
      <View style={[styles.headerRow, { paddingTop: headerTopPadding }]}>
        <TouchableOpacity activeOpacity={0.7} onPress={onBack} style={styles.circleIconButton} accessibilityLabel={t('customer.wallet.back')}>
          <BackArrowIcon />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('customer.wallet.sendMoney')}</Text>
      </View>

      <ScrollView style={styles.flex1} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {/* ── FROM ────────────────────────────────────────────────────────── */}
        <Text style={styles.sectionLabel}>{t('customer.wallet.send.from')}</Text>
        <View style={styles.card}>
          <View style={styles.walletIconBox}>
            <WalletIcon />
          </View>
          <View style={styles.flex1}>
            <Text style={styles.cardTitle}>{t('customer.wallet.send.walletName')}</Text>
            <Text style={styles.cardSubtitle}>{t('customer.wallet.send.balance', { amount: formatInr(balance) })}</Text>
          </View>
        </View>

        {/* ── SEND TO (segmented) ─────────────────────────────────────────── */}
        <Text style={[styles.sectionLabel, styles.gapTop]}>{t('customer.wallet.send.sendTo')}</Text>
        <View style={styles.segmentRow}>
          {(['mobile', 'wallet'] as const).map((m) => {
            const active = mode === m;
            const color = active ? customerColors.primary : customerColors.muted;
            return (
              <TouchableOpacity
                key={m}
                activeOpacity={0.8}
                onPress={() => switchMode(m)}
                style={[styles.segment, active && styles.segmentActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={t(m === 'mobile' ? 'customer.wallet.send.mode.mobile' : 'customer.wallet.send.mode.wallet')}
              >
                {m === 'mobile' ? <PhoneIcon color={color} /> : <WalletIcon color={color} size={18} />}
                <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                  {t(m === 'mobile' ? 'customer.wallet.send.mode.mobile' : 'customer.wallet.send.mode.wallet')}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* ── RECIPIENT FIELD ─────────────────────────────────────────────── */}
        <Text style={[styles.fieldLabel, styles.gapTop]}>
          {t(mode === 'mobile' ? 'customer.wallet.send.mobileLabel' : 'customer.wallet.send.walletIdLabel')}
        </Text>
        <View style={styles.underlineRow}>
          {mode === 'mobile' ? <PhoneIcon /> : <WalletIcon color={customerColors.muted} size={18} />}
          <TextInput
            style={styles.lineInput}
            value={recipientInput}
            placeholder={t(mode === 'mobile' ? 'customer.wallet.send.mobilePlaceholder' : 'customer.wallet.send.walletIdPlaceholder')}
            placeholderTextColor={customerColors.placeholder}
            keyboardType={mode === 'mobile' ? 'phone-pad' : 'default'}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={mode === 'mobile' ? 16 : 14}
            accessibilityLabel={t(mode === 'mobile' ? 'customer.wallet.send.mobileA11y' : 'customer.wallet.send.walletIdA11y')}
            onChangeText={(text) => {
              setRecipientInput(mode === 'mobile' ? text : normalizeWalletCodeInput(text));
              resetRecipient();
            }}
          />
          {lookup.isPending ? <ActivityIndicator accessibilityLabel={t('customer.wallet.send.checkingA11y')} /> : null}
          {mode === 'wallet' && recipientInput !== '' ? (
            <TouchableOpacity
              onPress={() => {
                setRecipientInput('');
                resetRecipient();
              }}
              style={styles.iconButton}
              accessibilityLabel={t('customer.wallet.send.clearA11y')}
            >
              <ClearIcon />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity onPress={() => setShowSearch(true)} style={styles.iconButton} accessibilityLabel={t('customer.wallet.send.contactsA11y')}>
              <ContactsIcon />
            </TouchableOpacity>
          )}
        </View>
        {lookupError !== null ? (
          <Text style={styles.errorText} accessibilityRole="alert">
            {waitSeconds > 0 ? `${lookupError} (${waitSeconds}s)` : lookupError}
          </Text>
        ) : mode === 'mobile' && recipientInput.replace(/\D/g, '').length >= 10 && normalizeIndianMobile(recipientInput) === null ? (
          <Text style={styles.errorText}>{t('customer.wallet.send.error.invalidMobile')}</Text>
        ) : mode === 'wallet' && recipientInput.length === 14 && identifier === null ? (
          <Text style={styles.errorText}>{t('customer.wallet.send.error.invalidWalletId')}</Text>
        ) : null}

        {recipient !== null ? <RecipientCard r={recipient} /> : null}

        {/* ── AMOUNT ──────────────────────────────────────────────────────── */}
        <Text style={[styles.fieldLabel, styles.gapTopLarge]}>{t('customer.wallet.topup.amountLabel')}</Text>
        <View style={styles.amountRow}>
          <Text style={styles.rupee}>₹</Text>
          <TextInput
            style={styles.amountInput}
            value={amountInput}
            onChangeText={(text) => {
              setAmountInput(sanitizeAmountText(text));
              setSendError(null);
            }}
            keyboardType="decimal-pad"
            placeholder="0.00"
            placeholderTextColor={customerColors.placeholder}
            accessibilityLabel={t('customer.wallet.topup.amountLabel')}
          />
        </View>
        {amountHint !== null ? <Text style={styles.errorText}>{amountHint}</Text> : null}

        {/* ── NOTE ────────────────────────────────────────────────────────── */}
        <Text style={[styles.fieldLabel, styles.gapTopLarge]}>{t('customer.wallet.send.noteLabel')}</Text>
        <View style={styles.underlineRow}>
          <TextInput
            style={styles.lineInput}
            placeholder={t('customer.wallet.send.notePlaceholder')}
            placeholderTextColor={customerColors.placeholder}
            value={noteInput}
            onChangeText={(text) => {
              setNoteInput(text);
              setSendError(null);
            }}
            {...(noteMax !== undefined ? { maxLength: noteMax } : {})}
            accessibilityLabel={t('customer.wallet.send.noteA11y')}
          />
          {noteMax !== undefined ? <Text style={styles.counter}>{`${noteInput.length}/${noteMax}`}</Text> : null}
        </View>

        {sendError !== null && !sheetOpen ? (
          <View style={styles.gapTopSmall} accessibilityRole="alert">
            <Text style={styles.errorText}>{sendError.message}</Text>
            {sendError.shortfall !== undefined ? (
              <TouchableOpacity onPress={() => onNavigate?.('Topup', { shortfall: sendError.shortfall })} accessibilityLabel={t('customer.wallet.send.addMoney')}>
                <Text style={styles.linkText}>{t('customer.wallet.send.addMoney')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
        {configQuery.isError ? <Text style={styles.errorText}>{mapProblem(configQuery.error).message}</Text> : null}

        {/* ── SEND MONEY ──────────────────────────────────────────────────── */}
        <TouchableOpacity
          activeOpacity={0.8}
          disabled={!canSend}
          onPress={() => void openConfirm()}
          style={[styles.primaryButton, !canSend && styles.primaryButtonDisabled]}
          accessibilityLabel={t('customer.wallet.sendMoney')}
          accessibilityState={{ disabled: !canSend }}
        >
          {otpRequest.isPending ? (
            <ActivityIndicator color={customerColors.white} />
          ) : (
            <>
              <PaperPlaneIcon color={canSend ? customerColors.white : customerColors.disabledText} />
              <Text style={[styles.primaryButtonText, !canSend && styles.primaryButtonTextDisabled]}>{t('customer.wallet.sendMoney')}</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>

      {/* ── FRAME 2: SEARCH PERSON ──────────────────────────────────────────── */}
      <Modal visible={showSearch} animationType="slide" onRequestClose={() => setShowSearch(false)}>
        <View style={styles.container}>
          <View style={[styles.headerRow, { paddingTop: headerTopPadding }]}>
            <TouchableOpacity activeOpacity={0.7} onPress={() => setShowSearch(false)} style={styles.circleIconButton} accessibilityLabel={t('customer.wallet.back')}>
              <BackArrowIcon />
            </TouchableOpacity>
            <View style={styles.searchField}>
              <SearchIcon />
              <TextInput
                style={styles.lineInput}
                value={searchText}
                onChangeText={setSearchText}
                placeholder={t('customer.wallet.send.search.placeholder')}
                placeholderTextColor={customerColors.placeholder}
                autoCorrect={false}
                accessibilityLabel={t('customer.wallet.send.search.placeholder')}
              />
              <ContactsIcon size={18} />
            </View>
          </View>
          <ScrollView style={styles.flex1} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.searchSection}>{t('customer.wallet.send.search.section')}</Text>
            {people.isLoading ? (
              <ActivityIndicator />
            ) : people.isError ? (
              <TouchableOpacity onPress={() => void people.refetch()} accessibilityLabel={t('customer.wallet.send.search.loadError')}>
                <Text style={styles.linkText}>{t('customer.wallet.send.search.loadError')}</Text>
              </TouchableOpacity>
            ) : filteredPeople.length === 0 ? (
              <Text style={styles.emptyText}>
                {t((people.data?.items.length ?? 0) === 0 ? 'customer.wallet.send.search.empty' : 'customer.wallet.send.search.noMatch')}
              </Text>
            ) : (
              filteredPeople.map((p, i) => (
                <TouchableOpacity key={p.walletCode} activeOpacity={0.7} onPress={() => pickPerson(p)} style={styles.personRow} accessibilityLabel={p.displayName}>
                  <Avatar name={p.displayName} tone={avatarToneFor(i)} />
                  <View style={styles.flex1}>
                    <Text style={styles.personName}>{p.displayName}</Text>
                    <Text style={styles.personMobile}>{formatIndianMobile(p.mobile)}</Text>
                  </View>
                </TouchableOpacity>
              ))
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* ── FRAME 5: CONFIRM TRANSFER ───────────────────────────────────────── */}
      <Modal visible={sheetOpen} animationType="slide" transparent={true} onRequestClose={() => setSheetOpen(false)}>
        <View style={styles.sheetBackdrop}>
          <View style={styles.sheet}>
            <TouchableOpacity activeOpacity={0.7} onPress={() => setSheetOpen(false)} style={styles.modalClose} accessibilityLabel={t('customer.wallet.close')}>
              <CloseIcon />
            </TouchableOpacity>
            <ScrollView keyboardShouldPersistTaps="handled">
              {recipient !== null ? <RecipientCard r={recipient} /> : null}
              <View style={styles.dashed} />
              <Text style={styles.sheetHeading}>{t('customer.wallet.send.paymentDetails')}</Text>
              {quote !== null ? (
                <>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>{t('customer.wallet.topup.amountLabel')}</Text>
                    <Text style={styles.detailValue}>{formatInr(quote.amount)}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>{t('customer.wallet.send.fee')}</Text>
                    <Text style={styles.detailValue}>{formatInr(quote.fee)}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.totalLabel}>{t('customer.wallet.send.totalPayable')}</Text>
                    <Text style={styles.totalLabel}>{formatInr(quote.total)}</Text>
                  </View>
                </>
              ) : null}

              {quote?.otpRequired ? (
                <>
                  <View style={styles.dashed} />
                  <View style={styles.otpTitleRow}>
                    <LockIcon />
                    <Text style={styles.otpTitle}>{t('customer.wallet.send.otp.title')}</Text>
                  </View>
                  <Text style={styles.otpHelper}>{t('customer.wallet.send.otp.helper')}</Text>
                  <View style={styles.otpField}>
                    <PhoneIcon />
                    <TextInput
                      style={styles.lineInput}
                      value={otpCode}
                      onChangeText={(text) => {
                        setOtpCode(text.replace(/\D/g, '').slice(0, 8));
                        setSendError(null);
                      }}
                      placeholder={t('customer.wallet.send.otp.placeholder')}
                      placeholderTextColor={customerColors.placeholder}
                      keyboardType="number-pad"
                      secureTextEntry={otpSecure}
                      textContentType="oneTimeCode"
                      autoComplete="sms-otp"
                      accessibilityLabel={t('customer.wallet.send.otp.placeholder')}
                    />
                    <TouchableOpacity
                      onPress={() => setOtpSecure(toggleOtpVisibility)}
                      style={styles.iconButton}
                      accessibilityLabel={t(otpSecure ? 'customer.wallet.send.otp.show' : 'customer.wallet.send.otp.hide')}
                    >
                      <EyeIcon open={!otpSecure} />
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    disabled={resendInSeconds > 0 || otpRequest.isPending}
                    onPress={() => void requestQuote()}
                    accessibilityLabel={t('customer.wallet.send.otp.resend')}
                  >
                    <Text style={[styles.resendText, resendInSeconds > 0 && styles.resendTextDisabled]}>
                      {resendInSeconds > 0
                        ? t('customer.wallet.send.otp.resendIn', { seconds: String(resendInSeconds) })
                        : t('customer.wallet.send.otp.resend')}
                    </Text>
                  </TouchableOpacity>
                </>
              ) : null}

              {sendError !== null ? (
                <View style={styles.gapTopSmall} accessibilityRole="alert">
                  <Text style={styles.errorText}>{sendError.message}</Text>
                  {sendError.shortfall !== undefined ? (
                    <TouchableOpacity
                      onPress={() => {
                        setSheetOpen(false);
                        onNavigate?.('Topup', { shortfall: sendError.shortfall });
                      }}
                      accessibilityLabel={t('customer.wallet.send.addMoney')}
                    >
                      <Text style={styles.linkText}>{t('customer.wallet.send.addMoney')}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}

              <TouchableOpacity
                activeOpacity={0.8}
                disabled={send.isPending}
                onPress={() => void handleConfirmTransfer()}
                style={styles.confirmButton}
                accessibilityLabel={t('customer.wallet.send.confirm')}
              >
                {send.isPending ? <ActivityIndicator color={customerColors.white} /> : <Text style={styles.primaryButtonText}>{t('customer.wallet.send.confirm')}</Text>}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ── FRAME 6: MONEY SENT SUCCESSFULLY ────────────────────────────────── */}
      <Modal visible={done !== null} animationType="fade" transparent={true} onRequestClose={handleCloseSuccess}>
        <View style={styles.centerBackdrop}>
          <View style={styles.successCard}>
            <TouchableOpacity activeOpacity={0.7} onPress={handleCloseSuccess} style={styles.modalClose} accessibilityLabel={t('customer.wallet.close')}>
              <CloseIcon />
            </TouchableOpacity>
            <SuccessPlane />
            <Text style={styles.successTitle}>{t('customer.wallet.send.successTitle')}</Text>
            {done !== null && success !== null ? (
              <>
                <Text style={styles.successBody}>
                  {t('customer.wallet.send.sentToLine', { amount: success.amount })}
                  {'\n'}
                  <Text style={styles.successName}>{success.name}</Text>
                  {success.contact !== '' ? `\n(${success.contact}).` : null}
                </Text>
                <View style={styles.detailsCard}>
                  <View style={styles.summaryRow}>
                    <View style={styles.summaryLeft}>
                      <ReceiptIcon />
                      <Text style={styles.detailLabel}>{t('customer.wallet.result.transactionId')}</Text>
                    </View>
                    <Text style={styles.summaryValueBold}>{done.created.txnCode}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <View style={styles.summaryLeft}>
                      <CalendarIcon />
                      <Text style={styles.detailLabel}>{t('customer.wallet.send.dateTime')}</Text>
                    </View>
                    <Text style={styles.detailValue}>{formatIstDateTime(done.created.createdAt)}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <View style={styles.summaryLeft}>
                      <WalletIcon color={customerColors.primary} size={16} />
                      <Text style={styles.detailLabel}>{t('customer.wallet.send.updatedBalance')}</Text>
                    </View>
                    <Text style={styles.summaryValueBold}>{formatInr(done.created.balanceAfter)}</Text>
                  </View>
                </View>
              </>
            ) : null}
            <TouchableOpacity activeOpacity={0.8} onPress={handleCloseSuccess} style={styles.outlineButton} accessibilityLabel={t('customer.wallet.send.closeSuccessA11y')}>
              <Text style={styles.outlineButtonText}>{t('customer.wallet.close')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const AVATAR_SIZE = customerSpacing[48] - customerSpacing.xs * 2;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: customerColors.canvas },
  flex1: { flex: 1 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: customerSpacing.base,
    paddingBottom: customerSpacing.md,
    gap: customerSpacing.md,
    backgroundColor: customerColors.canvas,
  },
  circleIconButton: {
    width: customerSpacing[32] + customerSpacing.xs,
    height: customerSpacing[32] + customerSpacing.xs,
    borderRadius: customerRadius.full,
    borderWidth: 1,
    borderColor: customerColors.borderDecorative,
    backgroundColor: customerColors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { ...customerType.title, fontFamily: customerFonts.editorial, fontWeight: '400', color: customerColors.heading },
  scrollContent: { paddingHorizontal: customerSpacing.lg, paddingTop: customerSpacing.sm, paddingBottom: customerSpacing.xxl + customerSpacing.base },
  sectionLabel: { ...customerType.support, fontWeight: '700', color: customerColors.heading, marginBottom: customerSpacing.sm },
  fieldLabel: { ...customerType.support, color: customerColors.muted, marginBottom: customerSpacing.xs },
  gapTop: { marginTop: customerSpacing.lg },
  gapTopLarge: { marginTop: customerSpacing.xl },
  gapTopSmall: { marginTop: customerSpacing.md },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: customerSpacing.md,
    backgroundColor: customerColors.card,
    borderRadius: customerRadius.card,
    borderWidth: 1,
    borderColor: customerColors.borderDecorative,
    padding: customerSpacing.md,
  },
  walletIconBox: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: customerRadius.input,
    backgroundColor: customerColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { ...customerType.support, fontWeight: '700', color: customerColors.heading },
  cardSubtitle: { ...customerType.meta, fontWeight: '400', color: customerColors.muted },
  segmentRow: { flexDirection: 'row', gap: customerSpacing.md },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: customerSpacing.sm,
    paddingVertical: customerSpacing.md,
    borderRadius: customerRadius.input,
    borderWidth: 1,
    borderColor: customerColors.borderDecorative,
    backgroundColor: customerColors.white,
  },
  segmentActive: { borderColor: customerColors.primary, backgroundColor: customerColors.selected },
  segmentText: { ...customerType.support, color: customerColors.muted },
  segmentTextActive: { color: customerColors.primary, fontWeight: '700' },
  underlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: customerSpacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: customerColors.borderDecorative,
    paddingVertical: customerSpacing.xs,
  },
  lineInput: { flex: 1, ...customerType.support, color: customerColors.body, paddingVertical: customerSpacing.xs },
  iconButton: { padding: customerSpacing.xs },
  counter: { ...customerType.meta, fontWeight: '400', color: customerColors.muted },
  errorText: { ...customerType.meta, fontWeight: '400', color: customerColors.error, marginTop: customerSpacing.xs },
  linkText: { ...customerType.support, fontWeight: '700', color: customerColors.primary, marginTop: customerSpacing.xs },
  recipientCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: customerSpacing.md,
    backgroundColor: customerColors.selected,
    borderRadius: customerRadius.card,
    borderWidth: 1,
    borderColor: customerColors.status.success.border,
    padding: customerSpacing.md,
    marginTop: customerSpacing.md,
  },
  avatarTile: { width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: customerRadius.input, alignItems: 'center', justifyContent: 'center' },
  avatarCircle: { width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: customerRadius.full, alignItems: 'center', justifyContent: 'center' },
  avatarText: { ...customerType.support, fontWeight: '700' },
  recipientName: { ...customerType.support, fontWeight: '700', color: customerColors.heading },
  recipientDetail: { ...customerType.meta, fontWeight: '400', color: customerColors.muted },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: customerSpacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: customerColors.borderDecorative,
  },
  rupee: { ...customerType.title, color: customerColors.heading },
  amountInput: { flex: 1, ...customerType.title, color: customerColors.heading, paddingVertical: customerSpacing.xs },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: customerSpacing.sm,
    height: customerSpacing[48],
    borderRadius: customerRadius.action,
    backgroundColor: customerColors.primaryPressed,
    marginTop: customerSpacing.xxl,
  },
  primaryButtonDisabled: { backgroundColor: customerColors.surfaceDisabled },
  primaryButtonText: { ...customerType.control, color: customerColors.white },
  primaryButtonTextDisabled: { color: customerColors.disabledText },
  searchField: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: customerSpacing.sm,
    backgroundColor: customerColors.white,
    borderRadius: customerRadius.action,
    borderWidth: 1,
    borderColor: customerColors.borderDecorative,
    paddingHorizontal: customerSpacing.md,
  },
  searchSection: { ...customerType.support, fontWeight: '700', color: customerColors.heading, marginBottom: customerSpacing.sm },
  emptyText: { ...customerType.support, color: customerColors.muted, textAlign: 'center', marginTop: customerSpacing.xl },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: customerSpacing.md,
    paddingVertical: customerSpacing.md,
    borderBottomWidth: 1,
    borderBottomColor: customerColors.divider,
  },
  personName: { ...customerType.support, fontWeight: '700', color: customerColors.heading },
  personMobile: { ...customerType.meta, fontWeight: '400', color: customerColors.muted },
  sheetBackdrop: { flex: 1, backgroundColor: customerColors.overlay.scrim50, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '90%',
    backgroundColor: customerColors.white,
    borderTopLeftRadius: customerRadius.sheet,
    borderTopRightRadius: customerRadius.sheet,
    padding: customerSpacing.lg,
    paddingTop: customerSpacing.xxl + customerSpacing.sm,
  },
  modalClose: {
    position: 'absolute',
    top: customerSpacing.md,
    right: customerSpacing.md,
    width: customerSpacing[32] - customerSpacing.xs,
    height: customerSpacing[32] - customerSpacing.xs,
    borderRadius: customerRadius.full,
    backgroundColor: customerColors.neutral.neutral100,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  dashed: {
    borderBottomWidth: 1,
    borderStyle: 'dashed',
    borderBottomColor: customerColors.borderControl,
    marginVertical: customerSpacing.base,
  },
  sheetHeading: { ...customerType.section, fontFamily: customerFonts.editorial, fontWeight: '400', color: customerColors.heading, marginBottom: customerSpacing.sm },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: customerSpacing.xs },
  detailLabel: { ...customerType.support, color: customerColors.muted },
  detailValue: { ...customerType.support, color: customerColors.body },
  totalLabel: { ...customerType.support, fontWeight: '700', color: customerColors.heading },
  otpTitleRow: { flexDirection: 'row', alignItems: 'center', gap: customerSpacing.sm },
  otpTitle: { ...customerType.support, fontWeight: '700', color: customerColors.heading },
  otpHelper: { ...customerType.meta, fontWeight: '400', color: customerColors.muted, marginTop: customerSpacing.xs, marginBottom: customerSpacing.md },
  otpField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: customerSpacing.sm,
    borderWidth: 1,
    borderColor: customerColors.borderDecorative,
    borderRadius: customerRadius.input,
    paddingHorizontal: customerSpacing.md,
  },
  resendText: { ...customerType.meta, color: customerColors.primary, textAlign: 'right', marginTop: customerSpacing.sm },
  resendTextDisabled: { color: customerColors.muted },
  confirmButton: {
    alignItems: 'center',
    justifyContent: 'center',
    height: customerSpacing[48],
    borderRadius: customerRadius.action,
    backgroundColor: customerColors.primary,
    marginTop: customerSpacing.lg,
  },
  centerBackdrop: { flex: 1, backgroundColor: customerColors.overlay.scrim50, alignItems: 'center', justifyContent: 'center', padding: customerSpacing.lg },
  successCard: {
    width: '100%',
    backgroundColor: customerColors.white,
    borderRadius: customerRadius.card,
    padding: customerSpacing.xl,
    alignItems: 'center',
  },
  successIconCircle: {
    width: customerSpacing[64] + customerSpacing.base,
    height: customerSpacing[64] + customerSpacing.base,
    borderRadius: customerRadius.full,
    backgroundColor: customerColors.selected,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: customerSpacing.md,
  },
  successTitle: { ...customerType.section, fontFamily: customerFonts.editorial, fontWeight: '400', color: customerColors.heading, textAlign: 'center' },
  successBody: { ...customerType.support, color: customerColors.muted, textAlign: 'center', marginTop: customerSpacing.sm },
  successName: { fontWeight: '700', color: customerColors.heading },
  detailsCard: {
    width: '100%',
    backgroundColor: customerColors.neutral.neutral50,
    borderRadius: customerRadius.input,
    padding: customerSpacing.md,
    gap: customerSpacing.sm,
    marginTop: customerSpacing.base,
  },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  summaryLeft: { flexDirection: 'row', alignItems: 'center', gap: customerSpacing.sm },
  summaryValueBold: { ...customerType.support, fontWeight: '700', color: customerColors.heading },
  outlineButton: {
    width: '100%',
    height: customerSpacing[48] - customerSpacing.xs,
    borderRadius: customerRadius.action,
    borderWidth: 1,
    borderColor: customerColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: customerSpacing.lg,
  },
  outlineButtonText: { ...customerType.control, color: customerColors.primary },
});
