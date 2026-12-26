/**
 * The list behind every "assign an auditor" picker: the active admin accounts
 * (GET /admin/accounts), searched on the server and paged as it scrolls. The
 * audit API accepts any active user, so nobody is filtered out by role here;
 * the role is shown so the admin can tell people apart. Mounted only while a
 * picker is open.
 */
import React, { useCallback, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { listAdminAccounts, type AdminAccountListItemDto } from '../../api/adminAccounts';
import { useCursorList } from '../../api/hooks';
import { adminKeys } from '../../api/queryKeys';
import { hasKey, t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../theme';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';

const PAGE_SIZE = 50;
const LOAD_MORE_THRESHOLD = 120;
const INPUT_HEIGHT = 44;

export interface PickedAuditor {
  id: string;
  label: string;
}

/** GET /admin/accounts is x-permission-any-of these two codes. */
export function canListAuditors(can: Can): boolean {
  return can('admin.staff.list_view') || can('role.definition.view');
}

export function auditorOptionLabel(account: Pick<AdminAccountListItemDto, 'fullName' | 'roleCode'>): string {
  const key = `adminProfile.role.${account.roleCode}`;
  return t('auditFlow.auditor.option', { name: account.fullName, role: hasKey(key) ? t(key) : account.roleCode });
}

export function AuditorOptions({ onSelect }: { onSelect: (auditor: PickedAuditor) => void }) {
  const [q, setQ] = useState('');
  const search = q.trim();
  const map = useCallback((dto: AdminAccountListItemDto) => dto, []);
  const list = useCursorList(
    adminKeys.scoped('auditorOptions', undefined, { q: search }),
    (cursor, signal) => listAdminAccounts({ status: 'ACTIVE', q: search, cursor, limit: PAGE_SIZE }, signal),
    map,
  );
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (list.hasMore && !list.isLoading && layoutMeasurement.height + contentOffset.y >= contentSize.height - LOAD_MORE_THRESHOLD) {
      list.loadMore();
    }
  };
  const empty = list.items.length === 0;
  return (
    <>
      <TextInput
        testID="auditors.search"
        style={styles.search}
        value={q}
        onChangeText={setQ}
        maxLength={100}
        placeholder={t('auditFlow.auditor.search')}
        placeholderTextColor={adminColors.placeholder}
      />
      <ScrollView style={styles.list} onScroll={onScroll} scrollEventThrottle={200} keyboardShouldPersistTaps="handled">
        {empty && list.isLoading ? <AdminLoadingState /> : null}
        {empty && !list.isLoading && list.error ? <AdminErrorState error={list.error} onRetry={list.refresh} /> : null}
        {empty && !list.isLoading && !list.error ? <AdminEmptyState title={t('auditFlow.auditor.empty')} /> : null}
        {list.items.map((account) => {
          const label = auditorOptionLabel(account);
          return (
            <TouchableOpacity
              key={account.id}
              testID={`auditors.option.${account.id}`}
              style={styles.row}
              onPress={() => onSelect({ id: account.id, label })}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={styles.rowText}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  search: {
    ...adminType.body,
    height: INPUT_HEIGHT,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    marginBottom: adminSpacing.sm,
    color: adminColors.ink,
  },
  list: { marginBottom: adminSpacing.md },
  row: { paddingVertical: adminSpacing.md, borderBottomWidth: 1, borderBottomColor: adminColors.border },
  rowText: { ...adminType.body, color: adminColors.ink },
});
