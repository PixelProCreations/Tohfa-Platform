import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Path } from 'react-native-svg';
import { adminErrorKey } from '../../api/errors';
import { countLoadedWhere } from '../../api/hookHelpers';
import { useAdminMutation, useNumberedList } from '../../api/hooks';
import { adminKeys, SUPPORT_TICKETS_MODULE, supportTicketKeys } from '../../api/queryKeys';
import {
  listSupportTickets,
  transitionSupportTicket,
  type SupportTicketDto,
  type TicketStatus,
} from '../../api/supportTickets';
import { t } from '../../i18n';
import { relativeTime } from '../../utils/datetime';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';

// ─── Design Tokens ────────────────────────────────────────────────────────────
const PALETTE = {
  pageBg: '#FAF8F5',
  cardBg: '#FFFFFF',
  textHeading: '#662208',
  textPrimary: '#1F2937',
  textSecondary: '#6B7280',
  textMuted: '#9CA3AF',
  orangePrimary: '#D9532F',
  orangeLight: '#FFF1EB',
  borderSoft: '#F0ECE6',
  borderCard: '#ECE5DC',
  greenSuccess: '#166534',
  greenLight: '#EAF7EE',
  redAlert: '#DC2626',
  redLight: '#FDF2F0',
  amberWarn: '#B45309',
  amberLight: '#FEF3C7',
  blueInfo: '#1D4ED8',
  blueLight: '#EFF6FF',
};

// ─── SVG Icons ────────────────────────────────────────────────────────────────
function BackChevronIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 19l-7-7 7-7"
        stroke="#1F2937"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function SearchIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="7" stroke="#9CA3AF" strokeWidth="2" />
      <Path d="M20 20l-3.5-3.5" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function PhoneIcon({ color = PALETTE.orangePrimary }: { color?: string }) {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" fill="none">
      <Path
        d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72 12.84 12.84 0 00.7 2.81 2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45 12.84 12.84 0 002.81.7A2 2 0 0122 16.92z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CheckmarkIcon({ color = PALETTE.greenSuccess }: { color?: string }) {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" fill="none">
      <Path
        d="M20 6L9 17l-5-5"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ChatIcon({ color = PALETTE.textSecondary }: { color?: string }) {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" fill="none">
      <Path
        d="M21 11.5a8.38 8.38 0 01-.9 3.8 8.5 8.5 0 01-7.6 4.7 8.38 8.38 0 01-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 01-.9-3.8 8.5 8.5 0 014.7-7.6 8.38 8.38 0 013.8-.9h.5a8.48 8.48 0 018 8v.5z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function AlertTriangleIcon() {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
      <Path
        d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
        stroke={PALETTE.redAlert}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M12 9v4M12 17h.01" stroke={PALETTE.redAlert} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function HeadsetIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3 18v-6a9 9 0 0118 0v6"
        stroke={PALETTE.orangePrimary}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M21 19a2 2 0 01-2 2h-1a2 2 0 01-2-2v-3a2 2 0 012-2h3v5zM3 19a2 2 0 002 2h1a2 2 0 002-2v-3a2 2 0 00-2-2H3v5z"
        stroke={PALETTE.orangePrimary}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// ─── Live tickets (GET /admin/support-tickets) ────────────────────────────────
/** What the card renders. Fields the ticket endpoint does not carry hold ADMIN_NO_VALUE. */
interface SupportTicket {
  id: string;
  ticketNo: string;
  /** docs support_ticket_categories code, e.g. PAYMENTS. */
  category: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  /** The server's CLOSED shows as RESOLVED: both are finished from a helpdesk's point of view. */
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  /** The server status, needed to pick the legal transition path. */
  serverStatus: TicketStatus;
  subject: string;
  description: string;
  userName: string;
  userRole: 'Farmer';
  userCode: string;
  hub: string;
  timeAgo: string;
}

/** The categories the server seeds (db/migrations/0039_support_tickets.sql), in pill order. */
const CATEGORY_FILTERS: readonly { code: string; label: string }[] = [
  { code: 'PAYMENTS', label: 'Payment & Dues' },
  { code: 'ACCOUNT', label: 'Account' },
  { code: 'LISTINGS', label: 'Listings' },
  { code: 'APP_PROBLEM', label: 'App problem' },
  { code: 'OTHER', label: 'Other' },
];

/** Transport page size (the server maximum), not a business threshold. */
const TICKET_PAGE_SIZE = 100;

/**
 * Tickets are farmer tickets: the row has a farmer id but no name, code, phone,
 * hub or batch, so those render ADMIN_NO_VALUE rather than invented values.
 */
export function toSupportTicket(dto: SupportTicketDto, now: Date): SupportTicket {
  return {
    id: dto.id,
    ticketNo: dto.ticketNumber,
    category: dto.categoryCode,
    priority: dto.priority === 'HIGH' || dto.priority === 'URGENT' ? 'HIGH' : dto.priority === 'LOW' ? 'LOW' : 'MEDIUM',
    status: dto.status === 'CLOSED' ? 'RESOLVED' : dto.status,
    serverStatus: dto.status,
    subject: dto.subject,
    description: dto.description ?? ADMIN_NO_VALUE,
    userName: ADMIN_NO_VALUE,
    userRole: 'Farmer',
    userCode: ADMIN_NO_VALUE,
    hub: ADMIN_NO_VALUE,
    timeAgo: relativeTime(dto.createdAt, now),
  };
}

function identity(dto: SupportTicketDto): SupportTicketDto {
  return dto;
}

function fetchTicketPage(page: number, signal: AbortSignal) {
  return listSupportTickets(page, { limit: TICKET_PAGE_SIZE }, signal);
}

/** OPEN -> RESOLVED is not a legal server move, so an OPEN ticket goes through IN_PROGRESS first. */
async function resolveTicket(ticket: SupportTicket): Promise<void> {
  if (ticket.serverStatus === 'OPEN') await transitionSupportTicket(ticket.id, 'IN_PROGRESS');
  await transitionSupportTicket(ticket.id, 'RESOLVED');
}

// ─── Props ───────────────────────────────────────────────────────────────────
export interface AdminSupportScreenProps {
  onBack: () => void;
}

export function AdminSupportScreen({ onBack }: AdminSupportScreenProps) {
  const list = useNumberedList(supportTicketKeys.list(), fetchTicketPage, identity);
  const tickets = useMemo(() => {
    const now = new Date();
    return list.items.map((dto) => toSupportTicket(dto, now));
  }, [list.items]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<'ALL' | string>('ALL');
  const [priorityFilter] = useState<'ALL' | 'HIGH'>('ALL');

  // Counts are only honest once every page is loaded (countLoadedWhere), so pull the rest in.
  useEffect(() => {
    if (list.hasMore) list.loadMore();
  }, [list.hasMore, list.items.length]);

  const openCount = countLoadedWhere(tickets, (tk) => tk.status !== 'RESOLVED', list.allPagesLoaded);
  const highPriorityCount = countLoadedWhere(
    tickets,
    (tk) => tk.priority === 'HIGH' && tk.status !== 'RESOLVED',
    list.allPagesLoaded,
  );

  const resolveMutation = useAdminMutation({
    mutationFn: resolveTicket,
    invalidates: [adminKeys.module(SUPPORT_TICKETS_MODULE)],
  });
  const startWorkMutation = useAdminMutation({
    mutationFn: (ticket: SupportTicket) => transitionSupportTicket(ticket.id, 'IN_PROGRESS'),
    invalidates: [adminKeys.module(SUPPORT_TICKETS_MODULE)],
  });
  const showError = (error: unknown) => Alert.alert(t('async.error.title'), t(adminErrorKey(error)));

  const handleResolveTicket = (ticket: SupportTicket) => {
    Alert.alert(
      'Resolve Ticket',
      `Mark ticket ${ticket.ticketNo} as resolved?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Resolve',
          style: 'default',
          onPress: () => {
            resolveMutation.mutate(ticket, {
              onSuccess: () => Alert.alert('Ticket Resolved', `${ticket.ticketNo} has been closed.`),
              onError: showError,
            });
          },
        },
      ]
    );
  };

  const handleReplyTicket = (ticket: SupportTicket) => {
    Alert.alert(
      `Update ${ticket.ticketNo}`,
      `Mark ${ticket.ticketNo} as in progress?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark In Progress',
          onPress: () => {
            startWorkMutation.mutate(ticket, {
              onSuccess: () => Alert.alert('Update Sent', `Status updated to In Progress for ${ticket.ticketNo}.`),
              onError: showError,
            });
          },
        },
      ]
    );
  };

  const filteredTickets = tickets.filter((ticket) => {
    if (selectedFilter !== 'ALL' && ticket.category !== selectedFilter) return false;
    if (priorityFilter === 'HIGH' && ticket.priority !== 'HIGH') return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        ticket.ticketNo.toLowerCase().includes(q) ||
        ticket.userName.toLowerCase().includes(q) ||
        ticket.subject.toLowerCase().includes(q) ||
        ticket.hub.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={PALETTE.pageBg} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Header with Circular Back Button */}
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <BackChevronIcon />
          </TouchableOpacity>

          <View style={styles.headerBadge}>
            <HeadsetIcon />
            <Text style={styles.headerBadgeText}>TOHFA Helpdesk</Text>
          </View>
        </View>

        {/* Title & Subtitle */}
        <Text style={styles.screenTitle}>Support Hub</Text>
        <Text style={styles.screenSub}>
          {openCount ?? ADMIN_NO_VALUE} open tickets awaiting admin resolution · Nilgiris Zone
        </Text>

        {/* 4 KPI Summary Cards */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>{openCount ?? ADMIN_NO_VALUE}</Text>
            <Text style={styles.kpiLabel}>Open Tickets</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={[styles.kpiValue, { color: PALETTE.redAlert }]}>{highPriorityCount ?? ADMIN_NO_VALUE}</Text>
            <Text style={styles.kpiLabel}>High Priority</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>{ADMIN_NO_VALUE}</Text>
            <Text style={styles.kpiLabel}>Avg Response</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>{ADMIN_NO_VALUE}</Text>
            <Text style={styles.kpiLabel}>Resolution</Text>
          </View>
        </View>

        {/* Search Bar */}
        <View style={styles.searchBox}>
          <SearchIcon />
          <TextInput
            style={styles.searchInput}
            placeholder="Search tickets, farmers, orders..."
            placeholderTextColor={PALETTE.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Text style={{ color: PALETTE.textSecondary, fontSize: 16 }}>✕</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Category Filter Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScroll}
        >
          <TouchableOpacity
            style={[styles.filterPill, selectedFilter === 'ALL' && styles.filterPillActive]}
            onPress={() => setSelectedFilter('ALL')}
            activeOpacity={0.7}
          >
            <Text style={[styles.filterText, selectedFilter === 'ALL' && styles.filterTextActive]}>
              All ({list.total ?? tickets.length})
            </Text>
          </TouchableOpacity>

          {CATEGORY_FILTERS.map((filter) => (
            <TouchableOpacity
              key={filter.code}
              style={[styles.filterPill, selectedFilter === filter.code && styles.filterPillActive]}
              onPress={() => setSelectedFilter(filter.code)}
              activeOpacity={0.7}
            >
              <Text style={[styles.filterText, selectedFilter === filter.code && styles.filterTextActive]}>
                {filter.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Ticket List */}
        <View style={styles.ticketListContainer}>
          {filteredTickets.map((ticket) => {
            const isResolved = ticket.status === 'RESOLVED';
            const isHigh = ticket.priority === 'HIGH';

            return (
              <View
                key={ticket.id}
                style={[styles.ticketCard, isResolved && { opacity: 0.6 }]}
              >
                {/* Card Top Row: ID, Priority, Time */}
                <View style={styles.cardHeaderRow}>
                  <View style={styles.ticketIdBadge}>
                    <Text style={styles.ticketIdText}>{ticket.ticketNo}</Text>
                  </View>

                  <View style={styles.cardHeaderRight}>
                    {isHigh && !isResolved && (
                      <View style={styles.priorityHighBadge}>
                        <AlertTriangleIcon />
                        <Text style={styles.priorityHighText}>HIGH</Text>
                      </View>
                    )}

                    <View
                      style={[
                        styles.statusBadge,
                        ticket.status === 'OPEN' && { backgroundColor: PALETTE.orangeLight },
                        ticket.status === 'IN_PROGRESS' && { backgroundColor: PALETTE.blueLight },
                        ticket.status === 'RESOLVED' && { backgroundColor: PALETTE.greenLight },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusText,
                          ticket.status === 'OPEN' && { color: PALETTE.orangePrimary },
                          ticket.status === 'IN_PROGRESS' && { color: PALETTE.blueInfo },
                          ticket.status === 'RESOLVED' && { color: PALETTE.greenSuccess },
                        ]}
                      >
                        {ticket.status === 'IN_PROGRESS' ? 'IN PROGRESS' : ticket.status}
                      </Text>
                    </View>

                    <Text style={styles.timeText}>{ticket.timeAgo}</Text>
                  </View>
                </View>

                {/* User Info Line */}
                <View style={styles.userInfoRow}>
                  <Text style={styles.userNameText}>{ticket.userName}</Text>
                  <View style={styles.userRoleTag}>
                    <Text style={styles.userRoleText}>{ticket.userRole}</Text>
                  </View>
                  <Text style={styles.userCodeText}>{ticket.userCode}</Text>
                  <Text style={styles.hubDot}>·</Text>
                  <Text style={styles.hubText}>{ticket.hub}</Text>
                </View>

                {/* Subject & Description */}
                <Text style={styles.subjectText}>{ticket.subject}</Text>
                <Text style={styles.descriptionText}>{ticket.description}</Text>

                {/* Action Buttons Row */}
                {!isResolved && (
                  <View style={styles.cardActionsRow}>
                    <TouchableOpacity
                      style={styles.resolveBtn}
                      onPress={() => handleResolveTicket(ticket)}
                      activeOpacity={0.8}
                    >
                      <CheckmarkIcon />
                      <Text style={styles.resolveBtnText}>Resolve</Text>
                    </TouchableOpacity>

                    {ticket.serverStatus === 'OPEN' && (
                      <TouchableOpacity
                        style={styles.replyBtn}
                        onPress={() => handleReplyTicket(ticket)}
                        activeOpacity={0.8}
                      >
                        <ChatIcon />
                        <Text style={styles.replyBtnText}>In Progress</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            );
          })}

          {list.isLoading ? <AdminLoadingState screenName="AdminSupport" /> : null}
          {!list.isLoading && list.error !== null && list.error !== undefined && tickets.length === 0 ? (
            <AdminErrorState error={list.error} onRetry={list.refresh} />
          ) : null}
          {!list.isLoading && !list.error && filteredTickets.length === 0 && (
            <AdminEmptyState variant="compact" title={t('adminSupport.empty.title')} subtitle={t('adminSupport.empty.message')} />
          )}
        </View>

        {/* Emergency Field Escalation Card */}
        <View style={styles.hotlineCard}>
          <View style={styles.hotlineHeader}>
            <PhoneIcon color="#B45309" />
            <Text style={styles.hotlineTitle}>Tohfa Nilgiris Field Ops Escalation</Text>
          </View>
          <Text style={styles.hotlineBody}>
            For urgent weighbridge or cold-chain logistics breakdowns, contact Nilgiris Zonal Coordinator:
            +91 94890 00112 (Available 24x7).
          </Text>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: PALETTE.pageBg,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: PALETTE.cardBg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: PALETTE.borderCard,
  },
  headerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: PALETTE.orangeLight,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    gap: 6,
  },
  headerBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: PALETTE.orangePrimary,
  },
  screenTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: PALETTE.textHeading,
    letterSpacing: -0.3,
    marginBottom: 4,
  },
  screenSub: {
    fontSize: 13,
    color: PALETTE.textSecondary,
    marginBottom: 18,
  },
  kpiGrid: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 18,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: PALETTE.cardBg,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: PALETTE.borderCard,
  },
  kpiValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1D2420',
    lineHeight: 22,
    letterSpacing: -0.2,
    marginBottom: 2,
  },
  kpiLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: PALETTE.textSecondary,
    textAlign: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: PALETTE.cardBg,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: PALETTE.borderCard,
    marginBottom: 14,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: PALETTE.textPrimary,
    padding: 0,
  },
  filterScroll: {
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 14,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: PALETTE.cardBg,
    borderWidth: 1,
    borderColor: PALETTE.borderCard,
  },
  filterPillActive: {
    backgroundColor: PALETTE.orangePrimary,
    borderColor: PALETTE.orangePrimary,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '600',
    color: PALETTE.textSecondary,
  },
  filterTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  ticketListContainer: {
    gap: 12,
    marginBottom: 20,
  },
  ticketCard: {
    backgroundColor: PALETTE.cardBg,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: PALETTE.borderCard,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  ticketIdBadge: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  ticketIdText: {
    fontSize: 12,
    fontWeight: '700',
    color: PALETTE.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  cardHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  priorityHighBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: PALETTE.redLight,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    gap: 3,
  },
  priorityHighText: {
    fontSize: 10,
    fontWeight: '800',
    color: PALETTE.redAlert,
  },
  statusBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
  },
  timeText: {
    fontSize: 11,
    color: PALETTE.textMuted,
  },
  userInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    marginBottom: 8,
  },
  userNameText: {
    fontSize: 13,
    fontWeight: '700',
    color: PALETTE.textPrimary,
  },
  userRoleTag: {
    backgroundColor: PALETTE.orangeLight,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  userRoleText: {
    fontSize: 10,
    fontWeight: '700',
    color: PALETTE.orangePrimary,
  },
  userCodeText: {
    fontSize: 11,
    color: PALETTE.textSecondary,
  },
  hubDot: {
    fontSize: 11,
    color: PALETTE.textMuted,
  },
  hubText: {
    fontSize: 11,
    color: PALETTE.textSecondary,
  },
  subjectText: {
    fontSize: 14,
    fontWeight: '700',
    color: PALETTE.textPrimary,
    lineHeight: 20,
    marginBottom: 4,
  },
  descriptionText: {
    fontSize: 12,
    color: PALETTE.textSecondary,
    lineHeight: 18,
    marginBottom: 10,
  },
  batchTag: {
    backgroundColor: '#F9FAFB',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#F3F4F6',
    alignSelf: 'flex-start',
    marginBottom: 12,
  },
  batchTagText: {
    fontSize: 11,
    color: '#4B5563',
    fontWeight: '500',
  },
  cardActionsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  resolveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: PALETTE.greenLight,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 5,
  },
  resolveBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: PALETTE.greenSuccess,
  },
  callBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: PALETTE.orangeLight,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 5,
  },
  callBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: PALETTE.orangePrimary,
  },
  replyBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6',
    paddingVertical: 8,
    borderRadius: 8,
    gap: 5,
  },
  replyBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: PALETTE.textPrimary,
  },
  hotlineCard: {
    backgroundColor: PALETTE.amberLight,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  hotlineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  hotlineTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#92400E',
  },
  hotlineBody: {
    fontSize: 12,
    color: '#78350F',
    lineHeight: 18,
  },
});
