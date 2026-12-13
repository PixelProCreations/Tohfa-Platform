/**
 * Staff & Admin Accounts module navigator, mounted by every admin login that
 * may read the directory (Super, TOHFA, Farmer, Main and Sub Warehouse Admin).
 *
 *   Directory -> Detail -> Edit zones (CreateAdminAccountScreen, edit mode)
 *                       -> Activity (filtered to that admin)
 *                       -> Matrix
 *             -> Create (CreateAdminAccountScreen)
 *             -> Matrix / Activity (all rows) / Requests
 *
 * navigate() refuses a route the caller's codes do not open
 * (canOpenAdminAccountsRoute), and a host that opens the module at such a
 * route gets a not-available note instead of a screen that would 403. The
 * server enforces all of it again. After a create or a zone edit the stack
 * returns to the directory; the screens invalidate the module's queries.
 *
 * Hardware back pops this stack; at its root the host's listener handles it,
 * unless the host passes `ownsHardwareBack` (a host flow that mounts this one
 * as one of its routes, e.g. StaffFlow's admin row): then back at the root
 * calls onBack, so the press never falls through past the host flow.
 *
 * `initialAdmin` opens the module straight at that account's detail (the
 * merged Staff list's admin row). After a zone edit it returns to that detail.
 */
import React, { useEffect, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from '@tohfa/mobile-ui';

import { t } from '../../../i18n';
import type { Can } from '../../../permissions/can';
import { adminColors, adminRadius, adminSpacing } from '../../../theme';
import { AdminEmptyState } from '../../warehouse/shared/AsyncStates';
import { useFlowBack } from '../../warehouse/useFlowBack';
import { AdminActivityLogsScreen } from '../AdminActivityLogsScreen';
import { AdminDetailProfileScreen } from '../AdminDetailProfileScreen';
import { AdminPermissionsMatrixScreen } from '../AdminPermissionsMatrixScreen';
import { AdminRequestsApprovalScreen } from '../AdminRequestsApprovalScreen';
import { AdminBackChevronIcon, CreateAdminAccountScreen, type AdminAccountData } from '../CreateAdminAccountScreen';
import { ManageAdminsScreen } from '../ManageAdminsScreen';
import { accountActions, canOpenAdminAccountsRoute, type AdminAccountsEntry, type AdminAccountsRoute } from './adminAccountsFlowModel';
import { useAccountActor } from './useAccountActor';

export { canOpenAdminAccountsRoute };

interface StackEntry {
  screen: AdminAccountsRoute;
  admin?: AdminAccountData | undefined;
  adminId?: string | undefined;
}

export interface AdminAccountsFlowProps {
  can: Can;
  /** Leave the module (back on its first screen). */
  onBack: () => void;
  initialScreen?: AdminAccountsEntry | undefined;
  /** With initialScreen 'detail': the account to open (a row tapped outside this module). */
  initialAdmin?: AdminAccountData | undefined;
  /** Handle hardware back at the root too (call onBack) instead of letting it fall through. */
  ownsHardwareBack?: boolean | undefined;
}

export function AdminAccountsFlow({ can, onBack, initialScreen = 'directory', initialAdmin, ownsHardwareBack = false }: AdminAccountsFlowProps) {
  const [stack, setStack] = useState<StackEntry[]>(() => [{ screen: initialScreen, admin: initialAdmin }]);

  // A host that re-targets the open module restarts the stack (keyed on the account id, not the object).
  const initialAdminId = initialAdmin?.id;
  useEffect(() => {
    setStack([{ screen: initialScreen, admin: initialAdmin }]);
    // initialAdmin is read through initialAdminId on purpose (see above).
  }, [initialScreen, initialAdminId]);

  const current = stack[stack.length - 1] ?? { screen: initialScreen };

  const navigate = (entry: StackEntry) => {
    if (!canOpenAdminAccountsRoute(entry.screen, can)) return;
    setStack((prev) => [...prev, entry]);
  };
  const back = () => {
    if (stack.length > 1) setStack((prev) => prev.slice(0, -1));
    else onBack();
  };
  /** After a write: back to the directory (or out, if the module was opened without one). */
  const toDirectory = () => {
    const index = stack.map((e) => e.screen).lastIndexOf('directory');
    if (index >= 0) setStack((prev) => prev.slice(0, index + 1));
    else if (initialAdmin !== undefined) setStack((prev) => prev.slice(0, 1));
    else if (canOpenAdminAccountsRoute('directory', can)) setStack([{ screen: 'directory' }]);
    else onBack();
  };

  useFlowBack(() => {
    if (stack.length <= 1) {
      if (!ownsHardwareBack) return false;
      onBack();
      return true;
    }
    back();
    return true;
  });

  if (!canOpenAdminAccountsRoute(current.screen, can)) {
    return <NotAvailable onBack={back} />;
  }

  switch (current.screen) {
    case 'directory':
      return (
        <ManageAdminsScreen
          can={can}
          onBack={back}
          onCreateNew={() => navigate({ screen: 'create' })}
          onEditAdmin={(admin) => navigate({ screen: 'edit', admin })}
          onViewAdminDetail={(admin) => navigate({ screen: 'detail', admin })}
          onViewPermissionsMatrix={() => navigate({ screen: 'matrix' })}
          onViewActivityLogs={() => navigate({ screen: 'activity' })}
          onViewRequests={() => navigate({ screen: 'requests' })}
        />
      );
    case 'detail':
      if (current.admin === undefined) return <NotAvailable onBack={back} />;
      return (
        <AdminDetailProfileScreen
          admin={current.admin}
          can={can}
          onBack={back}
          onEdit={(admin) => navigate({ screen: 'edit', admin })}
          onViewPermissionsMatrix={() => navigate({ screen: 'matrix' })}
          onViewActivityLogs={(adminId) => navigate({ screen: 'activity', adminId })}
        />
      );
    case 'create':
      return <CreateAdminAccountScreen can={can} onBack={back} onSuccess={toDirectory} onViewDirectory={toDirectory} />;
    case 'edit':
      if (current.admin === undefined) return <NotAvailable onBack={back} />;
      return <EditAdminRoute admin={current.admin} can={can} onBack={back} onDone={toDirectory} />;
    case 'matrix':
      return <AdminPermissionsMatrixScreen can={can} onBack={back} />;
    case 'activity':
      return <AdminActivityLogsScreen can={can} adminId={current.adminId} onBack={back} />;
    case 'requests':
      return <AdminRequestsApprovalScreen can={can} onBack={back} />;
  }
}

/**
 * The edit screen needs the BR-110 decision for its Disable action, which
 * needs /auth/me and GET /roles; loaded here so the other routes don't.
 */
function EditAdminRoute({ admin, can, onBack, onDone }: { admin: AdminAccountData; can: Can; onBack: () => void; onDone: () => void }) {
  const { me, roles } = useAccountActor(can);
  const canDisableTarget = accountActions({ can, me, roles, target: admin }).disable;
  return (
    <CreateAdminAccountScreen
      initialData={admin}
      can={can}
      canDisableTarget={canDisableTarget}
      onBack={onBack}
      onSuccess={onDone}
      onViewDirectory={onDone}
    />
  );
}

function NotAvailable({ onBack }: { onBack: () => void }) {
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={t('adminAccounts.back')}
        >
          <AdminBackChevronIcon />
        </TouchableOpacity>
      </View>
      <AdminEmptyState
        variant="screen"
        title={t('adminAccounts.flow.unavailable.title')}
        subtitle={t('adminAccounts.flow.unavailable.message')}
      />
    </SafeAreaView>
  );
}

const ICON_BUTTON = adminSpacing.xl + adminSpacing.md;

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: adminColors.canvas },
  header: { paddingHorizontal: adminSpacing.lg, paddingVertical: adminSpacing.md },
  backButton: {
    width: ICON_BUTTON,
    height: ICON_BUTTON,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: adminColors.border,
  },
});
