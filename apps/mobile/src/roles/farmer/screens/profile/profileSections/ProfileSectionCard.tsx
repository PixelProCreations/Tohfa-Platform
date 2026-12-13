import React, { useState } from 'react';
import { Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon } from '@tohfa/mobile-ui';
import Svg, { Path } from 'react-native-svg';
import { t } from '../../../../../i18n/farmer';
import { authPalette as P, colors } from '../../../theme';
import { CARD_ACTION_HIT_SLOP } from './profileHelpers';
import { styles } from './profileStyles';

export type ProfileSectionId =
  | 'personal'
  | 'farm'
  | 'certifications'
  | 'audits'
  | 'rating'
  | 'soil';

export interface ProfileExpandProps {
  expanded?: boolean | undefined;
  onToggleExpand?: (() => void) | undefined;
}

interface ProfileSectionCardProps extends ProfileExpandProps {
  sectionId: ProfileSectionId;
  iconName: string;
  iconColor: string;
  iconBoxStyle: StyleProp<ViewStyle>;
  title: string;
  subtitle: string;
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
  actionTestID?: string | undefined;
  actionAsPill?: boolean | undefined;
  children: React.ReactNode;
}

function SectionChevron({ expanded }: { expanded: boolean }): React.JSX.Element {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path
        d={expanded ? 'M18 15L12 9L6 15' : 'M6 9L12 15L18 9'}
        stroke={expanded ? P.deepGreen : P.slate400}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * Shared expandable card chrome for every section on Farmer ProfileScreen.
 * Keeps the section icon/title toggle separate from the right-hand action link
 * ("Edit", "Manage", etc.) and renders body content cleanly when expanded.
 */
export function ProfileSectionCard({
  sectionId,
  iconName,
  iconColor,
  iconBoxStyle,
  title,
  subtitle,
  actionLabel,
  onAction,
  actionTestID,
  actionAsPill = false,
  expanded,
  onToggleExpand,
  children,
}: ProfileSectionCardProps): React.JSX.Element {
  const [localExpanded, setLocalExpanded] = useState(true);
  const isExpanded = expanded ?? localExpanded;

  const handleToggle = () => {
    if (onToggleExpand) {
      onToggleExpand();
    } else {
      setLocalExpanded((prev) => !prev);
    }
  };

  const stateLabel = isExpanded
    ? t('farmer.profile.settings.sectionExpanded')
    : t('farmer.profile.settings.sectionCollapsed');

  return (
    <View style={styles.cardContainer}>
      <View style={[styles.cardHeaderRow, !isExpanded && styles.cardHeaderRowCollapsed]}>
        <TouchableOpacity
          testID={`profile.section.${sectionId}.header`}
          style={styles.cardHeaderToggleArea}
          onPress={handleToggle}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityState={{ expanded: isExpanded }}
          accessibilityLabel={`${title}, ${stateLabel}`}
        >
          <View style={[styles.cardIconBox, iconBoxStyle]}>
            <Icon name={iconName} size={18} color={iconColor} />
          </View>
          <View style={styles.cardHeaderTitleBox}>
            <Text style={styles.cardTitle}>{title}</Text>
            <Text style={styles.cardSubtitle}>{subtitle}</Text>
          </View>
        </TouchableOpacity>

        {actionLabel && onAction ? (
          <TouchableOpacity
            testID={actionTestID}
            style={[styles.cardActionButton, actionAsPill && styles.cardActionPill]}
            onPress={onAction}
            hitSlop={CARD_ACTION_HIT_SLOP}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={`${actionLabel} ${title}`}
          >
            {actionAsPill ? <Icon name="edit" size={12} color={colors.brandGreen} /> : null}
            <Text style={[styles.cardActionLink, actionAsPill && styles.cardActionPillText]}>
              {actionLabel}
            </Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          style={styles.cardChevronButton}
          onPress={handleToggle}
          hitSlop={CARD_ACTION_HIT_SLOP}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityState={{ expanded: isExpanded }}
          accessibilityLabel={`${title}, ${stateLabel}`}
        >
          <SectionChevron expanded={isExpanded} />
        </TouchableOpacity>
      </View>

      {isExpanded ? (
        <View testID={`profile.section.${sectionId}.body`} style={styles.cardExpandableBody}>
          {children}
        </View>
      ) : null}
    </View>
  );
}
