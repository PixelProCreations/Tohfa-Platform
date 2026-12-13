import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import {
  DocumentPreviewButton,
  ErrorState,
  Icon,
  Skeleton,
  EmptyState,
  appAlert,
  useDocumentPreview,
} from '@tohfa/mobile-ui';
import type { deriveFarmRatingView } from '../../../api/farmer';
import { maskAadhaar } from '../../../api/farmer';
import type { FarmerAuditSummary } from '../../../api/audits';
import { getMyDocuments } from '../../../api/farmerDocuments';
import {
  getMyUpiPreference,
  listMyBankAccounts,
  type FarmerBankAccount,
  type FarmerUpiPreference,
} from '../../../api/payoutDestinations';
import type { SoilTestRecord } from '../../../api/soil';
import { formatMoneyAmount, getMyWalletTransactions } from '../../../api/wallet';
import { LOCALES, setLocale, t, type Locale } from '../../../../../i18n/farmer';
import { colors, authPalette as P } from '../../../theme';
import {
  farmerDocumentViewerLabels,
  isFarmerNotFound,
  previewFailureKey,
} from '../../../utils/documentPreview';
import type { WidgetState } from '../../dashboard/dashboardWidgets';
import { AuditHistoryRow } from './AuditHistoryRow';
import { ModalFullWidthButton, ProfileModalShell } from './ProfileModalShell';
import { RatingBarItem } from './RatingBarItem';
import { SoilSummaryBody } from './SoilSummaryBody';
import {
  freshDocumentReadUrl,
  type ProfileDocumentRow,
} from './profileDocuments';
import { styles } from './profileStyles';
import { useProfileDocuments } from './useProfileDocuments';

/* The read-only / summary modals of the Profile screen: documents, bank, settings, audits,
 * farm rating and soil test. Each is a thin wrapper around ProfileModalShell. */

const DOCUMENT_STATUS_ICON: Record<ProfileDocumentRow['status'], { name: string; color: string }> = {
  VERIFIED: { name: 'check_circle', color: colors.brandGreen },
  UPLOADED: { name: 'schedule', color: P.slate600 },
  PENDING: { name: 'schedule', color: P.slate600 },
  ACTION_NEEDED: { name: 'warning', color: P.orange900 },
};

function documentRowTitle(row: ProfileDocumentRow): string {
  return row.labelKey !== null ? t(row.labelKey) : row.fallbackTitle;
}

function DocumentRow({
  row,
  action,
}: {
  row: ProfileDocumentRow;
  action: React.ReactNode;
}): React.JSX.Element {
  const statusIcon = DOCUMENT_STATUS_ICON[row.status];
  const statusStyle =
    row.status === 'VERIFIED'
      ? [styles.docStatusGreen, styles.docStatusNoMargin]
      : row.alert
        ? [styles.docStatusGreen, styles.docStatusWarn]
        : [styles.docStatusGreen, styles.docStatusMuted];
  return (
    <View style={row.alert ? [styles.docItemCard, styles.docCardAlert] : styles.docItemCard}>
      <Icon name={row.icon} size={24} color={P.slate600} />
      <View style={styles.flex1}>
        <Text style={styles.docTitle}>{documentRowTitle(row)}</Text>
        {row.documentNumberLast4 !== null ? (
          <Text style={styles.docMeta}>{maskAadhaar(row.documentNumberLast4)}</Text>
        ) : null}
        <View style={[styles.iconTextRow, styles.docInfoRow]}>
          <Icon name={statusIcon.name} size={11} color={statusIcon.color} />
          <Text style={statusStyle}>{t(row.statusKey)}</Text>
        </View>
      </View>
      {action}
    </View>
  );
}

/* Real data: GET /farmers/me/documents (permission farmer.documents.view_own, BR-54), loaded
 * each time the modal opens. Each row's readUrl is a 15-minute signed link, so Preview never
 * uses the one from this load: every tap re-reads the list and takes that row's current URL
 * (freshDocumentReadUrl), the same fresh-URL-per-tap rule as the audit report Preview. */
export function DocumentsModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const { state, retry } = useProfileDocuments(visible);
  const preview = useDocumentPreview({
    viewerLabels: (title) => farmerDocumentViewerLabels(title),
    isNotFound: isFarmerNotFound,
    onNoDocument: () =>
      appAlert(t('farmer.documentPreview.noDocument.title'), t('farmer.documentPreview.noDocument.body'), undefined, { tone: 'info' }),
    onFailed: (error) =>
      appAlert(t('farmer.documentPreview.failedTitle'), t(previewFailureKey(error)), undefined, { tone: 'error' }),
    onOpenFailed: () =>
      appAlert(t('farmer.documentViewer.openFailed.title'), t('farmer.documentViewer.openFailed.body'), undefined, { tone: 'error' }),
  });

  const openPreview = (row: ProfileDocumentRow): void => {
    preview.open({
      key: row.key,
      source: { getUrl: freshDocumentReadUrl(row.key, getMyDocuments) },
      title: documentRowTitle(row),
    });
  };

  return (
    <ProfileModalShell
      visible={visible}
      title={t('farmer.profile.menu.documents')}
      onClose={onClose}
      footer={<ModalFullWidthButton label={t('farmer.common.done')} onPress={onClose} />}
    >
      {state.kind === 'loading' ? (
        <>
          <Skeleton height={56} style={styles.skeletonGapSm} />
          <Skeleton height={56} style={styles.skeletonGapSm} />
        </>
      ) : state.kind === 'error' ? (
        <ErrorState
          error={state.error}
          message={t('farmer.profile.documents.loadError')}
          retryTitle={t('farmer.common.retry')}
          offlineMessage={t('farmer.common.offline')}
          onRetry={retry}
        />
      ) : state.data.length === 0 ? (
        <EmptyState variant="compact" iconName={null} title={t('farmer.profile.documents.empty')} />
      ) : (
        state.data.map((row) => (
          <DocumentRow
            key={row.key}
            row={row}
            action={
              row.hasFile ? (
                <DocumentPreviewButton
                  label={t('farmer.documentPreview.button')}
                  accessibilityLabel={t('farmer.documentPreview.a11y', { title: documentRowTitle(row) })}
                  busyAccessibilityLabel={t('farmer.documentPreview.opening')}
                  color={P.primary}
                  busy={preview.openingKey === row.key}
                  disabled={preview.openingKey !== null}
                  onPress={() => openPreview(row)}
                  testID={`profile.documents.preview.${row.key}`}
                />
              ) : null
            }
          />
        ))
      )}
      {preview.viewer}
    </ProfileModalShell>
  );
}

export function BankModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const [bank, setBank] = React.useState<FarmerBankAccount | null>(null);
  const [upi, setUpi] = React.useState<FarmerUpiPreference | null>(null);
  const [lastPayoutText, setLastPayoutText] = React.useState<string>('—');

  React.useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void listMyBankAccounts()
      .then((list) => {
        if (cancelled) return;
        const banks = list.filter((a) => a.bankName !== null);
        setBank(banks.find((a) => a.isDefault) ?? banks[0] ?? null);
      })
      .catch(() => {
        if (!cancelled) setBank(null);
      });
    void getMyUpiPreference()
      .then((pref) => {
        if (!cancelled) setUpi(pref);
      })
      .catch(() => {
        if (!cancelled) setUpi(null);
      });
    void getMyWalletTransactions({ type: 'PAYOUT_DEBIT', limit: 1 })
      .then((res) => {
        if (cancelled) return;
        const latest = res.items[0];
        if (!latest) {
          setLastPayoutText('—');
          return;
        }
        const unsigned = latest.amount.startsWith('-') ? latest.amount.slice(1) : latest.amount;
        const dateObj = new Date(latest.performedAt);
        const dateStr = Number.isNaN(dateObj.getTime())
          ? '—'
          : dateObj.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        setLastPayoutText(
          t('farmer.profile.bank.lastPayoutValue', {
            amount: formatMoneyAmount(unsigned),
            date: dateStr,
          }),
        );
      })
      .catch(() => {
        if (!cancelled) setLastPayoutText('—');
      });
    return () => {
      cancelled = true;
    };
  }, [visible]);

  const maskedAccount = bank?.accountNumberLast4
    ? `•••• •••• •••• ${bank.accountNumberLast4}`
    : '—';

  return (
    <ProfileModalShell
      visible={visible}
      title={t('farmer.profile.bank.title')}
      onClose={onClose}
      scroll={false}
      footer={<ModalFullWidthButton label={t('farmer.common.close')} onPress={onClose} />}
    >
      <View style={styles.bankCardPreview}>
        <Text style={styles.bankName}>{bank?.bankName ?? '—'}</Text>
        <Text style={styles.bankBranch}>{bank?.branchName ?? '—'}</Text>
        <Text style={styles.bankAccountNum}>{maskedAccount}</Text>
        <View style={styles.bankFooterRow}>
          <Text style={styles.bankIfsc}>
            {t('farmer.profile.bank.ifsc', { code: bank?.ifsc ?? '—' })}
          </Text>
          <Text style={styles.bankHolder}>{bank?.accountHolderName ?? '—'}</Text>
        </View>
      </View>

      <View style={[styles.detailRow, styles.detailRowGapMd]}>
        <Text style={styles.detailLabel}>{t('farmer.profile.bank.upi')}</Text>
        <Text style={styles.detailValue}>{upi?.upiVpa ?? '—'}</Text>
      </View>
      <View style={styles.detailRow}>
        <Text style={styles.detailLabel}>{t('farmer.profile.bank.schedule')}</Text>
        <Text style={[styles.detailValue, styles.greenValue]}>
          {t('farmer.profile.bank.scheduleValue')}
        </Text>
      </View>
      <View style={[styles.detailRow, styles.noBottomBorder]}>
        <Text style={styles.detailLabel}>{t('farmer.profile.bank.lastPayout')}</Text>
        <Text style={styles.detailValue}>{lastPayoutText}</Text>
      </View>
    </ProfileModalShell>
  );
}

export function SettingsModal({
  visible,
  selectedLocale,
  onSelectLocale,
  onClose,
}: {
  visible: boolean;
  selectedLocale: Locale;
  onSelectLocale: (code: Locale) => void;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <ProfileModalShell
      visible={visible}
      title={t('farmer.profile.menu.settings')}
      onClose={onClose}
      scroll={false}
      footer={<ModalFullWidthButton label={t('farmer.common.done')} onPress={onClose} />}
    >
      <Text style={styles.inputLabel}>{t('farmer.profile.settings.language')}</Text>
      <View style={styles.chipsRow}>
        {LOCALES.map((code) => (
          <TouchableOpacity
            key={code}
            style={[styles.choiceChip, selectedLocale === code && styles.choiceChipActive]}
            onPress={() => {
              onSelectLocale(code);
              setLocale(code);
            }}
          >
            <Text
              style={[
                styles.choiceChipText,
                selectedLocale === code && styles.choiceChipTextActive,
              ]}
            >
              {code === 'ta'
                ? t('farmer.profile.settings.langTa')
                : t('farmer.profile.settings.langEn')}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={[styles.detailRow, styles.detailRowGapLg]}>
        <Text style={styles.detailLabel}>{t('farmer.profile.settings.smsAlerts')}</Text>
        <View style={styles.iconTextRow}>
          <Text style={[styles.detailValue, styles.greenValue]}>{t('farmer.common.enabled')}</Text>
          <Icon name="check_circle" size={13} color={colors.brandGreen} />
        </View>
      </View>
      <View style={styles.detailRow}>
        <Text style={styles.detailLabel}>{t('farmer.profile.settings.geofence')}</Text>
        <View style={styles.iconTextRow}>
          <Text style={[styles.detailValue, styles.greenValue]}>{t('farmer.common.enabled')}</Text>
          <Icon name="check_circle" size={13} color={colors.brandGreen} />
        </View>
      </View>
      <View style={[styles.detailRow, styles.noBottomBorder]}>
        <Text style={styles.detailLabel}>{t('farmer.profile.settings.appVersion')}</Text>
        <Text style={styles.detailValue}>v0.1.0 (Production)</Text>
      </View>
    </ProfileModalShell>
  );
}

export function AuditsModal({
  visible,
  auditsState,
  pastAudits,
  onRetry,
  onViewDetails,
  onClose,
}: {
  visible: boolean;
  auditsState: WidgetState<FarmerAuditSummary[]>;
  pastAudits: FarmerAuditSummary[];
  onRetry: () => void;
  onViewDetails: () => void;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <ProfileModalShell
      visible={visible}
      title={t('farmer.profile.audits.modalTitle')}
      onClose={onClose}
      footer={
        <ModalFullWidthButton
          label={t('farmer.profile.audits.viewDetails')}
          onPress={onViewDetails}
        />
      }
    >
      {auditsState.kind === 'loading' ? (
        <Skeleton height={56} style={styles.skeletonGapSm} />
      ) : auditsState.kind === 'error' ? (
        <ErrorState
          error={auditsState.error}
          message={t('farmer.audits.loadError')}
          retryTitle={t('farmer.common.retry')}
          offlineMessage={t('farmer.common.offline')}
          onRetry={onRetry}
        />
      ) : pastAudits.length === 0 ? (
        <EmptyState variant="compact" iconName={null} title={t('farmer.profile.audits.noPastYet')} />
      ) : (
        pastAudits.map((audit, idx, arr) => (
          <AuditHistoryRow key={audit.id} audit={audit} isLast={idx === arr.length - 1} />
        ))
      )}
    </ProfileModalShell>
  );
}

export function RatingModal({
  visible,
  ratingView,
  onClose,
}: {
  visible: boolean;
  ratingView: ReturnType<typeof deriveFarmRatingView>;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <ProfileModalShell
      visible={visible}
      title={t('farmer.profile.rating.modalTitle')}
      onClose={onClose}
      footer={<ModalFullWidthButton label={t('farmer.common.close')} onPress={onClose} />}
    >
      <Text style={styles.ratingIntro}>{t('farmer.profile.rating.intro')}</Text>

      {!ratingView.isRated ? (
        <EmptyState
          variant="compact"
          iconName="info"
          title={t('farmer.profile.rating.notRatedTitle')}
          message={t('farmer.profile.rating.notRatedBody')}
        />
      ) : null}

      {ratingView.modules.map((mod) => (
        <RatingBarItem key={mod.categoryCode} mod={mod} />
      ))}
    </ProfileModalShell>
  );
}

export function SoilModal({
  visible,
  soilLoading,
  latestSoilTest,
  onClose,
}: {
  visible: boolean;
  soilLoading: boolean;
  latestSoilTest: SoilTestRecord | null;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <ProfileModalShell
      visible={visible}
      title={t('farmer.profile.soil.modalTitle')}
      onClose={onClose}
      footer={<ModalFullWidthButton label={t('farmer.common.close')} onPress={onClose} />}
    >
      {/* Real latest test -- the fabricated Sample ID / Testing Lab row is gone: SoilTestRecord
          has no such field anywhere in the API (apps/api/src/modules/soil), so it was invented. */}
      {soilLoading ? <Skeleton height={140} /> : <SoilSummaryBody test={latestSoilTest} />}
    </ProfileModalShell>
  );
}
