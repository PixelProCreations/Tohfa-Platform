/**
 * Farmer Admin dashboard — the five-tab shell for the FARMER_ADMIN role.
 *
 * Bottom tabs (design: origin/tofhafarmfin-rbac):
 *   Home          → KPI cards, attention items, quick actions
 *   Farmers       → FarmerManagementFlow
 *   Produce Cal.  → ProduceControlFlow
 *   Audits        → AuditManagementFlow
 *   More          → AdminMoreMenuScreen (shared, gated by can())
 *
 * Which tabs, KPI cards, attention cards and quick actions show, and where
 * each goes, is the table in farmerAdminHomeItems.ts.
 *
 * Sub-views (settings, notifications, pricing, inputs, admin accounts,
 * community) draw over the tab they were opened from, so closing one returns
 * to that tab: Home or More. The listing approval flow (ListingsFlow: the
 * queue, the countered view, or one listing) draws over Home and returns Home.
 * The disputes flow (DisputesFlow, dispute.farmer.mediate) opens from Home
 * (the Open disputes KPI, the dispute card on its own dispute, the Review
 * Disputes quick action) and returns Home, or from the More menu's Disputes
 * row and returns to More. Both flows answer Android back themselves.
 *
 * No role strings in checks — gate on can(code) only (root CLAUDE.md 2.1).
 * FarmersFlow gets the signed-in user's own adminCan (from /auth/me),
 * never a fixture or grant-all lambda (farmersFlow_wiring.test.ts).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  BackHandler,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { fetchMe, type UserMe } from '../../../farmer/api/auth';
import { useAdminMe } from '../../permissions/useAdminMe';
import { AdminSessionErrorBanner } from './AdminSessionErrorBanner';
import { adminColors, adminOverlay, adminRadius, adminShadow, adminSpacing } from '../../theme';
import { hasKey, t } from '../../i18n';
import { makeCan } from '../../permissions/can';
import { useListingQueue } from '../../api/listingsHooks';
import type { ListingQueueRow } from '../../api/listings';
import { useAdminWeather } from '../../api/weather';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { formatAdminDay } from '../../utils/datetime';
import { exactCount, orDash } from './audit-schedule/scheduleFormat';
import {
  canSeeFaItem,
  faHomeDestination,
  faShellBack,
  faUpcomingAuditsQuery,
  isDisputesDestination,
  isListingsDestination,
  quickGridFillers,
  resolveFaTab,
  type FaDestination,
  type FaHomeItemId,
  type FaTabDestination,
  type FarmerAdminTab,
} from './farmerAdminHomeItems';
import { ListingsFlow } from '../listings/ListingsFlow';
import { DisputesFlow } from '../disputes/DisputesFlow';
import { useOpenDisputes } from '../../api/disputesHooks';
import { statusLabel } from '../disputes/disputesLabels';
import { formatPerKg, formatQuantityKg, newestFarmerCounter } from '../listings/listingsLogic';
import { moneyText } from './saOverviewFormat';
import {
  adminDayPhase,
  adminGreetingKey,
  adminPhaseBadge,
  adminPhaseSubtitle,
  adminWeatherDisplay,
  countText,
  farmerInitial,
  farmerPendingText,
  greetingNameText,
  groupListingsByFarmer,
  listingSummaryText,
} from './superAdminHomeFigures';
import { FarmerManagementFlow } from '../farmers/FarmerManagementFlow';
import { FarmersPeopleGroupIcon } from '../farmers/flow/FarmersEntryIcons';
import { NotificationsFlow } from '../warehouse/notifications/NotificationsFlow';
import { AdminMoreMenuScreen } from '../more/AdminMoreMenuScreen';
import { ProfileFlow } from '../warehouse/profile-settings';
import { ProduceControlFlow } from '../produce';
import { AuditManagementFlow } from '../audits/AuditManagementFlow';
import { useAuditList } from '../audits/useAuditsData';
import { CommunityKnowledgeFlow } from '../community';
import { PricingFlow } from '../pricing/PricingFlow';
import { InputsPestManagementFlow } from '../inputs';
import { AdminAccountsFlow } from './admin-accounts/AdminAccountsFlow';
import {
  OverviewDashboardCard,
  OverviewCardsGrid,
} from '../../components/OverviewDashboardCard';
import { AdminHomeBanner } from '../../components/AdminHomeBanner';
import { AdminHomeHeroCard } from '../../components/AdminHomeHeroCard';
import { tohfaDateStamp } from '../tohfa-home/tohfaHomeLogic';
import { farmerAdminScope, farmerAdminSubtitle } from './adminProfileModel';

export type { FarmerAdminTab } from './farmerAdminHomeItems';

// ─── SVG Icons (design exact) ─────────────────────────────────────────────────

function ShieldHeaderIcon({ size = 22, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function SwitchArrowsIcon({ size = 14, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M4 7h16M16 3l4 4-4 4" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M20 17H4M8 13l-4 4 4 4" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CalendarOutlineIcon({ size = 22, color = adminColors.warning.text }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="4" width="18" height="17" rx="3" stroke={color} strokeWidth="1.8" />
      <Line x1="8" y1="2" x2="8" y2="5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Line x1="16" y1="2" x2="16" y2="5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Line x1="3" y1="9" x2="21" y2="9" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Circle cx="7.5" cy="12.5" r="1.1" fill={color} />
      <Circle cx="12" cy="12.5" r="1.1" fill={color} />
      <Circle cx="16.5" cy="12.5" r="1.1" fill={color} />
      <Circle cx="7.5" cy="16.5" r="1.1" fill={color} />
      <Circle cx="12" cy="16.5" r="1.1" fill={color} />
      <Circle cx="16.5" cy="16.5" r="1.1" fill={color} />
    </Svg>
  );
}

function ExactScalesIcon({ size = 24, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 3v17M8 20h8" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M4 7h16" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Path d="M4 7l-2.5 5.5h5L4 7z" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
      <Path d="M20 7l-2.5 5.5h5L20 7z" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
    </Svg>
  );
}

function OpposingArrowsIcon({ size = 18, color = adminColors.info.text }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M4 7h16M16 3l4 4-4 4" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M20 17H4M8 13l-4 4 4 4" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function TomatoProduceIcon({ size = 20, color = adminColors.brand }: { size?: number; color?: string }) {
  const leafColor = adminColors.muted;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="14" r="5.8" stroke={color} strokeWidth="2.2" />
      <Path d="M12 8.2c.3-1.8 1.1-3 2.3-3.6" stroke={leafColor} strokeWidth="1.8" strokeLinecap="round" />
      <Path d="M11.8 8.2C11.6 5.8 9.6 4.2 7.8 4.8c-.3 2.1 1.5 3.6 4 3.4z" fill={leafColor} />
    </Svg>
  );
}

function ChevronDown({ size = 18, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 9l6 6 6-6" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ChevronUp({ size = 18, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M18 15l-6-6-6 6" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ClipboardChecklistIcon({ size = 24, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="4" width="16" height="17" rx="2.5" stroke={color} strokeWidth="1.8" />
      <Path d="M9 2.5h6a1 1 0 0 1 1 1V5H8V3.5a1 1 0 0 1 1-1z" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
      <Line x1="8.5" y1="10" x2="15.5" y2="10" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Line x1="8.5" y1="14" x2="15.5" y2="14" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Line x1="8.5" y1="18" x2="12.5" y2="18" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

function PeopleGroupIcon({ size = 24, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="7" r="2.2" stroke={color} strokeWidth="1.8" />
      <Path d="M7.5 21v-2a4.5 4.5 0 0 1 9 0v2" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Circle cx="5" cy="8" r="1.8" stroke={color} strokeWidth="1.6" />
      <Path d="M2.5 20v-1.5A3.5 3.5 0 0 1 6 15" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
      <Circle cx="19" cy="8" r="1.8" stroke={color} strokeWidth="1.6" />
      <Path d="M21.5 20v-1.5A3.5 3.5 0 0 0 18 15" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
    </Svg>
  );
}

function StarRatingsIcon({ size = 24, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function LeafOutlineIcon({ size = 24, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M11 20A7 7 0 019.8 6.1C15.5 5 17 4.5 21 2c-.5 4-1 5.5-2.1 11.2A7 7 0 0111 20z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M2 21c0-4 3.5-7.5 7.5-7.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

function CheckmarkCircleIcon({ size = 22, color = adminColors.success.text }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9.5" stroke={color} strokeWidth="2" />
      <Path d="M8 12l2.5 2.5L16 9" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// ─── Tab Bar Icons (design) ────────────────────────────────────────────────────

function TabHomeIcon({ active }: { active: boolean }) {
  const color = active ? adminColors.brand : adminColors.muted;
  return (
    <Svg width={21} height={21} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3 12L12 3l9 9M5 10v9a1 1 0 001 1h4v-5h4v5h4a1 1 0 001-1v-9"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function TabProduceCalendarIcon({ active }: { active: boolean }) {
  const color = active ? adminColors.brand : adminColors.muted;
  return (
    <Svg width={21} height={21} viewBox="0 0 24 24" fill="none">
      <Circle cx="6" cy="16" r="3" stroke={color} strokeWidth="1.8" />
      <Circle cx="18" cy="17" r="2" stroke={color} strokeWidth="1.8" />
      <Path
        d="M6 13V9a1 1 0 0 1 1-1h4v4.5M11 11h6v3h2v3h-3"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M8 8V5h2" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M14 8v3" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

function TabAuditsIcon({ active }: { active: boolean }) {
  const color = active ? adminColors.brand : adminColors.muted;
  return <CalendarOutlineIcon size={21} color={color} />;
}

function TabMoreIcon({ active }: { active: boolean }) {
  const color = active ? adminColors.brand : adminColors.muted;
  return (
    <Svg width={21} height={21} viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="4" width="3.6" height="3.6" rx="1" fill={color} />
      <Rect x="10.2" y="4" width="3.6" height="3.6" rx="1" fill={color} />
      <Rect x="16.4" y="4" width="3.6" height="3.6" rx="1" fill={color} />
      <Rect x="4" y="10.2" width="3.6" height="3.6" rx="1" fill={color} />
      <Rect x="10.2" y="10.2" width="3.6" height="3.6" rx="1" fill={color} />
      <Rect x="16.4" y="10.2" width="3.6" height="3.6" rx="1" fill={color} />
      <Rect x="4" y="16.4" width="3.6" height="3.6" rx="1" fill={color} />
      <Rect x="10.2" y="16.4" width="3.6" height="3.6" rx="1" fill={color} />
      <Rect x="16.4" y="16.4" width="3.6" height="3.6" rx="1" fill={color} />
    </Svg>
  );
}

// ─── Component props ──────────────────────────────────────────────────────────

export interface FarmerAdminDashboardScreenProps {
  onSignOut: () => void;
  onNavigate?: (screen: string) => void;
  onSwitchRole?: (() => void) | undefined;
  initialTab?: FarmerAdminTab | undefined;
}

// ─── Home figures ─────────────────────────────────────────────────────────────

/** "Grade 1" from the listing's grade code; the dash for none or an unknown code. */
function gradeText(grade: string | null): string {
  if (grade === null) return ADMIN_NO_VALUE;
  const key = `listingsAdmin.grade.${grade}`;
  return hasKey(key) ? t(key) : ADMIN_NO_VALUE;
}

/** "40 KG" from the listing's decimal quantity string; the dash for none. */
function qtyText(quantityKg: string | null): string {
  return quantityKg === null ? ADMIN_NO_VALUE : t('homeDashboards.fa.listings.qty', { qty: quantityKg });
}

// ─── Main component ───────────────────────────────────────────────────────────

export function FarmerAdminDashboardScreen({
  onSignOut,
  onSwitchRole,
  initialTab = 'Home',
}: FarmerAdminDashboardScreenProps) {
  // The open tab, plus how deep a Home item opened its flow (one audit, the
  // zone breakdown), or the listing approval flow drawn over Home.
  const [place, setPlace] = useState<FaDestination>({ tab: initialTab });
  const closeListings = useCallback(() => setPlace({ tab: 'Home' }), []);
  const [subView, setSubView] = useState<
    'none' | 'notifications' | 'settings' | 'pricing' | 'inputs' | 'adminAccounts' | 'community' | 'disputes'
  >('none');
  // /auth/me is retried and, if it still fails, said out loud with a Retry (never a silent deny-all).
  const { user, status: meStatus, retry: retryMe } = useAdminMe<UserMe>(fetchMe);
  const [expandedFarmer, setExpandedFarmer] = useState<string | null>(null);
  const [modalItem, setModalItem] = useState<{
    title: string;
    content: string;
    onAction?: () => void;
  } | null>(null);


  // The /auth/me name, the loading text, or the dash: never a placeholder person.
  const displayName = greetingNameText(user?.fullName, meStatus);
  const weatherQuery = useAdminWeather();
  const weatherView = adminWeatherDisplay(weatherQuery.weather);
  // The signed-in admin's /auth/me permissions; empty (deny) until they arrive.
  const adminCan = useMemo(() => makeCan(user?.permissions), [user]);
  const sees = (id: FaHomeItemId) => canSeeFaItem(id, adminCan);
  // GET /admin/listings?status=PENDING_APPROVAL (listing.queue.view_pending).
  // The list has no total: counts are exact only when the whole queue is
  // loaded (exactCount), otherwise the dash. Not fetched without the code.
  const listingsAllowed = adminCan('listing.queue.view_pending');
  // The listings flow draws over Home, and only with the queue code (else Home).
  const listingsPlace = isListingsDestination(place) && listingsAllowed ? place : null;
  // The disputes flow draws over Home, and only with dispute.farmer.mediate (else Home).
  const disputesAllowed = sees('kpiOpenDisputes');
  const disputesPlace = isDisputesDestination(place) && disputesAllowed ? place : null;
  const tabPlace: FaTabDestination = isListingsDestination(place) || isDisputesDestination(place) ? { tab: 'Home' } : place;
  const activeTab = resolveFaTab(tabPlace.tab, adminCan);
  const setActiveTab = (tab: FarmerAdminTab) => setPlace({ tab });
  // A Farmer Admin is bound to zones, never to a warehouse: no warehouse id
  // (no warehouse filter is sent), named by the account's /auth/me zones.
  const accountScope = useMemo(() => farmerAdminScope(user), [user]);

  const listingQueue = useListingQueue(undefined, { enabled: listingsAllowed });
  const pendingExact = listingsAllowed ? exactCount(listingQueue) : null;
  const listingGroups = useMemo(() => groupListingsByFarmer(listingQueue.items), [listingQueue.items]);
  const newestListing: ListingQueueRow | undefined = listingQueue.items[0];

  // GET /admin/listings?status=COUNTER_OFFERED (offer embedded): the Counter
  // Offer Response card names the listing the farmer countered most recently.
  const counterAllowed = sees('cardCounterOffer');
  const counteredQueue = useListingQueue(undefined, { enabled: counterAllowed, status: 'COUNTER_OFFERED' });
  const newestCounter = useMemo(() => newestFarmerCounter(counteredQueue.items), [counteredQueue.items]);

  // GET /admin/audits (audit.view): the scheduled audits from today on, own
  // zones only. One read feeds the count (exact or the dash) and the next audit.
  const auditsAllowed = sees('cardUpcomingAudit');
  const upcomingAudits = useAuditList(faUpcomingAuditsQuery(new Date()), { enabled: auditsAllowed });
  const auditsExact = auditsAllowed ? exactCount(upcomingAudits) : null;
  const nextAudit = upcomingAudits.items[0];

  // GET /admin/disputes once per open status (OPEN, UNDER_MEDIATION,
  // ESCALATED): the Open disputes count (exact, or the dash when a list is
  // not whole or failed) and the newest open dispute for its card.
  const openDisputes = useOpenDisputes({ enabled: disputesAllowed });
  const newestDispute = openDisputes.newest;

  // Android back: a flow with its own stack registers above this listener once
  // it navigates and falls through at its first screen. Registered only when
  // the place changes: re-adding it on every render would put it above a flow
  // that is showing a deeper screen (see useFlowBack).
  const listingsOpen = listingsPlace !== null;
  const disputesOpen = disputesPlace !== null || subView === 'disputes';
  useEffect(() => {
    const action = faShellBack(activeTab, subView !== 'none', listingsOpen, disputesOpen);
    if (action === null) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (action === 'closeSubView') setSubView('none');
      else setPlace({ tab: 'Home' });
      return true;
    });
    return () => sub.remove();
  }, [activeTab, subView, listingsOpen, disputesOpen]);

  const handleSwitchToFarmerApp = () => {
    setModalItem(null);
    if (onSwitchRole) {
      onSwitchRole();
    }
  };

  const notAvailable = () => {
    Alert.alert(
      t('tohfaHome.notAvailable.title'),
      t('tohfaHome.notAvailable.body'),
    );
  };

  /** Opens what the table says (with the listing or dispute the item shows), or the alert for an item a later phase builds. */
  const openItem = (id: FaHomeItemId, listingId?: string, disputeId?: string) => () => {
    const destination = faHomeDestination(id, nextAudit?.id, listingId, disputeId);
    if (destination === null) notAvailable();
    else setPlace(destination);
  };

  /** The Counter Offer Response card: the newest farmer counter, or why there is none (never an invented one). */
  const counterLines = (): string[] => {
    if (counteredQueue.isLoading) return [t('async.loading')];
    if (newestCounter !== undefined) {
      const offer = newestCounter.offer;
      return [
        t('homeDashboards.fa.attention.counterMeta', {
          farmer: newestCounter.farmerName ?? ADMIN_NO_VALUE,
          crop: newestCounter.cropName ?? ADMIN_NO_VALUE,
        }),
        t('homeDashboards.fa.attention.counterOffer', {
          price: formatPerKg(offer?.price ?? null) ?? ADMIN_NO_VALUE,
          qty: formatQuantityKg(offer?.quantityKg ?? null) ?? ADMIN_NO_VALUE,
        }),
      ];
    }
    if (counteredQueue.error) return [t('homeDashboards.fa.attention.counterError')];
    // More pages exist: a farmer counter may be on one not loaded yet.
    return [t(counteredQueue.hasMore ? 'homeDashboards.fa.attention.counterMore' : 'homeDashboards.fa.attention.counterEmpty')];
  };

  const nextAuditText = (): string => {
    if (upcomingAudits.isLoading) return t('async.loading');
    if (nextAudit !== undefined) {
      return t('homeDashboards.fa.attention.auditMeta', {
        farmer: orDash(nextAudit.farmerName),
        zone: orDash(nextAudit.zoneName),
        date: orDash(formatAdminDay(nextAudit.scheduledFor)),
      });
    }
    return t(upcomingAudits.error ? 'homeDashboards.fa.attention.auditError' : 'homeDashboards.fa.attention.auditEmpty');
  };

  /** The Farmer Dispute card: the newest open dispute, or why there is none (never an invented one). */
  const disputeText = (): string => {
    switch (openDisputes.state) {
      case 'loading':
        return t('async.loading');
      case 'error':
        return t('homeDashboards.fa.attention.disputeError');
      case 'more':
        return t('homeDashboards.fa.attention.disputeMore');
      case 'empty':
        return t('homeDashboards.fa.attention.disputeEmpty');
      case 'ok':
        return t('homeDashboards.fa.attention.disputeMeta', {
          number: orDash(newestDispute?.number),
          farmer: orDash(newestDispute?.farmerName),
          subject: orDash(newestDispute?.subject),
          status: statusLabel(newestDispute?.status ?? ''),
        });
    }
  };

  // ─── Farmer disputes (from Home: back returns Home) ─────────────────────────
  if (disputesPlace !== null) {
    return (
      <DisputesFlow
        key={`home:${disputesPlace.disputeId ?? ''}`}
        can={adminCan}
        disputeId={disputesPlace.disputeId}
        onBack={() => setPlace({ tab: 'Home' })}
      />
    );
  }

  // ─── Listing approvals (opened from Home; back returns Home) ────────────────
  // No warehouseId: a Farmer Admin is not bound to one. Whether a warehouse is
  // picked or the zone's is used is the flow's call, by permission code.
  if (listingsPlace !== null) {
    return (
      <ListingsFlow
        key={`${listingsPlace.listings}:${listingsPlace.listingId ?? ''}`}
        can={adminCan}
        view={listingsPlace.listings}
        listingId={listingsPlace.listingId}
        onBack={closeListings}
      />
    );
  }

  // ─── Sub-view: Notifications ────────────────────────────────────────────────
  if (subView === 'notifications') {
    return (
      <NotificationsFlow
        scope={accountScope}
        can={adminCan}
        onBack={() => setSubView('none')}
      />
    );
  }

  // ─── Sub-view: Settings / Profile ───────────────────────────────────────────
  if (subView === 'settings') {
    return (
      <ProfileFlow
        scope={accountScope}
        can={adminCan}
        role="FARMER_ADMIN"
        subtitle={farmerAdminSubtitle(accountScope)}
        initialScreen="Settings"
        onBack={() => setSubView('none')}
        onLogout={onSignOut}
      />
    );
  }

  // ─── Sub-view: Market & Pricing ─────────────────────────────────────────────
  if (subView === 'pricing') {
    return (
      <PricingFlow
        can={adminCan}
        onOpenNotifications={() => setSubView('notifications')}
        onBack={() => setSubView('none')}
      />
    );
  }

  // ─── Sub-view: Inputs & Pest Management ─────────────────────────────────────
  if (subView === 'inputs') {
    return (
      <InputsPestManagementFlow
        can={adminCan}
        onBack={() => setSubView('none')}
      />
    );
  }

  // ─── Sub-view: Admin accounts (More row gated by role.definition.view) ─────
  if (subView === 'adminAccounts') {
    return (
      <AdminAccountsFlow
        can={adminCan}
        onBack={() => setSubView('none')}
        initialScreen="directory"
      />
    );
  }

  // ─── Sub-view: Disputes (More row gated by dispute.farmer.mediate; back returns to More) ───
  if (subView === 'disputes') {
    return <DisputesFlow key="more" can={adminCan} onOpenNotifications={() => setSubView('notifications')} onBack={() => setSubView('none')} />;
  }

  // ─── Sub-view: Community & Knowledge (More row gated by farmer.learning.view) ───
  if (subView === 'community') {
    return (
      <CommunityKnowledgeFlow
        can={adminCan}
        onBack={() => setSubView('none')}
      />
    );
  }

  const seesAttention =
    sees('cardPendingListing') || sees('cardCounterOffer') || sees('cardUpcomingAudit') || sees('cardDispute');

  const quickActions: { id: FaHomeItemId; label: string; icon: React.ReactNode }[] = [
    { id: 'quickReviewListings', label: 'Review Listings', icon: <ClipboardChecklistIcon size={24} color={adminColors.brand} /> },
    { id: 'quickFarmers', label: 'View Farmers', icon: <PeopleGroupIcon size={24} color={adminColors.brand} /> },
    { id: 'quickAuditCalendar', label: 'Audit Calendar', icon: <CalendarOutlineIcon size={24} color={adminColors.brand} /> },
    { id: 'quickDisputes', label: 'Review Disputes', icon: <ExactScalesIcon size={24} color={adminColors.brand} /> },
    { id: 'quickCropBreakdown', label: 'Crop Breakdown', icon: <LeafOutlineIcon size={24} color={adminColors.brand} /> },
    { id: 'quickRatings', label: 'Ratings', icon: <StarRatingsIcon size={24} color={adminColors.brand} /> },
  ];
  const visibleQuickActions = quickActions.filter((action) => sees(action.id));

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* ─── Orange Brand Header (Home tab only — hidden on Farmers/Produce/Audits/More) ─── */}
      {activeTab !== 'More' && activeTab !== 'Farmers' && activeTab !== 'Audits' && activeTab !== 'Produce' && (
        <AdminHomeBanner
          title={t('farmerAdminDashboard.role.name')}
          dateText={tohfaDateStamp(new Date())}
          icon={<ShieldHeaderIcon size={20} color={adminColors.onBrand} />}
          showUnreadDot
          onPressNotifications={() => setSubView('notifications')}
          onPressProfile={() => setSubView('settings')}
          notificationsAccessibilityLabel="Notifications"
          profileAccessibilityLabel="Admin Profile"
        >
          <TouchableOpacity
            style={styles.headerSwitchPill}
            onPress={() =>
              setModalItem({
                title: 'Switch Role',
                content: 'Tap to switch to Farmer application',
                onAction: handleSwitchToFarmerApp,
              })
            }
            activeOpacity={0.8}
          >
            <SwitchArrowsIcon size={13} color={adminColors.onBrand} />
            <Text style={styles.headerSwitchPillText}>{t('farmerAdminDashboard.role.switch')}</Text>
          </TouchableOpacity>
        </AdminHomeBanner>
      )}

      {/* ─── Main Content Area ──────────────────────────────────────────────── */}
      <View style={{ flex: 1 }}>

        {/* ─── Home Tab ─── */}
        {activeTab === 'Home' && (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollPad}
            showsVerticalScrollIndicator={false}
          >
            {meStatus === 'error' ? <AdminSessionErrorBanner onRetry={retryMe} /> : null}
            {/* 1. Dynamic Greeting & Regional Weather */}
            <AdminHomeHeroCard
              phase={adminDayPhase(new Date())}
              phaseLabel={adminPhaseBadge(new Date())}
              greeting={t(adminGreetingKey(new Date()), { name: displayName })}
              subtitle={adminPhaseSubtitle(new Date())}
              weather={weatherView}
              onRefreshWeather={weatherQuery.refresh}
              isWeatherRefreshing={weatherQuery.isLoading}
              weatherTestID="farmerAdminDashboard.weatherStrip"
            />

            {/* 3. Overview KPI Cards */}
            <View style={{ marginBottom: 16 }}>
              <OverviewCardsGrid>
                {sees('kpiPendingListings') ? (
                  <OverviewDashboardCard
                    value={countText(pendingExact)}
                    title="Pending listings"
                    subtitle={ADMIN_NO_VALUE}
                    icon="orders"
                    tone="warning"
                    onPress={openItem('kpiPendingListings')}
                  />
                ) : null}
                <OverviewDashboardCard
                  value={ADMIN_NO_VALUE}
                  title="Today's reviews"
                  subtitle={ADMIN_NO_VALUE}
                  icon="box"
                  onPress={openItem('kpiTodaysReviews')}
                />
                {sees('kpiAuditSupport') ? (
                  <OverviewDashboardCard
                    value={countText(auditsExact)}
                    title="Pending audit support"
                    subtitle={ADMIN_NO_VALUE}
                    icon="pickup"
                    onPress={openItem('kpiAuditSupport')}
                  />
                ) : null}
                {sees('kpiOpenDisputes') ? (
                  <OverviewDashboardCard
                    value={countText(openDisputes.count)}
                    title="Open disputes"
                    subtitle={ADMIN_NO_VALUE}
                    icon="alert"
                    tone="danger"
                    onPress={openItem('kpiOpenDisputes')}
                  />
                ) : null}
              </OverviewCardsGrid>
            </View>

            {/* 4. Needs Your Attention */}
            {seesAttention ? (
              <Text style={[styles.sectionTitle, { marginTop: adminSpacing.lg, marginBottom: adminSpacing.sm }]}>
                Needs Your Attention
              </Text>
            ) : null}

            {sees('cardPendingListing') ? (
              <TouchableOpacity style={styles.attentionCard} onPress={openItem('cardPendingListing', newestListing?.id)} activeOpacity={0.8}>
                <View style={styles.accentStripe} />
                <View style={styles.attentionHeaderRow}>
                  <View style={styles.attentionIconCircle}>
                    <TomatoProduceIcon size={20} color={adminColors.brand} />
                  </View>
                  <View style={{ flex: 1 }}>
                    {/* The newest pending listing from the queue; the dash until one is loaded. */}
                    <Text style={styles.attentionCardTitle}>
                      {t('homeDashboards.fa.attention.listingTitle', {
                        crop: newestListing?.cropName ?? ADMIN_NO_VALUE,
                        grade: gradeText(newestListing?.grade ?? null),
                      })}
                    </Text>
                    <Text style={styles.attentionCardMeta}>
                      {t('homeDashboards.fa.attention.listingMeta', {
                        farmer: newestListing?.farmerName ?? ADMIN_NO_VALUE,
                        qty: qtyText(newestListing?.quantityKg ?? null),
                        price: moneyText(newestListing?.askingPrice),
                      })}
                    </Text>
                    <Text style={styles.attentionActionLink}>Review Listing →</Text>
                  </View>
                </View>
              </TouchableOpacity>
            ) : null}

            {sees('cardCounterOffer') ? (
              <TouchableOpacity style={styles.attentionCard} onPress={openItem('cardCounterOffer')} activeOpacity={0.8}>
                <View style={styles.accentStripe} />
                <View style={styles.attentionHeaderRow}>
                  <View style={styles.attentionIconCircle}>
                    <OpposingArrowsIcon size={18} color={adminColors.info.text} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.attentionCardTitle}>Counter Offer Response</Text>
                    {counterLines().map((line) => (
                      <Text key={line} style={styles.attentionCardMeta}>
                        {line}
                      </Text>
                    ))}
                    <Text style={styles.attentionActionLink}>View →</Text>
                  </View>
                </View>
              </TouchableOpacity>
            ) : null}

            {sees('cardUpcomingAudit') ? (
              <TouchableOpacity style={styles.attentionCard} onPress={openItem('cardUpcomingAudit')} activeOpacity={0.8}>
                <View style={styles.accentStripe} />
                <View style={styles.attentionHeaderRow}>
                  <View style={styles.attentionIconCircle}>
                    <CalendarOutlineIcon size={20} color={adminColors.warning.text} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.attentionCardTitle}>Upcoming Farm Audit</Text>
                    <Text style={styles.attentionCardMeta}>{nextAuditText()}</Text>
                    <Text style={styles.attentionActionLink}>View Audit →</Text>
                  </View>
                </View>
              </TouchableOpacity>
            ) : null}

            {sees('cardDispute') ? (
              <TouchableOpacity style={styles.attentionCard} onPress={openItem('cardDispute', undefined, newestDispute?.id)} activeOpacity={0.8}>
                <View style={styles.accentStripe} />
                <View style={styles.attentionHeaderRow}>
                  <View style={styles.attentionIconCircle}>
                    <ExactScalesIcon size={20} color={adminColors.danger.text} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.attentionCardTitle}>Farmer Dispute</Text>
                    <Text style={styles.attentionCardMeta}>{disputeText()}</Text>
                    <Text style={styles.attentionActionLink}>View Dispute →</Text>
                  </View>
                </View>
              </TouchableOpacity>
            ) : null}

            {/* 5. Farmer Product Listings Accordion */}
            {listingsAllowed ? (
              <>
                <View style={{ marginTop: 18, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={styles.sectionTitle}>Farmer Product Listings</Text>
                </View>
                <Text style={styles.sectionSubMuted}>{listingSummaryText(listingQueue.items, pendingExact)}</Text>

                {/* One accordion per farmer with a pending listing, from the live
                    queue (the design's two farmers were fixtures). */}
                {listingQueue.isLoading ? <AdminLoadingState /> : null}
                {!listingQueue.isLoading && listingQueue.error ? (
                  <AdminErrorState error={listingQueue.error} onRetry={listingQueue.refresh} />
                ) : null}
                {pendingExact === 0 ? <AdminEmptyState title={t('homeDashboards.fa.listings.empty')} /> : null}
                {listingGroups.map((group) => (
                  <View key={group.farmer} style={styles.accordionCard}>
                    <TouchableOpacity
                      style={styles.accordionHeader}
                      onPress={() => setExpandedFarmer(expandedFarmer === group.farmer ? null : group.farmer)}
                      activeOpacity={0.8}
                    >
                      <View style={styles.initialsCircle}>
                        <Text style={styles.initialsText}>{farmerInitial(group.farmer)}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.farmerName}>{group.farmer}</Text>
                        <Text style={styles.farmerSub}>{farmerPendingText(group.rows.length, pendingExact !== null)}</Text>
                      </View>
                      {expandedFarmer === group.farmer ? <ChevronUp /> : <ChevronDown />}
                    </TouchableOpacity>

                    {expandedFarmer === group.farmer && (
                      <View style={styles.accordionContent}>
                        {group.rows.map((row) => (
                          <TouchableOpacity key={row.id} style={styles.accordionItemRow} onPress={openItem('listingsSection', row.id)} activeOpacity={0.7}>
                            <Text style={styles.accordionCropName}>
                              {t('homeDashboards.fa.listings.line', {
                                crop: row.cropName ?? ADMIN_NO_VALUE,
                                grade: gradeText(row.grade),
                                qty: qtyText(row.quantityKg),
                              })}
                            </Text>
                            <Text style={styles.accordionCropPrice}>
                              {t('homeDashboards.fa.listings.price', { price: moneyText(row.askingPrice) })}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                ))}

                <TouchableOpacity style={styles.bigOutlineBtn} onPress={openItem('listingsSection')} activeOpacity={0.8}>
                  <Text style={styles.bigOutlineBtnText}>View All Listings</Text>
                </TouchableOpacity>
              </>
            ) : null}

            {/* 6. Recent Activity */}
            <View style={{ marginTop: 22, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.sectionTitle}>Recent Farmer Admin Activity</Text>
              <TouchableOpacity onPress={openItem('activity')} activeOpacity={0.7}>
                <Text style={styles.viewLinkText}>View →</Text>
              </TouchableOpacity>
            </View>

            {/* The design's row was a fixture; no Farmer Admin activity feed is read here yet. */}
            <View style={styles.activityCard}>
              <CheckmarkCircleIcon size={22} color={adminColors.success.text} />
              <View style={{ flex: 1 }}>
                <Text style={styles.activityMeta}>{t('homeDashboards.fa.activity.notLoaded')}</Text>
              </View>
            </View>

            <TouchableOpacity style={styles.bigOutlineBtn} onPress={openItem('activity')} activeOpacity={0.8}>
              <Text style={styles.bigOutlineBtnText}>View Activity</Text>
            </TouchableOpacity>

            {/* 7. Quick Actions (3 per row; fillers keep the tile width when some are hidden) */}
            {visibleQuickActions.length > 0 ? (
              <>
                <View style={{ marginTop: 24 }}>
                  <Text style={styles.sectionTitle}>Quick Actions</Text>
                </View>

                <View style={styles.quickGrid}>
                  {visibleQuickActions.map((action) => (
                    <TouchableOpacity key={action.id} style={styles.quickCard} onPress={openItem(action.id)} activeOpacity={0.75}>
                      {action.icon}
                      <Text style={styles.quickCardLabel}>{action.label}</Text>
                    </TouchableOpacity>
                  ))}
                  {Array.from({ length: quickGridFillers(visibleQuickActions.length) }, (_, i) => (
                    <View key={`filler-${i}`} style={styles.quickFiller} />
                  ))}
                </View>
              </>
            ) : null}

            <View style={{ height: 32 }} />
          </ScrollView>
        )}

        {/* ─── Farmers Tab (zone scoping is server-side, BR-108a) ─── */}
        {activeTab === 'Farmers' && (
          <FarmerManagementFlow can={adminCan} role="FARMER_ADMIN" onBack={() => setActiveTab('Home')} />
        )}

        {/* ─── Produce Calendar Tab ─── */}
        {activeTab === 'Produce' && (
          <ProduceControlFlow
            key={tabPlace.produceScreen ?? 'calendar'}
            can={adminCan}
            initialScreen={tabPlace.produceScreen}
            onBack={() => setActiveTab('Home')}
          />
        )}

        {/* ─── Audits Tab ─── */}
        {activeTab === 'Audits' && (
          <AuditManagementFlow
            key={tabPlace.auditId ?? 'hub'}
            can={adminCan}
            initialScreen={tabPlace.auditId === undefined ? undefined : 'detailsRecord'}
            initialAuditId={tabPlace.auditId}
            onBack={() => setActiveTab('Home')}
          />
        )}

        {/* ─── More Tab ─── */}
        {activeTab === 'More' && (
          <AdminMoreMenuScreen
            can={adminCan}
            onBack={() => setActiveTab('Home')}
            onLogout={onSignOut}
            hiddenRows={['farmers', 'audit', 'produce', 'zones', 'market', 'approvals']}
            handlers={{
              inputs: () => setSubView('inputs'),
              pricing: () => setSubView('pricing'),
              notifications: () => setSubView('notifications'),
              settings: () => setSubView('settings'),
              admin_accounts: () => setSubView('adminAccounts'),
              community: () => setSubView('community'),
              disputes: () => setSubView('disputes'),
              ...(onSwitchRole !== undefined ? { switch_role: onSwitchRole } : {}),
            }}
          />
        )}
      </View>

      {/* ─── Switch Role Modal ─── */}
      <Modal
        visible={modalItem !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setModalItem(null)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setModalItem(null)}>
          <Pressable
            style={styles.modalCard}
            onPress={(e) => e.stopPropagation()}
          >
            <Text style={styles.modalTitle}>{modalItem?.title}</Text>
            <Text style={styles.modalContent}>{modalItem?.content}</Text>
            <TouchableOpacity
              style={styles.modalCloseBtn}
              onPress={() => {
                const action = modalItem?.onAction;
                setModalItem(null);
                action?.();
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.modalCloseText}>Done</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* ─── Bottom Tab Bar ─── */}
      {activeTab !== 'Farmers' && (
        <View style={styles.tabBar}>
          <Pressable
            style={styles.tabItem}
            onPress={() => setActiveTab('Home')}
            accessibilityRole="tab"
            accessibilityLabel="Home"
          >
            <TabHomeIcon active={activeTab === 'Home'} />
            <Text style={[styles.tabLabel, activeTab === 'Home' && styles.tabLabelActive]}>Home</Text>
          </Pressable>

          {sees('tabFarmers') ? (
            <Pressable
              style={styles.tabItem}
              onPress={() => setActiveTab('Farmers')}
              accessibilityRole="tab"
              accessibilityLabel="Farmers"
            >
              <FarmersPeopleGroupIcon color={adminColors.muted} size={21} />
              <Text style={styles.tabLabel}>{t('farmersEntry.tab.farmers')}</Text>
            </Pressable>
          ) : null}

          {sees('tabProduce') ? (
            <Pressable
              style={styles.tabItem}
              onPress={() => setActiveTab('Produce')}
              accessibilityRole="tab"
              accessibilityLabel="Produce Calendar"
            >
              <TabProduceCalendarIcon active={activeTab === 'Produce'} />
              <Text style={[styles.tabLabel, activeTab === 'Produce' && styles.tabLabelActive]} numberOfLines={1}>
                Produce Calendar
              </Text>
            </Pressable>
          ) : null}

          {sees('tabAudits') ? (
            <Pressable
              style={styles.tabItem}
              onPress={() => setActiveTab('Audits')}
              accessibilityRole="tab"
              accessibilityLabel="Audits"
            >
              <TabAuditsIcon active={activeTab === 'Audits'} />
              <Text style={[styles.tabLabel, activeTab === 'Audits' && styles.tabLabelActive]}>Audits</Text>
            </Pressable>
          ) : null}

          <Pressable
            style={styles.tabItem}
            onPress={() => setActiveTab('More')}
            accessibilityRole="tab"
            accessibilityLabel="More"
          >
            <TabMoreIcon active={activeTab === 'More'} />
            <Text style={[styles.tabLabel, activeTab === 'More' && styles.tabLabelActive]}>More</Text>
          </Pressable>
        </View>
      )}
    </SafeAreaView>
  );
}

// ─── Styles (adminColors — no hex literals) ───────────────────────────────────
const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  // ── Header ──
  header: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 14,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: adminColors.onBrand,
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    color: adminColors.onBrand,
    opacity: 0.75,
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: adminRadius.full,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerNotificationDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 7,
    height: 7,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.danger.text,
    borderWidth: 1.5,
    borderColor: adminColors.brand,
  },
  headerSwitchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: adminOverlay.headerPill,
    borderRadius: adminRadius.full,
    borderWidth: 1,
    borderColor: adminOverlay.headerPillBorder,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  headerSwitchPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: adminColors.onBrand,
  },
  // ── Scroll ──
  scroll: { flex: 1 },
  scrollPad: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 24 },
  // ── Greeting ──
  greetingSection: { marginBottom: 14 },
  greetTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: adminColors.ink,
    letterSpacing: -0.3,
    marginBottom: 3,
  },
  greetSub: {
    fontSize: 13,
    color: adminColors.muted,
    lineHeight: 18,
  },
  // ── Role Card ──
  roleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: 16,
    ...adminShadow.sm,
  },
  roleLeftCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  roleIconBadge: {
    width: 38,
    height: 38,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleLabel: { fontSize: 11, color: adminColors.muted, fontWeight: '500' },
  roleName: { fontSize: 14, fontWeight: '800', color: adminColors.ink },
  switchRoleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: adminColors.brandTint,
    borderRadius: adminRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  switchRoleText: { fontSize: 12, fontWeight: '700', color: adminColors.brand },
  // ── Section titles ──
  sectionTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: adminColors.brandDeep,
    marginBottom: adminSpacing.sm,
    letterSpacing: -0.2,
  },
  sectionSubMuted: {
    fontSize: 12,
    color: adminColors.muted,
    marginTop: -4,
    marginBottom: 10,
  },
  viewLinkText: {
    fontSize: 13,
    fontWeight: '700',
    color: adminColors.brand,
  },
  // ── Attention Cards ──
  attentionCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: 10,
    overflow: 'hidden',
    flexDirection: 'row',
    ...adminShadow.sm,
  },
  accentStripe: {
    width: 4,
    backgroundColor: adminColors.brand,
  },
  attentionHeaderRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 12,
    gap: 10,
  },
  attentionIconCircle: {
    width: 36,
    height: 36,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attentionCardTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: adminColors.ink,
    marginBottom: 2,
  },
  attentionCardMeta: {
    fontSize: 11.5,
    color: adminColors.muted,
    lineHeight: 15,
    marginBottom: 4,
  },
  attentionActionLink: {
    fontSize: 12,
    fontWeight: '700',
    color: adminColors.brand,
  },
  // ── Accordion ──
  accordionCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: 10,
    overflow: 'hidden',
    ...adminShadow.sm,
  },
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
  },
  initialsCircle: {
    width: 36,
    height: 36,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initialsText: {
    fontSize: 15,
    fontWeight: '800',
    color: adminColors.brand,
  },
  farmerName: { fontSize: 14, fontWeight: '700', color: adminColors.ink },
  farmerSub: { fontSize: 11.5, color: adminColors.muted, marginTop: 1 },
  accordionContent: {
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  accordionItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  accordionCropName: { fontSize: 13, color: adminColors.ink, flex: 1 },
  accordionCropPrice: { fontSize: 13, fontWeight: '700', color: adminColors.brandDeep },
  bigOutlineBtn: {
    borderWidth: 1.5,
    borderColor: adminColors.brand,
    borderRadius: adminRadius.lg,
    padding: 13,
    alignItems: 'center',
    marginBottom: 4,
  },
  bigOutlineBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: adminColors.brand,
  },
  // ── Activity ──
  activityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: 13,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: 10,
    ...adminShadow.sm,
  },
  activityTitle: { fontSize: 13.5, fontWeight: '700', color: adminColors.ink },
  activityMeta: { fontSize: 11.5, color: adminColors.muted, marginTop: 1 },
  // ── Quick Grid ──
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  quickCard: {
    width: '30%',
    flexGrow: 1,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: adminColors.border,
    gap: 6,
    ...adminShadow.sm,
  },
  quickFiller: {
    width: '30%',
    flexGrow: 1,
  },
  quickCardLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: adminColors.ink,
    textAlign: 'center',
  },
  // ── Placeholder ──
  placeholderFill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  placeholderText: {
    fontSize: 16,
    fontWeight: '700',
    color: adminColors.ink,
    marginBottom: 8,
  },
  placeholderSub: {
    fontSize: 13,
    color: adminColors.muted,
    textAlign: 'center',
    lineHeight: 19,
  },
  // ── Tab Bar ──
  tabBar: {
    flexDirection: 'row',
    backgroundColor: adminColors.card,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    paddingVertical: 9,
    paddingHorizontal: 8,
    justifyContent: 'space-around',
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    paddingHorizontal: 2,
  },
  tabLabel: {
    fontSize: 9.5,
    fontWeight: '600',
    color: adminColors.muted,
    marginTop: 3,
    textAlign: 'center',
  },
  tabLabelActive: {
    color: adminColors.brand,
    fontWeight: '800',
  },
  // ── Modal ──
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: 24,
    width: '82%',
    ...adminShadow.lg,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: adminColors.ink,
    marginBottom: 10,
  },
  modalContent: {
    fontSize: 14,
    color: adminColors.muted,
    lineHeight: 20,
    marginBottom: 20,
  },
  modalCloseBtn: {
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.full,
    padding: 13,
    alignItems: 'center',
  },
  modalCloseText: {
    fontSize: 14,
    fontWeight: '800',
    color: adminColors.onBrand,
  },
});
