import React, { useState, useMemo } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar } from '@tohfa/mobile-ui';
import { tokens } from '@tohfa/design-tokens';

import { useAdminMutation, useAdminQuery } from '../../api/hooks';
import { listPestLibrary, listTreatmentGuides, updateTreatmentGuide, type TreatmentGuideView } from '../../api/pestLibrary';
import { adminKeys } from '../../api/queryKeys';
import { adminErrorKey } from '../../api/errors';
import type { Can } from '../../permissions/can';
import { t } from '../../i18n';
import { AdminEmptyState } from '../warehouse/shared/AsyncStates';
import { PEST_LIBRARY_MODULE } from './PestLibraryScreen';
import { activeTogglePayload, formatAdminDate, guideListQuery, pestListQuery } from './pestFormLogic';
import {
  adminColors,
  adminOverlay,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import {
  BackArrowIcon,
  PlusIcon,
  SearchIcon,
  FilterSlidersIcon,
} from './inputsIcons';

export interface ApplicationTreatmentGuideItem {
  id: string;
  title: string;
  /** Display label of the guide's method, e.g. 'Preventive' or 'Integrated Pest Management'. */
  guideType: string;
  /** Coarse grouping derived from the method. */
  category?: 'Input Application' | 'Pest Treatment';
  /** The linked pest's name, or 'None' when the guide has no pest. */
  linkedItem: string;
  /** False when the guide has no pestId; the card then omits the Linked line. */
  hasLinkedPest?: boolean;
  crops: string;
  status: 'Published' | 'Draft';
  version: string;
  /** False once retired (BR-309); retired guides are listed only with "Include retired". */
  isActive?: boolean | undefined;
  /** The server row, so the edit form starts from real values. */
  raw?: TreatmentGuideView | undefined;
}

export type TreatmentGuideItem = ApplicationTreatmentGuideItem;

/** Query-key module for the treatment-guide list; AddNewGuideScreen invalidates this prefix after a create. */
export const TREATMENT_GUIDES_MODULE = 'treatmentGuides';

/**
 * Maps an API guide onto the card the list renders. The API stores the form's
 * guide type as a snake_case `method`; 'organic' (legacy) and 'organic_treatment'
 * read as an input application, every other method as a pest treatment.
 * `pestId` is a uuid, so the name comes from `pestName` (one pest-list load mapped by id).
 */
const METHOD_LABELS: Record<string, string> = {
  preventive: 'Preventive',
  curative: 'Curative',
  integrated_pest_management: 'Integrated Pest Management',
  nutritional: 'Nutritional',
  organic_treatment: 'Organic Treatment',
  organic: 'Input Application',
};

function humanizeMethod(method: string): string {
  const spaced = method.replace(/_/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Resolves a pest id to its display name; the screen supplies one backed by a single list load. */
export type PestNameResolver = (pestId: string) => string;

export function toTreatmentGuideItem(
  g: TreatmentGuideView,
  pestName: PestNameResolver = () => t('pestCatalog.guide.pestNotListed'),
): ApplicationTreatmentGuideItem {
  const isInputApplication = g.method === 'organic' || g.method === 'organic_treatment';
  return {
    id: g.id,
    title: g.title,
    guideType: METHOD_LABELS[g.method] ?? humanizeMethod(g.method),
    category: isInputApplication ? 'Input Application' : 'Pest Treatment',
    linkedItem: g.pestId ? pestName(g.pestId) : 'None',
    hasLinkedPest: Boolean(g.pestId),
    crops: g.cropName ?? 'All crops',
    status: g.isActive ? 'Published' : 'Draft',
    version: g.isActive ? 'Published' : 'Draft',
    isActive: g.isActive,
    raw: g,
  };
}

/** "Version History" lines from the row's real timestamps; a missing date is left out, never invented. */
export function guideHistoryLines(item: ApplicationTreatmentGuideItem): string[] {
  const created = formatAdminDate(item.raw?.createdAt);
  const updated = formatAdminDate(item.raw?.updatedAt);
  return [
    created ? t('pestCatalog.history.created', { date: created }) : '',
    updated ? t('pestCatalog.history.updated', { date: updated }) : '',
  ].filter((line) => line.length > 0);
}

export interface ApplicationTreatmentGuidesScreenProps {
  /** Fail closed: without `can` nothing is listed and no write action is offered. */
  can?: Can | undefined;
  onBack: () => void;
  onAddNewGuide: () => void;
  onSelectGuide?: (guide: ApplicationTreatmentGuideItem) => void;
  onEditGuide?: (guide: ApplicationTreatmentGuideItem) => void;
}

export function ApplicationTreatmentGuidesScreen({
  can,
  onBack,
  onAddNewGuide,
  onSelectGuide,
  onEditGuide,
}: ApplicationTreatmentGuidesScreenProps): React.JSX.Element {
  const canView = can?.('pest.library.view') === true;
  const canManage = can?.('pest.library.manage') === true;
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Published' | 'Draft'>('All');
  const [includeRetired, setIncludeRetired] = useState(false);
  const listQuery = guideListQuery(includeRetired);
  // One list load for every card (never one request per guide). Includes retired pests so a guide
  // linked to a retired pest still shows its name.
  const pestQuery = pestListQuery(true);
  const pestsQuery = useAdminQuery(
    adminKeys.scoped(PEST_LIBRARY_MODULE, undefined, { resource: 'list', ...pestQuery }),
    (signal) => listPestLibrary(pestQuery, signal),
    { enabled: canView },
  );
  const guidesQuery = useAdminQuery(
    adminKeys.scoped(TREATMENT_GUIDES_MODULE, undefined, { ...listQuery }),
    (signal) => listTreatmentGuides(listQuery, signal),
    { enabled: canView },
  );
  const toggleActive = useAdminMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateTreatmentGuide(id, activeTogglePayload(isActive)),
    invalidates: [adminKeys.module(TREATMENT_GUIDES_MODULE)],
  });

  /** Retire / reactivate after an explicit confirm; nothing is sent on Cancel. */
  const confirmToggleActive = (item: ApplicationTreatmentGuideItem) => {
    const active = item.isActive !== false;
    Alert.alert(
      t(active ? 'pestCatalog.retire.guideTitle' : 'pestCatalog.reactivate.guideTitle', { name: item.title }),
      t(active ? 'pestCatalog.retire.guideBody' : 'pestCatalog.reactivate.guideBody'),
      [
        { text: t('pestCatalog.action.cancel'), style: 'cancel' },
        {
          text: t(active ? 'pestCatalog.action.retire' : 'pestCatalog.action.reactivate'),
          style: active ? 'destructive' : 'default',
          onPress: () =>
            toggleActive.mutate(
              { id: item.id, isActive: active },
              { onError: (err) => Alert.alert(t('pestCatalog.error.saveTitle'), t(adminErrorKey(err))) },
            ),
        },
      ],
    );
  };
  const guides = useMemo<ApplicationTreatmentGuideItem[]>(
    () => {
      const names = new Map((pestsQuery.data?.items ?? []).map((p) => [p.id, p.name] as const));
      const pestName: PestNameResolver = (id) =>
        names.get(id) ?? (pestsQuery.isLoading ? t('pestCatalog.picker.loading') : t('pestCatalog.guide.pestNotListed'));
      return (guidesQuery.data?.items ?? []).map((g) => toTreatmentGuideItem(g, pestName));
    },
    [guidesQuery.data, pestsQuery.data, pestsQuery.isLoading],
  );

  const filteredGuides = useMemo(() => {
    return guides.filter((g) => {
      if (searchQuery.trim().length > 0) {
        const q = searchQuery.toLowerCase().trim();
        const matchesQuery =
          g.title.toLowerCase().includes(q) ||
          g.linkedItem.toLowerCase().includes(q) ||
          g.crops.toLowerCase().includes(q) ||
          g.guideType.toLowerCase().includes(q);
        if (!matchesQuery) return false;
      }

      if (statusFilter !== 'All' && g.status !== statusFilter) {
        return false;
      }

      return true;
    });
  }, [guides, searchQuery, statusFilter]);

  return (
    <View style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* Header Banner */}
      <View style={styles.headerBanner}>
        <View style={styles.headerTopRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <BackArrowIcon />
          </TouchableOpacity>

          <View style={styles.headerTextGroup}>
            <Text style={styles.headerTitle}>Application & Treatment Guides</Text>
            <Text style={styles.headerSubtitle}>
              {guides.length} guide{guides.length === 1 ? '' : 's'} · Input and pest treatment
            </Text>
          </View>

          {canManage ? (
            <TouchableOpacity
              style={styles.addCircleBtn}
              onPress={onAddNewGuide}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Add New Guide"
              testID="guide-add"
            >
              <PlusIcon size={20} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {!canView ? (
          <AdminEmptyState
            title={t('pestCatalog.guides.noAccess.title')}
            subtitle={t('pestCatalog.guides.noAccess.body')}
            variant="compact"
            testID="guide-no-access"
          />
        ) : (
        <>
        {/* Search Bar */}
        <View style={styles.searchContainer}>
          <View style={styles.searchIconWrap}>
            <SearchIcon />
          </View>
          <TextInput
            style={styles.searchInput}
            placeholder="Search common or scientific name"
            placeholderTextColor={adminColors.placeholder}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          <TouchableOpacity
            style={styles.filterBtn}
            onPress={() => {
              setStatusFilter((prev) =>
                prev === 'All' ? 'Published' : prev === 'Published' ? 'Draft' : 'All'
              );
            }}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Toggle filter"
          >
            <FilterSlidersIcon />
          </TouchableOpacity>
        </View>

        {/* Include retired toggle (sends includeInactive=true) */}
        <View style={styles.statusChipsRow}>
          <TouchableOpacity
            style={[styles.statusChip, includeRetired && styles.statusChipActive]}
            onPress={() => setIncludeRetired((v) => !v)}
            activeOpacity={0.8}
            accessibilityRole="switch"
            accessibilityState={{ checked: includeRetired }}
            testID="guide-include-retired"
          >
            <Text style={[styles.statusChipText, includeRetired && styles.statusChipTextActive]}>
              {t('pestCatalog.filter.includeRetired')}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Records Count Line */}
        <View style={styles.countRow}>
          <Text style={styles.recordsCountText}>
            {filteredGuides.length} record{filteredGuides.length === 1 ? '' : 's'}
          </Text>
          {statusFilter !== 'All' && (
            <TouchableOpacity onPress={() => setStatusFilter('All')} activeOpacity={0.7}>
              <Text style={styles.clearFilterText}>Filter: {statusFilter} (Clear)</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Guides List */}
        <View style={styles.cardsList}>
          {filteredGuides.map((item) => {
            const isRetired = item.isActive === false;
            const isPublished = !isRetired && item.status === 'Published';
            return (
              <View key={item.id} style={styles.guideCard}>
                <Text style={styles.guideMetaText}>
                  {item.guideType}
                  {item.hasLinkedPest === false ? '' : ` · ${t('pestCatalog.guides.linked', { name: item.linkedItem })}`}
                  {` · Crops: ${item.crops}`}
                </Text>

                <View style={styles.guideTitleRow}>
                  <Text style={styles.guideTitleText}>{item.title}</Text>
                  <View
                    style={[
                      styles.badgePill,
                      isPublished ? styles.badgePublished : styles.badgeDraft,
                    ]}
                  >
                    <Text
                      style={[
                        styles.badgeText,
                        isPublished ? styles.badgeTextPublished : styles.badgeTextDraft,
                      ]}
                    >
                      {isRetired ? t('pestCatalog.badge.retired') : item.version}
                    </Text>
                  </View>
                </View>

                {/* Actions Row */}
                <View style={styles.actionsRow}>
                  <TouchableOpacity
                    onPress={() => {
                      if (onSelectGuide) {
                        onSelectGuide(item);
                      } else {
                        Alert.alert(item.title, `Viewing guide details for ${item.linkedItem}.`);
                      }
                    }}
                    activeOpacity={0.7}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={styles.actionText}>View</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      Alert.alert(
                        'Version History',
                        [
                          item.title,
                          '',
                          `Current: ${isRetired ? t('pestCatalog.badge.retired') : item.version}`,
                          ...guideHistoryLines(item),
                        ].join('\n'),
                      );
                    }}
                    activeOpacity={0.7}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={styles.actionText}>Version History</Text>
                  </TouchableOpacity>

                  {canManage ? (
                    <TouchableOpacity
                      onPress={() => onEditGuide?.(item)}
                      activeOpacity={0.7}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      testID={`guide-edit-${item.id}`}
                    >
                      <Text style={styles.actionText}>Edit</Text>
                    </TouchableOpacity>
                  ) : null}

                  {canManage ? (
                    <TouchableOpacity
                      onPress={() => confirmToggleActive(item)}
                      disabled={toggleActive.isPending}
                      activeOpacity={0.7}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      testID={`guide-toggle-${item.id}`}
                    >
                      <Text style={styles.actionText}>
                        {isRetired ? t('pestCatalog.action.reactivate') : t('pestCatalog.action.retire')}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>

        {guidesQuery.isLoading && (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptySubtitle}>Loading guides…</Text>
          </View>
        )}

        {guidesQuery.isError && (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyTitle}>Could not load guides</Text>
            <TouchableOpacity onPress={() => void guidesQuery.refetch()} activeOpacity={0.7} testID="guide-retry">
              <Text style={styles.clearFilterText}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        {!guidesQuery.isLoading && !guidesQuery.isError && filteredGuides.length === 0 && (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyTitle}>No application guides found</Text>
            <Text style={styles.emptySubtitle}>Try searching for another crop, pest or input name.</Text>
          </View>
        )}
        </>
        )}

        <View style={{ height: adminSpacing.xxxl }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  headerBanner: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: 8,
    paddingBottom: adminSpacing.md,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: {
    padding: 4,
    marginRight: adminSpacing.xs,
  },
  headerTextGroup: {
    flex: 1,
    paddingHorizontal: 4,
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
  },
  headerSubtitle: {
    ...adminType.caption,
    color: adminColors.onBrand,
    opacity: 0.9,
    marginTop: 2,
  },
  addCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: adminRadius.full,
    backgroundColor: adminOverlay.whitePill,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: adminSpacing.xs,
  },
  scroll: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  scrollContent: {
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.xxxl,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    minHeight: tokens.size.adminButtonHeight,
    marginBottom: adminSpacing.md,
    ...adminShadow.sm,
  },
  searchIconWrap: {
    marginRight: adminSpacing.sm,
  },
  searchInput: {
    flex: 1,
    ...adminType.readableBody,
    color: adminColors.ink,
    paddingVertical: adminSpacing.xs,
  },
  filterBtn: {
    padding: 6,
    marginLeft: adminSpacing.xs,
  },
  countRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: adminSpacing.sm,
    paddingHorizontal: 2,
  },
  recordsCountText: {
    ...adminType.rowMeta,
    color: adminColors.muted,
  },
  clearFilterText: {
    ...adminType.rowTitle,
    color: adminColors.brand,
  },
  cardsList: {
    rowGap: 12,
  },
  guideCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    ...adminShadow.sm,
  },
  guideMetaText: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    marginBottom: 6,
  },
  guideTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: adminSpacing.md,
  },
  guideTitleText: {
    ...adminType.sectionHead,
    flex: 1,
    color: adminColors.ink,
    lineHeight: 19,
  },
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: adminRadius.sm,
    alignSelf: 'flex-start',
  },
  badgePublished: {
    backgroundColor: adminColors.success.bg,
  },
  badgeDraft: {
    backgroundColor: adminColors.warning.bg,
  },
  badgeText: {
    ...adminType.caption,
  },
  badgeTextPublished: {
    color: adminColors.success.text,
  },
  badgeTextDraft: {
    color: adminColors.warning.text,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: 18,
    paddingTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: adminColors.border,
  },
  actionText: {
    ...adminType.rowTitle,
    color: adminColors.brandDeep,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  emptyTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  emptySubtitle: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    marginTop: 4,
  },
  // "Include retired" chip: copied from PestLibraryScreen's status chip so both lists look the same.
  statusChipsRow: {
    flexDirection: 'row',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.sm,
  },
  statusChip: {
    paddingVertical: adminSpacing.sm,
    paddingHorizontal: adminSpacing.mdLg,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  statusChipActive: {
    backgroundColor: adminColors.brandTint,
    borderColor: adminColors.brand,
  },
  statusChipText: {
    ...adminType.caption,
    color: adminColors.ink,
  },
  statusChipTextActive: {
    color: adminColors.brand,
    fontWeight: '700',
  },
});
