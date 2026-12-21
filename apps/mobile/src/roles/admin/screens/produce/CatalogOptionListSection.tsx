/**
 * One admin-managed master list on Farm Data (Plants, Livestock, Assets): the options a farmer's dropdown offers
 * for one kind, retired ones included. One component for every kind; the scope says which list:
 *   Plants    -> the kind the Plants CatalogKindSwitch selects (PLANT_TYPE / APPLICATION_METHOD / INPUT_PURPOSE)
 *   Livestock -> LIVESTOCK_SPECIES; a species card (or its Breeds link) opens LIVESTOCK_BREED for that species,
 *                with a back link to the species
 *   Assets    -> the kind CatalogKindSwitch selects (TOOL / EQUIPMENT / MACHINERY / FUEL_TYPE)
 *
 * The card is the Crops tab's: name and status badge on top, Tamil name and code under it, then the usage hint
 * ("Used by N farm records", informational), then Edit and Retire / Activate. A retired option stays in the list,
 * greyed (muted name) with a Retired badge, and offers Activate, so it is never lost.
 *
 * The parent (CropDataScreen) owns the search text (its search box) and the "+ Add" CTA in its bottom bar, and only
 * mounts this with admin.catalog_options.manage, so the list hook never runs for an admin who cannot see it.
 */
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { tokens } from '@tohfa/design-tokens';
import type { CatalogOptionDto, CatalogOptionKind } from '../../api/catalogOptions';
import { useCatalogOptionList } from '../../api/catalogOptionsHooks';
import { t, type TranslationKey } from '../../i18n';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../theme';
import { CatalogOptionForm } from './CatalogOptionForm';
import { CatalogOptionRetireConfirm } from './CatalogOptionRetireConfirm';
import {
  ASSET_KINDS,
  ASSET_KIND_LABEL,
  CATALOG_HEADING,
  catalogUsageText,
  filterCatalogOptions,
  type AssetCatalogKind,
  type CatalogParent,
  type CatalogScope,
} from './catalogOptionLogic';
import { BackArrowIcon } from './produceIcons';
import { ProduceStatusBadge } from './produceParts';
import { PRODUCE_DASH, localizedTaxonomyName } from './produceLogic';

export interface CatalogOptionListSectionProps {
  scope: CatalogScope;
  /** The Farm Data search box's text; matches the name or the Tamil name. */
  searchQuery: string;
  locale: string;
  /** The parent's "+ Add" CTA was pressed: show the add form for this scope. */
  addOpen: boolean;
  onCloseAdd: () => void;
  /** A species card was opened: list its breeds. */
  onOpenBreeds: (species: CatalogParent) => void;
  /** Back from a species' breeds to the species list. */
  onBackToSpecies: () => void;
}

export function CatalogOptionListSection({
  scope,
  searchQuery,
  locale,
  addOpen,
  onCloseAdd,
  onOpenBreeds,
  onBackToSpecies,
}: CatalogOptionListSectionProps): React.JSX.Element {
  const list = useCatalogOptionList(
    scope.parent === undefined ? { kind: scope.kind } : { kind: scope.kind, parentId: scope.parent.id },
    { enabled: true },
  );
  const [editing, setEditing] = useState<CatalogOptionDto | null>(null);
  const [statusTarget, setStatusTarget] = useState<CatalogOptionDto | null>(null);

  const isSpeciesList = scope.kind === 'LIVESTOCK_SPECIES';
  const items = list.data === undefined ? undefined : filterCatalogOptions(list.data.items, searchQuery);
  const heading =
    scope.kind === 'LIVESTOCK_BREED'
      ? t('produce.catalog.heading.breeds', { species: scope.parent?.name ?? PRODUCE_DASH })
      : t(CATALOG_HEADING[scope.kind]);

  const openBreeds = (item: CatalogOptionDto) => onOpenBreeds({ id: item.id, name: localizedTaxonomyName(item.name, item.nameTa, locale) });

  return (
    <View>
      {scope.parent !== undefined && (
        <TouchableOpacity
          testID="catalog.backToSpecies"
          style={styles.backRow}
          onPress={onBackToSpecies}
          activeOpacity={0.7}
          accessibilityRole="button"
        >
          <BackArrowIcon size={18} color={adminColors.brandDeep} />
          <Text style={styles.backText}>{t('produce.catalog.backToSpecies')}</Text>
        </TouchableOpacity>
      )}

      <View style={styles.headingRow}>
        <Text style={styles.sectionHeading} testID="catalog.heading">
          {heading}
        </Text>

        {items !== undefined && (
          <Text style={styles.countText} testID="catalog.count">
            {t('produce.catalog.count', { count: items.length })}
          </Text>
        )}
      </View>

      {list.data === undefined && list.isError ? (
        <View testID="catalog.error">
          <Text style={styles.stateHint}>{t('produce.catalog.loadError')}</Text>
          <TouchableOpacity
            style={styles.pillButton}
            onPress={() => void list.refetch()}
            activeOpacity={0.7}
            accessibilityRole="button"
            testID="catalog.retry"
          >
            <Text style={styles.pillButtonText}>{t('async.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : items === undefined ? (
        <Text style={styles.stateHint} testID="catalog.loading">
          {t('async.loading')}
        </Text>
      ) : items.length === 0 ? (
        <Text style={[styles.stateHint, styles.emptyBlock]} testID="catalog.empty">
          {(list.data?.items.length ?? 0) > 0 && searchQuery.trim() !== ''
            ? t('produce.cropData.searchEmpty')
            : t('produce.catalog.empty')}
        </Text>
      ) : (
        <View style={styles.listContainer}>
          {items.map((item) => {
            const active = item.isActive === true;
            const body = (
              <>
                <View style={styles.cardTopRow}>
                  <Text testID={`catalog.title.${item.id}`} style={[styles.cardItemTitle, !active && styles.cardItemTitleRetired]}>
                    {item.name}
                  </Text>
                  <ProduceStatusBadge
                    label={active ? t('produce.status.active') : t('produce.catalog.status.retired')}
                    tone={active ? 'success' : 'default'}
                  />
                </View>
                {/* Tamil name, then the code where the kind has one (a species or an input purpose). */}
                <Text style={styles.cardItemSubtitle}>
                  {item.code === null ? (item.nameTa ?? PRODUCE_DASH) : `${item.nameTa ?? PRODUCE_DASH} · ${item.code}`}
                </Text>
                <Text style={styles.cardItemMeta}>{catalogUsageText(item.usageCount)}</Text>

                <View style={styles.cardActionsRow}>
                  {isSpeciesList && (
                    <TouchableOpacity
                      testID={`catalog.breeds.${item.id}`}
                      onPress={() => openBreeds(item)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      style={styles.actionTouch}
                    >
                      <Text style={styles.actionLinkText}>{t('produce.catalog.action.breeds')}</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    testID={`catalog.edit.${item.id}`}
                    onPress={() => setEditing(item)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    style={styles.actionTouch}
                  >
                    <Text style={styles.actionLinkText}>{t('produce.action.edit')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID={active ? `catalog.retire.${item.id}` : `catalog.activate.${item.id}`}
                    onPress={() => setStatusTarget(item)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    style={styles.actionTouch}
                  >
                    <Text style={[styles.actionLinkText, active ? styles.actionDangerText : styles.actionSuccessText]}>
                      {active ? t('produce.action.retire') : t('produce.action.activate')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            );
            // A species card opens its breeds; every other card is not a button itself.
            return isSpeciesList ? (
              <TouchableOpacity
                key={item.id}
                testID={`catalog.card.${item.id}`}
                style={styles.cardItem}
                onPress={() => openBreeds(item)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('produce.catalog.openBreedsA11y', { name: item.name })}
              >
                {body}
              </TouchableOpacity>
            ) : (
              <View key={item.id} testID={`catalog.card.${item.id}`} style={styles.cardItem}>
                {body}
              </View>
            );
          })}
        </View>
      )}

      {addOpen && <CatalogOptionForm scope={scope} locale={locale} onClose={onCloseAdd} />}
      {editing !== null && <CatalogOptionForm scope={scope} item={editing} locale={locale} onClose={() => setEditing(null)} />}
      {statusTarget !== null && (
        <CatalogOptionRetireConfirm option={statusTarget} locale={locale} onClose={() => setStatusTarget(null)} />
      )}
    </View>
  );
}

export interface CatalogKindSwitchProps<K extends CatalogOptionKind = AssetCatalogKind> {
  selected: K;
  onSelect: (kind: K) => void;
  /** The chips, left to right. Defaults to the Assets tab's four kinds. */
  kinds?: readonly K[] | undefined;
  /** Each chip's label. Defaults to the Assets labels. */
  labels?: Readonly<Record<K, TranslationKey>> | undefined;
  testID?: string | undefined;
}

/**
 * A tab's switch between its lists, in the Farm Data chip style: the Assets tab's four lists by default, and the
 * Plants tab's plant types / application methods / input purposes when given those kinds.
 */
export function CatalogKindSwitch<K extends CatalogOptionKind = AssetCatalogKind>({
  selected,
  onSelect,
  kinds,
  labels,
  testID = 'catalog.kindSwitch',
}: CatalogKindSwitchProps<K>): React.JSX.Element {
  const chips = (kinds ?? ASSET_KINDS) as readonly K[];
  const chipLabels = (labels ?? ASSET_KIND_LABEL) as Readonly<Record<K, TranslationKey>>;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.kindRow}
      testID={testID}
    >
      {chips.map((kind) => {
        const isActive = kind === selected;
        return (
          <TouchableOpacity
            key={kind}
            testID={`catalog.kind.${kind}`}
            style={[styles.kindChip, isActive && styles.kindChipActive]}
            onPress={() => onSelect(kind)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ selected: isActive }}
          >
            <Text style={[styles.kindChipText, isActive && styles.kindChipTextActive]}>{t(chipLabels[kind])}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: adminSpacing.xs,
    minHeight: tokens.size.minTouchTarget,
  },
  backText: { ...adminType.rowTitle, color: adminColors.brandDeep },
  headingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.sm,
  },
  sectionHeading: { ...adminType.sectionHead, color: adminColors.brandDeep, flexShrink: 1 },
  countText: { ...adminType.body, color: adminColors.muted },
  stateHint: { ...adminType.body, color: adminColors.muted, marginBottom: adminSpacing.sm },
  // The empty list gets the room a short list would take.
  emptyBlock: { paddingVertical: adminSpacing.xl, paddingHorizontal: adminSpacing.md },
  listContainer: { gap: adminSpacing.sm },
  cardItem: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.xs,
  },
  cardItemTitle: { ...adminType.sectionHead, color: adminColors.ink, flexShrink: 1 },
  cardItemTitleRetired: { color: adminColors.muted },
  cardItemSubtitle: { ...adminType.body, color: adminColors.muted, marginBottom: adminSpacing.xs },
  cardItemMeta: { ...adminType.rowMeta, color: adminColors.muted, marginBottom: adminSpacing.xs },
  cardActionsRow: {
    flexDirection: 'row',
    gap: adminSpacing.lg,
    marginTop: adminSpacing.xs,
    paddingTop: adminSpacing.xs,
    borderTopWidth: 1,
    borderTopColor: adminColors.canvas,
  },
  actionTouch: { minHeight: tokens.size.minTouchTarget, justifyContent: 'center' },
  actionLinkText: { ...adminType.rowTitle, color: adminColors.brandDeep },
  actionDangerText: { color: adminColors.danger.text },
  actionSuccessText: { color: adminColors.success.text },
  pillButton: {
    minHeight: tokens.size.buttonSmallHeight,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillButtonText: { ...adminType.rowTitle, color: adminColors.ink },
  kindRow: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.xs, paddingBottom: adminSpacing.sm },
  kindChip: {
    minHeight: tokens.size.buttonSmallHeight,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xs,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.canvas,
    borderWidth: 1,
    borderColor: adminColors.border,
    justifyContent: 'center',
  },
  kindChipActive: { backgroundColor: adminColors.brand, borderColor: adminColors.brand },
  kindChipText: { ...adminType.rowTitle, color: adminColors.ink },
  kindChipTextActive: { color: adminColors.onBrand },
});
