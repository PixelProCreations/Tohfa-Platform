import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Icon } from '@tohfa/mobile-ui';
import type { deriveFarmRatingView } from '../../../api/farmer';
import { t } from '../../../../../i18n/farmer';
import { colors, authPalette as P } from '../../../theme';
import { FarmerInitialsAvatar } from './FarmerInitialsAvatar';
import { ChevronLeft } from './ProfileIcons';
import { AVATAR_BADGE_HIT_SLOP, type PersonalDetailsData } from './profileHelpers';
import { styles } from './profileStyles';

interface ProfileHeaderProps {
  personalDetails: PersonalDetailsData;
  farmerId: string;
  acres: string;
  certStatTone: { fg: string };
  certStatLabel: string;
  ratingLoading: boolean;
  ratingView: ReturnType<typeof deriveFarmRatingView>;
  auditQuickStatValue: string;
  onBack: (() => void) | undefined;
  onShare: () => void;
  onOpenSettings: () => void;
  onEditPhoto: () => void;
  photoBusy?: boolean | undefined;
  onCertPress: () => void;
  onRatingPress: () => void;
  onAuditPress: () => void;
  onAcresPress: () => void;
}

/** Green banner: nav bar, avatar/identity block and the four overlapping quick-stat cards. */
export function ProfileHeader({
  personalDetails,
  farmerId,
  acres,
  certStatTone,
  certStatLabel,
  ratingLoading,
  ratingView,
  auditQuickStatValue,
  onBack,
  onShare,
  onOpenSettings,
  onEditPhoto,
  photoBusy = false,
  onCertPress,
  onRatingPress,
  onAuditPress,
  onAcresPress,
}: ProfileHeaderProps): React.JSX.Element {
  return (
    <View style={styles.headerBanner}>
      <View style={styles.headerGlowTopRight} pointerEvents="none" />
      <View style={styles.headerGlowBottomLeft} pointerEvents="none" />

      {/* Top Bar Navigation */}
      <View style={styles.headerNavRow}>
        <View style={styles.navSideLeft}>
          <TouchableOpacity
            style={styles.navCircleButton}
            onPress={onBack}
            accessibilityLabel={t('farmer.profile.a11y.back')}
            activeOpacity={0.7}
          >
            <ChevronLeft size={20} color={colors.white} />
          </TouchableOpacity>
        </View>

        <Text style={styles.navTitle} numberOfLines={1}>
          {t('farmer.profile.title')}
        </Text>

        <View style={styles.navRightActions}>
          <TouchableOpacity
            style={styles.navCircleButton}
            onPress={onShare}
            accessibilityLabel={t('farmer.profile.a11y.share')}
            activeOpacity={0.7}
          >
            <Icon name="share" size={16} color={colors.white} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.navCircleButton}
            onPress={onOpenSettings}
            accessibilityLabel={t('farmer.profile.menu.settings')}
            activeOpacity={0.7}
          >
            <Icon name="settings" size={16} color={colors.white} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Horizontal Glass Hero Card — spans full width without left/right voids */}
      <View style={styles.profileHeroCard}>
        <View style={styles.avatarContainer}>
          <FarmerInitialsAvatar
            name={personalDetails.fullName}
            photoUrl={personalDetails.photoUrl}
            style={styles.avatarImage}
            textStyle={styles.avatarInitials}
            iconSize={36}
            iconColor={P.deepGreen}
          />
          <TouchableOpacity
            style={styles.avatarEditBadge}
            onPress={onEditPhoto}
            disabled={photoBusy}
            hitSlop={AVATAR_BADGE_HIT_SLOP}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.profile.a11y.editPhoto')}
            accessibilityState={{ disabled: photoBusy, busy: photoBusy }}
          >
            <Icon name="edit" size={13} color={colors.brandGreen} />
          </TouchableOpacity>
        </View>

        <View style={styles.profileHeroDetails}>
          <Text style={styles.farmerName} numberOfLines={2}>
            {personalDetails.fullName}
          </Text>

          <View style={styles.idBadgePill}>
            <Text style={styles.idBadgeText}>{farmerId}</Text>
          </View>

          <View style={styles.profileMetaGroup}>
            <View style={styles.iconTextRow}>
              <Icon name="eco" size={12} color={P.green100} />
              <Text style={styles.farmNameText} numberOfLines={1}>
                {personalDetails.farmName}
              </Text>
            </View>
            <View style={styles.iconTextRow}>
              <Icon name="place" size={12} color={P.green100} />
              <Text style={styles.locationText} numberOfLines={2}>
                {personalDetails.location}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* 4 Quick Stat Cards */}
      <View style={styles.quickStatsRow}>
        <TouchableOpacity style={styles.quickStatCard} onPress={onCertPress} activeOpacity={0.8}>
          <View style={[styles.statIconWrap, styles.iconBoxGreen]}>
            <Icon name="shield" size={16} color={certStatTone.fg} />
          </View>
          <View style={styles.statValueWrap}>
            <Text style={[styles.statValue, { color: certStatTone.fg }]} numberOfLines={2}>
              {certStatLabel}
            </Text>
          </View>
          <Text style={styles.statLabel} numberOfLines={1}>
            {t('farmer.profile.stats.cert')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.quickStatCard} onPress={onRatingPress} activeOpacity={0.8}>
          <View style={[styles.statIconWrap, styles.iconBoxGreen]}>
            <Icon name="star" size={16} color={P.deepGreen} />
          </View>
          <View style={styles.statValueWrap}>
            <Text style={[styles.statValue, styles.deepGreenText]} numberOfLines={2}>
              {ratingLoading
                ? '—'
                : ratingView.isRated
                  ? String(ratingView.overallRating)
                  : t('farmer.profile.rating.notRatedShort')}
            </Text>
          </View>
          <Text style={styles.statLabel} numberOfLines={1}>
            {t('farmer.profile.stats.rating')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.quickStatCard} onPress={onAuditPress} activeOpacity={0.8}>
          <View style={[styles.statIconWrap, styles.iconBoxOrange]}>
            <Icon name="calendar_today" size={16} color={P.orange900} />
          </View>
          <View style={styles.statValueWrap}>
            <Text style={[styles.statValue, styles.auditStatValue, styles.orangeText]} numberOfLines={2}>
              {auditQuickStatValue}
            </Text>
          </View>
          <Text style={styles.statLabel} numberOfLines={1}>
            {t('farmer.profile.stats.audit')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.quickStatCard} onPress={onAcresPress} activeOpacity={0.8}>
          <View style={[styles.statIconWrap, styles.iconBoxGreen]}>
            <Icon name="eco" size={16} color={P.deepGreen} />
          </View>
          <View style={styles.statValueWrap}>
            <Text style={[styles.statValue, styles.deepGreenText]} numberOfLines={1}>
              {acres}
            </Text>
          </View>
          <Text style={styles.statLabel} numberOfLines={1}>
            {t('farmer.profile.stats.acres')}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
