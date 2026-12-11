/**
 * Assign & Access: pick an admin user (GET /admin/accounts) or a role, and see
 * that role's module permissions, read from GET /roles (role.definition.view;
 * the admin directory is readable with the same code).
 *
 *   Select Admin User       the admin directory; picking one shows their role
 *   Assign Role             the role definitions from the server
 *   Module Permissions      one row per module; Access is on where the role
 *                           holds a grant, the Permissions sheet lists them
 *
 * BR-265: a viewer holding role.permission.edit (Super Admin) edits the grants
 * of a role the server marks `editable`. Edits are a local draft (Access
 * switches per module and per permission, scope chips where more than one
 * scope is allowed), saved with PUT /roles/{code}/permissions after a
 * confirmation; "Reset to defaults" (DELETE .../overrides) is confirmed too.
 * Every decision (who may edit, the privilege ceiling, the draft -> PUT body)
 * is a tested pure helper in ./accessGrantEditor.ts. A locked role or a viewer
 * without the permission sees the same table read-only, with a note saying why.
 * There is still no role type, select-all or per-module expiry: the API has none.
 * Selects open in OptionSheetModal (StaffParts.tsx), whose backdrop is a
 * sibling of the list.
 */
// Design id: SA-M14 Assign & Access
import React, { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

import type { GrantScope, RoleDefinitionDto } from '../../../api/roles';
import { t, type TranslationKey } from '../../../i18n';
import { adminColors, adminOverlay, adminRadius, adminShadow, adminSpacing, adminType } from '../../../theme';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../shared/AsyncStates';
import { ChipGroup, InfoNote, PermissionNote, StatusBadge, WalletButton, WalletScreen } from '../wallet-cashtopup/WalletParts';
import {
  editorMode,
  grantBlockKey,
  grantDraftBody,
  grantEditorModules,
  grantWriteErrorKey,
  moduleToggle,
  setDraftScope,
  violationLines,
  type EditorMode,
  type GrantDraft,
  type GrantModule,
  type GrantRow,
} from './accessGrantEditor';
import {
  accessModuleRows,
  assignPickerState,
  assignRoleOptions,
  assignUserOptions,
  canViewRoles,
  moduleIconKind,
  roleCodeForAdminUser,
  type AssignPickerState,
  type ModuleIconKind,
} from './accessMappers';
import { STAFF_NONE_KEY } from './mappers';
import { ChevronDownIcon, CloseIcon, OptionSheetModal } from './StaffParts';
import type { WarehouseScreenBaseProps } from './types';
import { useAdminAccountsDirectory, useRoleDefinitions, useRoleGrantMutations } from './useStaffData';

export interface AssignAccessScreenProps extends WarehouseScreenBaseProps {
  /** Role code to open on (from Roles "View"). */
  initialRoleCode?: string | undefined;
}

const SCOPE_LABEL: Readonly<Record<GrantScope, TranslationKey>> = {
  all: 'staffAccess.scope.all',
  own: 'staffAccess.scope.own',
  view: 'staffAccess.scope.view',
  conditional: 'staffAccess.scope.conditional',
  none: 'staffAccounts.assign.scope.none',
};

/** Why the table is read-only (BR-265), worded for the viewer; null when they can edit. */
function readOnlyNote(mode: EditorMode, roleName: string): string | null {
  switch (mode) {
    case 'none':
      return t('staffAccounts.assign.readOnly.none');
    case 'noPermission':
      return t('staffAccounts.assign.readOnly.noPermission');
    case 'locked':
      return t('staffAccounts.assign.readOnly.locked', { role: roleName });
    default:
      return null;
  }
}

type NonNone = Exclude<GrantScope, 'none'>;

const MODULE_ICON = 16;

function ModuleIcon({ kind }: { kind: ModuleIconKind }) {
  const c = adminColors.brand;
  switch (kind) {
    case 'grid':
      return (
        <Svg width={MODULE_ICON} height={MODULE_ICON} viewBox="0 0 24 24" fill="none">
          <Rect x="3" y="3" width="7" height="7" rx="1.5" stroke={c} strokeWidth="1.8" />
          <Rect x="14" y="3" width="7" height="7" rx="1.5" stroke={c} strokeWidth="1.8" />
          <Rect x="14" y="14" width="7" height="7" rx="1.5" stroke={c} strokeWidth="1.8" />
          <Rect x="3" y="14" width="7" height="7" rx="1.5" stroke={c} strokeWidth="1.8" />
        </Svg>
      );
    case 'users':
      return (
        <Svg width={MODULE_ICON} height={MODULE_ICON} viewBox="0 0 24 24" fill="none">
          <Circle cx="9" cy="7" r="3.5" stroke={c} strokeWidth="1.8" />
          <Path d="M16 11a3 3 0 00-3-3M3 20c0-3 2.5-5 6-5s6 2 6 5" stroke={c} strokeWidth="1.8" strokeLinecap="round" />
        </Svg>
      );
    case 'produce':
      return (
        <Svg width={MODULE_ICON} height={MODULE_ICON} viewBox="0 0 24 24" fill="none">
          <Circle cx="6" cy="17" r="3" stroke={c} strokeWidth="1.8" />
          <Circle cx="18" cy="15" r="5" stroke={c} strokeWidth="1.8" />
          <Path d="M9 17h4M12 9h4l2 6" stroke={c} strokeWidth="1.8" strokeLinecap="round" />
        </Svg>
      );
    case 'audit':
      return (
        <Svg width={MODULE_ICON} height={MODULE_ICON} viewBox="0 0 24 24" fill="none">
          <Rect x="3" y="4" width="18" height="18" rx="2" stroke={c} strokeWidth="1.8" />
          <Path d="M16 2v4M8 2v4M3 10h18M8 14l2 2 4-4" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      );
    case 'leaf':
      return (
        <Svg width={MODULE_ICON} height={MODULE_ICON} viewBox="0 0 24 24" fill="none">
          <Path d="M12 21a9 9 0 009-9c0-6-9-9-9-9s-9 3-9 9a9 9 0 009 9z" stroke={c} strokeWidth="1.8" />
          <Path d="M12 21V12" stroke={c} strokeWidth="1.8" strokeLinecap="round" />
        </Svg>
      );
    case 'rupee':
      return (
        <Svg width={MODULE_ICON} height={MODULE_ICON} viewBox="0 0 24 24" fill="none">
          <Circle cx="12" cy="12" r="9" stroke={c} strokeWidth="1.8" />
          <Path d="M8 7h8M8 11h5a2.5 2.5 0 000-5H8M8 11l6 6" stroke={c} strokeWidth="1.8" strokeLinecap="round" />
        </Svg>
      );
    case 'cart':
      return (
        <Svg width={MODULE_ICON} height={MODULE_ICON} viewBox="0 0 24 24" fill="none">
          <Circle cx="9" cy="20" r="1.5" fill={c} />
          <Circle cx="18" cy="20" r="1.5" fill={c} />
          <Path d="M1 1h4l2.68 13.39a2 2 0 002 1.61h9.72a2 2 0 002-1.61L23 6H6" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      );
    case 'sales':
      return (
        <Svg width={MODULE_ICON} height={MODULE_ICON} viewBox="0 0 24 24" fill="none">
          <Path d="M4 7h16v13a2 2 0 01-2 2H6a2 2 0 01-2-2V7z" stroke={c} strokeWidth="1.8" strokeLinejoin="round" />
          <Path d="M8 7V4a2 2 0 012-2h4a2 2 0 012 2v3M9 12h6" stroke={c} strokeWidth="1.8" strokeLinecap="round" />
        </Svg>
      );
    case 'warehouse':
      return (
        <Svg width={MODULE_ICON} height={MODULE_ICON} viewBox="0 0 24 24" fill="none">
          <Path d="M3 21h18M3 9l9-5 9 5v12H3V9z" stroke={c} strokeWidth="1.8" strokeLinejoin="round" />
          <Path d="M9 21v-7h6v7" stroke={c} strokeWidth="1.8" strokeLinejoin="round" />
        </Svg>
      );
    case 'finance':
      return (
        <Svg width={MODULE_ICON} height={MODULE_ICON} viewBox="0 0 24 24" fill="none">
          <Circle cx="12" cy="12" r="9" stroke={c} strokeWidth="1.8" />
          <Path d="M12 6v12M15 9.5a2.5 2.5 0 00-2.5-2.5h-1a2.5 2.5 0 000 5h1a2.5 2.5 0 010 5h-1A2.5 2.5 0 019 14.5" stroke={c} strokeWidth="1.8" strokeLinecap="round" />
        </Svg>
      );
    case 'bell':
      return (
        <Svg width={MODULE_ICON} height={MODULE_ICON} viewBox="0 0 24 24" fill="none">
          <Path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      );
    case 'idCard':
      return (
        <Svg width={MODULE_ICON} height={MODULE_ICON} viewBox="0 0 24 24" fill="none">
          <Rect x="3" y="4" width="18" height="16" rx="2" stroke={c} strokeWidth="1.8" />
          <Circle cx="12" cy="10" r="3" stroke={c} strokeWidth="1.6" />
          <Path d="M7 18c0-2 2-3.5 5-3.5s5 1.5 5 3.5" stroke={c} strokeWidth="1.6" strokeLinecap="round" />
        </Svg>
      );
    case 'gear':
      return (
        <Svg width={MODULE_ICON} height={MODULE_ICON} viewBox="0 0 24 24" fill="none">
          <Circle cx="12" cy="12" r="3" stroke={c} strokeWidth="1.8" />
          <Path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" stroke={c} strokeWidth="1.6" strokeLinecap="round" />
        </Svg>
      );
    default:
      return (
        <Svg width={MODULE_ICON} height={MODULE_ICON} viewBox="0 0 24 24" fill="none">
          <Rect x="4" y="3" width="16" height="18" rx="2" stroke={c} strokeWidth="1.8" />
          <Line x1="8" y1="8" x2="16" y2="8" stroke={c} strokeWidth="1.8" strokeLinecap="round" />
          <Line x1="8" y1="12" x2="16" y2="12" stroke={c} strokeWidth="1.8" strokeLinecap="round" />
          <Line x1="8" y1="16" x2="12" y2="16" stroke={c} strokeWidth="1.8" strokeLinecap="round" />
        </Svg>
      );
  }
}

export function AssignAccessScreen({ can, onBack, initialRoleCode }: AssignAccessScreenProps) {
  const allowed = canViewRoles(can);
  const list = useRoleDefinitions(allowed);
  // GET /admin/accounts is readable with role.definition.view (x-permission-any-of), the
  // code this screen already requires, so the user select is fed by the real directory.
  const admins = useAdminAccountsDirectory(allowed);
  const { save, reset } = useRoleGrantMutations();
  const [roleCode, setRoleCodeState] = useState<string | undefined>(initialRoleCode);
  const [userId, setUserId] = useState<string | undefined>(undefined);
  const [sheet, setSheet] = useState<'user' | 'role' | null>(null);
  // The module whose permissions sheet is open (by name, so it follows draft edits).
  const [permModule, setPermModule] = useState<string | null>(null);
  const [draft, setDraft] = useState<GrantDraft>({});
  const [notice, setNotice] = useState<'saved' | 'reset' | null>(null);
  const [writeError, setWriteError] = useState<unknown>(null);
  const rows = useMemo(() => accessModuleRows(list.roles, roleCode), [list.roles, roleCode]);
  const roleRows = useMemo(() => assignRoleOptions(list.roles, roleCode), [list.roles, roleCode]);
  const userOptions = useMemo(() => assignUserOptions(admins.items, list.roles, userId), [admins.items, list.roles, userId]);
  const selected: RoleDefinitionDto | undefined = list.roles.find((r) => r.code === roleCode);
  const selectedUser = userOptions.find((u) => u.selected);
  const mode = editorMode(can, selected);
  const editing = mode === 'edit' && roleCode !== undefined;
  const modules = useMemo(
    () => (editing && roleCode !== undefined ? grantEditorModules(list.roles, roleCode, draft) : []),
    [editing, list.roles, roleCode, draft],
  );
  const body = editing && roleCode !== undefined ? grantDraftBody(list.roles, roleCode, draft) : null;
  const busy = save.isPending || reset.isPending;
  const dash = t(STAFF_NONE_KEY);

  if (!allowed) {
    return (
      <WalletScreen title={t('staffAccess.assign.title')} onBack={onBack}>
        <AdminEmptyState title={t('staff.denied.title')} subtitle={t('staffAccess.denied.roles')} />
      </WalletScreen>
    );
  }

  /** A different role starts a fresh draft: edits belong to the role they were made on. */
  const setRoleCode = (code: string | undefined) => {
    if (code !== roleCode) {
      setDraft({});
      setNotice(null);
      setWriteError(null);
    }
    setRoleCodeState(code);
  };

  const applyToDraft = (patch: Record<string, GrantScope>) => {
    if (roleCode === undefined) return;
    let next = draft;
    for (const [code, scope] of Object.entries(patch)) next = setDraftScope(list.roles, roleCode, next, code, scope);
    setDraft(next);
    setNotice(null);
    setWriteError(null);
  };

  const onModuleSwitch = (mod: GrantModule, on: boolean) => {
    const patch = moduleToggle(mod, on);
    // No default to restore in this module: let the admin pick in its list instead of granting it all.
    if (patch === null) setPermModule(mod.module);
    else applyToDraft(patch);
  };

  const onSave = () => {
    if (roleCode === undefined || body === null || selected === undefined) return;
    const code = roleCode;
    const request = body;
    Alert.alert(
      t('staffAccounts.assign.confirmSaveTitle'),
      t('staffAccounts.assign.confirmSaveMessage', { count: String(request.grants.length), role: selected.name }),
      [
        { text: t('staffAccounts.assign.cancel'), style: 'cancel' },
        {
          text: t('staffAccounts.assign.confirm'),
          onPress: () => {
            setWriteError(null);
            save.mutate(
              { code, body: request },
              {
                onSuccess: () => {
                  setDraft({});
                  setNotice('saved');
                },
                onError: (err) => setWriteError(err),
              },
            );
          },
        },
      ],
    );
  };

  const onReset = () => {
    if (roleCode === undefined || selected === undefined) return;
    const code = roleCode;
    Alert.alert(t('staffAccounts.assign.confirmResetTitle'), t('staffAccounts.assign.confirmResetMessage', { role: selected.name }), [
      { text: t('staffAccounts.assign.cancel'), style: 'cancel' },
      {
        text: t('staffAccounts.assign.confirm'),
        style: 'destructive',
        onPress: () => {
          setWriteError(null);
          reset.mutate(code, {
            onSuccess: () => {
              setDraft({});
              setNotice('reset');
            },
            onError: (err) => setWriteError(err),
          });
        },
      },
    ]);
  };

  const userState = assignPickerState({ loading: admins.isLoading, failed: admins.error != null, count: admins.items.length });
  const roleState = assignPickerState({ loading: list.isLoading, failed: list.error != null, count: list.roles.length });
  const userHint: Record<AssignPickerState, string | null> = {
    loading: t('staffAccounts.assign.loading'),
    failed: t('staffAccounts.assign.usersFailed'),
    empty: t('staffAccounts.assign.noUsers'),
    ready: null,
  };
  const roleHint: Record<AssignPickerState, string | null> = {
    loading: t('staffAccounts.assign.loading'),
    // The role load error is drawn with its retry in the module card below.
    failed: null,
    empty: t('staffAccounts.assign.noRoles'),
    ready: null,
  };

  const label = (text: string, required: boolean) => (
    <Text style={styles.fieldLabel}>
      {text}
      {required ? <Text style={styles.asterisk}>{t('staffAccess.common.required')}</Text> : null}
    </Text>
  );

  const select = (value: string | undefined, state: AssignPickerState, hint: string | null, onOpen: () => void) => {
    // While a save or reset is in flight the role cannot change under it.
    const closed = state !== 'ready' || busy;
    return (
      <>
        <TouchableOpacity
          style={[styles.dropdown, closed && styles.dropdownDisabled]}
          onPress={onOpen}
          disabled={closed}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityState={{ disabled: closed }}
        >
          <Text style={value === undefined ? styles.dropdownMuted : styles.dropdownText} numberOfLines={1}>
            {value ?? dash}
          </Text>
          <ChevronDownIcon size={12} color={adminColors.muted} />
        </TouchableOpacity>
        {hint !== null ? <Text style={styles.selectHint}>{hint}</Text> : null}
      </>
    );
  };

  const moduleRow = (key: string, index: number, module: string, badges: React.ReactNode, permLabel: string, permEnabled: boolean, access: React.ReactNode) => (
    <View key={key} style={styles.tableRow}>
      <View style={styles.colNum}>
        <Text style={styles.numText}>{index}</Text>
      </View>
      <View style={[styles.colModule, styles.moduleInfo]}>
        <View style={styles.moduleIconBox}>
          <ModuleIcon kind={moduleIconKind(module)} />
        </View>
        <View style={styles.moduleNameCol}>
          <Text style={styles.moduleName} numberOfLines={2}>
            {module}
          </Text>
          {badges}
        </View>
      </View>
      <View style={[styles.colPerm, styles.centerItems]}>
        <TouchableOpacity
          style={styles.permDropdown}
          onPress={() => setPermModule(module)}
          disabled={!permEnabled}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityState={{ disabled: !permEnabled }}
        >
          <Text style={styles.permText} numberOfLines={1}>
            {permLabel}
          </Text>
          <ChevronDownIcon size={12} color={adminColors.muted} />
        </TouchableOpacity>
      </View>
      <View style={[styles.colAccess, styles.centerItems]}>{access}</View>
    </View>
  );

  const rowBadges = (override: boolean, changed: boolean) =>
    override || changed ? (
      <View style={styles.badgeRow}>
        {override ? <StatusBadge label={t('staffAccounts.assign.override')} tone="warning" /> : null}
        {changed ? <StatusBadge label={t('staffAccounts.assign.unsaved')} tone="info" /> : null}
      </View>
    ) : null;

  const switchColors = { false: adminColors.border, true: adminColors.brand };

  const editRows = modules.map((mod) => {
    const granted = mod.rows.filter((r) => r.scope !== 'none').length;
    const switchDisabled = busy || (!mod.on && !mod.canTurnOn);
    return moduleRow(
      mod.module,
      mod.index,
      mod.module,
      rowBadges(mod.hasOverride, mod.changed),
      granted > 0 ? t('staffAccess.assign.codes', { count: String(granted) }) : dash,
      true,
      <Switch
        value={mod.on}
        disabled={switchDisabled}
        onValueChange={(on) => onModuleSwitch(mod, on)}
        trackColor={switchColors}
        thumbColor={adminColors.onBrand}
        accessibilityLabel={mod.module}
      />,
    );
  });

  const readRows = rows.map((row) => {
    const granted = row.grants.length > 0;
    return moduleRow(
      row.module,
      row.index,
      row.module,
      rowBadges(row.grants.some((g) => g.isOverride), false),
      granted ? t('staffAccess.assign.codes', { count: String(row.grants.length) }) : dash,
      granted,
      // Read-only here (locked role or no role.permission.edit): an indicator of the role's grants.
      <Switch value={granted} disabled trackColor={switchColors} thumbColor={adminColors.onBrand} />,
    );
  });

  const editSheetRow = (row: GrantRow, last: boolean) => {
    const on = row.scope !== 'none';
    const showChips = on && row.legalScopes.length > 1;
    return (
      <View key={row.code} style={[styles.menuItem, !last && styles.menuDivider]}>
        <View style={styles.grantHead}>
          <View style={styles.grantText}>
            <Text style={styles.menuText}>{row.description}</Text>
            <Text style={styles.menuMeta}>
              {t('staffAccess.assign.grantMeta', { code: row.code, scope: t(SCOPE_LABEL[row.scope]) })}
            </Text>
            <Text style={styles.menuMeta}>{t('staffAccounts.assign.defaultScope', { scope: t(SCOPE_LABEL[row.defaultScope]) })}</Text>
          </View>
          <Switch
            value={on}
            disabled={busy || (!on && row.onScope === null)}
            onValueChange={(next) => {
              const scope: GrantScope = next ? (row.onScope ?? 'none') : 'none';
              applyToDraft({ [row.code]: scope });
            }}
            trackColor={switchColors}
            thumbColor={adminColors.onBrand}
            accessibilityLabel={row.description}
          />
        </View>
        {rowBadges(row.isOverride, row.changed)}
        {showChips ? (
          <ChipGroup<NonNone>
            options={row.legalScopes}
            value={row.scope as NonNone}
            onChange={(scope) => applyToDraft({ [row.code]: scope })}
            labelOf={(scope) => t(SCOPE_LABEL[scope])}
          />
        ) : null}
        {row.blockedReason !== null ? <PermissionNote>{t(grantBlockKey(row.blockedReason))}</PermissionNote> : null}
      </View>
    );
  };

  const sheetEditModule = editing ? modules.find((m) => m.module === permModule) : undefined;
  const sheetReadRow = editing ? undefined : rows.find((r) => r.module === permModule);
  const note = readOnlyNote(mode, selected?.name ?? '');
  const violations = violationLines(writeError, list.roles);

  return (
    <WalletScreen title={t('staffAccess.assign.title')} onBack={onBack}>
      <ScrollView contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {label(t('staffAccess.assign.user'), true)}
        {select(
          selectedUser === undefined ? undefined : t('staffAccounts.assign.userOption', { name: selectedUser.name, role: selectedUser.roleName }),
          userState,
          userHint[userState],
          () => setSheet('user'),
        )}
        {userState === 'failed' ? <AdminErrorState error={admins.error} onRetry={admins.refresh} /> : null}

        {label(t('staffAccess.assign.role'), true)}
        {select(selected?.name, roleState, roleHint[roleState], () => setSheet('role'))}

        <View style={styles.moduleCard}>
          <View style={styles.moduleHeaderRow}>
            <View style={styles.moduleTitleRow}>
              <ModuleIcon kind="grid" />
              <Text style={styles.moduleSectionTitle}>
                {t('staffAccess.assign.modules')}{' '}
                <Text style={styles.moduleCount}>
                  {t('staffAccess.assign.moduleCount', { count: String(editing ? modules.length : rows.length) })}
                </Text>
              </Text>
            </View>
          </View>

          <View style={styles.tableHeadRow}>
            <Text style={[styles.thText, styles.colNum]}>{t('staffAccess.assign.col.num')}</Text>
            <Text style={[styles.thText, styles.colModule]}>{t('staffAccess.assign.col.module')}</Text>
            <Text style={[styles.thText, styles.colPerm, styles.center]}>{t('staffAccess.assign.col.permissions')}</Text>
            <Text style={[styles.thText, styles.colAccess, styles.center]}>{t('staffAccess.assign.col.access')}</Text>
          </View>

          {list.isLoading ? <AdminLoadingState /> : null}
          {list.error ? <AdminErrorState error={list.error} onRetry={list.refresh} /> : null}
          {editing ? editRows : readRows}
        </View>

        {editing && body !== null ? (
          <Text style={styles.selectHint}>{t('staffAccounts.assign.pendingCount', { count: String(body.grants.length) })}</Text>
        ) : null}

        {writeError !== null ? (
          <InfoNote tone="danger">
            {[
              t(grantWriteErrorKey(writeError)),
              ...violations.map((v) => t('staffAccounts.assign.violation', { permission: v.permission, reason: t(v.reasonKey) })),
            ].join('\n')}
          </InfoNote>
        ) : null}
        {notice !== null ? (
          <InfoNote tone="success">{t(notice === 'saved' ? 'staffAccounts.assign.savedNote' : 'staffAccounts.assign.resetNote')}</InfoNote>
        ) : null}

        <View style={styles.bottomRow}>
          <WalletButton flex label={t('staff.common.close')} variant="neutral" onPress={onBack} />
          {editing ? (
            <WalletButton
              flex
              label={t(save.isPending ? 'staffAccounts.assign.saving' : 'staffAccounts.assign.save')}
              onPress={onSave}
              disabled={body === null || busy}
            />
          ) : null}
        </View>
        {editing ? (
          <WalletButton
            label={t('staffAccounts.assign.reset')}
            variant="outline"
            onPress={onReset}
            disabled={busy || (selected?.overrides.length ?? 0) === 0}
          />
        ) : null}
        {note !== null ? <InfoNote>{note}</InfoNote> : null}
      </ScrollView>

      <OptionSheetModal
        visible={sheet === 'user'}
        title={t('staffAccess.assign.user')}
        rows={userOptions.map((u) => ({
          value: u.value,
          label: t('staffAccounts.assign.userOption', { name: u.name, role: u.roleName }),
          selected: u.selected,
          disabled: false,
        }))}
        onPick={(id) => {
          setUserId(id);
          const user = admins.items.find((a) => a.id === id);
          // The table then shows the picked user's own role and its grants.
          if (user !== undefined) setRoleCode(roleCodeForAdminUser(user, list.roles));
          setSheet(null);
        }}
        onClose={() => setSheet(null)}
      />

      <OptionSheetModal
        visible={sheet === 'role'}
        title={t('staffAccess.assign.role')}
        rows={roleRows}
        onPick={(code) => {
          setRoleCode(code);
          setSheet(null);
        }}
        onClose={() => setSheet(null)}
      />

      {/* Permissions list of the tapped module: every permission with its switch when
          editing, the role's grants otherwise. The backdrop is a sibling of the card (as
          OptionSheetModal), so the list scrolls instead of the backdrop taking the gesture. */}
      <Modal visible={permModule !== null} transparent animationType="fade" onRequestClose={() => setPermModule(null)}>
        <View style={styles.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPermModule(null)} accessibilityRole="button" accessibilityLabel={t('staff.common.close')} />
          <View style={styles.menu}>
            <View style={styles.menuHeader}>
              <Text style={styles.menuTitle} numberOfLines={2}>
                {t('staffAccounts.assign.grantsTitle', { module: permModule ?? '' })}
              </Text>
              <TouchableOpacity onPress={() => setPermModule(null)} accessibilityRole="button" accessibilityLabel={t('staff.common.close')}>
                <CloseIcon size={20} color={adminColors.muted} />
              </TouchableOpacity>
            </View>
            <ScrollView>
              {sheetEditModule !== undefined
                ? sheetEditModule.rows.map((row, i, all) => editSheetRow(row, i === all.length - 1))
                : (sheetReadRow?.grants ?? []).map((grant, i, all) => (
                    <View key={grant.code} style={[styles.menuItem, i < all.length - 1 && styles.menuDivider]}>
                      <Text style={styles.menuText}>{grant.description}</Text>
                      <Text style={styles.menuMeta}>
                        {t('staffAccess.assign.grantMeta', { code: grant.code, scope: t(SCOPE_LABEL[grant.scope]) })}
                      </Text>
                      {/* A read-only viewer still sees what an in-app override replaced. */}
                      {grant.isOverride ? (
                        <Text style={styles.menuMeta}>{t('staffAccounts.assign.defaultScope', { scope: t(SCOPE_LABEL[grant.defaultScope]) })}</Text>
                      ) : null}
                      {rowBadges(grant.isOverride, false)}
                    </View>
                  ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </WalletScreen>
  );
}

const DROPDOWN_HEIGHT = 44;
// The Module column takes all remaining width (flex: 1); the others stay compact so a
// module name keeps ~110dp+ on a 360dp phone and wraps at word boundaries.
const COL_NUM = 20;
const COL_PERM = 84;
const COL_ACCESS = 50;
const COL_MODULE_MIN = 96;
const MODULE_ICON_BOX = 26;
const MENU_WIDTH = 260;

const styles = StyleSheet.create({
  scrollPad: { paddingHorizontal: adminSpacing.lg, paddingTop: adminSpacing.lg, paddingBottom: adminSpacing.section },
  fieldLabel: { ...adminType.rowTitle, color: adminColors.ink, marginBottom: adminSpacing.xsSm, marginTop: adminSpacing.xsSm },
  asterisk: { color: adminColors.danger.text },
  dropdown: {
    height: DROPDOWN_HEIGHT,
    borderRadius: adminRadius.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: adminSpacing.md,
    marginBottom: adminSpacing.smMd,
  },
  dropdownDisabled: { backgroundColor: adminColors.canvas },
  dropdownText: { ...adminType.body, color: adminColors.ink, flex: 1 },
  dropdownMuted: { ...adminType.body, color: adminColors.muted, flex: 1 },
  selectHint: { ...adminType.rowMeta, color: adminColors.muted, marginBottom: adminSpacing.smMd },
  moduleCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.mdLg,
    marginTop: adminSpacing.xsSm,
    marginBottom: adminSpacing.lg,
    ...adminShadow.sm,
  },
  moduleHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: adminSpacing.md,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  moduleTitleRow: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.xsSm, flex: 1 },
  moduleSectionTitle: { ...adminType.sectionHead, color: adminColors.brandDeep },
  moduleCount: { ...adminType.rowMeta, color: adminColors.muted },
  tableHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: adminSpacing.smMd,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  thText: { ...adminType.caption, color: adminColors.brandDeep },
  center: { textAlign: 'center' },
  centerItems: { alignItems: 'center', justifyContent: 'center' },
  colNum: { width: COL_NUM },
  colModule: { flex: 1, minWidth: COL_MODULE_MIN },
  colPerm: { width: COL_PERM },
  colAccess: { width: COL_ACCESS },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: adminSpacing.smMd,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: adminColors.border,
  },
  numText: { ...adminType.rowTitle, color: adminColors.ink },
  moduleInfo: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.sm, marginRight: adminSpacing.xs },
  moduleIconBox: { width: MODULE_ICON_BOX, height: MODULE_ICON_BOX, alignItems: 'center', justifyContent: 'center' },
  moduleNameCol: { flex: 1, minWidth: 0, gap: adminSpacing.xs },
  moduleName: { ...adminType.rowTitle, color: adminColors.ink },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: adminSpacing.xs, marginTop: adminSpacing.xs },
  grantHead: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.sm },
  grantText: { flex: 1 },
  permDropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: adminSpacing.xs,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.xs,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.xs,
    width: '100%',
    backgroundColor: adminColors.card,
  },
  permText: { ...adminType.rowMeta, color: adminColors.ink, flexShrink: 1 },
  bottomRow: { flexDirection: 'row', gap: adminSpacing.md, marginTop: adminSpacing.sm, marginBottom: adminSpacing.md },
  overlay: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: adminSpacing.input,
  },
  menu: {
    width: MENU_WIDTH,
    maxHeight: '70%',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    overflow: 'hidden',
    ...adminShadow.lg,
  },
  menuHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: adminSpacing.sm,
    paddingVertical: adminSpacing.smMd,
    paddingHorizontal: adminSpacing.mdLg,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  menuTitle: { ...adminType.rowTitle, color: adminColors.ink, flex: 1 },
  menuItem: { paddingVertical: adminSpacing.smMd, paddingHorizontal: adminSpacing.mdLg },
  menuDivider: { borderBottomWidth: 1, borderBottomColor: adminColors.border },
  menuText: { ...adminType.body, color: adminColors.ink },
  menuMeta: { ...adminType.rowMeta, color: adminColors.muted, marginTop: adminSpacing.xs },
});
