/**
 * KYC tab (team design: status rows), wired to the farmer's documents
 * (GET /admin/farmers/{id}/documents, farmer.document.view) and
 * certifications (GET /admin/certifications, certification.view).
 *
 * "Verify" appears on an unverified document only with
 * `farmer.document.verify` and calls the real endpoint
 * (useVerifyFarmerDocument; a replay is a no-op, BR-108e).
 *
 * Bank details removed: the Payout tab already shows payout destinations.
 */
import React, { useState } from 'react';
import { Linking, Text, TouchableOpacity, View } from 'react-native';
import { getCertificationDocumentUrl, verifyCertification, type CertificationDto, type CertificationListPage } from '../../../api/certifications';
import { adminErrorKey } from '../../../api/errors';
import type { LiveFarmerDocuments, LiveAction } from '../../../api/farmerHooks';
import type { AdminFarmerDocumentDto } from '../../../api/farmers';
import { useAdminMutation, type CursorList } from '../../../api/hooks';
import { CERTIFICATIONS_MODULE, adminKeys } from '../../../api/queryKeys';
import { t } from '../../../i18n';
import { adminColors, adminType } from '../../../theme';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { documentRows, type FarmerDetailAccess } from './model';
import { EmptyCard, Pill, SectionTitle, TabQueryGate } from './parts';
import { detailStyles as s } from './styles';

export function KycTab({
  access,
  documents,
  verify,
  certifications,
}: {
  access: FarmerDetailAccess;
  documents: LiveFarmerDocuments;
  verify: LiveAction<string, AdminFarmerDocumentDto>;
  certifications?: CursorList<CertificationDto, CertificationListPage>;
  farmerId?: string | undefined;
}) {
  const rows = documentRows(documents.documents ?? [], access);
  return (
    <>
      <SectionTitle>{t('farmerDetail.kyc.documentsTitle')}</SectionTitle>
      <TabQueryGate
        permitted={access.canViewDocuments}
        hasData={documents.documents !== undefined}
        isLoading={documents.isLoading}
        error={documents.error}
        onRetry={documents.refresh}
      >
        {rows.length === 0 ? (
          <EmptyCard text={t('farmerDetail.kyc.empty')} />
        ) : (
          <View style={s.detailsCard}>
            {rows.map((row, i) => (
              <View key={row.id} style={[s.tableRow, i === rows.length - 1 && s.tableRowLast]}>
                <View style={{ flex: 1 }}>
                  <Text style={s.tableLabel}>{row.label}</Text>
                  {row.readUrl !== null ? (
                    <TouchableOpacity
                      onPress={() => {
                        if (row.readUrl !== null) void Linking.openURL(row.readUrl);
                      }}
                      activeOpacity={0.7}
                      accessibilityRole="link"
                    >
                      <Text style={s.verifyLink}>{t('farmerDetail.kyc.viewDocument')}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
                <View style={s.kycRowRight}>
                  <Pill label={row.status} tone={row.tone} />
                  {row.canVerify ? (
                    <TouchableOpacity
                      onPress={() => verify.run(row.id)}
                      disabled={verify.isPending}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                    >
                      <Text style={s.verifyLink}>{verify.isPending ? t('farmerDetail.kyc.verifying') : t('farmerDetail.kyc.verify')}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        )}
        {verify.error !== null && verify.error !== undefined ? <Text style={s.errorText}>{t(adminErrorKey(verify.error))}</Text> : null}
      </TabQueryGate>

      {access.canViewCertifications ? (
        <>
          <SectionTitle spaced>{t('farmerDetail.kyc.certifications')}</SectionTitle>
          {certifications === undefined || certifications.items.length === 0 ? (
            <EmptyCard text={t('farmerDetail.kyc.certEmpty')} />
          ) : (
            <View style={s.detailsCard}>
              {certifications.items.map((cert, i) => (
                <CertificationRow
                  key={cert.id}
                  cert={cert}
                  isLast={i === certifications.items.length - 1}
                  canVerify={access.canVerifyCertification}
                />
              ))}
            </View>
          )}
        </>
      ) : null}
    </>
  );
}

function CertificationRow({ cert, isLast, canVerify }: { cert: CertificationDto; isLast: boolean; canVerify: boolean }) {
  const [verified, setVerified] = useState(false);
  const [idempKey] = useState(() => `cert-v-${cert.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const mutation = useAdminMutation({
    mutationFn: () => verifyCertification(cert.id, {}, idempKey),
    invalidates: [adminKeys.module(CERTIFICATIONS_MODULE)],
  });

  const status = verified ? 'VERIFIED' : cert.verificationStatus;
  const tone: 'success' | 'danger' | 'warning' =
    status === 'VERIFIED' ? 'success' : status === 'REJECTED' ? 'danger' : 'warning';
  const statusLabel =
    status === 'VERIFIED'
      ? t('farmerDetail.kyc.certVerified')
      : status === 'REJECTED'
        ? t('farmerDetail.kyc.certRejected')
        : t('farmerDetail.kyc.certUnverified');

  const typeLabel = cert.certType === 'OTHER' && cert.customTypeName ? cert.customTypeName : cert.certType;
  const expiryLabel = cert.expiresOn ?? ADMIN_NO_VALUE;
  const showVerify = canVerify && status === 'UNVERIFIED';

  return (
    <View style={[s.tableRow, isLast && s.tableRowLast]}>
      <View style={{ flex: 1 }}>
        <Text style={s.tableLabel}>{typeLabel}</Text>
        <Text style={{ ...adminType.rowMeta, color: adminColors.muted }}>
          {cert.certNumber} · {t('farmerDetail.kyc.certExpires')} {expiryLabel}
        </Text>
        {cert.issuingBody ? (
          <Text style={{ ...adminType.rowMeta, color: adminColors.muted }}>
            {t('farmerDetail.kyc.certIssuingBody')}: {cert.issuingBody}
            {cert.issuedOn ? ` · ${t('farmerDetail.kyc.certIssuedOn')}: ${cert.issuedOn}` : ''}
          </Text>
        ) : null}
        {cert.documentUrl ? (
          <TouchableOpacity
            onPress={() => {
              void getCertificationDocumentUrl(cert.id).then(({ readUrl }) => Linking.openURL(readUrl));
            }}
            activeOpacity={0.7}
            accessibilityRole="link"
          >
            <Text style={s.verifyLink}>{t('farmerDetail.kyc.certViewDoc')}</Text>
          </TouchableOpacity>
        ) : null}
        {mutation.error !== null && mutation.error !== undefined ? (
          <Text style={s.errorText}>{t(adminErrorKey(mutation.error))}</Text>
        ) : null}
      </View>
      <View style={s.kycRowRight}>
        <Pill label={statusLabel} tone={tone} />
        {showVerify ? (
          <TouchableOpacity
            onPress={() => {
              mutation.mutate(undefined, { onSuccess: () => setVerified(true) });
            }}
            disabled={mutation.isPending}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={s.verifyLink}>{mutation.isPending ? t('farmerDetail.kyc.verifying') : t('farmerDetail.kyc.verify')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}
