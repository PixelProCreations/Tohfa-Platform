/**
 * GstBusinessScreen: the "GST & Business" list of the Customers Management hub
 * (owner design 2026-12-16, BR-323). One card per business customer (B2B and
 * HORECA; retail never appears), with the server's Recorded / Incomplete status.
 * Tapping a card opens GstBusinessDetailScreen.
 *
 * Reads `GET /admin/customers?segment=BUSINESS[&gstRecord=...]`
 * (`customer.list.view`). The filter is server-side so it holds across pages;
 * the summary line is the list `summary` (whole visible set, BR-91e), never a
 * count of the loaded page. Nothing here writes.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { listCustomers, type AdminCustomerListItemDto, type CustomerListPage } from '../../api/customers';
import { useCursorList } from '../../api/hooks';
import { adminKeys } from '../../api/queryKeys';
import { t, type TranslationKey } from '../../i18n';
import type { Can } from '../../permissions/can';
import { adminColors } from '../../theme';
import { LinkButton } from '../warehouse/customers/CustomersParts';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { BackArrowWhiteIcon, FilterSlidersIcon, SearchIcon } from './customersManagementIcons';
import { customersManagementStyles as styles } from './customersManagementStyles';
import {
  GST_LIST_FILTERS,
  GST_LIST_PERMISSION,
  cardMetaLine1,
  cardMetaLine2,
  cardTitle,
  gstRecordParam,
  recordStatusOf,
  statusText,
  summaryLine,
  type GstListFilter,
} from './gstBusinessLogic';

const GRADIENT_ID = 'gstBizGrad';
const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 } as const;
const SEARCH_DEBOUNCE_MS = 300;
const PAGE_SIZE = 50;

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export interface GstBusinessScreenProps {
  can: Can | undefined;
  onBack: () => void;
  /** Opens the GST & Business Details page for this customer. */
  onSelectBusiness: (customer: { id: string; name: string }) => void;
}

export function GstBusinessScreen({ can, onBack, onSelectBusiness }: GstBusinessScreenProps) {
  const canView = can?.(GST_LIST_PERMISSION) === true;

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<GstListFilter>('ALL');
  const [draftFilter, setDraftFilter] = useState<GstListFilter>('ALL');
  const [showFilter, setShowFilter] = useState(false);
  const debouncedSearch = useDebounced(search, SEARCH_DEBOUNCE_MS);
  const q = debouncedSearch.trim() === '' ? undefined : debouncedSearch.trim();

  const mapFn = useCallback((dto: AdminCustomerListItemDto) => dto, []);
  const list = useCursorList<AdminCustomerListItemDto, AdminCustomerListItemDto, CustomerListPage>(
    adminKeys.scoped('customersManagement', undefined, { resource: 'gstBusiness', q: q ?? null, gstRecord: filter }),
    (cursor, signal) =>
      listCustomers({ q, segment: 'BUSINESS', gstRecord: gstRecordParam(filter), cursor, limit: PAGE_SIZE }, signal),
    mapFn,
    { enabled: canView },
  );

  const openFilter = () => {
    setDraftFilter(filter);
    setShowFilter(true);
  };
  const applyFilter = () => {
    setFilter(draftFilter);
    setShowFilter(false);
  };
  const resetFilter = () => {
    setDraftFilter('ALL');
    setFilter('ALL');
    setShowFilter(false);
  };
  const hasActiveFilter = filter !== 'ALL';

  return (
    <SafeAreaView style={styles.rootContainer}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <View style={styles.headerBanner}>
        <Svg height="100%" width="100%" style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id={GRADIENT_ID} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={adminColors.brand} />
              <Stop offset="1" stopColor={adminColors.brand} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${GRADIENT_ID})`} />
        </Svg>

        <View style={styles.headerTopRow}>
          <View style={styles.headerTitleWithIconRow}>
            <TouchableOpacity
              onPress={onBack}
              activeOpacity={0.7}
              hitSlop={HIT_SLOP}
              style={styles.headerBackBtn}
              accessibilityRole="button"
              accessibilityLabel={t('gstBusiness.backA11y')}
              testID="gstBusiness.back"
            >
              <BackArrowWhiteIcon size={22} color={adminColors.onBrand} />
            </TouchableOpacity>
            <Text style={styles.headerTitle} accessibilityRole="header">
              {t('gstBusiness.title')}
            </Text>
          </View>
        </View>
      </View>

      {!canView ? (
        <AdminEmptyState title={t('gstBusiness.notAvailable.title')} subtitle={t('gstBusiness.notAvailable.subtitle')} />
      ) : (
        <ScrollView
          style={styles.scrollContainer}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.searchBox}>
            <SearchIcon size={18} color={adminColors.muted} />
            <TextInput
              style={styles.searchInput}
              placeholder={t('gstBusiness.searchPlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              value={search}
              onChangeText={setSearch}
              autoCapitalize="none"
              testID="gstBusiness.search"
            />
            <TouchableOpacity
              onPress={openFilter}
              activeOpacity={0.7}
              style={hasActiveFilter ? styles.filterBtnActive : undefined}
              accessibilityRole="button"
              accessibilityLabel={t('gstBusiness.filterA11y')}
              testID="gstBusiness.filter"
            >
              <FilterSlidersIcon size={18} color={hasActiveFilter ? adminColors.onBrand : adminColors.brand} />
            </TouchableOpacity>
          </View>

          <Text style={styles.directoryCountText} testID="gstBusiness.summary">
            {list.isLoading ? t('gstBusiness.loading') : summaryLine(list.firstPage?.summary)}
          </Text>

          {list.isLoading ? (
            <AdminLoadingState />
          ) : list.error !== null && list.error !== undefined ? (
            <AdminErrorState error={list.error} onRetry={list.refresh} />
          ) : list.items.length === 0 ? (
            <AdminEmptyState title={t('gstBusiness.empty.title')} subtitle={t('gstBusiness.empty.subtitle')} />
          ) : (
            <>
              {list.items.map((item) => {
                const status = recordStatusOf(item);
                const incomplete = status === 'INCOMPLETE';
                const title = cardTitle(item);
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[styles.customerCard, incomplete && styles.customerCardIncomplete]}
                    onPress={() => onSelectBusiness({ id: item.id, name: title })}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel={t('gstBusiness.cardA11y', { name: title })}
                    testID={`gstBusiness.card.${item.id}`}
                  >
                    <View style={styles.cardTopRow}>
                      <Text style={styles.customerCardTitle}>{title}</Text>
                      <View style={incomplete ? styles.badgeIncomplete : styles.badgeRecorded}>
                        <Text style={incomplete ? styles.badgeIncompleteText : styles.badgeRecordedText}>
                          {statusText(status)}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.customerCardMetaLine1}>{cardMetaLine1(item)}</Text>
                    <Text style={styles.customerCardMetaLine2}>{cardMetaLine2(item)}</Text>
                  </TouchableOpacity>
                );
              })}

              {list.hasMore && list.loadMore ? <LinkButton label={t('customers.loadMore')} onPress={list.loadMore} /> : null}
            </>
          )}

          <View style={styles.bottomSpacer} />
        </ScrollView>
      )}

      <Modal visible={showFilter} transparent animationType="fade" onRequestClose={() => setShowFilter(false)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowFilter(false)}>
          <TouchableOpacity style={styles.modalCard} activeOpacity={1} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>{t('gstBusiness.filter.title')}</Text>
            <Text style={styles.filterSectionTitle}>{t('gstBusiness.filter.section')}</Text>
            <View style={styles.filterChipsRow}>
              {GST_LIST_FILTERS.map((option) => {
                const selected = draftFilter === option;
                return (
                  <TouchableOpacity
                    key={option}
                    style={[styles.filterChip, selected && styles.filterChipActive]}
                    onPress={() => setDraftFilter(option)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    testID={`gstBusiness.filter.${option}`}
                  >
                    <Text style={[styles.filterChipText, selected && styles.filterChipTextActive]}>
                      {t(`gstBusiness.filter.${option}` as TranslationKey)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.modalButtonsRow}>
              <TouchableOpacity style={styles.modalResetBtn} onPress={resetFilter} accessibilityRole="button">
                <Text style={styles.modalResetBtnText}>{t('gstBusiness.filter.reset')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalApplyBtn}
                onPress={applyFilter}
                accessibilityRole="button"
                testID="gstBusiness.filter.apply"
              >
                <Text style={styles.modalApplyBtnText}>{t('gstBusiness.filter.apply')}</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}
