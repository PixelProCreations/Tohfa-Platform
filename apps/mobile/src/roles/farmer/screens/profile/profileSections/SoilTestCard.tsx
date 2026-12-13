import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { Icon, Skeleton } from '@tohfa/mobile-ui';
import type { SoilTestRecord } from '../../../api/soil';
import { t } from '../../../../../i18n/farmer';
import { authPalette as P, colors } from '../../../theme';
import { ProfileSectionCard, type ProfileExpandProps } from './ProfileSectionCard';
import { SoilSummaryBody } from './SoilSummaryBody';
import { styles } from './profileStyles';

export function SoilTestCard({
  soilLoading,
  latestSoilTest,
  onHistory,
  onUploadSoilTest,
  uploadDisabled = false,
  expanded,
  onToggleExpand,
}: ProfileExpandProps & {
  soilLoading: boolean;
  latestSoilTest: SoilTestRecord | null;
  onHistory: () => void;
  /** Opens the existing UploadNewSoilTest flow; omitted -> no button (nowhere to go). */
  onUploadSoilTest?: (() => void) | undefined;
  /** True while the farm the test would be logged against is not yet known. */
  uploadDisabled?: boolean;
}): React.JSX.Element {
  return (
    <ProfileSectionCard
      sectionId="soil"
      iconName="science"
      iconColor={P.yellow900}
      iconBoxStyle={styles.iconBoxAmber}
      title={t('farmer.profile.soil.title')}
      subtitle={t('farmer.profile.soil.subtitle')}
      actionLabel={t('farmer.common.history')}
      onAction={onHistory}
      expanded={expanded}
      onToggleExpand={onToggleExpand}
    >

      {/* Real latest test, or the same honest "no test yet" state
              SoilTestScreen/SoilManagementScreen use -- never a sample
              reading (date, pH, EC, TDS all used to be hardcoded here). */}
      {soilLoading ? <Skeleton height={140} /> : <SoilSummaryBody test={latestSoilTest} />}

      {/* The one upload affordance on this card. It only navigates: the form,
          picker, signed upload and save all live in UploadNewSoilTestScreen. */}
      {onUploadSoilTest ? (
        <TouchableOpacity
          style={[styles.soilUploadButton, uploadDisabled && styles.soilUploadButtonDisabled]}
          onPress={onUploadSoilTest}
          disabled={uploadDisabled}
          accessibilityRole="button"
          accessibilityState={{ disabled: uploadDisabled }}
        >
          <Icon name="upload" size={18} color={colors.white} />
          <Text style={styles.soilUploadButtonText}>{t('farmer.profile.soil.uploadSoilTest')}</Text>
        </TouchableOpacity>
      ) : null}
    </ProfileSectionCard>
  );
}
