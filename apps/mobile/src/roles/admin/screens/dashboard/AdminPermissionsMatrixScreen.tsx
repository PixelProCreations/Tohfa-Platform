/**
 * Role Permissions Matrix (BR-109): every role's grants exactly as GET /roles
 * reports them, read-only. Nothing here is a client literal: the roles, their
 * names and order, every permission code, its description and each grant's
 * scope/predicate come from the server, which syncs them from docs/rbac.json.
 *
 * Gated on role.definition.view (SA/TA `all`, FA/MW/SW `view`). Without it the
 * screen says so and sends no request.
 */
import React, { useMemo, useState } from 'react';
import { ScrollView, SectionList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { ADMIN_PALETTE, AdminBackChevronIcon } from './CreateAdminAccountScreen';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../theme';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { useRoleDefinitions } from '../warehouse/staff-attendance/useStaffData';
import { permissionMatrix, type MatrixRow } from './admin-accounts/adminAccountsModel';
import {
  filterMatrixRows,
  groupRowsByModule,
  matrixGate,
  scopeLabelKey,
  toggleRoleSelection,
  visibleRoleCodes,
} from './admin-accounts/governanceModel';

export interface AdminPermissionsMatrixScreenProps {
  can: Can;
  onBack?: (() => void) | undefined;
}

export function AdminPermissionsMatrixScreen({ can, onBack }: AdminPermissionsMatrixScreenProps) {
  const gate = matrixGate(can);
  const { roles, isLoading, error, refresh } = useRoleDefinitions(gate.available);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[] | null>(null);

  const matrix = useMemo(() => permissionMatrix(roles), [roles]);
  const columns = visibleRoleCodes(matrix.roleCodes, selected);
  const sections = useMemo(
    () => groupRowsByModule(filterMatrixRows(matrix.rows, query)).map((g) => ({ title: g.module, data: g.rows })),
    [matrix, query],
  );

  const header = (
    <>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('adminGovernance.back')}
        >
          <AdminBackChevronIcon />
        </TouchableOpacity>
      </View>
      <View style={styles.titleBlock}>
        <Text style={styles.screenTitle}>{t('adminGovernance.matrix.title')}</Text>
        <Text style={styles.screenSubtitle}>{t('adminGovernance.matrix.subtitle')}</Text>
      </View>
    </>
  );

  let body: React.ReactNode;
  if (!gate.available) {
    body = (
      <AdminEmptyState
        variant="screen"
        iconName="lock"
        title={t('adminGovernance.matrix.unavailable.title')}
        subtitle={t('adminGovernance.matrix.unavailable.message')}
      />
    );
  } else if (isLoading) {
    body = <AdminLoadingState label={t('adminGovernance.matrix.loading')} />;
  } else if (error) {
    body = <AdminErrorState error={error} onRetry={refresh} title={t('adminGovernance.matrix.error.title')} />;
  } else if (matrix.roleCodes.length === 0) {
    body = (
      <AdminEmptyState
        variant="screen"
        iconName="inbox"
        title={t('adminGovernance.matrix.empty.title')}
        subtitle={t('adminGovernance.matrix.empty.message')}
      />
    );
  } else {
    body = (
      <SectionList
        sections={sections}
        keyExtractor={(row) => row.code}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
            <Text style={styles.readOnlyNote}>{t('adminGovernance.matrix.readOnlyNote')}</Text>
            <TextInput
              style={styles.search}
              value={query}
              onChangeText={setQuery}
              placeholder={t('adminGovernance.matrix.search.placeholder')}
              placeholderTextColor={adminColors.placeholder}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel={t('adminGovernance.matrix.search.placeholder')}
            />
            <Text style={styles.sectionLabel}>{t('adminGovernance.matrix.compare.label')}</Text>
            <View style={styles.chipsRow}>
              {matrix.roleCodes.map((code) => {
                const active = columns.includes(code);
                return (
                  <TouchableOpacity
                    key={code}
                    style={[styles.chip, active ? styles.chipActive : null]}
                    onPress={() => setSelected(toggleRoleSelection(selected, code, matrix.roleCodes))}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: active }}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.chipName, active ? styles.chipNameActive : null]}>{matrix.roleNames[code] ?? code}</Text>
                    <Text style={styles.chipCode}>{code}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={styles.countText}>
              {t('adminGovernance.matrix.count', { count: sections.reduce((n, s) => n + s.data.length, 0) })}
            </Text>
          </View>
        }
        renderSectionHeader={({ section }) => <Text style={styles.moduleTag}>{section.title}</Text>}
        renderItem={({ item }) => <PermissionRowCard row={item} columns={columns} roleNames={matrix.roleNames} />}
        ListEmptyComponent={
          <AdminEmptyState
            variant="compact"
            iconName="inbox"
            title={t('adminGovernance.matrix.noResults.title')}
            subtitle={t('adminGovernance.matrix.noResults.message')}
          />
        }
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={ADMIN_PALETTE.pageBg} />
      {header}
      <View style={styles.body}>{body}</View>
    </SafeAreaView>
  );
}

function PermissionRowCard({ row, columns, roleNames }: { row: MatrixRow; columns: readonly string[]; roleNames: Record<string, string> }) {
  return (
    <View style={styles.permCard}>
      <Text style={styles.permCode}>{row.code}</Text>
      <Text style={styles.permDescription}>{row.description}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cellsRow}>
        {columns.map((roleCode) => {
          const cell = row.cells[roleCode] ?? null;
          return (
            <View key={roleCode} style={[styles.cell, cell === null ? styles.cellNo : styles.cellYes]}>
              <Text style={styles.cellRole} numberOfLines={1}>
                {roleNames[roleCode] ?? roleCode}
              </Text>
              <Text style={[styles.cellScope, cell === null ? styles.cellScopeNo : null]}>{t(scopeLabelKey(cell))}</Text>
              {cell?.predicate ? <Text style={styles.cellPredicate}>{cell.predicate}</Text> : null}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: ADMIN_PALETTE.pageBg },
  body: { flex: 1 },
  header: { paddingHorizontal: adminSpacing.lg, paddingTop: adminSpacing.sm, marginBottom: adminSpacing.sm },
  backButton: {
    width: adminSpacing.xxl + adminSpacing.xs,
    height: adminSpacing.xxl + adminSpacing.xs,
    borderRadius: adminRadius.sm,
    backgroundColor: ADMIN_PALETTE.cardBg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: ADMIN_PALETTE.borderSoft,
  },
  titleBlock: { paddingHorizontal: adminSpacing.lg, marginBottom: adminSpacing.sm },
  screenTitle: { ...adminType.title, color: ADMIN_PALETTE.textHeading, marginBottom: adminSpacing.xs },
  screenSubtitle: { ...adminType.body, color: ADMIN_PALETTE.textSecondary },
  listContent: { paddingHorizontal: adminSpacing.lg, paddingBottom: adminSpacing.xxl },
  readOnlyNote: { ...adminType.rowMeta, color: ADMIN_PALETTE.textSecondary, marginBottom: adminSpacing.sm },
  search: {
    ...adminType.body,
    color: ADMIN_PALETTE.textPrimary,
    backgroundColor: ADMIN_PALETTE.cardBg,
    borderWidth: 1,
    borderColor: ADMIN_PALETTE.borderSoft,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.sm,
    marginBottom: adminSpacing.sm,
  },
  sectionLabel: { ...adminType.caption, color: ADMIN_PALETTE.textSecondary, marginBottom: adminSpacing.xs },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: adminSpacing.xs, marginBottom: adminSpacing.sm },
  chip: {
    backgroundColor: ADMIN_PALETTE.cardBg,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.xs,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: ADMIN_PALETTE.borderSoft,
  },
  chipActive: { backgroundColor: ADMIN_PALETTE.primaryOrangeLight, borderColor: ADMIN_PALETTE.primaryOrangeBorder },
  chipName: { ...adminType.caption, color: ADMIN_PALETTE.textSecondary },
  chipNameActive: { color: ADMIN_PALETTE.textHeading },
  chipCode: { ...adminType.rowMeta, color: ADMIN_PALETTE.textMuted },
  countText: { ...adminType.rowMeta, color: ADMIN_PALETTE.textSecondary, marginBottom: adminSpacing.xs },
  moduleTag: {
    ...adminType.sectionHead,
    color: ADMIN_PALETTE.textHeading,
    textTransform: 'uppercase',
    marginTop: adminSpacing.md,
    marginBottom: adminSpacing.xs,
  },
  permCard: {
    backgroundColor: ADMIN_PALETTE.cardBg,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.sm,
    borderWidth: 1,
    borderColor: ADMIN_PALETTE.borderSoft,
    marginBottom: adminSpacing.sm,
  },
  permCode: { ...adminType.rowTitle, color: ADMIN_PALETTE.textPrimary },
  permDescription: { ...adminType.rowMeta, color: ADMIN_PALETTE.textSecondary, marginBottom: adminSpacing.sm },
  cellsRow: { gap: adminSpacing.xs },
  cell: {
    minWidth: adminSpacing.xxxl * 2,
    alignItems: 'center',
    paddingVertical: adminSpacing.xs,
    paddingHorizontal: adminSpacing.sm,
    borderRadius: adminRadius.xs,
    borderWidth: 1,
  },
  cellYes: { backgroundColor: ADMIN_PALETTE.successBg, borderColor: adminColors.success.border },
  cellNo: { backgroundColor: ADMIN_PALETTE.pageBg, borderColor: ADMIN_PALETTE.borderSoft },
  cellRole: { ...adminType.caption, color: ADMIN_PALETTE.textSecondary },
  cellScope: { ...adminType.caption, color: ADMIN_PALETTE.successText },
  cellScopeNo: { color: ADMIN_PALETTE.textMuted },
  cellPredicate: { ...adminType.rowMeta, color: ADMIN_PALETTE.textSecondary },
});
