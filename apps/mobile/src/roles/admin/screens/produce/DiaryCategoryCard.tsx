/**
 * One diary activity category on the Farm Data > Diary tab (BR-256), in the
 * owner-approved card layout that replaced the old key-value table:
 *
 *   header      localized name (bold) .................. status badge
 *               N activities (muted; the internal key is never shown, it stays in testIDs)
 *   chips       one pill per ACTIVE sub-activity, wrapping; a crop-count badge when
 *               the sub-activity is limited to certain crops; more than
 *               CHIP_FOLD_COUNT fold behind "+N more"
 *   footer      divider, then [Retire] while the category is active, [Activate] once it is retired (text), [Edit] (outlined), manager only; there is no View, it only
 *               repeated what the card already shows
 *
 * Why there are no Description / Created By / Last Updated rows: the server
 * sends none of them (DiaryCategoryWithSubsDto has no such field), and a row
 * of dashes told the admin nothing. If the server grows them, add them here
 * only when a value is present.
 *
 * Retired sub-activities (isActive=false) are not shown anywhere on the card: not as chips, not in the count line,
 * not in the "+N more" fold. The server keeps the row (old farm-diary entries point at it), but to the admin who
 * removed it in the Edit form it is gone. The Edit form prefills only active ones too (diaryEditLogic).
 * A category left with none shows the "No sub-activities yet" line. The category's own Inactive badge is unchanged.
 *
 * Every field but `key` may be missing (the DTO is defensive, see api/produce):
 * the name falls back to the key, and a sub-activity with no key is skipped,
 * the same rule diaryRows in produceLogic applies to the list and its search.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { tokens } from '@tohfa/design-tokens';
import type { DiaryCategoryWithSubsDto } from '../../api/produce';
import { t } from '../../i18n';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../theme';
import { ProduceStatusBadge } from './produceParts';
import { localizedTaxonomyName } from './produceLogic';

/** Chips shown before the rest fold behind "+N more" (owner's design, not a business threshold). */
export const CHIP_FOLD_COUNT = 4;

/**
 * The owner found the card too small, and no admin type token is bigger than 13px except the 19px title. So the
 * card keeps each admin style's weight and overrides only its size and line height with the platform scale
 * (typeStyle.body 14/20 for the readable lines, typeStyle.small 12/16 for the crop badge).
 */
const READ_TEXT = { fontSize: tokens.typeStyle.body.size, lineHeight: tokens.typeStyle.body.lineHeight };
const SMALL_TEXT = { fontSize: tokens.typeStyle.small.size, lineHeight: tokens.typeStyle.small.lineHeight };

export interface DiaryCategoryCardProps {
  category: DiaryCategoryWithSubsDto;
  /** The app language; 'ta' prefers nameTa where one exists. */
  locale: string;
  /** Crop id -> display name, for the linked-crop badge's accessibility label. Optional: without it the label says only the count. */
  cropNameById?: ReadonlyMap<string, string> | undefined;
  /** The user holds admin.diary_taxonomy.manage; only then are Retire and Edit shown. */
  canManage: boolean;
  /** Opens the Diary activity form in edit mode for this category. */
  onEdit: () => void;
  /** The status button: Retire on an active category, Activate on a retired one (the screen reads the status itself). */
  onRetire: () => void;
}

export interface DiaryChip {
  key: string;
  name: string;
  /** The crop ids the sub-activity is limited to; empty means every crop. */
  cropIds: string[];
}

/**
 * The category's ACTIVE sub-activities as chips, in server order; entries without a key are skipped, and so is
 * anything whose isActive is not exactly true (the same rule the Edit form's activeSubs uses, so card and form agree).
 */
export function diaryChips(category: DiaryCategoryWithSubsDto, locale: string): DiaryChip[] {
  const chips: DiaryChip[] = [];
  for (const s of category.subActivities ?? []) {
    if (typeof s.key !== 'string' || s.key === '' || s.isActive !== true) continue;
    chips.push({
      key: s.key,
      name: localizedTaxonomyName(s.name ?? s.key, s.nameTa, locale),
      cropIds: Array.isArray(s.cropIds) ? s.cropIds.filter((id): id is string => typeof id === 'string' && id !== '') : [],
    });
  }
  return chips;
}

function activitiesCountText(count: number): string {
  return count === 1 ? t('produce.diary.activitiesCountOne') : t('produce.diary.activitiesCount', { count });
}

function cropsCountText(count: number): string {
  return count === 1 ? t('produce.diary.cropsLinkedOne') : t('produce.diary.cropsLinked', { count });
}

/** A chip's screen-reader label: name, then the linked crops by name (or their count when no name is known). */
export function diaryChipA11yLabel(chip: DiaryChip, cropNameById: ReadonlyMap<string, string> | undefined): string {
  const parts = [chip.name];
  if (chip.cropIds.length > 0) {
    const names = chip.cropIds.map((id) => cropNameById?.get(id)).filter((n): n is string => typeof n === 'string' && n !== '');
    parts.push(names.length > 0 ? t('produce.diary.chipCropsA11y', { crops: names.join(', ') }) : cropsCountText(chip.cropIds.length));
  }
  return parts.join(', ');
}

export function DiaryCategoryCard({
  category,
  locale,
  cropNameById,
  canManage,
  onEdit,
  onRetire,
}: DiaryCategoryCardProps): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const key = category.key;
  const name = localizedTaxonomyName(category.name ?? key, category.nameTa, locale);
  const isActive = category.isActive === true;
  const chips = diaryChips(category, locale);
  const hidden = chips.length - CHIP_FOLD_COUNT;
  const visible = expanded || hidden <= 0 ? chips : chips.slice(0, CHIP_FOLD_COUNT);

  return (
    <View style={styles.card} testID={`diaryActivity.card.${key}`}>
      <View style={styles.header} testID={`diaryActivity.card.${key}.header`}>
        <View style={styles.titleRow}>
          <Text style={styles.title}>{name}</Text>
          <View style={styles.badgeSlot}>
            <ProduceStatusBadge
              label={isActive ? t('produce.status.active') : t('produce.status.inactive')}
              tone={isActive ? 'success' : 'default'}
            />
          </View>
        </View>
        <Text style={styles.meta} testID={`diaryActivity.card.${key}.meta`}>
          {activitiesCountText(chips.length)}
        </Text>
      </View>

      {chips.length === 0 ? (
        <Text style={styles.emptyChips}>{t('produce.diary.noSubActivities')}</Text>
      ) : (
        <View style={styles.chipsRow}>
          {visible.map((chip) => (
            <View
              key={chip.key}
              style={styles.chip}
              accessible
              accessibilityLabel={diaryChipA11yLabel(chip, cropNameById)}
              testID={`diaryActivity.sub.${chip.key}`}
            >
              <Text style={styles.chipText}>{chip.name}</Text>
              {chip.cropIds.length > 0 && (
                <View style={styles.cropBadge} testID={`diaryActivity.sub.${chip.key}.crops`}>
                  <Text style={styles.cropBadgeText}>{cropsCountText(chip.cropIds.length)}</Text>
                </View>
              )}
            </View>
          ))}
          {hidden > 0 && (
            <TouchableOpacity
              style={styles.moreToggle}
              onPress={() => setExpanded((v) => !v)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              hitSlop={adminSpacing.sm}
              testID={`diaryActivity.card.${key}.more`}
            >
              <Text style={styles.moreToggleText}>
                {expanded ? t('produce.diary.showLess') : t('produce.diary.moreChips', { count: hidden })}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {canManage && (
        <View style={styles.footer}>
          <TouchableOpacity
            style={styles.retireButton}
            onPress={onRetire}
            activeOpacity={0.7}
            accessibilityRole="button"
            testID={isActive ? `diaryActivity.retire.${key}` : `diaryActivity.activate.${key}`}
          >
            <Text style={isActive ? styles.retireText : styles.activateText}>
              {isActive ? t('produce.action.retire') : t('produce.action.activate')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.editButton}
            onPress={onEdit}
            activeOpacity={0.7}
            accessibilityRole="button"
            testID={`diaryActivity.edit.${key}`}
          >
            <Text style={styles.editText}>{t('produce.action.edit')}</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  header: { marginBottom: adminSpacing.md },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: adminSpacing.sm },
  title: { ...adminType.title, color: adminColors.ink, flex: 1 },
  badgeSlot: { flexShrink: 0 },
  meta: { ...adminType.rowMeta, ...READ_TEXT, color: adminColors.muted, marginTop: adminSpacing.xs },
  emptyChips: { ...adminType.rowMeta, ...READ_TEXT, color: adminColors.muted },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: adminSpacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    maxWidth: '100%',
    gap: adminSpacing.xs,
    paddingHorizontal: adminSpacing.smMd,
    paddingVertical: adminSpacing.sm,
    borderRadius: adminRadius.full,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
  },
  chipText: { ...adminType.caption, ...READ_TEXT, color: adminColors.ink, flexShrink: 1 },
  cropBadge: {
    paddingHorizontal: adminSpacing.xsSm,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.canvas,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  cropBadgeText: { ...adminType.caption, ...SMALL_TEXT, color: adminColors.muted },
  moreToggle: { paddingVertical: adminSpacing.xs, paddingHorizontal: adminSpacing.xs },
  moreToggleText: { ...adminType.caption, ...READ_TEXT, color: adminColors.brand },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: adminSpacing.sm,
    marginTop: adminSpacing.md,
    paddingTop: adminSpacing.md,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
  },
  retireButton: {
    minHeight: tokens.size.minTouchTarget,
    paddingHorizontal: adminSpacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retireText: { ...adminType.caption, ...READ_TEXT, color: adminColors.danger.text },
  activateText: { ...adminType.caption, ...READ_TEXT, color: adminColors.brand },
  editButton: {
    minHeight: tokens.size.minTouchTarget,
    paddingHorizontal: adminSpacing.lg,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editText: { ...adminType.caption, ...READ_TEXT, color: adminColors.ink },
});
