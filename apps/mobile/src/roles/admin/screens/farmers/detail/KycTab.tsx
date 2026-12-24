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
 *
 * "Preview" appears on a document that has a file (the list minted a read
 * URL for it). The URL lives 15 minutes (BR-54c), so a tap re-reads the list
 * and opens the URL from that fresh response, never the one loaded here.
 *
 * A certificate with a file gets the same Preview: each tap mints a signed URL
 * through GET /admin/certifications/{id}/document (certification.view,
 * BR-142). Both open in the shared in-app viewer, never in the browser: the
 * browser got the screen's (possibly expired) URL, and a failed fetch there
 * did nothing at all.
 */
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { getCertificationDocumentUrl, verifyCertification, type CertificationDto, type CertificationListPage } from '../../../api/certifications';
import { adminErrorKey } from '../../../api/errors';
import type { LiveFarmerDocuments, LiveAction } from '../../../api/farmerHooks';
import { listFarmerDocuments, type AdminFarmerDocumentDto } from '../../../api/farmers';
import { useAdminMutation, type CursorList } from '../../../api/hooks';
import { CERTIFICATIONS_MODULE, adminKeys } from '../../../api/queryKeys';
import { t } from '../../../i18n';
import { adminColors, adminType } from '../../../theme';
import { freshDocumentReadUrl, hasDocumentFile, readUrlOfDocumentId } from '../../../utils/documentPreview';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import type { DocumentPreview } from '@tohfa/mobile-ui';
import { AdminDocumentPreviewButton, useAdminDocumentPreview } from '../../../utils/useAdminDocumentPreview';
import { documentRows, type DocumentRow, type FarmerDetailAccess } from './model';
import { EmptyCard, Pill, SectionTitle, TabQueryGate } from './parts';
import { detailStyles as s } from './styles';

export function KycTab({
  farmerId,
  access,
  documents,
  verify,
  certifications,
}: {
  /** The farmer's UUID, to re-read the document list on each Preview tap. */
  farmerId: string;
  access: FarmerDetailAccess;
  documents: LiveFarmerDocuments;
  verify: LiveAction<string, AdminFarmerDocumentDto>;
  certifications?: CursorList<CertificationDto, CertificationListPage>;
}) {
  const docs = documents.documents ?? [];
  const rows = documentRows(docs, access);
  const preview = useAdminDocumentPreview();
  const hasFile = (row: DocumentRow) => hasDocumentFile(docs.find((d) => d.id === row.id));
  const openPreview = (row: DocumentRow) => {
    preview.open({
      key: row.id,
      source: {
        getUrl: (signal) =>
          freshDocumentReadUrl((sig) => listFarmerDocuments(farmerId, sig), (items) => readUrlOfDocumentId(items, row.id), signal),
      },
      title: row.label,
    });
  };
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
                </View>
                <View style={s.kycRowRight}>
                  <Pill label={row.status} tone={row.tone} />
                  {hasFile(row) ? (
                    <AdminDocumentPreviewButton
                      preview={preview}
                      previewKey={row.id}
                      title={row.label}
                      onPress={() => openPreview(row)}
                      testID={`farmerDetail.kyc.preview.${row.id}`}
                    />
                  ) : null}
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
                  preview={preview}
                />
              ))}
            </View>
          )}
        </>
      ) : null}
      {preview.viewer}
    </>
  );
}

function CertificationRow({
  cert,
  isLast,
  canVerify,
  preview,
}: {
  cert: CertificationDto;
  isLast: boolean;
  canVerify: boolean;
  preview: DocumentPreview;
}) {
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
        {mutation.error !== null && mutation.error !== undefined ? (
          <Text style={s.errorText}>{t(adminErrorKey(mutation.error))}</Text>
        ) : null}
      </View>
      <View style={s.kycRowRight}>
        <Pill label={statusLabel} tone={tone} />
        {cert.documentUrl ? (
          <AdminDocumentPreviewButton
            preview={preview}
            previewKey={`cert:${cert.id}`}
            title={typeLabel}
            onPress={() =>
              preview.open({
                key: `cert:${cert.id}`,
                source: { getUrl: (signal) => getCertificationDocumentUrl(cert.id, signal).then(({ readUrl }) => readUrl) },
                title: typeLabel,
              })
            }
            testID={`farmerDetail.kyc.certPreview.${cert.id}`}
          />
        ) : null}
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
