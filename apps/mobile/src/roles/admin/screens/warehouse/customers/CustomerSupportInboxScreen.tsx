/**
 * BR-317: Customer Support inbox. Every support ticket raised by a customer the caller can see,
 * newest first, in one list (GET /admin/customers/support-tickets), so an admin does not have to
 * open each customer's Support tab.
 *
 * Who sees what is the server's (BR-91): SUPER_ADMIN / TOHFA_ADMIN every customer, MAIN_WH_ADMIN /
 * SUB_WH_ADMIN the customers seen at their warehouse. Rows arrive already redacted for an `own`
 * actor (BR-97) and carry no contact field (BR-92). The status chips are the server's filter; the
 * search box narrows the rows already loaded. Tapping a row opens the existing ticket detail
 * (CustomerSupportDetailScreen) for that row's customer.
 *
 * BR-318: each row shows its assignee (or "Unassigned"), and a second chip row (All / Assigned to
 * me / Unassigned) is the server's `assignee` filter, applied together with the status chips.
 */
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import { t } from '../../../i18n';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../shared/AsyncStates';
import { queryViewState } from '../shared/queryViewState';
import { cardStyles, ChipRow, CustomersScreen, LinkButton, SearchField, StatusBadge } from './CustomersParts';
import { SUPPORT_INBOX_ASSIGNEE_FILTERS, type SupportInboxAssigneeFilter } from './supportAssign';
import { matchesInboxSearch, SUPPORT_INBOX_STATUS_FILTERS, type SupportInboxFilter, type SupportInboxRow } from './supportInbox';
import type { CustomersLiveStateProps, WarehouseScreenBaseProps } from './types';

export interface CustomerSupportInboxScreenProps extends WarehouseScreenBaseProps, CustomersLiveStateProps {
  rows?: readonly SupportInboxRow[] | undefined;
  filter: SupportInboxFilter;
  onFilterChange: (filter: SupportInboxFilter) => void;
  /** BR-318: the assignee chip; absent = the chips are not drawn. */
  assigneeFilter?: SupportInboxAssigneeFilter | undefined;
  onAssigneeFilterChange?: ((filter: SupportInboxAssigneeFilter) => void) | undefined;
  onSelectTicket?: ((row: SupportInboxRow) => void) | undefined;
}

export function CustomerSupportInboxScreen({
  onBack,
  rows = [],
  filter,
  onFilterChange,
  assigneeFilter = 'any',
  onAssigneeFilterChange,
  onSelectTicket,
  isLoading = false,
  error,
  onRetry,
  onRefresh,
  isRefreshing = false,
  onLoadMore,
  hasMore = false,
}: CustomerSupportInboxScreenProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const view = queryViewState({ isLoading, error, itemCount: rows.length });
  const shown = rows.filter((row) => matchesInboxSearch(row, searchQuery));

  // ChipRow shows its option text as given, so the options are the translated labels.
  const labels = SUPPORT_INBOX_STATUS_FILTERS.map((f) => t(f.labelKey));
  const selectedLabel = t(SUPPORT_INBOX_STATUS_FILTERS.find((f) => f.value === filter)?.labelKey ?? 'customers.supportInbox.filter.all');
  const selectByLabel = (label: string) => {
    const match = SUPPORT_INBOX_STATUS_FILTERS.find((f) => t(f.labelKey) === label);
    if (match !== undefined) onFilterChange(match.value);
  };
  const assigneeLabels = SUPPORT_INBOX_ASSIGNEE_FILTERS.map((f) => t(f.labelKey));
  const selectedAssigneeLabel = t(
    SUPPORT_INBOX_ASSIGNEE_FILTERS.find((f) => f.value === assigneeFilter)?.labelKey ?? 'customers.supportAssign.filter.any',
  );
  const selectAssigneeByLabel = (label: string) => {
    const match = SUPPORT_INBOX_ASSIGNEE_FILTERS.find((f) => t(f.labelKey) === label);
    if (match !== undefined) onAssigneeFilterChange?.(match.value);
  };

  return (
    <CustomersScreen
      title={t('customers.supportInbox.title')}
      subtitle={t('customers.supportInbox.subtitle')}
      onBack={onBack}
      onRefresh={onRefresh}
      isRefreshing={isRefreshing}
    >
      <SearchField value={searchQuery} onChangeText={setSearchQuery} placeholder={t('customers.supportInbox.searchPlaceholder')} />
      <ChipRow options={labels} selected={selectedLabel} onSelect={selectByLabel} scroll />
      {onAssigneeFilterChange !== undefined ? (
        <ChipRow options={assigneeLabels} selected={selectedAssigneeLabel} onSelect={selectAssigneeByLabel} scroll />
      ) : null}

      {view === 'loading' ? (
        <AdminLoadingState />
      ) : view === 'error' ? (
        <AdminErrorState error={error} onRetry={onRetry} />
      ) : shown.length === 0 ? (
        <AdminEmptyState title={t(rows.length === 0 ? 'customers.supportInbox.empty' : 'customers.supportInbox.emptyFiltered')} />
      ) : (
        shown.map((row) => (
          <TouchableOpacity
            key={row.id}
            style={cardStyles.card}
            activeOpacity={0.85}
            onPress={() => onSelectTicket?.(row)}
            accessibilityRole="button"
          >
            <View style={cardStyles.rowBetween}>
              <Text style={cardStyles.code}>{row.ticketNumber}</Text>
              <StatusBadge label={row.statusLabel} tone={row.tone} />
            </View>
            <Text style={cardStyles.title}>{row.customer.name ?? t('customers.noValue')}</Text>
            <Text style={cardStyles.body}>
              {row.subject} · {row.categoryLabel}
            </Text>
            <Text style={cardStyles.meta}>
              {t('customers.supportAssign.assignedTo')}: {row.assignee?.name ?? t('customers.supportAssign.unassigned')}
            </Text>
            <View style={cardStyles.rowBetween}>
              <Text style={cardStyles.meta}>{row.createdLabel}</Text>
              <Text style={cardStyles.meta}>{t('customers.supportInbox.messageCount', { count: row.messageCount })}</Text>
            </View>
          </TouchableOpacity>
        ))
      )}
      {view === 'ready' && hasMore && onLoadMore ? <LinkButton label={t('customers.loadMore')} onPress={onLoadMore} /> : null}
    </CustomersScreen>
  );
}
