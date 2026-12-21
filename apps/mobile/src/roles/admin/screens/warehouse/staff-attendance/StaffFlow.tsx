/**
 * In-module navigator for the warehouse staff & attendance screens (design
 * module M14), live against /admin/warehouse-staff and /admin/staff-attendance.
 *
 *   Staff -> Staff Detail -> Edit Staff Profile (form / confirm / success)
 *                         -> Attendance History (this member)
 *         -> Add Staff (Edit Staff Profile in create mode)
 *   Staff -> Attendance -> Attendance Detail ({ staffId, date }) -> Attendance Correction
 *                       -> Attendance History -> Attendance Detail (a By Date row)
 *   Staff Detail -> Attendance Correction (this member, day picked there)
 *   Staff -> Roles -> Assign Access (that role);  Staff -> Assign Access
 *   Staff -> Add Staff: Create account when the viewer may create an admin
 *            login (POST /admin/accounts), else the Add Staff form
 *   Staff / Staff List -> Admin Account (an admin row of the merged list):
 *            the Admin Accounts module mounted at that account's detail
 *            (AdminAccountsFlow, so its edit / matrix / activity routes are
 *            reused, not copied); back at its detail returns here
 *
 * Gate (docs/rbac.json; BR-84, 2026-12-11: a Sub Warehouse Admin holds list_view,
 * attendance.view and attendance.mark for its own warehouse, not manage and not
 * attendance.correct, so it marks today only and cannot edit the roster):
 *   Staff, StaffDetail                         admin.staff.list_view
 *   EditStaffProfile                           admin.staff.manage
 *   Attendance, AttendanceDetail, History      admin.staff.attendance.view
 *   AttendanceCorrection                       admin.staff.attendance.mark
 *   Roles, AssignAccess                        role.definition.view
 *   CreateStaffAccount                         admin.staff.manage or any admin.<role>.create
 *   AdminAccount                               admin.staff.list_view or role.definition.view
 * navigate() refuses a route without its code and each screen renders a
 * not-available note if opened directly; the server enforces all of it again.
 *
 * `onAssignDelivery` is accepted for host compatibility but unused: the staff
 * record has no driver type and no delivery assignment exists in the API.
 */
import React, { useEffect, useState } from 'react';
import { useFlowBack } from '../useFlowBack';
import { AdminAccountsFlow } from '../../dashboard/admin-accounts/AdminAccountsFlow';

import { canCreateAdminLogin } from './accessMappers';
import { AssignAccessScreen } from './AssignAccessScreen';
import { AttendanceCorrectionScreen } from './AttendanceCorrectionScreen';
import { AttendanceDetailScreen } from './AttendanceDetailScreen';
import { AttendanceHistoryScreen } from './AttendanceHistoryScreen';
import { AttendanceScreen } from './AttendanceScreen';
import { EditStaffProfileScreen } from './EditStaffProfileScreen';
import { StaffDetailScreen } from './StaffDetailScreen';
import { CreateStaffAccountScreen } from './CreateStaffAccountScreen';
import { canOpenStaffRoute } from './mappers';
import { RolesScreen } from './RolesScreen';
import { StaffScreen } from './StaffScreen';
import { StaffListScreen } from './StaffListScreen';
import type { PermissionCheck, StaffMember, StaffRoute, StaffRouteParams, WarehouseScope, WarehouseTab } from './types';

interface StaffStackEntry {
  screen: StaffRoute;
  params?: StaffRouteParams | undefined;
}

export { canOpenStaffRoute };

export interface StaffFlowProps {
  scope: WarehouseScope;
  can: PermissionCheck;
  initialScreen?: StaffRoute | undefined;
  initialParams?: StaffRouteParams | undefined;
  /** Leave the module (pressed back on its first screen). */
  onBack: () => void;
  onTabChange?: ((tab: WarehouseTab) => void) | undefined;
  /** Unused (no delivery assignment in the API); kept so existing hosts still compile. */
  onAssignDelivery?: ((driver?: StaffMember) => void) | undefined;
  /** The caller's role string, e.g. 'SUPER_ADMIN'. Used to route SA directly to correction. */
  role?: string | undefined;
}

export function StaffFlow({
  scope,
  can,
  initialScreen = 'Staff',
  initialParams,
  onBack,
  onTabChange,
  role,
}: StaffFlowProps) {
  const [stack, setStack] = useState<StaffStackEntry[]>(() => [{ screen: initialScreen, params: initialParams }]);

  // A host that re-targets the open module restarts the stack, as the other
  // area flows do. Keyed on the param values, not the object, so a host that
  // builds the params inline does not reset it on every render.
  const presetKey = `${initialParams?.staff?.id ?? ''}|${initialParams?.record?.staffId ?? ''}|${initialParams?.record?.date ?? ''}|${initialParams?.attendanceFilter ?? ''}|${initialParams?.historyStaffId ?? ''}`;
  useEffect(() => {
    setStack([{ screen: initialScreen, params: initialParams }]);
    // initialParams is read through presetKey on purpose (see above).
  }, [initialScreen, presetKey]);

  const current = stack[stack.length - 1] ?? { screen: initialScreen, params: initialParams };
  const params: StaffRouteParams = current.params ?? {};

  const navigate = (screen: StaffRoute, nextParams?: StaffRouteParams) => {
    if (!canOpenStaffRoute(screen, can)) return;
    setStack((prev) => [...prev, { screen, params: nextParams }]);
  };
  const back = () => {
    if (stack.length > 1) setStack((prev) => prev.slice(0, -1));
    else onBack();
  };

  // Hardware back pops this flow's stack; at its root the host's listener handles it.
  useFlowBack(() => {
    // The mounted Admin Accounts module owns back while it is open (ownsHardwareBack).
    if (current.screen === 'AdminAccount') return false;
    if (stack.length <= 1) return false;
    back();
    return true;
  });
  /** Success "Back to Staff List": drop the edit and detail entries. */
  const backToStaffList = () => {
    const index = stack.map((e) => e.screen).lastIndexOf('Staff');
    if (index >= 0) setStack((prev) => prev.slice(0, index + 1));
    else onBack();
  };

  const common = { scope, can, onBack: back, onTabChange };

  switch (current.screen) {
    case 'Staff':
      return (
        <StaffScreen
          {...common}
          onSelectStaff={(staff) => navigate('StaffDetail', { staff })}
          onSelectAdmin={(admin) => navigate('AdminAccount', { admin })}
          onAddStaff={() => navigate(canCreateAdminLogin(can) ? 'CreateStaffAccount' : 'EditStaffProfile', {})}
          onNavigateToRoles={() => navigate('Roles')}
          onNavigateToAssignAccess={() => navigate('AssignAccess')}
          onNavigateToAttendance={() => navigate('Attendance', { attendanceFilter: 'All' })}
          onNavigateToHistory={() => navigate('AttendanceHistory')}
          onNavigateToStaffList={() => navigate('StaffList')}
        />
      );
    case 'StaffList':
      return (
        <StaffListScreen
          {...common}
          onSelectStaff={(staff) => navigate('StaffDetail', { staff })}
          onSelectAdmin={(admin) => navigate('AdminAccount', { admin })}
          onCreateAccount={canCreateAdminLogin(can) ? () => navigate('CreateStaffAccount') : undefined}
        />
      );
    case 'StaffDetail':
      return (
        <StaffDetailScreen
          {...common}
          staff={params.staff}
          onEditProfile={(staff) => navigate('EditStaffProfile', { staff })}
          onViewAttendanceHistory={(staff) => navigate('AttendanceHistory', { historyStaffId: staff.id, historyStaffName: staff.name })}
          onCorrectAttendance={(staff) => navigate('AttendanceCorrection', { staff })}
        />
      );
    case 'EditStaffProfile':
      return <EditStaffProfileScreen {...common} staff={params.staff} onSave={backToStaffList} />;
    case 'Attendance':
      return (
        <AttendanceScreen
          {...common}
          role={role}
          initialFilter={params.attendanceFilter}
          onSelectRecord={(record) => navigate('AttendanceDetail', { record })}
          onNavigateToHistory={() => navigate('AttendanceHistory')}
          onNavigateToCorrection={(record) => navigate('AttendanceCorrection', { record })}
        />
      );
    case 'AttendanceDetail':
      return (
        <AttendanceDetailScreen
          {...common}
          record={params.record}
          onOpenCorrection={(record) => navigate('AttendanceCorrection', { record })}
        />
      );
    case 'AttendanceCorrection':
      return <AttendanceCorrectionScreen {...common} record={params.record} staff={params.staff} onSuccess={back} />;
    case 'Roles':
      return <RolesScreen {...common} onSelectRole={(roleCode) => navigate('AssignAccess', { roleCode })} />;
    case 'AssignAccess':
      return <AssignAccessScreen {...common} initialRoleCode={params.roleCode} />;
    case 'CreateStaffAccount':
      return <CreateStaffAccountScreen {...common} onSave={backToStaffList} />;
    case 'AttendanceHistory':
      return (
        <AttendanceHistoryScreen
          {...common}
          staffId={params.historyStaffId}
          staffName={params.historyStaffName}
          onSelectRecord={(record) => navigate('AttendanceDetail', { record })}
          onNavigateToToday={() => {
            // Back to the overview when History was opened from it; otherwise open it.
            const prev = stack[stack.length - 2];
            if (prev?.screen === 'Attendance') back();
            else navigate('Attendance', { attendanceFilter: 'All' });
          }}
        />
      );
    case 'AdminAccount':
      return (
        <AdminAccountsFlow can={can} initialScreen="detail" initialAdmin={params.admin} onBack={back} ownsHardwareBack />
      );
    default:
      return null;
  }
}
