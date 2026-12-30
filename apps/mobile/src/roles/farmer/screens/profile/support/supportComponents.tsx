import React from 'react';
import {
  ActivityIndicator,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { authPalette as P, MIN_TOUCH_TARGET, radius, spacing, typography, weights } from '../../../theme';
import { t } from '../../../../../i18n/farmer';
import {
  formatAttachmentMeta,
  SUPPORT_MAX_ATTACHMENTS,
  type SupportTicketStatus,
} from '../../../api/supportTickets';

// ── Shared Icons & Illustrations ─────────────────────────────────────────────

export function SupportBackArrowIcon({ size = 20, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M19 12H5M12 19l-7-7 7-7" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ChevronDownSvg({ size = 18, color = P.twGray600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 9l6 6 6-6" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ChevronUpSvg({ size = 18, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M18 15l-6-6-6 6" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ChevronRightSvg({ size = 18, color = P.twGray500 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9 18l6-6-6-6" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ChevronLeftSvg({ size = 18, color = P.twGray700 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M15 18l-6-6 6-6" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function SearchSvg({ size = 18, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="7" stroke={color} strokeWidth="2" />
      <Path d="M20 20l-3.5-3.5" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

export function HeadsetIcon({ size = 20, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M4 13v-1a8 8 0 0 1 16 0v1" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
      <Rect x="2.5" y="12.5" width="4" height="6" rx="1.5" stroke={color} strokeWidth="1.8" />
      <Rect x="17.5" y="12.5" width="4" height="6" rx="1.5" stroke={color} strokeWidth="1.8" />
      <Path d="M19.5 18.5v.5a3 3 0 0 1-3 3H13" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

export function ClipboardTicketIcon({ size = 20, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="5" y="4" width="14" height="17" rx="2" stroke={color} strokeWidth="1.8" />
      <Rect x="9" y="2" width="6" height="4" rx="1" stroke={color} strokeWidth="1.8" />
      <Path d="M9 10h6M9 14h6M9 18h4" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

export function PhoneCallIcon({ size = 18, color = P.orange700 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"
        stroke={color}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function GridCategoryIcon({ size = 18, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="4" width="6.5" height="6.5" rx="1.2" stroke={color} strokeWidth="1.8" />
      <Rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2" stroke={color} strokeWidth="1.8" />
      <Rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2" stroke={color} strokeWidth="1.8" />
      <Rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2" stroke={color} strokeWidth="1.8" />
    </Svg>
  );
}

export function CategoryIcon({ code, size = 15, color = P.greenDeep1 }: { code: string; size?: number; color?: string }) {
  switch (code) {
    case 'LISTINGS':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M6 6h15l-1.5 9h-12L6 6ZM6 6 5 3H2" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <Circle cx="9" cy="20" r="1.4" fill={color} />
          <Circle cx="18" cy="20" r="1.4" fill={color} />
        </Svg>
      );
    case 'PAYMENTS':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect x="3" y="6" width="18" height="13" rx="2" stroke={color} strokeWidth="1.9" />
          <Path d="M15 11h6v4h-6a2 2 0 0 1 0-4Z" stroke={color} strokeWidth="1.8" />
        </Svg>
      );
    case 'CROPS_HARVESTING':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M17 8C8 10 5.9 16.17 3.82 21.34L5.71 22l1-2.3A4.49 4.49 0 0 0 8 20C19 20 22 3 22 3c-1 2-8 2.25-13 3.25S2 11.5 2 13.5s1.75 3.75 1.75 3.75" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      );
    case 'INVENTORY_STOCK':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect x="3" y="4" width="18" height="4" rx="1" stroke={color} strokeWidth="1.8" />
          <Path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
        </Svg>
      );
    case 'ACCOUNT':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx="12" cy="8" r="4" stroke={color} strokeWidth="1.9" />
          <Path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
        </Svg>
      );
    default:
      return <HeadsetIcon size={size} color={color} />;
  }
}

export function CloudUploadSvg({ size = 28, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M7 18a4.6 4.4 0 0 1 0-9 5 4.5 0 0 1 9.5-1.5A4.2 4.2 0 0 1 18 16"
        stroke={color}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M12 12v8M9.5 14.5 12 12l2.5 2.5" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function CopySvg({ size = 16, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="9" y="9" width="11" height="11" rx="2" stroke={color} strokeWidth="1.8" />
      <Path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

export function FilterSvg({ size = 18, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M4 5h16l-6.5 7.5v5.5l-3 1.5v-7L4 5Z" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
    </Svg>
  );
}

export function PaperclipSvg({ size = 16, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M21.44 11.05l-8.49 8.49a5.5 5.5 0 0 1-7.78-7.78l8.49-8.49a3.5 3.5 0 0 1 4.95 4.95l-8.49 8.48a1.5 1.5 0 0 1-2.12-2.12l7.78-7.78"
        stroke={color}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function ChatBubbleSvg({ size = 16, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1Z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <Path d="M8 9.5h8M8 12.5h5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

export function CalendarSmallSvg({ size = 14, color = P.greyMid1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="5" width="18" height="16" rx="2" stroke={color} strokeWidth="1.8" />
      <Path d="M8 3v4M16 3v4M3 10h18" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

export function DownloadSvg({ size = 18, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 4v11M7.5 11.5 12 16l4.5-4.5M5 20h14" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function SendPlaneSvg({ size = 18, color = P.weatherCloudWhite }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ReplyEditSvg({ size = 18, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
      <Path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5Z" stroke={color} strokeWidth="1.9" strokeLinejoin="round" />
    </Svg>
  );
}

export function PriorityBarsSvg({ size = 15, color = P.twOrange600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="14" width="3.5" height="6" rx="1" fill={color} />
      <Rect x="10.25" y="9" width="3.5" height="11" rx="1" fill={color} />
      <Rect x="16.5" y="4" width="3.5" height="16" rx="1" fill={color} />
    </Svg>
  );
}

export function SupportAgentIllustration() {
  return (
    <Svg width={132} height={116} viewBox="0 0 132 116" fill="none">
      {/* Signal lines */}
      <Path d="M22 36l8 3M20 48h9M25 60l7-3" stroke={P.greenDeep2} strokeWidth="2.5" strokeLinecap="round" />
      {/* Shirt / torso */}
      <Path d="M56 116c2-22 14-30 30-30s28 8 30 30H56Z" fill={P.green500} />
      <Path d="M74 86l12 12 12-12" stroke={P.greenDeep1} strokeWidth="2" fill={P.green700} />
      {/* Neck & face */}
      <Rect x="80" y="72" width="12" height="15" rx="5" fill={P.orange100} />
      <Circle cx="86" cy="54" r="19" fill={P.orange100} />
      {/* Hair */}
      <Path d="M67 48c0-13 9-22 21-22 11 0 18 7 18 18-5-4-11-5-19-4-7 1-14 4-20 8Z" fill={P.nearBlack} />
      {/* Eyes & smile */}
      <Circle cx="80" cy="53" r="1.8" fill={P.nearBlack} />
      <Circle cx="92" cy="53" r="1.8" fill={P.nearBlack} />
      <Path d="M81 61c3 3 7 3 10 0" stroke={P.brown700} strokeWidth="2" strokeLinecap="round" />
      {/* Headset */}
      <Path d="M65 53a21 21 0 0 1 42 0" stroke={P.greenDeep1} strokeWidth="4" strokeLinecap="round" />
      <Rect x="62" y="49" width="6" height="12" rx="3" fill={P.green700} />
      <Rect x="104" y="49" width="6" height="12" rx="3" fill={P.green700} />
      <Path d="M106 61c-2 7-8 10-16 10" stroke={P.greenDeep1} strokeWidth="2.5" strokeLinecap="round" />
      {/* Laptop */}
      <Path d="M8 78h46l6 38H14L8 78Z" fill={P.grey600} />
      <Circle cx="34" cy="96" r="4" fill={P.grey800} />
    </Svg>
  );
}

// ── Reusable Screen Chrome ───────────────────────────────────────────────────

export function SupportScreenHeader({
  title,
  subtitle,
  onBack,
  backLabel,
}: {
  title: string;
  subtitle: string;
  onBack: () => void;
  backLabel?: string;
}) {
  return (
    <View style={compStyles.header}>
      <TouchableOpacity
        onPress={onBack}
        style={compStyles.backBtn}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={backLabel ?? t('farmer.common.back')}
      >
        <SupportBackArrowIcon size={20} color={P.greenDeep1} />
      </TouchableOpacity>
      <View style={compStyles.headerText}>
        <Text style={compStyles.headerTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={compStyles.headerSubtitle} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
    </View>
  );
}

export function SupportBannerCard({
  icon,
  title,
  subtitle,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
}) {
  return (
    <View style={compStyles.bannerCard}>
      <View style={compStyles.bannerIconBox}>{icon}</View>
      <View style={compStyles.bannerTextCol}>
        <Text style={compStyles.bannerTitle}>{title}</Text>
        <Text style={compStyles.bannerSubtitle}>{subtitle}</Text>
      </View>
    </View>
  );
}

export function SupportStatusPill({ status }: { status: SupportTicketStatus }) {
  const palette =
    status === 'OPEN'
      ? { bg: P.blueTint1, fg: P.twBlue700, glyph: '○', label: t('farmer.support.status.open') }
      : status === 'IN_PROGRESS'
        ? { bg: P.twOrange100, fg: P.twOrange700, glyph: '↻', label: t('farmer.support.status.inProgress') }
        : status === 'RESOLVED'
          ? { bg: P.lightGreen, fg: P.greenDeep1, glyph: '✓', label: t('farmer.support.status.resolved') }
          : { bg: P.twGray100, fg: P.twGray600, glyph: '⊘', label: t('farmer.support.status.closed') };

  return (
    <View style={[compStyles.statusPill, { backgroundColor: palette.bg }]}>
      <Text style={[compStyles.statusPillText, { color: palette.fg }]}>
        {palette.glyph} {palette.label}
      </Text>
    </View>
  );
}

export function SupportCategoryPill({ code, label }: { code: string; label: string }) {
  return (
    <View style={compStyles.categoryPill}>
      <CategoryIcon code={code} size={13} color={P.greenDeep1} />
      <Text style={compStyles.categoryPillText} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function SupportAttachmentCard({
  fileName,
  mimeType,
  sizeBytes,
  fileUrl,
  onRemove,
}: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  fileUrl?: string | undefined;
  onRemove?: (() => void) | undefined;
}) {
  return (
    <View style={compStyles.attachmentCard}>
      <View style={compStyles.attachmentDocThumb}>
        <Text style={compStyles.attachmentThumbLabel}>{mimeType.includes('pdf') ? 'PDF' : 'IMG'}</Text>
      </View>
      <View style={compStyles.attachmentMetaCol}>
        <Text style={compStyles.attachmentName} numberOfLines={1}>
          {fileName}
        </Text>
        <Text style={compStyles.attachmentMeta}>{formatAttachmentMeta(mimeType, sizeBytes)}</Text>
      </View>
      {onRemove ? (
        <TouchableOpacity
          onPress={onRemove}
          style={compStyles.attachmentActionBtn}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.support.attachments.remove', { name: fileName })}
        >
          <Text style={compStyles.removeCross}>✕</Text>
        </TouchableOpacity>
      ) : fileUrl ? (
        <TouchableOpacity
          onPress={() => {
            void Linking.openURL(fileUrl).catch(() => undefined);
          }}
          style={compStyles.attachmentActionBtn}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.support.attachments.download', { name: fileName })}
        >
          <DownloadSvg size={18} color={P.greenDeep1} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function SupportFileUploadZone({
  onPress,
  uploading,
  disabled,
  count,
}: {
  onPress: () => void;
  uploading: boolean;
  disabled?: boolean | undefined;
  count: number;
}) {
  const maxed = count >= SUPPORT_MAX_ATTACHMENTS;
  return (
    <TouchableOpacity
      style={[compStyles.uploadZone, (disabled || maxed) && compStyles.uploadZoneDisabled]}
      onPress={onPress}
      disabled={disabled || uploading || maxed}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={t('farmer.support.attachments.tapToUpload')}
    >
      {uploading ? (
        <ActivityIndicator color={P.greenDeep1} />
      ) : (
        <CloudUploadSvg size={28} color={P.greenDeep1} />
      )}
      <Text style={compStyles.uploadTitle}>
        {uploading ? t('farmer.support.attachments.uploading') : t('farmer.support.attachments.tapToUpload')}
      </Text>
      <Text style={compStyles.uploadHint}>{t('farmer.support.attachments.formatsHint')}</Text>
    </TouchableOpacity>
  );
}

const compStyles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: P.weatherCloudWhite,
    borderBottomWidth: 1,
    borderBottomColor: P.borderGreyLight,
    gap: spacing.md,
  },
  backBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: P.greenTint5,
    backgroundColor: P.weatherCloudWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
  },
  headerSubtitle: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
    marginTop: 2,
  },
  bannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.greenTint3,
    borderRadius: radius.xl,
    padding: spacing.mdLg,
    gap: spacing.md,
  },
  bannerIconBox: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radius.lg,
    backgroundColor: P.greenTint5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTextCol: {
    flex: 1,
  },
  bannerTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.greenDeep1,
  },
  bannerSubtitle: {
    fontSize: typography.bodySmall,
    color: P.greenDeep3,
    marginTop: 2,
    lineHeight: 17,
  },
  statusPill: {
    borderRadius: radius.pill,
    paddingHorizontal: spacing.smMd,
    paddingVertical: spacing.xs,
  },
  statusPillText: {
    fontSize: typography.bodySmall,
    fontWeight: weights.bold,
  },
  categoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsSm,
    backgroundColor: P.greenTint3,
    borderRadius: radius.md,
    paddingHorizontal: spacing.smMd,
    paddingVertical: spacing.xs + 1,
  },
  categoryPillText: {
    fontSize: typography.bodySmall,
    fontWeight: weights.semibold,
    color: P.greenDeep1,
  },
  attachmentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.weatherCloudWhite,
    borderRadius: radius.lg,
    padding: spacing.smMd,
    borderWidth: 1,
    borderColor: P.sageBorder,
    gap: spacing.smMd,
  },
  attachmentDocThumb: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: P.greenTint3,
    borderWidth: 1,
    borderColor: P.greenTint5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachmentThumbLabel: {
    fontSize: typography.caption,
    fontWeight: weights.bold,
    color: P.greenDeep1,
  },
  attachmentMetaCol: {
    flex: 1,
    minWidth: 0,
  },
  attachmentName: {
    fontSize: typography.body,
    fontWeight: weights.semibold,
    color: P.nearBlackDark2,
  },
  attachmentMeta: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
    marginTop: 2,
  },
  attachmentActionBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeCross: {
    fontSize: typography.bodyLarge,
    color: P.greyMid1,
    fontWeight: weights.bold,
  },
  uploadZone: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: P.green200,
    backgroundColor: P.twGreen50,
    borderRadius: radius.xl,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  uploadZoneDisabled: {
    opacity: 0.55,
  },
  uploadTitle: {
    fontSize: typography.body,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
    marginTop: spacing.xs,
  },
  uploadHint: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
  },
});
