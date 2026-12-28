/**
 * The Workforce & Staff views this part of the module renders, by URL view
 * (workforce.logic.ts WORKFORCE_VIEWS): the mobile StaffFlow Roles and AssignAccess routes. The
 * host (workforce.component.ts) looks a view up here and mounts it with ngComponentOutlet; each
 * view component reads its own query params (`role` for Assign & Access).
 */
import type { Type } from '@angular/core';
import { AssignAccessComponent } from './assign-access.component';
import { RolesListComponent } from './roles-list.component';
import type { WorkforceView } from './workforce.logic';

export const WORKFORCE_ROLES_VIEWS: Partial<Record<WorkforceView, Type<unknown>>> = {
  roles: RolesListComponent,
  'assign-access': AssignAccessComponent,
};
