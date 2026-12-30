import React, { useState, useMemo } from 'react';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import {
  adminColors,
  adminOverlay,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import { OverviewCardsGrid, OverviewDashboardCard } from '../../components';
import { PurchaseOrderDetailScreen } from './PurchaseOrderDetailScreen';
import { PurchaseOrderReceiptScreen } from './PurchaseOrderReceiptScreen';
import { PurchaseOrderPayoutScreen } from './PurchaseOrderPayoutScreen';
import type { Can } from '../../permissions/can';
import { SalesOrderDetailScreen } from './SalesOrderDetailScreen';
import { SalesInvoiceScreen } from './SalesInvoiceScreen';
import { t, type TranslationKey } from '../../i18n';
import { formatAdminDay } from '../../utils/datetime';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { usePurchaseOrderList } from '../../api/purchaseOrdersHooks';
import {
  formatMoneyOrDash,
  formatPricePerKgOrDash,
  formatQtyOrDash,
  statusLabel,
} from '../purchase-orders/purchaseOrdersLogic';
import { useAdminQuery } from '../../api/hooks';
import { listAdminOrders, type OrderSummaryDto, type SalesChannel } from '../../api/orders';
import type { PurchaseOrderStatus } from '../../api/purchaseOrders';
import { adminKeys } from '../../api/queryKeys';
import { listAllWarehouses } from '../../api/warehouseList';
import { istToday, shiftMonth } from '../audits/AuditManagementFormat';
import { PAYMENT_STATUS_LABEL, toOrderListRow } from '../warehouse/orders/mappers';
import type { OrderListRow } from '../warehouse/orders/types';
import { useStepBack } from '../warehouse/useFlowBack';

// ─── SVG Icons ───────────────────────────────────────────────────────────────

function BackArrowWhiteIcon({ size = 22, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 12H5M12 19l-7-7 7-7"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function SearchIcon({ size = 18, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="7" stroke={color} strokeWidth="2" />
      <Line x1="16.5" y1="16.5" x2="21" y2="21" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function FilterSlidersIcon({ size = 18, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1="4" y1="21" x2="4" y2="14" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="4" y1="10" x2="4" y2="3" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="12" y1="21" x2="12" y2="12" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="12" y1="8" x2="12" y2="3" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="20" y1="21" x2="20" y2="16" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="20" y1="12" x2="20" y2="3" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="1" y1="14" x2="7" y2="14" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="9" y1="8" x2="15" y2="8" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="17" y1="16" x2="23" y2="16" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function ChevronDownIcon({ size = 18, color = adminColors.ink }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 9l6 6 6-6" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CalendarIcon({ size = 18, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="4" width="18" height="18" rx="3" stroke={color} strokeWidth="2" />
      <Line x1="16" y1="2" x2="16" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="8" y1="2" x2="8" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="3" y1="10" x2="21" y2="10" stroke={color} strokeWidth="2" />
      <Circle cx="8" cy="14" r="1.1" fill={color} />
      <Circle cx="12" cy="14" r="1.1" fill={color} />
      <Circle cx="16" cy="14" r="1.1" fill={color} />
      <Circle cx="8" cy="18" r="1.1" fill={color} />
      <Circle cx="12" cy="18" r="1.1" fill={color} />
    </Svg>
  );
}

function ChevronLeftIcon({ size = 18, color = adminColors.ink }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M15 18l-6-6 6-6" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ChevronRightIcon({ size = 18, color = adminColors.ink }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9 18l6-6-6-6" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CloseIcon({ size = 18, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M18 6L6 18M6 6l12 12" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function getDaysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate();
}

function getFirstDayOfWeek(year: number, month: number) {
  return new Date(year, month, 1).getDay();
}

// ─── Filter values ───────────────────────────────────────────────────────────

const ALL = 'All';
const PO_STATUSES: readonly PurchaseOrderStatus[] = ['ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED'];

type ReceiptState = 'none' | 'partial' | 'done' | 'cancelled';
const RECEIPT_STATES: readonly ReceiptState[] = ['none', 'partial', 'done'];
const RECEIPT_KEY: Record<Exclude<ReceiptState, 'cancelled'>, TranslationKey> = {
  none: 'moduleWiring.orders.receipt.none',
  partial: 'moduleWiring.orders.receipt.partial',
  done: 'moduleWiring.orders.receipt.done',
};

/** How much of the order has arrived, read from its status. A cancelled order waits for nothing. */
function receiptState(status: PurchaseOrderStatus): ReceiptState {
  if (status === 'RECEIVED') return 'done';
  if (status === 'PARTIALLY_RECEIVED') return 'partial';
  return status === 'CANCELLED' ? 'cancelled' : 'none';
}

function receiptText(state: ReceiptState): string {
  return state === 'cancelled' ? ADMIN_NO_VALUE : t(RECEIPT_KEY[state]);
}

interface PoFilters {
  farmer: string;
  product: string;
  warehouse: string;
  status: PurchaseOrderStatus | typeof ALL;
  receipt: ReceiptState | typeof ALL;
  /** YYYY-MM-DD, or null for any date. */
  dateAfter: string | null;
}
const NO_FILTERS: PoFilters = { farmer: ALL, product: ALL, warehouse: ALL, status: ALL, receipt: ALL, dateAfter: null };

const pad = (n: number): string => String(n).padStart(2, '0');
const isoDay = (d: { year: number; month: number; day: number }): string => `${d.year}-${pad(d.month)}-${pad(d.day)}`;
const shownDay = (iso: string | null): string =>
  iso === null ? t('moduleWiring.orders.noDate') : iso.split('-').reverse().join('-');

/** The distinct real values of one column, sorted. */
function distinct(values: readonly (string | null | undefined)[]): string[] {
  return [...new Set(values.filter((v): v is string => typeof v === 'string' && v !== ''))].sort((a, b) => a.localeCompare(b));
}

type PickerId = 'farmer' | 'product' | 'warehouse' | 'status' | 'receipt';
interface FilterOption {
  value: string;
  label: string;
}

function FilterDropdown({
  id,
  label,
  options,
  value,
  open,
  zIndex,
  onToggle,
  onSelect,
}: {
  id: PickerId;
  label: string;
  options: readonly FilterOption[];
  value: string;
  open: boolean;
  zIndex: number;
  onToggle: () => void;
  onSelect: (value: string) => void;
}) {
  const all: FilterOption[] = [{ value: ALL, label: t('moduleWiring.orders.all') }, ...options];
  return (
    <View style={[styles.fieldBlock, { zIndex: open ? zIndex * 10 : zIndex, elevation: open ? 20 : 0 }]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TouchableOpacity testID={`poFilter.${id}`} style={styles.dropdownSelectBox} onPress={onToggle} activeOpacity={0.75}>
        <Text style={styles.dropdownValueText}>{all.find((o) => o.value === value)?.label ?? value}</Text>
        <ChevronDownIcon size={18} />
      </TouchableOpacity>
      {open ? (
        <View style={styles.dropdownFloatingMenu}>
          {all.map((option) => {
            const isSelected = option.value === value;
            return (
              <TouchableOpacity
                key={option.value}
                testID={`poFilter.option.${option.value}`}
                style={[styles.dropdownMenuItem, isSelected && styles.dropdownMenuItemSelected]}
                onPress={() => onSelect(option.value)}
                activeOpacity={0.75}
              >
                <Text style={[styles.dropdownMenuItemText, isSelected && styles.dropdownMenuItemTextSelected]}>{option.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const CHANNEL_LABEL: Record<SalesChannel, string> = { ONLINE: 'Online', MARKET: 'Market', B2B: 'B2B', HORECA: 'HORECA', DIRECT: 'Direct' };

/** One sales card: the order list's own row (orders/mappers) plus the channel and payment words. */
interface SalesRow extends OrderListRow {
  channel: string;
  paymentLabel: string;
  placedDay: string;
}

function toSalesRow(dto: OrderSummaryDto, now: Date): SalesRow {
  const paymentKey = dto.paymentStatus === undefined ? undefined : PAYMENT_STATUS_LABEL[dto.paymentStatus];
  return {
    ...toOrderListRow(dto, now),
    channel: dto.channel === undefined ? ADMIN_NO_VALUE : CHANNEL_LABEL[dto.channel],
    paymentLabel: t(paymentKey ?? 'moduleWiring.orders.noPayment'),
    placedDay: formatAdminDay(dto.placedAt) || ADMIN_NO_VALUE,
  };
}

export interface PurchaseSalesOrdersScreenProps {
  onBack: () => void;
  onNavigateOrder?: (orderId: string) => void;
  /** Permission check from /auth/me, handed to the payout screen. Missing disables its actions (fail closed). */
  can?: Can | undefined;
}

export function PurchaseSalesOrdersScreen({ onBack, onNavigateOrder, can }: PurchaseSalesOrdersScreenProps) {
  // Tabs: 'Purchase' | 'Sales'
  const [activeTab, setActiveTab] = useState<'Purchase' | 'Sales'>('Purchase');

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('');
  // `applied` drives the list; `draft` is what the open sheet shows until Apply.
  const [applied, setApplied] = useState<PoFilters>(NO_FILTERS);
  const [draft, setDraft] = useState<PoFilters>(NO_FILTERS);
  const change = (patch: Partial<PoFilters>) => setDraft((d) => ({ ...d, ...patch }));

  // Warehouse, status and date are the server's own filters (BR-122); farmer and product narrow the rows it sent.
  const poQuery = usePurchaseOrderList(applied.warehouse === ALL ? undefined : applied.warehouse, {
    q: searchQuery.trim() ? searchQuery.trim() : undefined,
    status: applied.status === ALL ? undefined : applied.status,
    from: applied.dateAfter ?? undefined,
  });
  const salesQuery = useAdminQuery(
    ['admin', 'orders', 'sales-orders-list'],
    (signal) => listAdminOrders({ limit: 50 }, signal)
  );
  const warehousesQuery = useAdminQuery(
    adminKeys.scoped('purchaseSales', undefined, { resource: 'warehouses' }),
    (signal) => listAllWarehouses({}, signal),
    { enabled: can?.('warehouse.all.view') === true },
  );
  const warehouseOptions = (warehousesQuery.data ?? []).map((w) => ({ value: w.id, label: w.name }));

  const purchaseOrdersList = useMemo(() => {
    const names = new Map((warehousesQuery.data ?? []).map((w) => [w.id, w.name] as const));
    return poQuery.items.map((row) => {
      const receipt = receiptState(row.status);
      return {
        id: row.id,
        poNumber: row.poNumber,
        listingCode: ADMIN_NO_VALUE,
        farmerName: row.farmerName ?? ADMIN_NO_VALUE,
        produceName: row.cropName ?? ADMIN_NO_VALUE,
        grade: row.grade ? row.grade.replace('_', ' ') : ADMIN_NO_VALUE,
        quantity: formatQtyOrDash(row.quantityKg),
        unitPriceText: formatPricePerKgOrDash(row.pricePerKg),
        totalText: formatMoneyOrDash(row.totalAmount),
        warehouse: names.get(row.warehouseId) ?? ADMIN_NO_VALUE,
        dateStr: row.issuedAt ? formatAdminDay(row.issuedAt) || ADMIN_NO_VALUE : ADMIN_NO_VALUE,
        status: row.status,
        statusText: statusLabel(row.status),
        receipt,
      };
    });
  }, [poQuery.items, warehousesQuery.data]);
  // Options come from the rows, so every choice exists. The chosen one stays listed.
  const farmerOptions = distinct([...poQuery.items.map((r) => r.farmerName), draft.farmer === ALL ? null : draft.farmer]);
  const productOptions = distinct([...poQuery.items.map((r) => r.cropName), draft.product === ALL ? null : draft.product]);

  const salesOrdersList = useMemo(() => {
    const now = new Date();
    return (salesQuery.data?.items ?? []).map((dto) => toSalesRow(dto, now));
  }, [salesQuery.data?.items]);

  // Subscreen navigation: 'list' | 'detail' | 'receipt' | 'payout' | 'salesDetail' | 'invoiceDetail'
  const [currentScreen, setCurrentScreen] = useState<'list' | 'detail' | 'receipt' | 'payout' | 'salesDetail' | 'invoiceDetail'>('list');
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [selectedSalesOrderId, setSelectedSalesOrderId] = useState<string | null>(null);
  const [selectedInvoice, setSelectedInvoice] = useState<SalesRow | null>(null);
  const [selectedSalesChannel, setSelectedSalesChannel] = useState<'All' | 'Online' | 'Market' | 'B2B' | 'HORECA'>('All');
  const [receiptPreviousScreen, setReceiptPreviousScreen] = useState<'list' | 'detail'>('list');

  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  // Active dropdown picker sheet inside modal
  const [activePicker, setActivePicker] = useState<PickerId | null>(null);

  // Calendar state: opens on the chosen day, or today (IST).
  const [showCalendarModal, setShowCalendarModal] = useState(false);
  const [calDay, setCalDay] = useState(() => istToday(new Date()));
  const calYear = calDay.year;
  const calMonth = calDay.month - 1; // 0-indexed for the date helpers

  const openFilters = () => {
    setDraft(applied);
    setActivePicker(null);
    setIsFilterModalOpen(true);
  };
  const openCalendar = () => {
    const [year, month, day] = (draft.dateAfter ?? '').split('-').map(Number);
    setCalDay(year && month && day ? { year, month, day } : istToday(new Date()));
    setShowCalendarModal(true);
  };
  const handleApplyDate = () => {
    change({ dateAfter: isoDay(calDay) });
    setShowCalendarModal(false);
  };
  // The day is kept, or pulled back to the last day of a shorter month.
  const moveMonth = (delta: number) =>
    setCalDay((d) => {
      const target = shiftMonth(d, delta);
      return { ...target, day: Math.min(d.day, getDaysInMonth(target.year, target.month - 1)) };
    });

  const handleApplyFilters = () => {
    setApplied(draft);
    setIsFilterModalOpen(false);
  };
  const handleResetFilters = () => {
    setDraft(NO_FILTERS);
    setApplied(NO_FILTERS);
    setSearchQuery('');
    setIsFilterModalOpen(false);
  };

  // The server searched and narrowed; farmer, product and receipt state are applied to its rows.
  const filteredOrders = purchaseOrdersList.filter(
    (po) =>
      (applied.farmer === ALL || po.farmerName === applied.farmer) &&
      (applied.product === ALL || po.produceName === applied.product) &&
      (applied.receipt === ALL || po.receipt === applied.receipt),
  );

  // Filtered sales orders list
  const channelCounts = useMemo(() => {
    return {
      all: salesOrdersList.length,
      online: salesOrdersList.filter((s) => s.channel === 'Online').length,
      market: salesOrdersList.filter((s) => s.channel === 'Market').length,
      b2b: salesOrdersList.filter((s) => s.channel === 'B2B').length,
      horeca: salesOrdersList.filter((s) => s.channel === 'HORECA').length,
    };
  }, [salesOrdersList]);

  const filteredSalesOrders = useMemo(() => {
    return salesOrdersList.filter((so) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matches =
          so.orderNumber.toLowerCase().includes(q) ||
          (so.buyerName ?? '').toLowerCase().includes(q) ||
          so.channel.toLowerCase().includes(q);
        if (!matches) return false;
      }
      if (selectedSalesChannel !== 'All') {
        if (so.channel !== selectedSalesChannel) return false;
      }
      return true;
    });
  }, [searchQuery, selectedSalesChannel, salesOrdersList]);

  // Action handlers
  const handleViewPO = (id: string) => {
    if (onNavigateOrder) {
      onNavigateOrder(id);
    } else {
      setSelectedOrderId(id);
      setCurrentScreen('detail');
    }
  };

  const handleOpenReceipt = (id: string) => {
    setSelectedOrderId(id);
    setReceiptPreviousScreen('list');
    setCurrentScreen('receipt');
  };

  const handleOpenReceiptFromDetail = () => {
    setReceiptPreviousScreen('detail');
    setCurrentScreen('receipt');
  };

  const handleViewPayout = (id: string) => {
    setSelectedOrderId(id);
    setCurrentScreen('payout');
  };

  const handleViewSalesOrder = (id: string) => {
    setSelectedSalesOrderId(id);
    setCurrentScreen('salesDetail');
  };

  const handleViewInvoice = (so: SalesRow) => {
    setSelectedInvoice(so);
    setCurrentScreen('invoiceDetail');
  };

  // Android back: one step back inside the module; at the list it is the host's.
  const stepBack = () => setCurrentScreen(currentScreen === 'receipt' ? receiptPreviousScreen : 'list');
  useStepBack(currentScreen, () => {
    if (currentScreen === 'list') return false;
    stepBack();
    return true;
  });

  if (currentScreen === 'detail') {
    return (
      <PurchaseOrderDetailScreen
        orderId={selectedOrderId}
        onBack={() => setCurrentScreen('list')}
        onOpenReceipt={handleOpenReceiptFromDetail}
      />
    );
  }

  if (currentScreen === 'receipt') {
    return (
      <PurchaseOrderReceiptScreen
        orderId={selectedOrderId}
        onBack={() => setCurrentScreen(receiptPreviousScreen)}
      />
    );
  }

  if (currentScreen === 'payout') {
    return (
      <PurchaseOrderPayoutScreen
        orderId={selectedOrderId}
        can={can}
        onBack={() => setCurrentScreen('list')}
      />
    );
  }

  if (currentScreen === 'salesDetail' && selectedSalesOrderId !== null) {
    return (
      <SalesOrderDetailScreen
        orderId={selectedSalesOrderId}
        onBack={() => setCurrentScreen('list')}
      />
    );
  }

  if (currentScreen === 'invoiceDetail' && selectedInvoice) {
    return (
      <SalesInvoiceScreen
        // The invoice screen resolves this order's invoice (GET /admin/orders/{id}) on Download PDF.
        orderId={selectedInvoice.id}
        orderNumber={selectedInvoice.orderNumber}
        customerName={selectedInvoice.buyerName ?? ADMIN_NO_VALUE}
        invoiceNumber={ADMIN_NO_VALUE}
        date={selectedInvoice.placedDay}
        items={[]}
        onBack={() => setCurrentScreen('list')}
      />
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* ── 1. Top Header Banner ── */}
      <View style={styles.headerBanner}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.8}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel="Back to Accounts & Finance"
        >
          <BackArrowWhiteIcon size={22} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Purchase & Sales Orders</Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ── 2. Top Stats: 8 KPI Cards (Reusing OverviewDashboardCard) ── */}
        <OverviewCardsGrid style={[styles.kpiGrid, { marginBottom: 12 }]}>
          <OverviewDashboardCard
            value={ADMIN_NO_VALUE}
            title="Purchase Orders"
            icon="orders"
          />
          <OverviewDashboardCard
            value={ADMIN_NO_VALUE}
            title="Sales Orders"
            icon="sales"
          />
          <OverviewDashboardCard
            value={ADMIN_NO_VALUE}
            title="Receipts Awaiting Inspection"
            icon="receiving"
          />
          <OverviewDashboardCard
            value={ADMIN_NO_VALUE}
            title="Quality Issues / Rejected"
            icon="alert"
            tone="warning"
          />
          <OverviewDashboardCard
            value={ADMIN_NO_VALUE}
            title="Orders Awaiting Fulfilment"
            icon="orders"
          />
          <OverviewDashboardCard
            value={ADMIN_NO_VALUE}
            title="Invoices Pending Action"
            icon="cash"
          />
          <OverviewDashboardCard
            value={ADMIN_NO_VALUE}
            title="Open Returns / RMA"
            icon="box"
          />
          <OverviewDashboardCard
            value={ADMIN_NO_VALUE}
            title="Farmer Payouts Pending"
            icon="cash"
          />
        </OverviewCardsGrid>

        {/* ── 3. Segmented Toggle (Purchase | Sales) ── */}
        <View style={styles.segmentedToggleContainer}>
          <TouchableOpacity
            style={[
              styles.segmentedTab,
              activeTab === 'Purchase' && styles.segmentedTabActive,
            ]}
            onPress={() => setActiveTab('Purchase')}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'Purchase' }}
          >
            <Text
              style={[
                styles.segmentedTabText,
                activeTab === 'Purchase' && styles.segmentedTabTextActive,
              ]}
            >
              Purchase
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.segmentedTab,
              activeTab === 'Sales' && styles.segmentedTabActive,
            ]}
            onPress={() => setActiveTab('Sales')}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'Sales' }}
          >
            <Text
              style={[
                styles.segmentedTabText,
                activeTab === 'Sales' && styles.segmentedTabTextActive,
              ]}
            >
              Sales
            </Text>
          </TouchableOpacity>
        </View>

        {/* ── 4. Search & Filter Bar ── */}
        <View style={styles.searchBarContainer}>
          <SearchIcon size={18} color={adminColors.muted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search..."
            placeholderTextColor={adminColors.muted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCorrect={false}
          />
          <TouchableOpacity
            style={styles.filterIconButton}
            testID="poFilter.open"
            onPress={openFilters}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Open Filters"
          >
            <FilterSlidersIcon size={18} color={adminColors.brand} />
          </TouchableOpacity>
        </View>

        {/* ── 5. Results Counter & Tab Content ── */}
        {activeTab === 'Purchase' ? (
          <>
            <Text style={styles.counterText}>
              {t('wiringSales.orders.pageCount', { shown: filteredOrders.length })}
            </Text>

            {poQuery.error ? <Text style={styles.counterText}>{t('moduleWiring.orders.loadFailed')}</Text> : null}

            {/* Purchase Orders Cards List */}
            {filteredOrders.map((po) => {
              const isClosed = po.status === 'RECEIVED';
              const isReceiptInProgress = po.status === 'PARTIALLY_RECEIVED';

              return (
                <View key={po.id} style={styles.poCard}>
                  <View style={styles.poCardHeaderRow}>
                    <Text style={styles.poNumber}>{po.poNumber}</Text>
                    <View style={styles.badgesRow}>
                      <View
                        style={[
                          styles.statusBadge,
                          isClosed
                            ? styles.badgeGreen
                            : isReceiptInProgress
                            ? styles.badgeAmber
                            : styles.badgeGray,
                        ]}
                      >
                        <Text
                          style={[
                            styles.badgeText,
                            isClosed
                              ? styles.badgeTextGreen
                              : isReceiptInProgress
                              ? styles.badgeTextAmber
                              : styles.badgeTextGray,
                          ]}
                        >
                          {po.statusText}
                        </Text>
                      </View>

                      {po.receipt === 'cancelled' ? null : (
                        <View
                          style={[
                            styles.statusBadge,
                            po.receipt === 'done'
                              ? styles.badgeGreen
                              : styles.badgeAmber,
                          ]}
                        >
                          <Text
                            style={[
                              styles.badgeText,
                              po.receipt === 'done'
                                ? styles.badgeTextGreen
                                : styles.badgeTextAmber,
                            ]}
                          >
                            {receiptText(po.receipt)}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>

                  <Text style={styles.poDetailLine}>
                    Listing {po.listingCode} · {po.farmerName}
                  </Text>
                  <Text style={styles.poDetailLine}>
                    {po.produceName} · {po.grade} · {po.quantity}
                  </Text>
                  <Text style={styles.poDetailLine}>
                    {po.unitPriceText} · Total {po.totalText}
                  </Text>
                  <Text style={styles.poDetailLine}>
                    {po.warehouse} · {po.dateStr}
                  </Text>

                  <View style={styles.poActionsRow}>
                    <TouchableOpacity
                      onPress={() => handleViewPO(po.id)}
                      activeOpacity={0.7}
                      hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                    >
                      <Text style={styles.poActionText}>View PO</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => handleOpenReceipt(po.id)}
                      activeOpacity={0.7}
                      hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                    >
                      <Text style={styles.poActionText}>Open Receipt</Text>
                    </TouchableOpacity>

                    {isClosed && (
                      <TouchableOpacity
                        onPress={() => handleViewPayout(po.id)}
                        activeOpacity={0.7}
                        hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                      >
                        <Text style={styles.poActionText}>View Payout</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })}
          </>
        ) : (
          <>
            <Text style={styles.counterText}>
              {t('wiringSales.orders.pageCount', { shown: filteredSalesOrders.length })}
            </Text>

            {/* Horizontal Channel Filter Pills */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.channelPillsScroll}
            >
              <TouchableOpacity
                style={[
                  styles.channelPill,
                  selectedSalesChannel === 'All' && styles.channelPillActive,
                ]}
                onPress={() => setSelectedSalesChannel('All')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.channelPillText,
                    selectedSalesChannel === 'All' && styles.channelPillTextActive,
                  ]}
                >
                  All {channelCounts.all}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.channelPill,
                  selectedSalesChannel === 'Online' && styles.channelPillActive,
                ]}
                onPress={() => setSelectedSalesChannel('Online')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.channelPillText,
                    selectedSalesChannel === 'Online' && styles.channelPillTextActive,
                  ]}
                >
                  Online {channelCounts.online}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.channelPill,
                  selectedSalesChannel === 'Market' && styles.channelPillActive,
                ]}
                onPress={() => setSelectedSalesChannel('Market')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.channelPillText,
                    selectedSalesChannel === 'Market' && styles.channelPillTextActive,
                  ]}
                >
                  Market {channelCounts.market}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.channelPill,
                  selectedSalesChannel === 'B2B' && styles.channelPillActive,
                ]}
                onPress={() => setSelectedSalesChannel('B2B')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.channelPillText,
                    selectedSalesChannel === 'B2B' && styles.channelPillTextActive,
                  ]}
                >
                  B2B {channelCounts.b2b}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.channelPill,
                  selectedSalesChannel === 'HORECA' && styles.channelPillActive,
                ]}
                onPress={() => setSelectedSalesChannel('HORECA')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.channelPillText,
                    selectedSalesChannel === 'HORECA' && styles.channelPillTextActive,
                  ]}
                >
                  HORECA {channelCounts.horeca}
                </Text>
              </TouchableOpacity>
            </ScrollView>

            {salesQuery.isError ? <Text style={styles.counterText}>{t('moduleWiring.orders.loadFailed')}</Text> : null}

            {/* Sales Orders Cards List */}
            {filteredSalesOrders.map((so) => {
              const isFulfilment = so.tone === 'info' || so.tone === 'warning';
              const isIssue = so.tone === 'danger';
              const isCompleted = so.tone === 'success';

              return (
                <View key={so.id} style={styles.poCard}>
                  <View style={styles.poCardHeaderRow}>
                    <Text style={styles.poNumber}>
                      {so.orderNumber} · {so.buyerName ?? ADMIN_NO_VALUE}
                    </Text>
                    <View
                      style={[
                        styles.statusBadge,
                        isFulfilment
                          ? styles.badgeBlue
                          : isIssue
                          ? styles.badgeRed
                          : isCompleted
                          ? styles.badgeGreen
                          : styles.badgeGray,
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          isFulfilment
                            ? styles.badgeTextBlue
                            : isIssue
                            ? styles.badgeTextRed
                            : isCompleted
                            ? styles.badgeTextGreen
                            : styles.badgeTextGray,
                        ]}
                      >
                        {so.statusLabel}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.poDetailLine}>
                    {so.channel} · {so.itemsLabel} · {so.amountLabel} · {so.paymentLabel}
                  </Text>
                  <Text style={styles.poDetailLine}>
                    {so.placedDay} · {so.fulfilmentLabel}
                  </Text>

                  <View style={styles.poActionsRow}>
                    <TouchableOpacity
                      onPress={() => handleViewSalesOrder(so.id)}
                      activeOpacity={0.7}
                      hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                    >
                      <Text style={styles.poActionText}>View Order</Text>
                    </TouchableOpacity>

                    {so.status !== 'cancelled' && (
                      <TouchableOpacity
                        onPress={() => handleViewInvoice(so)}
                        activeOpacity={0.7}
                        hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                      >
                        <Text style={styles.poActionText}>Invoice</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })}
          </>
        )}

        <View style={{ height: adminSpacing.xxxl }} />
      </ScrollView>

      {/* ── 7. Filter Bottom Sheet Modal (Image 3) ── */}
      <Modal
        visible={isFilterModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setIsFilterModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => {
            if (activePicker) setActivePicker(null);
            else setIsFilterModalOpen(false);
          }}
        >
          <TouchableOpacity
            style={styles.modalSheet}
            activeOpacity={1}
            onPress={(e) => e.stopPropagation()}
          >
            <Text style={styles.modalTitle}>Filters</Text>

            <FilterDropdown
              id="farmer"
              label="Farmer"
              options={farmerOptions.map((v) => ({ value: v, label: v }))}
              value={draft.farmer}
              open={activePicker === 'farmer'}
              zIndex={6}
              onToggle={() => setActivePicker(activePicker === 'farmer' ? null : 'farmer')}
              onSelect={(value) => {
                change({ farmer: value });
                setActivePicker(null);
              }}
            />
            <FilterDropdown
              id="product"
              label="Product"
              options={productOptions.map((v) => ({ value: v, label: v }))}
              value={draft.product}
              open={activePicker === 'product'}
              zIndex={5}
              onToggle={() => setActivePicker(activePicker === 'product' ? null : 'product')}
              onSelect={(value) => {
                change({ product: value });
                setActivePicker(null);
              }}
            />
            <FilterDropdown
              id="warehouse"
              label="Warehouse"
              options={warehouseOptions}
              value={draft.warehouse}
              open={activePicker === 'warehouse'}
              zIndex={4}
              onToggle={() => setActivePicker(activePicker === 'warehouse' ? null : 'warehouse')}
              onSelect={(value) => {
                change({ warehouse: value });
                setActivePicker(null);
              }}
            />
            <View style={[styles.fieldBlock, { zIndex: 3 }]}>
              <Text style={styles.fieldLabel}>PO date on or after</Text>
              <TouchableOpacity testID="poFilter.date" style={styles.dateInputBox} onPress={openCalendar} activeOpacity={0.8} accessibilityRole="button">
                <Text style={styles.dateInput}>{shownDay(draft.dateAfter)}</Text>
                <CalendarIcon size={18} color={adminColors.muted} />
              </TouchableOpacity>
            </View>
            <FilterDropdown
              id="status"
              label="Purchase status"
              options={PO_STATUSES.map((v) => ({ value: v, label: statusLabel(v) }))}
              value={draft.status}
              open={activePicker === 'status'}
              zIndex={2}
              onToggle={() => setActivePicker(activePicker === 'status' ? null : 'status')}
              onSelect={(value) => {
                change({ status: value as PoFilters['status'] });
                setActivePicker(null);
              }}
            />
            <FilterDropdown
              id="receipt"
              label="Receipt status"
              options={RECEIPT_STATES.map((v) => ({ value: v, label: receiptText(v) }))}
              value={draft.receipt}
              open={activePicker === 'receipt'}
              zIndex={1}
              onToggle={() => setActivePicker(activePicker === 'receipt' ? null : 'receipt')}
              onSelect={(value) => {
                change({ receipt: value as PoFilters['receipt'] });
                setActivePicker(null);
              }}
            />

            {/* Buttons Row: Apply & Reset */}
            <View style={styles.modalButtonsRow}>
              <TouchableOpacity
                style={styles.modalApplyButton}
                testID="poFilter.apply"
                onPress={handleApplyFilters}
                activeOpacity={0.8}
              >
                <Text style={styles.modalApplyButtonText}>Apply</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.modalResetButton}
                onPress={handleResetFilters}
                activeOpacity={0.8}
              >
                <Text style={styles.modalResetButtonText}>Reset</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>

        {/* ── Calendar Popup Overlay ── */}
        {showCalendarModal && (
          <TouchableOpacity
            style={styles.calendarModalOverlay}
            activeOpacity={1}
            onPress={() => setShowCalendarModal(false)}
          >
            <TouchableOpacity
              style={styles.calendarCard}
              activeOpacity={1}
              onPress={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <View style={styles.calHeaderRow}>
                <View>
                  <Text style={styles.calHeaderTitle}>Select PO Date</Text>
                  <Text style={styles.calHeaderSub}>
                    {calDay.day} {MONTH_NAMES[calMonth]} {calYear}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.calCloseBtn}
                  onPress={() => setShowCalendarModal(false)}
                  activeOpacity={0.7}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <CloseIcon size={18} color={adminColors.muted} />
                </TouchableOpacity>
              </View>

              {/* Quick Presets */}
              <View style={styles.presetRow}>
                <TouchableOpacity
                  style={[styles.presetPill, isoDay(calDay) === isoDay(istToday(new Date())) && styles.presetPillActive]}
                  onPress={() => setCalDay(istToday(new Date()))}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[styles.presetPillText, isoDay(calDay) === isoDay(istToday(new Date())) && styles.presetPillTextActive]}
                  >
                    {t('moduleWiring.orders.today')}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.presetPill}
                  onPress={() => {
                    change({ dateAfter: null });
                    setShowCalendarModal(false);
                  }}
                  activeOpacity={0.75}
                >
                  <Text style={styles.presetPillText}>Clear</Text>
                </TouchableOpacity>
              </View>

              {/* Month & Year Navigator */}
              <View style={styles.monthNavRow}>
                <TouchableOpacity
                  style={styles.navArrowBtn}
                  onPress={() => moveMonth(-1)}
                  activeOpacity={0.7}
                >
                  <ChevronLeftIcon size={20} color={adminColors.ink} />
                </TouchableOpacity>

                <Text style={styles.monthNavTitle}>
                  {MONTH_NAMES[calMonth]} {calYear}
                </Text>

                <TouchableOpacity
                  style={styles.navArrowBtn}
                  onPress={() => moveMonth(1)}
                  activeOpacity={0.7}
                >
                  <ChevronRightIcon size={20} color={adminColors.ink} />
                </TouchableOpacity>
              </View>

              {/* Weekday Headers */}
              <View style={styles.weekdaysRow}>
                {WEEKDAYS.map((wd, i) => (
                  <View key={i} style={styles.weekdayCol}>
                    <Text style={styles.weekdayText}>{wd}</Text>
                  </View>
                ))}
              </View>

              {/* Days Grid */}
              <View style={styles.daysGrid}>
                {Array.from({ length: getFirstDayOfWeek(calYear, calMonth) }).map((_, i) => (
                  <View key={`empty-${i}`} style={styles.dayCellEmpty} />
                ))}
                {Array.from({ length: getDaysInMonth(calYear, calMonth) }).map((_, i) => {
                  const dayNum = i + 1;
                  const isSelected = calDay.day === dayNum;

                  return (
                    <TouchableOpacity
                      key={`day-${dayNum}`}
                      testID={`poFilter.day.${dayNum}`}
                      style={[
                        styles.dayCell,
                        isSelected && styles.dayCellSelected,
                      ]}
                      onPress={() => setCalDay((d) => ({ ...d, day: dayNum }))}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.dayCellText,
                          isSelected && styles.dayCellTextSelected,
                        ]}
                      >
                        {dayNum}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Modal Bottom Actions */}
              <View style={styles.calActionRow}>
                <TouchableOpacity
                  style={styles.calCancelBtn}
                  onPress={() => setShowCalendarModal(false)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.calCancelText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.calApplyBtn}
                  testID="poFilter.date.apply"
                  onPress={handleApplyDate}
                  activeOpacity={0.8}
                >
                  <Text style={styles.calApplyText}>Apply Date</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </TouchableOpacity>
        )}
      </Modal>
    </SafeAreaView>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  headerBanner: {
    backgroundColor: adminColors.brand,
    paddingTop: adminSpacing.md,
    paddingHorizontal: adminSpacing.md,
    paddingBottom: adminSpacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
    letterSpacing: -0.3,
  },
  scroll: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  scrollContent: {
    paddingBottom: adminSpacing.xxxl,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingHorizontal: adminSpacing.md,
    marginTop: 14,
    rowGap: 10,
  },
  kpiCard: {
    width: '48.5%',
    minHeight: 76,
    backgroundColor: adminColors.card,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: adminColors.border,
    justifyContent: 'space-between',
    ...adminShadow.sm,
  },
  kpiValue: {
    ...adminType.kpiValue,
    color: adminColors.ink,
    letterSpacing: -0.3,
  },
  kpiTitle: {
    ...adminType.caption,
    color: adminColors.ink,
    marginTop: 4,
  },
  segmentedToggleContainer: {
    backgroundColor: adminColors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: adminColors.border,
    flexDirection: 'row',
    padding: 4,
    marginHorizontal: adminSpacing.md,
    marginTop: 14,
  },
  segmentedTab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentedTabActive: {
    backgroundColor: adminColors.brand,
  },
  segmentedTabText: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  segmentedTabTextActive: {
    color: adminColors.onBrand,
    fontWeight: '800',
  },
  searchBarContainer: {
    backgroundColor: adminColors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: adminColors.border,
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: adminSpacing.md,
    marginTop: 12,
    paddingHorizontal: 12,
    height: 44,
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    ...adminType.body,
    color: adminColors.ink,
    paddingVertical: 0,
  },
  filterIconButton: {
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterText: {
    ...adminType.rowTitle,
    color: adminColors.muted,
    marginHorizontal: adminSpacing.md,
    marginTop: 12,
    marginBottom: 8,
  },
  poCard: {
    backgroundColor: adminColors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginHorizontal: adminSpacing.md,
    marginBottom: 12,
    ...adminShadow.sm,
  },
  poCardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  poNumber: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  badgesRow: {
    flexDirection: 'row',
    gap: 6,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  badgeGreen: {
    backgroundColor: adminColors.success.bg,
  },
  badgeAmber: {
    backgroundColor: adminColors.warning.bg,
  },
  badgeGray: {
    backgroundColor: adminColors.canvas,
  },
  badgeBlue: {
    backgroundColor: adminColors.info.bg,
  },
  badgeRed: {
    backgroundColor: adminColors.danger.bg,
  },
  badgeText: {
    ...adminType.caption,
  },
  badgeTextGreen: {
    color: adminColors.success.text,
  },
  badgeTextAmber: {
    color: adminColors.warning.text,
  },
  badgeTextGray: {
    color: adminColors.muted,
  },
  badgeTextBlue: {
    color: adminColors.info.text,
  },
  badgeTextRed: {
    color: adminColors.danger.text,
  },
  channelPillsScroll: {
    paddingHorizontal: adminSpacing.md,
    gap: 8,
    paddingBottom: 10,
  },
  channelPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 14,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  channelPillActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  channelPillText: {
    ...adminType.rowTitle,
    color: adminColors.muted,
  },
  channelPillTextActive: {
    color: adminColors.onBrand,
  },
  poDetailLine: {
    ...adminType.body,
    color: adminColors.muted,
    marginTop: 3,
    lineHeight: 18,
  },
  poActionsRow: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 12,
    paddingTop: 6,
  },
  poActionText: {
    ...adminType.rowTitle,
    color: adminColors.brandDeep,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: adminColors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: Platform.OS === 'android' ? 24 : 36,
    maxHeight: '90%',
  },
  modalTitle: {
    ...adminType.title,
    color: adminColors.brand,
    marginBottom: 4,
  },
  fieldBlock: {
    position: 'relative',
    marginTop: 8,
  },
  fieldLabel: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    marginBottom: 5,
  },
  dropdownSelectBox: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dropdownValueText: {
    ...adminType.body,
    fontWeight: '600',
    color: adminColors.ink,
  },
  dropdownFloatingMenu: {
    position: 'absolute',
    top: 68,
    left: 0,
    right: 0,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: 4,
    overflow: 'hidden',
    zIndex: 1000,
    ...adminShadow.md,
  },
  dropdownMenuItem: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    backgroundColor: adminColors.card,
  },
  dropdownMenuItemSelected: {
    backgroundColor: adminColors.canvas,
  },
  dropdownMenuItemText: {
    ...adminType.body,
    color: adminColors.ink,
    fontWeight: '500',
  },
  dropdownMenuItemTextSelected: {
    color: adminColors.brand,
    fontWeight: '600',
  },
  dateInputBox: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateInput: {
    flex: 1,
    ...adminType.body,
    color: adminColors.ink,
    paddingVertical: 0,
  },
  modalButtonsRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 22,
  },
  modalApplyButton: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.card,
  },
  modalApplyButtonText: {
    ...adminType.sectionHead,
    color: adminColors.brand,
  },
  modalResetButton: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.card,
  },
  modalResetButtonText: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  modalSheetFooterCode: {
    textAlign: 'center',
    ...adminType.caption,
    color: adminColors.muted,
    marginTop: 18,
    marginBottom: 6,
  },
  calendarModalOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: adminOverlay.scrim,
    zIndex: 2000,
    elevation: 30,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  calendarCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: adminColors.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: adminColors.border,
    ...adminShadow.lg,
  },
  calHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  calHeaderTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  calHeaderSub: {
    ...adminType.rowTitle,
    color: adminColors.brand,
    marginTop: 2,
  },
  calCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: adminColors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  presetPill: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.canvas,
  },
  presetPillActive: {
    borderColor: adminColors.brand,
    backgroundColor: adminColors.brandTint,
  },
  presetPillText: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  presetPillTextActive: {
    color: adminColors.brand,
    fontWeight: '700',
  },
  monthNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  navArrowBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthNavTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  weekdaysRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  weekdayCol: {
    width: '14.28%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdayText: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 14,
  },
  dayCellEmpty: {
    width: '14.28%',
    height: 36,
  },
  dayCell: {
    width: '14.28%',
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  dayCellSelected: {
    backgroundColor: adminColors.brand,
  },
  dayCellText: {
    ...adminType.body,
    fontWeight: '500',
    color: adminColors.ink,
  },
  dayCellTextSelected: {
    color: adminColors.onBrand,
    fontWeight: '700',
  },
  calActionRow: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    paddingTop: 12,
  },
  calCancelBtn: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.card,
  },
  calCancelText: {
    ...adminType.body,
    fontWeight: '600',
    color: adminColors.muted,
  },
  calApplyBtn: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calApplyText: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.onBrand,
  },
});
