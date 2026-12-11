/**
 * What the BR-110 disable decision needs besides `can`: the signed-in admin
 * (GET /auth/me: id and role codes) and the server's role definitions
 * (GET /roles, only fetched with role.definition.view). Both are undefined /
 * empty while loading, which adminAccountsModel.disableDecision treats as
 * "do not offer" (fail closed).
 */
import { useMemo } from 'react';

import { useMyAdminAccount } from '../../../api/profileHooks';
import type { Can } from '../../../permissions/can';
import { useRoleDefinitions } from '../../warehouse/staff-attendance/useStaffData';
import { ADMIN_ACCOUNT_CODES, type RoleDefinitionLike } from './adminAccountsModel';
import type { ActorLike } from './adminAccountsFlowModel';

export interface AccountActor {
  me: ActorLike | undefined;
  roles: readonly RoleDefinitionLike[];
  rolesLoading: boolean;
  rolesAvailable: boolean;
}

export function useAccountActor(can: Can): AccountActor {
  const rolesAvailable = can(ADMIN_ACCOUNT_CODES.roleView);
  const { account } = useMyAdminAccount();
  const { roles, isLoading } = useRoleDefinitions(rolesAvailable);
  const me = useMemo<ActorLike | undefined>(
    () => (account === undefined ? undefined : { id: account.id, roles: (account.roles ?? []).map((r) => r.code) }),
    [account],
  );
  return { me, roles, rolesLoading: isLoading, rolesAvailable };
}
