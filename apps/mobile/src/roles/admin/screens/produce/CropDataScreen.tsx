/**
 * Farm Data, formerly Crop Data (M4-S28a Crops, M4-S28b Diary, M4-S28c Platform Events; Plants, Livestock and
 * Assets are the admin-managed master lists that fill the farmer app's dropdowns).
 *
 * Data:
 *  - Plants / Livestock / Assets: GET /admin/catalog-options (admin.catalog_options.manage), one
 *    CatalogOptionListSection per tab: Plants = PLANT_TYPE, or (BR-306) APPLICATION_METHOD / INPUT_PURPOSE behind
 *    its own CatalogKindSwitch; Livestock = LIVESTOCK_SPECIES with a drill-in to a
 *    species' LIVESTOCK_BREED list; Assets = TOOL / EQUIPMENT / MACHINERY / FUEL_TYPE behind CatalogKindSwitch.
 *    The bottom "+ Add ..." CTA opens CatalogOptionForm for the list on screen. Below it the bar keeps the older
 *    shortcut into the design-only Farm Records form (+ Plant a Crop / + Register Animal / + Register Asset), with
 *    its own unchanged conditions: owner, 2026-12-10, both stay. Without the list permission the tab shows a
 *    no-access line instead of the list (the shortcut still follows its own conditions). Above the tab pills each
 *    of these tabs shows the Crops-style KPI row (CatalogKpiCards), counted from the same lists, same gate.
 *  - Crop types: GET /admin/crop-master (admin.crop_taxonomy.manage), category
 *    names from GET /catalog/categories; Activate / Deactivate is PATCH isActive.
 *  - Diary activity: GET /admin/diary/categories (admin.diary_taxonomy.manage,
 *    BR-256), every category with its sub-activities, inactive ones included:
 *    the same taxonomy a farmer's New Entry offers (active rows only there).
 *    KPI counts are computed from that list. The tab is read-only: each category
 *    is a DiaryCategoryCard (name, status, code and activity count, the
 *    sub-activities as chips). Edit opens the Farm Records Diary activity form
 *    prefilled with that category (onEditDiaryCategory); Retire asks first (AdminConfirmDialog) and then PATCHes
 *    the category isActive=false.
 *    "+ Add Diary Entry" opens the same form empty.
 *  - Platform events: GET /admin/platform-events (platform.event.manage);
 *    Remove is DELETE.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { tokens } from '@tohfa/design-tokens';
import { adminColors, adminOverlay, adminRadius, adminShadow, adminSpacing, adminType } from '../../theme';
import type { Can } from '../../permissions/can';
import { getLocale, t, type TranslationKey } from '../../i18n';
import { adminErrorKey } from '../../api/errors';
import { todayInIndia } from '../../api/pricingMappers';
import type { CropMasterDto, DiaryCategoryWithSubsDto, PlatformEventAudience, PlatformEventDto, PlatformEventType } from '../../api/produce';
import {
  useCatalogCategories,
  useCreateCropMaster,
  useCropMasterList,
  useDeletePlatformEvent,
  useDiaryCategoryList,
  usePlatformEventList,
  useUpdateCropMaster,
} from '../../api/produceHooks';
import { FarmDataStatStrip } from './FarmDataStatStrip';
import type { AddRecordTab } from '../farmers/AdminAddFarmRecordScreen';
import { CatalogKpiCards } from './CatalogKpiCards';
import { CatalogKindSwitch, CatalogOptionListSection } from './CatalogOptionListSection';
import { CropCategoryFilterSheet } from './CropCategoryFilterSheet';
import {
  CATALOG_ADD_LABEL,
  PLANT_KIND_LABEL,
  PLANT_TAB_KINDS,
  catalogScopeFor,
  type AssetCatalogKind,
  type CatalogParent,
  type CatalogTab,
  type PlantCatalogKind,
} from './catalogOptionLogic';
import { DiaryCategoryCard } from './DiaryCategoryCard';
import { DiaryRetireConfirm } from './DiaryRetireConfirm';
import { BackArrowIcon, CloseIcon, FilterSlidersIcon, SearchIcon } from './produceIcons';
import { ProduceStatusBadge, formatProduceDate } from './produceParts';
import {
  CATEGORY_SLUG,
  DESIGN_CROP_CATEGORIES,
  PRODUCE_DASH,
  countText,
  cropCategoryOptions,
  cropKpis,
  designCategoryForSlug,
  diaryKpis,
  diaryRows,
  eventKpis,
  localizedTaxonomyName,
  matchesSearch,
  recentlyAddedCount,
  type DesignCropCategory,
} from './produceLogic';

export type CropDataSegment = 'crop_types' | 'plants' | 'diary_activity' | 'livestock' | 'assets' | 'platform_events';

/**
 * The pill row, left to right. Plants and Crops were one "Plant & Crops" tab; the owner split them. Crops keeps the
 * old segment key, crop_types.
 */
const TAB_ORDER: ReadonlyArray<{ segment: CropDataSegment; label: TranslationKey }> = [
  { segment: 'diary_activity', label: 'produce.cropData.tab.diary' },
  { segment: 'plants', label: 'produce.cropData.tab.plants' },
  { segment: 'crop_types', label: 'produce.cropData.tab.crops' },
  { segment: 'livestock', label: 'produce.cropData.tab.livestock' },
  { segment: 'assets', label: 'produce.cropData.tab.assets' },
  { segment: 'platform_events', label: 'produce.cropData.tab.events' },
];

/** One crop_master row as the crop screens show it. */
export interface CropTypeItem {
  id: string;
  /** crop_master.slug (an internal identifier; the visible code is master.code, CRP-nnn). */
  code: string;
  name: string;
  tamilName: string | null;
  categoryId: string;
  /** Category name from the catalog; undefined until it loads. */
  categoryName: string | undefined;
  category: DesignCropCategory | undefined;
  status: 'ACTIVE' | 'INACTIVE';
  /** The full crop_master row, so Add / Edit Crop Type can prefill every field it holds. */
  master?: CropMasterDto | undefined;
  /** BR-263: signed URL of the crop's image (short-lived), null / undefined when it has none. */
  imageUrl?: string | null | undefined;
}

export interface CropDataScreenProps {
  can: Can;
  initialSegment?: CropDataSegment | undefined;
  onSegmentChange?: ((segment: CropDataSegment) => void) | undefined;
  onBack: () => void;
  /** `mode: 'view'` opens the crop read-only; omitted or 'edit' opens the form. */
  onNavigateToAddCropType?: ((crop?: CropTypeItem, mode?: 'view' | 'edit') => void) | undefined;
  /** With an event it opens Create Event in edit mode. */
  onNavigateToCreateEvent: (event?: PlatformEventDto) => void;
  /**
   * Opens the full Farm Records form (Diary, Plant, Livestock, Assets) on the given tab, as designed. Design only
   * for now: the form's Save is disabled, the server operations are not decided yet. When omitted, no extra CTA shows.
   */
  onNavigateToFarmRecordForm?: ((tab: AddRecordTab) => void) | undefined;
  /** Edit on a Diary category card: opens the Diary activity form in edit mode with the raw server category. */
  onEditDiaryCategory?: ((category: DiaryCategoryWithSubsDto) => void) | undefined;
}

const CATEGORY_LABEL: Record<DesignCropCategory, TranslationKey> = {
  Vegetable: 'produce.category.Vegetable',
  Fruit: 'produce.category.Fruit',
  Spice: 'produce.category.Spice',
};

export const EVENT_TYPE_LABEL: Record<PlatformEventType, TranslationKey> = {
  WORKSHOP: 'produce.eventType.WORKSHOP',
  TRAINING: 'produce.eventType.TRAINING',
  COMMUNITY_MEET: 'produce.eventType.COMMUNITY_MEET',
  MARKET_DAY: 'produce.eventType.MARKET_DAY',
  OTHER: 'produce.eventType.OTHER',
};

export const AUDIENCE_LABEL: Record<PlatformEventAudience, TranslationKey> = {
  ALL: 'produce.audience.ALL',
  FARMER: 'produce.audience.FARMER',
  CUSTOMER: 'produce.audience.CUSTOMER',
};

function eventWhen(e: PlatformEventDto, time: string | null): string {
  const date = formatProduceDate(e.eventDate);
  return time === null ? date : `${date}, ${time}`;
}

// Bottom clearance used before the fixed CTA bar has been measured, and on a tab that shows no CTA.
const DEFAULT_BOTTOM_CLEARANCE = adminSpacing.pageMargin;

export function CropDataScreen({
  can,
  initialSegment = 'crop_types',
  onSegmentChange,
  onBack,
  onNavigateToAddCropType,
  onNavigateToCreateEvent,
  onNavigateToFarmRecordForm,
  onEditDiaryCategory,
}: CropDataScreenProps): React.JSX.Element {
  const [selectedSegment, setSelectedSegmentState] = useState<CropDataSegment>(initialSegment);
  // The selected catalog category id, null for All. By id, not by design label, because
  // the options are every fetched category and most have no design label.
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string | null>(null);
  const [showFilterSheet, setShowFilterSheet] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // The diary category waiting on the Retire confirmation, if any.
  const [retireTarget, setRetireTarget] = useState<DiaryCategoryWithSubsDto | null>(null);
  const [showAddCropModal, setShowAddCropModal] = useState(false);
  const [newCropName, setNewCropName] = useState('');
  const [newCropTamil, setNewCropTamil] = useState('');
  const [newCropCategory, setNewCropCategory] = useState<DesignCropCategory>('Vegetable');

  const canManageCropTaxonomy = can('admin.crop_taxonomy.manage');
  const canManageDiaryTaxonomy = can('admin.diary_taxonomy.manage');
  const canManagePlatformEvents = can('platform.event.manage');
  const canManageCatalogOptions = can('admin.catalog_options.manage');

  // Plants / Livestock / Assets: which master list is on screen. The Assets kind and the opened species survive a
  // tab switch, so coming back shows the same list; the add form does not.
  const catalogTab: CatalogTab | null =
    selectedSegment === 'plants' || selectedSegment === 'livestock' || selectedSegment === 'assets' ? selectedSegment : null;
  const [assetKind, setAssetKind] = useState<AssetCatalogKind>('TOOL');
  const [plantKind, setPlantKind] = useState<PlantCatalogKind>('PLANT_TYPE');
  const [species, setSpecies] = useState<CatalogParent | null>(null);
  const [catalogAddOpen, setCatalogAddOpen] = useState(false);
  const catalogScope = catalogTab === null ? undefined : catalogScopeFor(catalogTab, assetKind, species, plantKind);

  // The fixed bottom bar's measured height. The list's last card must clear the bar, whose height depends on font
  // scale and padding, so a fixed number is not enough: the spacer follows the real height instead.
  const [bottomBarHeight, setBottomBarHeight] = useState(DEFAULT_BOTTOM_CLEARANCE);
  // Mirrors the CTA conditions in the bar below. A tab with no CTA leaves the bar empty (just padding), which must
  // not shrink the spacer, so it falls back to the default.
  // Plants / Livestock / Assets place two CTAs side by side in one row (master-list add and the Farm Records
  // shortcut); the measured height covers the bar.
  const hasBottomCta =
    (selectedSegment === 'crop_types' && canManageCropTaxonomy) ||
    (catalogTab !== null && canManageCatalogOptions) ||
    (selectedSegment === 'plants' && canManageCropTaxonomy && onNavigateToFarmRecordForm !== undefined) ||
    (selectedSegment === 'diary_activity' && canManageDiaryTaxonomy && onNavigateToFarmRecordForm !== undefined) ||
    ((selectedSegment === 'livestock' || selectedSegment === 'assets') && onNavigateToFarmRecordForm !== undefined) ||
    (selectedSegment === 'platform_events' && canManagePlatformEvents);

  const crops = useCropMasterList({ enabled: canManageCropTaxonomy });
  const categories = useCatalogCategories({ enabled: canManageCropTaxonomy });
  const diary = useDiaryCategoryList({ enabled: canManageDiaryTaxonomy });
  const events = usePlatformEventList({ enabled: canManagePlatformEvents });
  const updateCrop = useUpdateCropMaster();
  const createCrop = useCreateCropMaster();
  const deleteEvent = useDeletePlatformEvent();
  const today = todayInIndia();
  const tabScrollRef = useRef<ScrollViewInstance>(null);
  const tabLayoutsRef = useRef<Partial<Record<CropDataSegment, { x: number; width: number }>>>({});

  const scrollTabIntoView = useCallback((segment: CropDataSegment) => {
    const layout = tabLayoutsRef.current[segment];
    if (!layout) return;
    tabScrollRef.current?.scrollTo({
      x: Math.max(0, layout.x - adminSpacing.md),
      animated: true,
    });
  }, []);

  useEffect(() => {
    scrollTabIntoView(selectedSegment);
  }, [selectedSegment, scrollTabIntoView]);

  const setSelectedSegment = (segment: CropDataSegment) => {
    setSelectedSegmentState(segment);
    setCatalogAddOpen(false);
    setSearchQuery('');
    onSegmentChange?.(segment);
  };

  const cropTypes: CropTypeItem[] = useMemo(() => {
    const byId = new Map((categories.data?.items ?? []).map((c) => [c.id, c]));
    return (crops.data?.items ?? []).map((c) => {
      const cat = byId.get(c.categoryId);
      return {
        id: c.id,
        code: c.slug,
        name: c.name,
        tamilName: c.nameTa,
        categoryId: c.categoryId,
        categoryName: cat?.name,
        category: designCategoryForSlug(cat?.slug),
        status: c.isActive ? 'ACTIVE' : 'INACTIVE',
        master: c,
        imageUrl: c.imageUrl ?? null,
      };
    });
  }, [crops.data, categories.data]);

  const categoryChoices = useMemo(
    () =>
      cropCategoryOptions(categories.data?.items).map((o) => ({
        id: o.id,
        label: o.design === undefined ? o.name : t(CATEGORY_LABEL[o.design]),
      })),
    [categories.data],
  );
  const categoryStatus = categories.data !== undefined ? 'ready' : categories.isError ? 'error' : 'loading';
  const activeCategoryLabel =
    selectedCategoryFilter === null
      ? undefined
      : (categoryChoices.find((c) => c.id === selectedCategoryFilter)?.label ?? PRODUCE_DASH);

  const cropCounts = crops.data ? cropKpis(crops.data.items) : undefined;
  // Counted on the India-day window from each crop's createdAt; a dash until the list loads.
  const recentCropCount = crops.data ? recentlyAddedCount(crops.data.items, today) : undefined;
  // Without the permission the query is disabled; ignore any cached rows too.
  const diaryCategories = canManageDiaryTaxonomy ? diary.data?.categories : undefined;
  const diaryLoaded = canManageDiaryTaxonomy && diary.data !== undefined;
  const diaryCounts = diaryKpis(diaryCategories);
  const locale = getLocale();
  // The cards draw the raw DTO (chips need cropIds); diaryRows stays the source for search and the count.
  const rawDiaryByKey = useMemo(() => new Map((diaryCategories ?? []).map((c) => [c.key, c])), [diaryCategories]);
  // Crop id -> name for the chips' linked-crop label. Empty without the crop list (not loaded or not permitted):
  // the card then says only how many crops.
  const cropNameById = useMemo(
    () =>
      new Map(
        (canManageCropTaxonomy ? (crops.data?.items ?? []) : []).map((c) => [c.id, localizedTaxonomyName(c.name, c.nameTa, locale)]),
      ),
    [canManageCropTaxonomy, crops.data, locale],
  );
  const eventCounts = events.data ? eventKpis(events.data, today) : undefined;

  const showError = (err: unknown) => Alert.alert(t('produce.error.title'), t(adminErrorKey(err)));

  const handleToggleCropStatus = (item: CropTypeItem) => {
    if (!canManageCropTaxonomy) {
      Alert.alert(t('produce.permissionDenied.title'), t('produce.permissionDenied.cropTaxonomy'));
      return;
    }
    updateCrop.mutate({ id: item.id, body: { isActive: item.status !== 'ACTIVE' } }, { onError: showError });
  };

  const handleRemoveEvent = (id: string) => {
    if (!canManagePlatformEvents) {
      Alert.alert(t('produce.permissionDenied.title'), t('produce.permissionDenied.platformEvents'));
      return;
    }
    Alert.alert(t('produce.event.removeTitle'), t('produce.event.removeBody'), [
      { text: t('produce.cancel'), style: 'cancel' },
      {
        text: t('produce.event.remove'),
        style: 'destructive',
        onPress: () => deleteEvent.mutate(id, { onError: showError }),
      },
    ]);
  };

  const handleSaveCropType = () => {
    const name = newCropName.trim();
    if (!name) {
      Alert.alert(t('produce.required.title'), t('produce.required.cropName'));
      return;
    }
    const categoryId = categories.data?.items.find((c) => c.slug === CATEGORY_SLUG[newCropCategory])?.id;
    if (categoryId === undefined) {
      Alert.alert(t('produce.error.title'), t('produce.error.categoryUnavailable'));
      return;
    }
    createCrop.mutate(
      { name, nameTa: newCropTamil.trim(), categoryId },
      {
        onSuccess: () => {
          setShowAddCropModal(false);
          setNewCropName('');
          setNewCropTamil('');
        },
        onError: showError,
      },
    );
  };

  const filteredCrops = cropTypes.filter(
    (c) =>
      (selectedCategoryFilter === null || c.categoryId === selectedCategoryFilter) &&
      matchesSearch(searchQuery, c.name, c.code),
  );
  const filteredDiary = diaryRows(diaryCategories, locale, searchQuery);
  const filteredEvents = (events.data?.items ?? []).filter((e) => matchesSearch(searchQuery, e.title, e.id));

  const eventsDisplayCount =
    events.data === undefined
      ? PRODUCE_DASH
      : searchQuery.trim() === '' && events.data.items.length < events.data.total
        ? events.data.total
        : filteredEvents.length;

  // Plants, Livestock and Assets count their own list (CatalogOptionListSection), under its heading.
  const countLabel =
    catalogTab !== null
      ? undefined
      : selectedSegment === 'crop_types'
        ? t('produce.cropData.count.types', { count: crops.data ? filteredCrops.length : PRODUCE_DASH })
        : selectedSegment === 'diary_activity'
          ? t('produce.cropData.count.categories', { count: diaryLoaded ? filteredDiary.length : PRODUCE_DASH })
          : t('produce.cropData.count.events', { count: eventsDisplayCount });

  const fieldRow = (label: TranslationKey, value: string, bold = false) => (
    <View style={styles.activityCardFieldRow}>
      <Text style={styles.activityFieldLabel}>{t(label)}</Text>
      <Text style={bold ? styles.activityFieldValueBold : styles.activityFieldValue}>{value}</Text>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <View style={styles.header}>
        <TouchableOpacity
          onPress={onBack}
          activeOpacity={0.7}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel={t('produce.back')}
        >
          <BackArrowIcon size={22} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('produce.cropData.title')}</Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        stickyHeaderIndices={[1]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.topSection}>
          {selectedSegment === 'crop_types' && (
            <>
              <View style={styles.headingRow} testID="cropData.headingRow">
                <Text style={styles.sectionHeading} testID="cropData.heading">
                  {t('produce.cropData.heading.cropTypes')}
                </Text>
                {countLabel !== undefined && (
                  <Text style={styles.countLabel} testID="cropData.count">
                    {countLabel}
                  </Text>
                )}
              </View>
              <FarmDataStatStrip
                style={styles.kpiGrid}
                stats={[
                  { label: t('produce.kpi.crop.total'), value: countText(cropCounts?.total) },
                  { label: t('produce.kpi.crop.active'), value: countText(cropCounts?.active), tone: 'success' },
                  { label: t('produce.kpi.crop.inactive'), value: countText(cropCounts?.inactive) },
                  { label: t('produce.kpi.crop.recent'), value: countText(recentCropCount) },
                ]}
              />
            </>
          )}

          {selectedSegment === 'diary_activity' && (
            <FarmDataStatStrip
              style={styles.kpiGrid}
              stats={[
                { label: t('produce.kpi.diary.total'), value: countText(diaryCounts?.total) },
                { label: t('produce.kpi.diary.active'), value: countText(diaryCounts?.active), tone: 'success' },
                { label: t('produce.kpi.diary.subActivities'), value: countText(diaryCounts?.subActivities) },
                { label: t('produce.kpi.diary.retired'), value: countText(diaryCounts?.retired) },
              ]}
            />
          )}

          {selectedSegment === 'platform_events' && (
            <FarmDataStatStrip
              style={styles.kpiGrid}
              stats={[
                { label: t('produce.kpi.event.total'), value: countText(eventCounts?.total) },
                { label: t('produce.kpi.event.upcoming'), value: countText(eventCounts?.upcoming), tone: 'success' },
                { label: t('produce.kpi.event.published'), value: countText(eventCounts?.published) },
                { label: t('produce.kpi.event.draft'), value: countText(eventCounts?.draft) },
              ]}
            />
          )}

          {/* Plants / Livestock / Assets: the same strip, counted from the master list on screen. Same gate as the list. */}
          {catalogScope !== undefined && canManageCatalogOptions && <CatalogKpiCards scope={catalogScope} style={styles.kpiGrid} />}
        </View>

        <View testID="cropData.stickyHeader" style={styles.stickyHeader}>
          <ScrollView
            ref={tabScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.subTabBar}
          >
            {TAB_ORDER.map(({ segment, label }) => {
              const isActive = selectedSegment === segment;
              return (
                <TouchableOpacity
                  key={segment}
                  style={[styles.subTabItem, isActive && styles.subTabItemActive]}
                  onPress={() => setSelectedSegment(segment)}
                  onLayout={(e) => {
                    tabLayoutsRef.current[segment] = {
                      x: e.nativeEvent.layout.x,
                      width: e.nativeEvent.layout.width,
                    };
                    if (segment === selectedSegment) scrollTabIntoView(segment);
                  }}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isActive }}
                  testID={`cropData.tab.${segment}`}
                >
                  <Text style={[styles.subTabItemText, isActive && styles.subTabItemTextActive]}>{t(label)}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {catalogTab === 'plants' && canManageCatalogOptions && (
            <CatalogKindSwitch
              testID="catalog.plantKindSwitch"
              kinds={PLANT_TAB_KINDS}
              labels={PLANT_KIND_LABEL}
              selected={plantKind}
              onSelect={(kind) => {
                setPlantKind(kind);
                setCatalogAddOpen(false);
                setSearchQuery('');
              }}
            />
          )}

          {catalogTab === 'assets' && canManageCatalogOptions && (
            <CatalogKindSwitch
              selected={assetKind}
              onSelect={(kind) => {
                setAssetKind(kind);
                setCatalogAddOpen(false);
                setSearchQuery('');
              }}
            />
          )}

          <View style={styles.searchBar}>
            <SearchIcon size={18} color={adminColors.muted} />
            <TextInput
              style={styles.searchInput}
              placeholder={t('produce.cropData.searchPlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {selectedSegment === 'crop_types' && (
              <TouchableOpacity
                style={[styles.filterBtn, activeCategoryLabel !== undefined && styles.filterBtnActive]}
                onPress={() => setShowFilterSheet(true)}
                activeOpacity={0.7}
                hitSlop={{ top: adminSpacing.sm, bottom: adminSpacing.sm, left: adminSpacing.sm, right: adminSpacing.sm }}
                accessibilityRole="button"
                accessibilityLabel={t('produce.cropData.filter.button')}
                accessibilityState={{ selected: activeCategoryLabel !== undefined }}
                testID="cropData.filterButton"
              >
                <FilterSlidersIcon
                  size={18}
                  color={activeCategoryLabel !== undefined ? adminColors.onBrand : adminColors.brand}
                />
              </TouchableOpacity>
            )}
          </View>
        </View>

        <View style={styles.bodySection}>

        {selectedSegment === 'crop_types' && activeCategoryLabel !== undefined && (
          <View style={styles.activeFilterRow} testID="cropData.activeFilter">
            <Text style={styles.activeFilterText}>{t('produce.cropData.filter.active', { category: activeCategoryLabel })}</Text>
            <TouchableOpacity
              onPress={() => setSelectedCategoryFilter(null)}
              activeOpacity={0.7}
              hitSlop={{ top: adminSpacing.sm, bottom: adminSpacing.sm, left: adminSpacing.sm, right: adminSpacing.sm }}
              accessibilityRole="button"
              accessibilityLabel={t('produce.cropData.filter.clear')}
              testID="cropData.filterClear"
            >
              <CloseIcon size={14} color={adminColors.brandDeep} />
            </TouchableOpacity>
          </View>
        )}

        {selectedSegment !== 'crop_types' && countLabel !== undefined && <Text style={styles.countLabel}>{countLabel}</Text>}

        {catalogScope !== undefined &&
          (canManageCatalogOptions ? (
            <CatalogOptionListSection
              scope={catalogScope}
              searchQuery={searchQuery}
              locale={locale}
              addOpen={catalogAddOpen}
              onCloseAdd={() => setCatalogAddOpen(false)}
              onOpenBreeds={(next) => {
                setCatalogAddOpen(false);
                setSearchQuery('');
                setSpecies(next);
              }}
              onBackToSpecies={() => {
                setCatalogAddOpen(false);
                setSearchQuery('');
                setSpecies(null);
              }}
            />
          ) : (
            <Text style={[styles.stateHint, styles.placeholderBlock]} testID="catalog.noAccess">
              {t('produce.catalog.noAccess')}
            </Text>
          ))}

        {selectedSegment === 'crop_types' && (
          <View style={styles.listContainer}>
            {!canManageCropTaxonomy ? (
              <Text style={styles.stateHint} testID="cropData.crops.noAccess">
                {t('produce.cropData.crops.noAccess')}
              </Text>
            ) : crops.data === undefined && crops.isError ? (
              <View testID="cropData.crops.error">
                <Text style={styles.stateHint}>{t('produce.cropData.crops.loadError')}</Text>
                <TouchableOpacity
                  style={styles.pillButton}
                  onPress={() => void crops.refetch()}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  testID="cropData.crops.retry"
                >
                  <Text style={styles.pillButtonText}>{t('async.retry')}</Text>
                </TouchableOpacity>
              </View>
            ) : crops.data === undefined ? (
              <Text style={styles.stateHint} testID="cropData.crops.loading">
                {t('async.loading')}
              </Text>
            ) : filteredCrops.length === 0 ? (
              <Text style={styles.stateHint} testID="cropData.crops.empty">
                {cropTypes.length > 0 && (searchQuery.trim() !== '' || selectedCategoryFilter !== null)
                  ? t('produce.cropData.searchEmpty')
                  : t('produce.cropData.crops.empty')}
              </Text>
            ) : (
              filteredCrops.map((item) => (
                <View key={item.id} style={styles.cardItem}>
                  <View style={styles.cardTopRow}>
                    <Text style={styles.cardItemTitle}>
                      {/* The server's crop code (CRP-001), as the design shows; item.code is the slug the edit form needs. */}
                      {item.master?.code ?? item.code} {'·'} {item.name}
                    </Text>
                    <ProduceStatusBadge
                      label={item.status === 'ACTIVE' ? t('produce.status.active') : t('produce.status.inactive')}
                      tone={item.status === 'ACTIVE' ? 'success' : 'default'}
                    />
                  </View>

                  <Text style={styles.cardItemSubtitle}>
                    {item.tamilName ?? PRODUCE_DASH} {'·'} {item.categoryName ?? PRODUCE_DASH}
                  </Text>
                  {/* Line 3. Inactive: deactivation date and reason. The server has no deactivated-at field;
                      deactivating stamps updatedAt, so that is the date shown. */}
                  {item.status === 'INACTIVE' ? (
                    <Text style={styles.deactivationReasonText}>
                      {t('produce.cropData.deactivatedReason', {
                        date: formatProduceDate(item.master?.updatedAt),
                        reason: item.master?.deactivationReason ?? PRODUCE_DASH,
                      })}
                    </Text>
                  ) : (
                    <Text style={styles.cardItemMeta}>
                      {t('produce.cropData.createdUpdated', {
                        creator: item.master?.createdByName ?? PRODUCE_DASH,
                        updated: formatProduceDate(item.master?.updatedAt ?? item.master?.createdAt),
                      })}
                    </Text>
                  )}

                  <View style={styles.cardActionsRow}>
                    <TouchableOpacity
                      style={styles.actionTouch}
                      testID={`cropData.crop.${item.id}.view`}
                      accessibilityRole="button"
                      accessibilityLabel={`${t('produce.action.view')} ${item.name}`}
                      onPress={() => {
                        if (onNavigateToAddCropType) onNavigateToAddCropType(item, 'view');
                        else Alert.alert(t('produce.cropData.detailTitle'), `${item.code} · ${item.name}`);
                      }}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.actionLinkText}>{t('produce.action.view')}</Text>
                    </TouchableOpacity>

                    {canManageCropTaxonomy && (
                      <>
                        <TouchableOpacity
                          style={styles.actionTouch}
                          testID={`cropData.crop.${item.id}.edit`}
                          accessibilityRole="button"
                          accessibilityLabel={`${t('produce.action.edit')} ${item.name}`}
                          onPress={() => {
                            if (onNavigateToAddCropType) onNavigateToAddCropType(item, 'edit');
                          }}
                          activeOpacity={0.7}
                        >
                          <Text style={styles.actionLinkText}>{t('produce.action.edit')}</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.actionTouch}
                          testID={`cropData.crop.${item.id}.toggle`}
                          accessibilityRole="button"
                          accessibilityLabel={`${item.status === 'ACTIVE' ? t('produce.action.deactivate') : t('produce.action.activate')} ${item.name}`}
                          onPress={() => handleToggleCropStatus(item)}
                          activeOpacity={0.7}
                          disabled={updateCrop.isPending}
                        >
                          <Text
                            style={[
                              styles.actionLinkText,
                              item.status === 'ACTIVE' ? styles.actionDangerText : styles.actionSuccessText,
                            ]}
                          >
                            {item.status === 'ACTIVE' ? t('produce.action.deactivate') : t('produce.action.activate')}
                          </Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {selectedSegment === 'diary_activity' && (
          <View style={styles.listContainer}>
            {!canManageDiaryTaxonomy ? (
              <Text style={styles.stateHint} testID="diaryActivity.noAccess">
                {t('produce.diary.noAccess')}
              </Text>
            ) : diary.data === undefined && diary.isError ? (
              <View testID="diaryActivity.error">
                <Text style={styles.stateHint}>{t('produce.diary.loadError')}</Text>
                <TouchableOpacity
                  style={styles.pillButton}
                  onPress={() => void diary.refetch()}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  testID="diaryActivity.retry"
                >
                  <Text style={styles.pillButtonText}>{t('async.retry')}</Text>
                </TouchableOpacity>
              </View>
            ) : diary.data === undefined ? (
              <Text style={styles.stateHint} testID="diaryActivity.loading">
                {t('async.loading')}
              </Text>
            ) : filteredDiary.length === 0 ? (
              <Text style={styles.stateHint} testID="diaryActivity.empty">
                {(diaryCategories?.length ?? 0) > 0 && searchQuery.trim() !== ''
                  ? t('produce.cropData.searchEmpty')
                  : t('produce.diary.empty')}
              </Text>
            ) : null}

            {filteredDiary.length > 0 && (
              <View style={styles.diaryCardList}>
                {filteredDiary.map((item) => {
                  const category = rawDiaryByKey.get(item.key);
                  if (category === undefined) return null;
                  return (
                    <DiaryCategoryCard
                      key={item.key}
                      category={category}
                      locale={locale}
                      cropNameById={cropNameById}
                      canManage={canManageDiaryTaxonomy}
                      onEdit={() => onEditDiaryCategory?.(category)}
                      onRetire={() => setRetireTarget(category)}
                    />
                  );
                })}
              </View>
            )}
          </View>
        )}

        {selectedSegment === 'platform_events' && (
          <View style={styles.listContainer}>
            {!canManagePlatformEvents ? (
              <Text style={styles.stateHint} testID="cropData.events.noAccess">
                {t('produce.cropData.events.noAccess')}
              </Text>
            ) : events.data === undefined && events.isError ? (
              <View testID="cropData.events.error">
                <Text style={styles.stateHint}>{t('produce.cropData.events.loadError')}</Text>
                <TouchableOpacity
                  style={styles.pillButton}
                  onPress={() => void events.refetch()}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  testID="cropData.events.retry"
                >
                  <Text style={styles.pillButtonText}>{t('async.retry')}</Text>
                </TouchableOpacity>
              </View>
            ) : events.data === undefined ? (
              <Text style={styles.stateHint} testID="cropData.events.loading">
                {t('async.loading')}
              </Text>
            ) : filteredEvents.length === 0 ? (
              <Text style={styles.stateHint} testID="cropData.events.empty">
                {(events.data?.items.length ?? 0) > 0 && searchQuery.trim() !== ''
                  ? t('produce.cropData.searchEmpty')
                  : t('produce.cropData.events.empty')}
              </Text>
            ) : (
              filteredEvents.map((item) => (
                <View key={item.id} style={styles.cardItem}>
                  {fieldRow('produce.event.id', item.id, true)}
                  {fieldRow('produce.event.title', item.title, true)}
                  {fieldRow('produce.event.type', t(EVENT_TYPE_LABEL[item.eventType]))}
                  {fieldRow('produce.event.start', eventWhen(item, item.startTime))}
                  {fieldRow('produce.event.end', eventWhen(item, item.endTime))}
                  {fieldRow('produce.event.audience', t(AUDIENCE_LABEL[item.targetAudience]), true)}

                  <View style={styles.activityCardFieldRow}>
                    <Text style={styles.activityFieldLabel}>{t('produce.field.status')}</Text>
                    <ProduceStatusBadge
                      label={item.isPublished ? t('produce.status.published') : t('produce.status.draft')}
                      tone={item.isPublished ? 'success' : 'warning'}
                    />
                  </View>

                  {fieldRow('produce.field.createdBy', PRODUCE_DASH)}
                  {fieldRow('produce.field.lastUpdated', formatProduceDate(item.updatedAt ?? item.createdAt))}

                  <View style={styles.activityButtonsRow}>
                    <TouchableOpacity
                      style={styles.pillButton}
                      onPress={() => Alert.alert(t('produce.event.detailTitle'), item.title)}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.pillButtonText}>{t('produce.action.view')}</Text>
                    </TouchableOpacity>

                    {canManagePlatformEvents && (
                      <>
                        <TouchableOpacity style={styles.pillButton} onPress={() => onNavigateToCreateEvent(item)} activeOpacity={0.7}>
                          <Text style={styles.pillButtonText}>{t('produce.action.edit')}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.pillButton, styles.pillButtonDanger]}
                          onPress={() => handleRemoveEvent(item.id)}
                          activeOpacity={0.7}
                          disabled={deleteEvent.isPending}
                        >
                          <Text style={styles.pillButtonDangerText}>{t('produce.event.remove')}</Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        <View
          testID="cropData.bottomSpacer"
          style={{ height: hasBottomCta ? bottomBarHeight : DEFAULT_BOTTOM_CLEARANCE }}
        />
        </View>
      </ScrollView>

      <View
        testID="cropData.bottomBar"
        style={styles.bottomBar}
        onLayout={(e) => setBottomBarHeight(e.nativeEvent.layout.height)}
      >
        {selectedSegment === 'crop_types' && canManageCropTaxonomy && (
          <TouchableOpacity
            testID="cropData.cta.addCropType"
            style={styles.ctaPrimaryBtn}
            onPress={() => {
              if (onNavigateToAddCropType) onNavigateToAddCropType();
              else setShowAddCropModal(true);
            }}
            activeOpacity={0.8}
          >
            <Text style={styles.ctaPrimaryBtnText} numberOfLines={2}>
              {t('produce.cta.addCropType')}
            </Text>
          </TouchableOpacity>
        )}
        {catalogScope !== undefined && canManageCatalogOptions && (
          <TouchableOpacity
            testID="cropData.cta.addCatalogOption"
            style={styles.ctaPrimaryBtn}
            onPress={() => setCatalogAddOpen(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
          >
            <Text style={styles.ctaPrimaryBtnText} numberOfLines={2}>
              {t(CATALOG_ADD_LABEL[catalogScope.kind])}
            </Text>
          </TouchableOpacity>
        )}
        {/* The Farm Records shortcuts sit beside the master-list add on one compact row. */}
        {selectedSegment === 'plants' && canManageCropTaxonomy && onNavigateToFarmRecordForm && (
          <TouchableOpacity
            testID="cropData.cta.plantCrop"
            style={styles.ctaPrimaryBtn}
            onPress={() => onNavigateToFarmRecordForm('Plant')}
            activeOpacity={0.8}
          >
            <Text style={styles.ctaPrimaryBtnText} numberOfLines={2}>
              {t('produce.cta.plantCrop')}
            </Text>
          </TouchableOpacity>
        )}

        {selectedSegment === 'diary_activity' && canManageDiaryTaxonomy && onNavigateToFarmRecordForm && (
          <TouchableOpacity
            testID="cropData.cta.addDiaryEntry"
            style={styles.ctaPrimaryBtn}
            onPress={() => onNavigateToFarmRecordForm('Diary')}
            activeOpacity={0.8}
          >
            <Text style={styles.ctaPrimaryBtnText} numberOfLines={2}>
              {t('produce.cta.addDiaryEntry')}
            </Text>
          </TouchableOpacity>
        )}

        {/* Livestock and Assets have no taxonomy permission of their own (rbac.json has only the view_all codes),
            so these two show to anyone who can open Farm Data, once the flow supplies the handler. */}
        {selectedSegment === 'livestock' && onNavigateToFarmRecordForm && (
          <TouchableOpacity
            testID="cropData.cta.registerAnimal"
            style={styles.ctaPrimaryBtn}
            onPress={() => onNavigateToFarmRecordForm('Livestock')}
            activeOpacity={0.8}
          >
            <Text style={styles.ctaPrimaryBtnText} numberOfLines={2}>
              {t('produce.cta.registerAnimal')}
            </Text>
          </TouchableOpacity>
        )}
        {selectedSegment === 'assets' && onNavigateToFarmRecordForm && (
          <TouchableOpacity
            testID="cropData.cta.registerAsset"
            style={styles.ctaPrimaryBtn}
            onPress={() => onNavigateToFarmRecordForm('Assets')}
            activeOpacity={0.8}
          >
            <Text style={styles.ctaPrimaryBtnText} numberOfLines={2}>
              {t('produce.cta.registerAsset')}
            </Text>
          </TouchableOpacity>
        )}

        {selectedSegment === 'platform_events' && canManagePlatformEvents && (
          <TouchableOpacity style={styles.ctaPrimaryBtn} onPress={() => onNavigateToCreateEvent()} activeOpacity={0.8}>
            <Text style={styles.ctaPrimaryBtnText} numberOfLines={2}>
              {t('produce.cta.createEvent')}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      <CropCategoryFilterSheet
        visible={showFilterSheet}
        options={categoryChoices}
        status={categoryStatus}
        selectedId={selectedCategoryFilter}
        onSelect={setSelectedCategoryFilter}
        onClose={() => setShowFilterSheet(false)}
      />

      {retireTarget !== null && canManageDiaryTaxonomy ? (
        <DiaryRetireConfirm category={retireTarget} locale={locale} onClose={() => setRetireTarget(null)} />
      ) : null}

      <Modal visible={showAddCropModal} transparent animationType="fade" onRequestClose={() => setShowAddCropModal(false)}>
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalKeyboard}>
            <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('produce.addCrop.titleAdd')}</Text>
              <TouchableOpacity
                onPress={() => setShowAddCropModal(false)}
                activeOpacity={0.7}
                hitSlop={adminSpacing.md}
                accessibilityRole="button"
                accessibilityLabel={t('produce.close')}
                testID="cropData.addCropModal.close"
              >
                <CloseIcon size={20} color={adminColors.muted} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalBody}>
              <Text style={styles.fieldLabel}>{t('produce.cropModal.name')}</Text>
              <TextInput
                style={styles.modalInput}
                value={newCropName}
                onChangeText={setNewCropName}
                placeholder={t('produce.cropModal.namePlaceholder')}
                placeholderTextColor={adminColors.placeholder}
              />

              <Text style={styles.fieldLabel}>{t('produce.cropModal.tamil')}</Text>
              <TextInput
                style={styles.modalInput}
                value={newCropTamil}
                onChangeText={setNewCropTamil}
                placeholder={t('produce.cropModal.tamilPlaceholder')}
                placeholderTextColor={adminColors.placeholder}
              />

              <Text style={styles.fieldLabel}>{t('produce.addCrop.category')}</Text>
              <View style={styles.modalChipsRow}>
                {DESIGN_CROP_CATEGORIES.map((cat) => (
                  <TouchableOpacity
                    key={cat}
                    style={[styles.modalChip, newCropCategory === cat && styles.modalChipActive]}
                    onPress={() => setNewCropCategory(cat)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.modalChipText, newCropCategory === cat && styles.modalChipTextActive]}>
                      {t(CATEGORY_LABEL[cat])}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={styles.modalFooter}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setShowAddCropModal(false)} activeOpacity={0.8}>
                <Text style={styles.modalCancelBtnText}>{t('produce.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSaveBtn}
                onPress={handleSaveCropType}
                activeOpacity={0.8}
                disabled={createCrop.isPending}
              >
                <Text style={styles.modalSaveBtnText}>{t('produce.save')}</Text>
              </TouchableOpacity>
            </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: adminColors.canvas },
  header: {
    backgroundColor: adminColors.brand,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.md,
    gap: adminSpacing.sm,
  },
  backBtn: { padding: adminSpacing.xs },
  headerTitle: { ...adminType.title, color: adminColors.onBrand },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: adminSpacing.md },
  topSection: { paddingHorizontal: adminSpacing.md, paddingTop: adminSpacing.sm },
  stickyHeader: { backgroundColor: adminColors.canvas, paddingHorizontal: adminSpacing.md, paddingTop: adminSpacing.xs },
  bodySection: { paddingHorizontal: adminSpacing.md },
  headingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.xs,
  },
  sectionHeading: { ...adminType.sectionHead, color: adminColors.brandDeep, flexShrink: 1 },
  kpiGrid: { marginBottom: adminSpacing.xs },
  // Pill tab row, same look as the Farm Records sub-tabs.
  subTabBar: {
    flexDirection: 'row',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.xs,
    paddingVertical: adminSpacing.xs,
  },
  subTabItem: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...adminShadow.sm,
  },
  subTabItemActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  subTabItemText: {
    ...adminType.rowTitle,
    fontWeight: '700',
    color: adminColors.ink,
  },
  subTabItemTextActive: {
    color: adminColors.onBrand,
    fontWeight: '700',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.sm,
    minHeight: tokens.size.minTouchTarget,
    marginBottom: adminSpacing.xs,
    gap: adminSpacing.xs,
  },
  searchInput: { flex: 1, ...adminType.body, color: adminColors.ink, minHeight: tokens.size.minTouchTarget },
  filterBtn: { padding: adminSpacing.xs, borderRadius: adminRadius.sm },
  filterBtnActive: { backgroundColor: adminColors.brand },
  activeFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: adminSpacing.xs,
    marginBottom: adminSpacing.sm,
  },
  activeFilterText: { ...adminType.caption, color: adminColors.brandDeep },
  // Size from adminType.body: the 10px caption read far smaller than the Diary cards beneath it.
  countLabel: { ...adminType.caption, fontSize: adminType.body.fontSize, lineHeight: adminType.body.lineHeight, color: adminColors.muted, marginBottom: adminSpacing.xs },
  listContainer: { gap: adminSpacing.sm },
  // The Diary cards' own card-to-card rhythm; listContainer stays as the other tabs have it.
  diaryCardList: { gap: adminSpacing.md },
  cardItem: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  cardTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: adminSpacing.xs },
  cardItemTitle: { ...adminType.sectionHead, color: adminColors.ink, flexShrink: 1 },
  cardItemSubtitle: { ...adminType.body, color: adminColors.muted, marginBottom: adminSpacing.xs },
  cardItemMeta: { ...adminType.caption, color: adminColors.muted, marginBottom: adminSpacing.xs },
  deactivationReasonText: {
    ...adminType.caption,
    color: adminColors.danger.text,
    fontStyle: 'italic',
    marginBottom: adminSpacing.xs,
  },
  cardActionsRow: {
    flexDirection: 'row',
    gap: adminSpacing.lg,
    marginTop: adminSpacing.xs,
    paddingTop: adminSpacing.xs,
    borderTopWidth: 1,
    borderTopColor: adminColors.canvas,
  },
  actionTouch: { minHeight: tokens.size.minTouchTarget, justifyContent: 'center', paddingHorizontal: adminSpacing.xs },
  actionLinkText: { ...adminType.rowTitle, color: adminColors.brandDeep },
  actionDangerText: { color: adminColors.danger.text },
  actionSuccessText: { color: adminColors.success.text },
  activityCardFieldRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: adminSpacing.xs,
  },
  activityFieldLabel: { ...adminType.caption, color: adminColors.muted, flex: 1, marginRight: adminSpacing.sm },
  activityFieldValue: { ...adminType.rowMeta, color: adminColors.ink, flex: 1, textAlign: 'right' },
  activityFieldValueBold: { ...adminType.caption, color: adminColors.ink, flex: 1, textAlign: 'right' },
  activityButtonsRow: {
    flexDirection: 'row',
    gap: adminSpacing.sm,
    marginTop: adminSpacing.sm,
    paddingTop: adminSpacing.sm,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
  },
  pillButton: {
    flex: 1,
    minHeight: tokens.size.minTouchTarget,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillButtonText: { ...adminType.caption, color: adminColors.ink },
  pillButtonDanger: { borderColor: adminColors.danger.border },
  pillButtonDangerText: { ...adminType.caption, color: adminColors.danger.text },
  stateHint: { ...adminType.caption, fontSize: adminType.body.fontSize, lineHeight: adminType.body.lineHeight, color: adminColors.muted, marginBottom: adminSpacing.sm },
  // The no-access line on Plants / Livestock / Assets gets the room an empty list would take.
  placeholderBlock: { paddingVertical: adminSpacing.xl, paddingHorizontal: adminSpacing.md },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: adminColors.card,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    // Plants / Livestock / Assets place two CTAs side by side; a lone CTA fills the row.
    gap: adminSpacing.sm,
  },
  ctaPrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    minHeight: tokens.size.adminButtonHeight,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.xs,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    gap: adminSpacing.xs,
  },
  ctaPrimaryBtnText: { ...adminType.rowTitle, color: adminColors.onBrand, textAlign: 'center', flexShrink: 1 },
  modalOverlay: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    padding: adminSpacing.lg,
  },
  modalKeyboard: { width: '100%' },
  modalContent: {
    width: '100%',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    ...adminShadow.md,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: adminSpacing.md },
  modalTitle: { ...adminType.sectionHead, color: adminColors.ink },
  modalBody: { gap: adminSpacing.xs, marginBottom: adminSpacing.md },
  fieldLabel: { ...adminType.caption, color: adminColors.ink, marginTop: adminSpacing.xs },
  modalInput: {
    minHeight: tokens.size.minTouchTarget,
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.sm,
    ...adminType.body,
    color: adminColors.ink,
  },
  modalChipsRow: { flexDirection: 'row', gap: adminSpacing.xs, marginTop: adminSpacing.xs },
  modalChip: {
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xs,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.canvas,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  modalChipActive: { backgroundColor: adminColors.brand, borderColor: adminColors.brand },
  modalChipText: { ...adminType.caption, color: adminColors.ink },
  modalChipTextActive: { color: adminColors.onBrand },
  modalFooter: { flexDirection: 'row', gap: adminSpacing.md },
  modalCancelBtn: {
    flex: 1,
    minHeight: tokens.size.minTouchTarget,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelBtnText: { ...adminType.rowTitle, color: adminColors.ink },
  modalSaveBtn: {
    flex: 1,
    minHeight: tokens.size.minTouchTarget,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSaveBtnText: { ...adminType.rowTitle, color: adminColors.onBrand },
});
