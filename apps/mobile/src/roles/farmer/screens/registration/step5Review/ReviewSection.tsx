import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Icon } from '@tohfa/mobile-ui';
import { useTheme, authPalette as P } from '../../../theme';
import { s5 } from './i18n';
import { styles } from './styles';
import type { ReviewRow } from './reviewModel';

interface Props {
  title: string;
  step: number;
  rows: ReviewRow[];
  onEditStep?: ((step: number) => void) | undefined;
}

/**
 * Hoisted to module scope on purpose: it used to be declared inside Step5Review's render, which
 * gave it a new component identity every render and so unmounted/remounted every card each time
 * the terms box was ticked or the error banner changed.
 */
export const ReviewSection: React.FC<Props> = ({ title, step, rows, onEditStep }) => {
  const { colors } = useTheme();
  return (
    <View style={[styles.section, { backgroundColor: P.creamTint8, borderColor: P.creamTint7 }]}>
      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: colors.brandGreen }]} accessibilityRole="header">
          {title.toUpperCase()}
        </Text>
        {onEditStep ? (
          <TouchableOpacity
            style={styles.editButton}
            activeOpacity={0.7}
            onPress={() => onEditStep(step)}
            accessibilityRole="button"
            accessibilityLabel={s5('editA11y', { section: title })}
          >
            <Icon name="edit_note" size={18} color={colors.brandGreen} />
            <Text style={[styles.editLink, { color: colors.brandGreen }]}>
              {s5('edit')}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <View style={styles.sectionRows}>
        {rows.map((row) => (
          <View key={row.label} style={styles.dataRow}>
            <Text style={[styles.dataLabel, { color: colors.textSubtle }]}>{row.label}</Text>
            <View style={styles.dataValueCol}>
              <Text
                style={[styles.dataValue, { color: row.highlight ? colors.brandGreen : colors.textDark }]}
                {...(row.singleLine ? { numberOfLines: 1, ellipsizeMode: 'middle' as const } : {})}
              >
                {row.value}
              </Text>
              {row.caption ? (
                <Text style={[styles.dataCaption, { color: colors.textSubtle }]} numberOfLines={1}>
                  {row.caption}
                </Text>
              ) : null}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
};
