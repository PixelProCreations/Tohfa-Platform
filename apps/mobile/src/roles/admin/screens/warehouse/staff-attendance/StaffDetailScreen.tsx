/**
 * Staff Detail: one roster member, live from GET /admin/warehouse-staff/{id}.
 *
 * Gate: `admin.staff.list_view` (SUB own: its warehouse, BR-84). BR-84r: without
 * `admin.staff.manage` (the Sub) the server sends name and designation only, so
 * every other line and section is drawn only when staffDetailSections (mappers.ts)
 * allows it: manage AND the data present in the response. Edit and Deactivate need
 * `admin.staff.manage`; Deactivate is soft (status INACTIVE, attendance kept,
 * BR-83h) and asks for confirmation. The attendance summary is this month's
 * GET /admin/staff-attendance/summary for this member (admin.staff.attendance.view).
 *
 * The BR-295 details (personal, contact, employment, bank account with its
 * last 4 digits only, emergency contact) come from the same detail read and
 * are shown read-only; editing them is not offered here yet. The ID proof
 * number shows its last 4 characters only, masked (BR-298). The photo and the
 * documents (BR-299) come as short-lived signed URLs: the photo replaces the
 * avatar, and each document opens in the shared in-app viewer (images and PDFs
 * in-app). Each tap re-reads the detail for a fresh signed URL: handing the
 * screen's URL to the OS (Linking) left the app for a browser that, on Android,
 * may only download a PDF (with no error shown in the app) and reused a link that expires 15
 * minutes after the screen loaded.
 *
 * Dropped because the staff record has no such fields: driver vehicle details,
 * the delivery summary and performance figures, "Assign Delivery", and
 * the fixed activity feed. The timeline shows only the record's own
 * createdAt / updatedAt.
 */
// Design id: M14-S02
import React, { useRef, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { t } from '../../../i18n';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../../theme';
import { adminErrorKey } from '../../../api/errors';
import { getStaff, isFullStaffDto, type StaffDetailDto } from '../../../api/staff';
import type { TranslationKey } from '../../../i18n';
import { adminDocumentPreviewFailedKey } from '../../../utils/documentPreview';
import { AdminDocumentPreviewButton, useAdminDocumentPreview } from '../../../utils/useAdminDocumentPreview';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../shared/AsyncStates';
import {
  InfoCard,
  InfoNote,
  SectionTitle,
  StatusBadge,
  WalletButton,
  WalletFooter,
  WalletScreen,
  walletLayout,
} from '../wallet-cashtopup/WalletParts';
import {
  canCorrectAttendance,
  canDeactivateStaff,
  canManageStaff,
  canViewAttendance,
  istToday,
  monthOf,
  STAFF_CODES,
  staffBasicInfoRows,
  staffDetailSections,
  staffRowMeta,
  staffStatusLabel,
  staffStatusTone,
} from './mappers';
import { RingTimeline, StaffAvatar } from './StaffParts';
import { hasProfileDetails, staffProfileRows } from './staffDetailsValidation';
import { freshStaffDocumentUrl, staffDocumentRows, staffFileUri } from './staffUploads';
import type { StaffMember, WarehouseScreenBaseProps } from './types';
import { useAttendanceSummary, useDeactivateStaffMutation, useStaffDetail, useStaffWarehouses } from './useStaffData';

export interface StaffDetailScreenProps extends WarehouseScreenBaseProps {
  staff?: StaffMember | undefined;
  onEditProfile?: ((staff: StaffMember) => void) | undefined;
  /** Attendance summary tap: opens Attendance History for this member. */
  onViewAttendanceHistory?: ((staff: StaffMember) => void) | undefined;
  /** Attendance summary "Edit": opens Attendance Correction for this member (mark + correct, BR-84t). */
  onCorrectAttendance?: ((staff: StaffMember) => void) | undefined;
}

export function StaffDetailScreen({ scope, can, onBack, staff, onEditProfile, onViewAttendanceHistory, onCorrectAttendance }: StaffDetailScreenProps) {
  const allowed = can(STAFF_CODES.listView);
  const [now] = useState(() => new Date());
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  // BR-299: the message under the document whose last Preview failed; tapping Preview again retries.
  const [openError, setOpenError] = useState<{ id: string; key: TranslationKey } | null>(null);
  const openingDocId = useRef<string | null>(null);
  const warehouses = useStaffWarehouses(scope, can);
  const detail = useStaffDetail(scope, staff?.id, warehouses.nameOf, allowed);
  const member = detail.member ?? staff;
  const attendanceAllowed = allowed && canViewAttendance(can) && member !== undefined;
  const summary = useAttendanceSummary(scope, { staffId: member?.id, month: monthOf(istToday(now)) }, attendanceAllowed);
  const deactivate = useDeactivateStaffMutation();
  const preview = useAdminDocumentPreview({
    onNoDocument: () => {
      if (openingDocId.current !== null) setOpenError({ id: openingDocId.current, key: 'staffAccountCreate.detail.fileGone' });
      detail.refresh();
    },
    onFailed: (error) => {
      if (openingDocId.current !== null) setOpenError({ id: openingDocId.current, key: adminDocumentPreviewFailedKey(error) });
    },
  });

  if (!allowed) {
    return (
      <WalletScreen title={t('staff.detail.title')} onBack={onBack}>
        <AdminEmptyState title={t('staff.denied.title')} subtitle={t('staff.denied.roster')} />
      </WalletScreen>
    );
  }
  if (member === undefined) {
    return (
      <WalletScreen title={t('staff.detail.title')} onBack={onBack}>
        {detail.isLoading ? (
          <AdminLoadingState />
        ) : detail.error ? (
          <AdminErrorState error={detail.error} onRetry={detail.refresh} />
        ) : (
          <AdminEmptyState title={t('staff.detail.notFound.title')} subtitle={t('staff.detail.notFound.subtitle')} />
        )}
      </WalletScreen>
    );
  }

  const totals = summary.totals;
  const days = (count: number | undefined) => (count === undefined ? t('staff.kpi.unknown') : t('staff.detail.days', { count }));
  const attendanceCard = (
    <InfoCard
      rows={[
        [
          { label: t('staff.attendance.status.PRESENT'), value: days(totals?.present) },
          { label: t('staff.attendance.status.ABSENT'), value: days(totals?.absent) },
          { label: t('staff.attendance.status.LEAVE'), value: days(totals?.leave) },
        ],
      ]}
    />
  );
  // BR-84r: every line and section beyond name, designation and attendance needs manage AND its data.
  const sections = staffDetailSections(member, detail.detailDto, can);
  const basicPairs: { label: string; value: string }[][] = [];
  const basicRows = staffBasicInfoRows(member, sections);
  for (let i = 0; i < basicRows.length; i += 2) {
    basicPairs.push(basicRows.slice(i, i + 2).map((row) => ({ label: t(row.labelKey), value: row.value })));
  }
  const timeline = sections.activity
    ? [
        ...(member.createdAtText === undefined ? [] : [{ id: 'created', title: t('staff.detail.activity.created'), subtitle: member.createdAtText }]),
        ...(member.warehouseName === undefined || member.joinedOnText === undefined
          ? []
          : [{ id: 'joined', title: t('staff.detail.activity.joined', { warehouse: member.warehouseName }), subtitle: member.joinedOnText }]),
        ...(member.updatedAtText === null || member.updatedAtText === undefined
          ? []
          : [{ id: 'updated', title: t('staff.detail.activity.updated'), subtitle: member.updatedAtText }]),
      ]
    : [];
  // BR-295: the details come only with the detail read, never on a list row or a limited read.
  const profileDto = sections.profileDetails && detail.detailDto !== undefined && hasProfileDetails(detail.detailDto) ? detail.detailDto : null;
  const profileRows = profileDto === null ? null : staffProfileRows(profileDto);
  // BR-299: signed read URLs, valid for 15 minutes; each Preview tap mints a fresh one (freshStaffDocumentUrl).
  const photoUri = sections.photo ? staffFileUri(profileDto?.photoUrl) : null;
  const documentRows = sections.documents ? staffDocumentRows(profileDto?.documents) : [];
  const staffId = member.id;
  // A document is offered only from a full detail read, so a re-read that comes back limited has no documents.
  const rereadDocuments = async (sig?: AbortSignal): Promise<Pick<StaffDetailDto, 'documents'>> => {
    const dto = await getStaff(staffId, sig);
    return { documents: isFullStaffDto(dto) && hasProfileDetails(dto) ? dto.documents : [] };
  };
  const openDocument = (id: string, title: string) => {
    setOpenError(null);
    openingDocId.current = id;
    preview.open({
      key: id,
      source: { getUrl: (signal) => freshStaffDocumentUrl(rereadDocuments, id, signal) },
      title,
    });
  };
  const profilePairs: { label: string; value: string }[][] = [];
  for (let i = 0; profileRows !== null && i < profileRows.length; i += 2) {
    profilePairs.push(profileRows.slice(i, i + 2).map((row) => ({ label: t(row.labelKey), value: row.value })));
  }
  const showDeactivate = canDeactivateStaff(can, member);
  const manage = canManageStaff(can);

  const footer =
    manage && (onEditProfile || showDeactivate) ? (
      <WalletFooter>
        {confirmDeactivate ? (
          <>
            <Text style={styles.confirmText}>{t('staff.detail.deactivate.confirm', { name: member.name })}</Text>
            {deactivate.error ? <Text style={styles.errorText}>{t(adminErrorKey(deactivate.error))}</Text> : null}
            <WalletButton
              label={t('staff.detail.deactivate.yes')}
              disabled={deactivate.isPending}
              onPress={() =>
                deactivate.mutate(member.id, {
                  onSuccess: () => {
                    setConfirmDeactivate(false);
                    detail.refresh();
                  },
                })
              }
            />
            <WalletButton label={t('staff.common.cancel')} variant="neutral" onPress={() => setConfirmDeactivate(false)} />
          </>
        ) : (
          <>
            {onEditProfile ? <WalletButton label={t('staff.detail.edit')} onPress={() => onEditProfile(member)} /> : null}
            {showDeactivate ? (
              <WalletButton label={t('staff.detail.deactivate')} variant="outline" onPress={() => setConfirmDeactivate(true)} />
            ) : null}
          </>
        )}
      </WalletFooter>
    ) : undefined;

  return (
    <WalletScreen title={t('staff.detail.title')} onBack={onBack} footer={footer}>
      <ScrollView contentContainerStyle={walletLayout.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.profileCard}>
          {photoUri !== null ? (
            <Image source={{ uri: photoUri }} style={styles.photo} accessibilityLabel={t('staffAccountCreate.detail.photo')} />
          ) : (
            <StaffAvatar large />
          )}
          <View style={styles.profileInfo}>
            <Text style={styles.profileName}>{member.name}</Text>
            <Text style={styles.profileMeta}>{staffRowMeta(member, false)}</Text>
            {sections.status && member.status !== undefined ? (
              <View style={styles.badgeRow}>
                <StatusBadge label={staffStatusLabel(member.status)} tone={staffStatusTone(member.status)} />
              </View>
            ) : null}
          </View>
        </View>

        <SectionTitle>{t('staff.detail.basic')}</SectionTitle>
        <InfoCard rows={basicPairs} />
        {sections.hrNote ? <InfoNote>{t('staff.detail.noHrNote')}</InfoNote> : null}

        {sections.profileDetails && profileRows !== null ? (
          <>
            <SectionTitle>{t('staffAccountCreate.detailsTitle')}</SectionTitle>
            {profilePairs.length > 0 ? <InfoCard rows={profilePairs} /> : <InfoNote>{t('staffAccountCreate.detailsEmpty')}</InfoNote>}
          </>
        ) : null}

        {sections.documents && documentRows.length > 0 ? (
          <>
            <SectionTitle>{t('staffAccountCreate.detail.documents')}</SectionTitle>
            <View style={styles.docCard}>
              {documentRows.map((doc, i) => (
                <View key={doc.id} style={[styles.docRow, i === documentRows.length - 1 && styles.docRowLast]}>
                  <View style={styles.profileInfo}>
                    <Text style={styles.docTitle}>{t(doc.titleKey)}</Text>
                    {openError?.id === doc.id ? (
                      <Text style={styles.errorText} accessibilityLiveRegion="polite">
                        {t(openError.key)}
                      </Text>
                    ) : null}
                  </View>
                  {doc.fileUrl !== null ? (
                    <AdminDocumentPreviewButton
                      preview={preview}
                      previewKey={doc.id}
                      title={t(doc.titleKey)}
                      onPress={() => openDocument(doc.id, t(doc.titleKey))}
                      testID={`staffDetail.document.preview.${doc.id}`}
                    />
                  ) : null}
                </View>
              ))}
            </View>
          </>
        ) : null}

        {attendanceAllowed ? (
          <>
            <SectionTitle
              right={
                onCorrectAttendance && canCorrectAttendance(can) ? (
                  <TouchableOpacity onPress={() => onCorrectAttendance(member)} activeOpacity={0.8} accessibilityRole="button">
                    <Text style={styles.editLink}>{t('staffAccess.correction.edit')}</Text>
                  </TouchableOpacity>
                ) : undefined
              }
            >
              {t('staff.detail.attendanceMonth')}
            </SectionTitle>
            {summary.error ? (
              <AdminErrorState error={summary.error} onRetry={summary.refresh} />
            ) : onViewAttendanceHistory ? (
              <TouchableOpacity
                onPress={() => onViewAttendanceHistory(member)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('staff.detail.openHistoryA11y')}
              >
                {attendanceCard}
              </TouchableOpacity>
            ) : (
              attendanceCard
            )}
          </>
        ) : null}

        {sections.activity && timeline.length > 0 ? (
          <>
            <SectionTitle>{t('staff.detail.activity')}</SectionTitle>
            <RingTimeline items={timeline} />
          </>
        ) : null}
      </ScrollView>
      {preview.viewer}
    </WalletScreen>
  );
}

/** The large avatar's size (StaffParts AVATAR_LARGE), so the photo takes its place exactly. */
const PHOTO = 56;

const styles = StyleSheet.create({
  editLink: { ...adminType.rowTitle, color: adminColors.brand },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.md,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.lg,
  },
  profileInfo: { flex: 1 },
  photo: { width: PHOTO, height: PHOTO, borderRadius: PHOTO / 2, backgroundColor: adminColors.brandTint },
  docCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.lg,
  },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.md,
    paddingVertical: adminSpacing.md,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  docRowLast: { borderBottomWidth: 0 },
  docTitle: { ...adminType.rowTitle, color: adminColors.ink },
  profileName: { ...adminType.title, color: adminColors.ink },
  profileMeta: { ...adminType.rowMeta, color: adminColors.muted, marginTop: adminSpacing.xs },
  badgeRow: { flexDirection: 'row', gap: adminSpacing.xs, marginTop: adminSpacing.xs },
  confirmText: { ...adminType.body, color: adminColors.ink },
  errorText: { ...adminType.rowMeta, color: adminColors.danger.text },
});
