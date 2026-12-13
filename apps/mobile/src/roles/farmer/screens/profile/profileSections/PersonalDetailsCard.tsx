import React from 'react';
import { Text, View } from 'react-native';
import { Icon } from '@tohfa/mobile-ui';
import { t } from '../../../../../i18n/farmer';
import { colors, authPalette as P } from '../../../theme';
import { ProfileSectionCard, type ProfileExpandProps } from './ProfileSectionCard';
import { farmingTypeLabel, type PersonalDetailsData } from './profileHelpers';
import { styles } from './profileStyles';

export function PersonalDetailsCard({
  personalDetails,
  onEdit,
  expanded,
  onToggleExpand,
}: ProfileExpandProps & {
  personalDetails: PersonalDetailsData;
  onEdit: () => void;
}): React.JSX.Element {
  return (
    <ProfileSectionCard
      sectionId="personal"
      iconName="person"
      iconColor={P.violetAccent}
      iconBoxStyle={styles.iconBoxViolet}
      title={t('farmer.profile.personal.title')}
      subtitle={t('farmer.profile.personal.subtitle')}
      actionLabel={t('farmer.common.edit')}
      onAction={onEdit}
      actionTestID="personalDetailsCard.editBtn"
      actionAsPill
      expanded={expanded}
      onToggleExpand={onToggleExpand}
    >
      <View style={styles.detailRow}>
        <Text style={styles.detailLabel}>{t('farmer.profile.fullName')}</Text>
        <Text style={styles.detailValue}>{personalDetails.fullName}</Text>
      </View>

      <View style={styles.detailRow}>
        <Text style={styles.detailLabel}>{t('farmer.profile.dob')}</Text>
        <Text style={styles.detailValue}>{personalDetails.dob}</Text>
      </View>

      <View style={styles.detailRow}>
        <Text style={styles.detailLabel}>{t('farmer.profile.mobile')}</Text>
        <Text style={styles.detailValue}>{personalDetails.mobile}</Text>
      </View>

      <View style={styles.detailRow}>
        <Text style={styles.detailLabel}>{t('farmer.profile.aadhaar')}</Text>
        <Text style={styles.detailValue}>{personalDetails.aadhaar}</Text>
      </View>

      <View style={styles.detailRow}>
        <Text style={styles.detailLabel}>{t('farmer.profile.yearsInOrganic')}</Text>
        <Text style={styles.detailValue}>
          {personalDetails.yearsInOrganic
            ? t('farmer.profile.yearsValue', { years: personalDetails.yearsInOrganic })
            : ''}
        </Text>
      </View>

      <View style={[styles.detailRow, styles.noBottomBorder]}>
        <Text style={styles.detailLabel}>{t('farmer.profile.farmingType')}</Text>
        <View style={styles.iconTextRow}>
          <Icon name="eco" size={13} color={colors.brandGreen} />
          <Text style={[styles.detailValue, styles.greenValue]}>
            {farmingTypeLabel(personalDetails.farmingType) || t('farmer.profile.personal.notProvided')}
          </Text>
        </View>
      </View>
    </ProfileSectionCard>
  );
}
