/**
 * Approvals Inbox Screen (SA-M2-S04), ported from the Super Admin design
 * (origin/Superadmin-main screens/dashboard/ApprovalsInboxScreen.tsx).
 *
 * One list over every kind of item a Super Admin decides: high-value
 * transfers, admin promotions, stock adjustments, farmer applications and
 * produce listings. Each kind is read from its own endpoint, gated by that
 * route's code AND the code that decides it, so a caller who could not act on
 * a row never sees it. A kind whose read fails or is not permitted simply
 * contributes no rows; the chrome (header, search, filter, count line, list
 * container) is always drawn.
 *
 * Layout: a brand header with the waiting total, search, one filter chip per
 * kind that has rows (counts follow the search), pull-to-refresh, a skeleton
 * on first load, and error / empty / no-match states with a visible action.
 * The row card and styles live in ApprovalsInboxParts.tsx.
 *
 * Farmer payouts awaiting their second (Super Admin) approval come from
 * GET /admin/payouts?status=PENDING_APPROVAL (payout.view + payout.approve_above_10k).
 *
 * The screen only reads. Opening a row is the host's job (`onSelectApproval`):
 * every row carries its entity `id` and `type`, which is all a host needs to
 * open that entity's detail screen.
 */
import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';

import { adminColors, adminSpacing } from '../../theme';
import {
  BackArrowIcon,
  ChevronDownIcon,
  CloseIcon,
  FilterSlidersIcon,
  InboxTrayIcon,
  SearchIcon,
  WarningTriangleIcon,
} from '../../components/AdminIcons';
import { useAdminQuery } from '../../api/hooks';
import { adminKeys } from '../../api/queryKeys';
import { listAdminListings, type AdminListingDto } from '../../api/listings';
import { listFarmerApplications, type FarmerApplicationDto } from '../../api/farmerApplications';
import { listPromotionRequests, type PromotionRequestDto } from '../../api/promotions';
import { listStockAdjustments, type StockAdjustmentDto } from '../../api/stockAdjustments';
import { listWarehouseTransfers, TRANSFER_LIST_MAX_PAGE_SIZE, type WarehouseTransferSummaryDto } from '../../api/transfers';
import { listAllWarehouses } from '../../api/warehouseList';
import { listPayouts, PAYOUT_AWAITING_STATUS, type PayoutListItemDto } from '../../api/payouts';
import { formatKg, parseKgToGrams } from '../../money/quantity';
import type { Can } from '../../permissions/can';
import { t } from '../../i18n';
import { formatAdminDay } from '../../utils/datetime';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { moneyText } from './saOverviewFormat';
import { FilterChip, HIT_SLOP, ICON_SIZE, InboxCard, LoadingCards, styles } from './ApprovalsInboxParts';

export interface ApprovalItem {
  id: string;
  category: string;
  statusText: string;
  statusTone?: 'warning' | 'info' | 'danger' | 'success';
  title: string;
  meta: string;
  type: 'payout' | 'transfer' | 'promotion' | 'stock' | 'farmer_application' | 'listing';
}

export interface ApprovalsInboxScreenProps {
  /** Permission check from /auth/me. Missing denies every read (fail closed). */
  can?: Can | undefined;
  onBack: () => void;
  onSelectApproval: (item: ApprovalItem) => void;
}

/** Query module of the inbox's reads; ApprovalsFlow refreshes it when an item closes. */
export const APPROVALS_INBOX_MODULE = 'saApprovals';
const PAGE_SIZE = 100;
const HOUR_MS = 60 * 60 * 1000;
const HOURS_PER_DAY = 24;

type ApprovalType = ApprovalItem['type'];

const TYPE_LABEL = {
  payout: 'saApprovals.cat.payout',
  transfer: 'saApprovals.cat.transfer',
  promotion: 'saApprovals.cat.promotion',
  stock: 'saApprovals.cat.stock',
  farmer_application: 'saApprovals.cat.application',
  listing: 'saApprovals.cat.listing',
} as const;

/** "Waiting 3 days": hours below a day, whole days after; the dash for an unreadable instant. */
export function waitingText(createdAt: string | null | undefined, now: Date): string {
  const at = typeof createdAt === 'string' ? Date.parse(createdAt) : Number.NaN;
  if (!Number.isFinite(at)) return ADMIN_NO_VALUE;
  const hours = Math.floor(Math.max(0, now.getTime() - at) / HOUR_MS);
  if (hours < 1) return t('saApprovals.duration.underHour');
  if (hours < HOURS_PER_DAY) return t(hours === 1 ? 'saApprovals.duration.hour' : 'saApprovals.duration.hours', { count: hours });
  const days = Math.floor(hours / HOURS_PER_DAY);
  return t(days === 1 ? 'saApprovals.duration.day' : 'saApprovals.duration.days', { count: days });
}

function requestedMeta(createdAt: string, now: Date): string {
  // The API sends the requester as an id only, so the name is the dash.
  return t('saApprovals.meta.requested', { who: ADMIN_NO_VALUE, waiting: waitingText(createdAt, now) });
}

function submittedMeta(at: string | null | undefined, now: Date): string {
  const day = typeof at === 'string' ? formatAdminDay(at) : '';
  return t('saApprovals.meta.submitted', { day: day === '' ? ADMIN_NO_VALUE : day, waiting: waitingText(at, now) });
}

function titleCaseRole(role: string): string {
  return role
    .toLowerCase()
    .split('_')
    .map((w) => (w.length > 0 ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function signedKg(qty: string): string {
  const grams = parseKgToGrams(qty);
  return grams === null ? ADMIN_NO_VALUE : `${grams > 0 ? '+' : ''}${formatKg(grams)}`;
}

function gradeText(grade: string): string {
  const digits = grade.replace(/\D/g, '');
  return digits === '' ? ADMIN_NO_VALUE : t('saApprovals.listing.grade', { value: digits });
}

/** A payout waiting for its second (Super Admin) approval, BR-31. `requestedBy` is the requester's name. */
export function payoutItem(dto: PayoutListItemDto, now: Date): ApprovalItem {
  return {
    id: dto.id,
    type: 'payout',
    category: t(TYPE_LABEL.payout),
    statusText: t('saApprovals.status.highValue'),
    statusTone: 'info',
    title: t('approvalDetail.inbox.payoutTitle', {
      code: dto.payoutNumber,
      farmer: dto.farmerName === '' ? ADMIN_NO_VALUE : dto.farmerName,
      value: moneyText(dto.amount),
    }),
    meta: t('saApprovals.meta.requested', {
      who: dto.requestedBy === '' ? ADMIN_NO_VALUE : dto.requestedBy,
      waiting: waitingText(dto.requestedAt, now),
    }),
  };
}

export function transferItem(dto: WarehouseTransferSummaryDto, names: ReadonlyMap<string, string>, now: Date): ApprovalItem {
  const from = names.get(dto.fromWarehouseId) ?? ADMIN_NO_VALUE;
  const to = names.get(dto.toWarehouseId) ?? ADMIN_NO_VALUE;
  return {
    id: dto.id,
    type: 'transfer',
    category: t(TYPE_LABEL.transfer),
    statusText: t('saApprovals.status.highValue'),
    statusTone: 'info',
    title: t('saApprovals.title.transfer', { code: dto.transferNumber, from, to, value: moneyText(dto.totalValue) }),
    meta: requestedMeta(dto.createdAt, now),
  };
}

export function promotionItem(dto: PromotionRequestDto, now: Date): ApprovalItem {
  return {
    id: dto.id,
    type: 'promotion',
    category: t(TYPE_LABEL.promotion),
    statusText: t('saApprovals.status.pending'),
    statusTone: 'warning',
    // The request carries ids only, so the person's name is the dash.
    title: t('saApprovals.title.promotion', { who: ADMIN_NO_VALUE, role: titleCaseRole(dto.toRole) }),
    meta: requestedMeta(dto.createdAt, now),
  };
}

export function adjustmentItem(dto: StockAdjustmentDto, names: ReadonlyMap<string, string>, now: Date): ApprovalItem {
  return {
    id: dto.id,
    type: 'stock',
    category: t(TYPE_LABEL.stock),
    statusText: t('saApprovals.status.pending'),
    statusTone: 'warning',
    title: t('saApprovals.title.stock', {
      code: dto.batchCode,
      qty: signedKg(dto.qtyDeltaKg),
      warehouse: names.get(dto.warehouseId) ?? ADMIN_NO_VALUE,
    }),
    meta: requestedMeta(dto.createdAt, now),
  };
}

export function applicationItem(dto: FarmerApplicationDto, now: Date): ApprovalItem {
  return {
    id: dto.id,
    type: 'farmer_application',
    category: t(TYPE_LABEL.farmer_application),
    statusText: t('saApprovals.status.pendingReview'),
    statusTone: 'warning',
    title: t('saApprovals.title.application', { name: dto.fullName ?? ADMIN_NO_VALUE }),
    meta: submittedMeta(dto.submittedAt ?? dto.createdAt, now),
  };
}

export function listingItem(dto: AdminListingDto, now: Date): ApprovalItem {
  const routed = dto.routedAway === true;
  return {
    id: dto.id,
    type: 'listing',
    category: t(TYPE_LABEL.listing),
    statusText: t(routed ? 'saApprovals.status.routedOwn' : 'saApprovals.status.pendingReview'),
    statusTone: 'warning',
    title: t('saApprovals.title.listing', {
      crop: dto.cropName ?? ADMIN_NO_VALUE,
      grade: gradeText(dto.grade),
      farmer: dto.farmerName ?? ADMIN_NO_VALUE,
    }),
    meta: routed
      ? t('saApprovals.meta.routed', { waiting: waitingText(dto.createdAt, now) })
      : submittedMeta(dto.createdAt, now),
  };
}

export function matchesSearch(item: ApprovalItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return [item.title, item.category, item.meta].some((s) => s.toLowerCase().includes(q));
}

export type ApprovalFilter = 'All' | ApprovalType;

/** The kinds in the order the inbox lists them (and the chips show them). */
export const APPROVAL_TYPE_ORDER: readonly ApprovalType[] = ['payout', 'transfer', 'promotion', 'stock', 'farmer_application', 'listing'];

/** Rows per kind; only kinds that have rows appear, in APPROVAL_TYPE_ORDER. */
export function countByType(items: readonly ApprovalItem[]): { type: ApprovalType; count: number }[] {
  return APPROVAL_TYPE_ORDER.map((type) => ({ type, count: items.filter((i) => i.type === type).length })).filter((c) => c.count > 0);
}

/** The rows a filter + search leave. */
export function applyFilters(items: readonly ApprovalItem[], filter: ApprovalFilter, query: string): ApprovalItem[] {
  return items.filter((item) => (filter === 'All' || item.type === filter) && matchesSearch(item, query));
}

interface InboxData {
  items: ApprovalItem[];
  isLoading: boolean;
  hasError: boolean;
  refetch: () => Promise<void>;
}

export function useInboxData(can: Can | undefined): InboxData {
  const has = (code: string): boolean => typeof can === 'function' && can(code);
  const transfersOn = has('transfer.inter_warehouse.view') && has('transfer.high_value.approve');
  const promotionsOn = has('admin.promotion.view') && has('admin.promotion.approve');
  const stockOn = has('inventory.stock_adjustment.create') && has('inventory.stock_adjustment.approve');
  const applicationsOn = has('farmer.application.list_pending') && has('farmer.application.approve');
  const listingsOn = has('listing.queue.view_pending') && has('listing.approve');
  const payoutsOn = has('payout.view') && has('payout.approve_above_10k');
  const namesOn = has('warehouse.all.view') && (transfersOn || stockOn);

  const transfers = useAdminQuery(
    adminKeys.scoped(APPROVALS_INBOX_MODULE, undefined, { resource: 'transfers' }),
    (signal) => listWarehouseTransfers({ status: 'PENDING_APPROVAL', page: 1, pageSize: TRANSFER_LIST_MAX_PAGE_SIZE }, signal),
    { enabled: transfersOn },
  );
  const promotions = useAdminQuery(
    adminKeys.scoped(APPROVALS_INBOX_MODULE, undefined, { resource: 'promotions' }),
    (signal) => listPromotionRequests({ status: 'PENDING', limit: PAGE_SIZE }, signal),
    { enabled: promotionsOn },
  );
  const adjustments = useAdminQuery(
    adminKeys.scoped(APPROVALS_INBOX_MODULE, undefined, { resource: 'adjustments' }),
    (signal) => listStockAdjustments({ status: 'PENDING', page: 1, pageSize: PAGE_SIZE }, signal),
    { enabled: stockOn },
  );
  const applications = useAdminQuery(
    adminKeys.scoped(APPROVALS_INBOX_MODULE, undefined, { resource: 'applications' }),
    (signal) => listFarmerApplications({ pendingOnly: true, limit: PAGE_SIZE }, signal),
    { enabled: applicationsOn },
  );
  const listings = useAdminQuery(
    adminKeys.scoped(APPROVALS_INBOX_MODULE, undefined, { resource: 'listings' }),
    (signal) => listAdminListings({ status: 'PENDING_APPROVAL', limit: PAGE_SIZE }, signal),
    { enabled: listingsOn },
  );
  const payouts = useAdminQuery(
    adminKeys.scoped(APPROVALS_INBOX_MODULE, undefined, { resource: 'payouts' }),
    (signal) => listPayouts({ status: PAYOUT_AWAITING_STATUS, limit: PAGE_SIZE }, signal),
    { enabled: payoutsOn },
  );
  const warehouses = useAdminQuery(
    adminKeys.scoped(APPROVALS_INBOX_MODULE, undefined, { resource: 'warehouses' }),
    (signal) => listAllWarehouses({}, signal),
    { enabled: namesOn },
  );

  const items = useMemo(() => {
    const now = new Date();
    const names = new Map<string, string>((warehouses.data ?? []).map((w) => [w.id, w.name]));
    return [
      ...(payouts.data?.items ?? []).map((d) => payoutItem(d, now)),
      ...(transfers.data?.items ?? []).map((d) => transferItem(d, names, now)),
      ...(promotions.data?.items ?? []).map((d) => promotionItem(d, now)),
      ...(adjustments.data?.items ?? []).map((d) => adjustmentItem(d, names, now)),
      ...(applications.data?.items ?? []).map((d) => applicationItem(d, now)),
      ...(listings.data?.items ?? []).map((d) => listingItem(d, now)),
    ];
  }, [payouts.data, transfers.data, promotions.data, adjustments.data, applications.data, listings.data, warehouses.data]);

  const sources = [
    { on: payoutsOn, q: payouts },
    { on: transfersOn, q: transfers },
    { on: promotionsOn, q: promotions },
    { on: stockOn, q: adjustments },
    { on: applicationsOn, q: applications },
    { on: listingsOn, q: listings },
  ];
  return {
    items,
    isLoading: sources.some((s) => s.on && s.q.isPending),
    hasError: sources.some((s) => s.on && s.q.isError),
    refetch: async () => {
      const reads: Promise<unknown>[] = sources.filter((s) => s.on).map((s) => s.q.refetch());
      if (namesOn) reads.push(warehouses.refetch());
      await Promise.all(reads);
    },
  };
}

export function ApprovalsInboxScreen({ can, onBack, onSelectApproval }: ApprovalsInboxScreenProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<ApprovalFilter>('All');
  const [refreshing, setRefreshing] = useState(false);
  const data = useInboxData(can);

  // Chip counts follow the search, so a chip never promises rows the list will not show.
  const searched = applyFilters(data.items, 'All', searchQuery);
  const counts = countByType(searched);
  const filteredItems = applyFilters(data.items, selectedFilter, searchQuery);
  const filtersActive = selectedFilter !== 'All' || searchQuery.trim() !== '';

  // The filter button and the count line step through "All" and each kind that currently has rows.
  const cycle = (): void => {
    const kinds = Array.from(new Set(data.items.map((i) => i.type)));
    const order: ApprovalFilter[] = ['All', ...kinds];
    const at = order.indexOf(selectedFilter);
    setSelectedFilter(order[(at + 1) % order.length] ?? 'All');
  };
  const clearFilters = (): void => {
    setSelectedFilter('All');
    setSearchQuery('');
  };
  const onRefresh = (): void => {
    setRefreshing(true);
    void data.refetch().finally(() => setRefreshing(false));
  };
  const countLabel =
    selectedFilter === 'All'
      ? t('saApprovals.allCount', { count: filteredItems.length })
      : t('saApprovals.typeCount', { type: t(TYPE_LABEL[selectedFilter]), count: filteredItems.length });
  const total = data.items.length;
  const subtitle =
    total === 0
      ? t('saApprovals.subtitle.none')
      : total === 1
        ? t('saApprovals.subtitle.one')
        : t('saApprovals.subtitle.other', { count: total });
  const firstLoad = data.isLoading && data.items.length === 0;

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          testID="saApprovals.back"
          onPress={onBack}
          style={styles.backButton}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('saApprovals.back')}
          hitSlop={HIT_SLOP}
        >
          <BackArrowIcon size={ICON_SIZE + adminSpacing.xs} color={adminColors.onBrand} />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">
            {t('saApprovals.title')}
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {firstLoad ? t('saApprovals.loading') : subtitle}
          </Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[adminColors.brand]} tintColor={adminColors.brand} />
        }
        testID="saApprovals.scroll"
      >
        {/* Search + filter toggle */}
        <View style={styles.searchBarRow}>
          <View style={styles.searchBox}>
            <SearchIcon size={ICON_SIZE} color={adminColors.muted} />
            <TextInput
              testID="saApprovals.search"
              style={styles.searchInput}
              placeholder={t('saApprovals.searchPlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
              accessibilityLabel={t('saApprovals.searchPlaceholder')}
            />
            {searchQuery === '' ? null : (
              <TouchableOpacity
                testID="saApprovals.search.clear"
                onPress={() => setSearchQuery('')}
                style={styles.searchClear}
                accessibilityRole="button"
                accessibilityLabel={t('saApprovals.clearFilters')}
                hitSlop={HIT_SLOP}
              >
                <CloseIcon size={ICON_SIZE - adminSpacing.xs} color={adminColors.muted} />
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity
            testID="saApprovals.filter"
            style={[styles.filterBtn, selectedFilter !== 'All' && styles.filterBtnActive]}
            activeOpacity={0.7}
            onPress={cycle}
            accessibilityRole="button"
            accessibilityLabel={t('saApprovals.filter')}
          >
            <FilterSlidersIcon size={ICON_SIZE} color={adminColors.brand} />
          </TouchableOpacity>
        </View>

        {/* Type chips with counts */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipScroll}
          contentContainerStyle={styles.chipRow}
          testID="saApprovals.chips"
        >
          <FilterChip
            id="All"
            label={t('saApprovals.filterAll')}
            count={searched.length}
            active={selectedFilter === 'All'}
            onPress={() => setSelectedFilter('All')}
          />
          {counts.map((c) => (
            <FilterChip
              key={c.type}
              id={c.type}
              label={t(TYPE_LABEL[c.type])}
              count={c.count}
              active={selectedFilter === c.type}
              onPress={() => setSelectedFilter(c.type)}
            />
          ))}
        </ScrollView>

        {/* Count line (tap steps through the kinds) + clear */}
        <View style={styles.filterCountRow}>
          <TouchableOpacity
            testID="saApprovals.count"
            style={styles.filterDropdownPill}
            activeOpacity={0.7}
            onPress={cycle}
            accessibilityRole="button"
            accessibilityLabel={countLabel}
          >
            <Text style={styles.filterCountText} numberOfLines={1}>
              {countLabel}
            </Text>
            <ChevronDownIcon size={adminSpacing.lg - adminSpacing.xs / 2} color={adminColors.muted} />
          </TouchableOpacity>
          {filtersActive && filteredItems.length > 0 ? (
            <TouchableOpacity
              testID="saApprovals.clear"
              style={styles.clearLink}
              onPress={clearFilters}
              accessibilityRole="button"
              activeOpacity={0.7}
            >
              <Text style={styles.clearLinkText}>{t('saApprovals.clearFilters')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Approvals list */}
        <View style={styles.approvalsList} testID="saApprovals.list">
          {data.hasError ? (
            <View style={[styles.stateBox, styles.errorBox]} accessibilityRole="alert">
              <View style={[styles.stateIcon, { backgroundColor: adminColors.danger.bg }]}>
                <WarningTriangleIcon size={ICON_SIZE + adminSpacing.xs} color={adminColors.danger.text} />
              </View>
              <Text style={styles.stateTitle}>{t('saApprovals.error')}</Text>
              <Text style={styles.stateText}>{t('saApprovals.errorHint')}</Text>
              <TouchableOpacity
                testID="saApprovals.retry"
                onPress={() => void data.refetch()}
                style={styles.retryBtn}
                accessibilityRole="button"
                activeOpacity={0.8}
              >
                <Text style={styles.retryText}>{t('saApprovals.retry')}</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {firstLoad ? <LoadingCards /> : null}
          {!data.isLoading && filteredItems.length === 0 ? (
            <View style={styles.stateBox} testID="saApprovals.empty">
              <View style={[styles.stateIcon, { backgroundColor: adminColors.brandTint }]}>
                <InboxTrayIcon size={ICON_SIZE + adminSpacing.sm} color={adminColors.brand} />
              </View>
              <Text style={styles.stateTitle}>{t(filtersActive ? 'saApprovals.noMatchTitle' : 'saApprovals.emptyTitle')}</Text>
              <Text style={styles.stateText}>{t(filtersActive ? 'saApprovals.noMatch' : 'saApprovals.empty')}</Text>
              {filtersActive ? (
                <TouchableOpacity
                  testID="saApprovals.empty.clear"
                  onPress={clearFilters}
                  style={styles.secondaryBtn}
                  accessibilityRole="button"
                  activeOpacity={0.8}
                >
                  <Text style={styles.secondaryBtnText}>{t('saApprovals.clearFilters')}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
          {filteredItems.map((item) => (
            <InboxCard key={`${item.type}:${item.id}`} item={item} onPress={() => onSelectApproval(item)} />
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

