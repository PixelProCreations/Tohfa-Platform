/**
 * Staff Roster & Account Views registry (`hub`, `list`, `detail`, `edit`, `create`).
 */
import type { Type } from '@angular/core';
import { WorkforceCreateAccountComponent } from './workforce-create-account.component';
import { WorkforceStaffDetailComponent } from './workforce-staff-detail.component';
import { WorkforceStaffEditComponent } from './workforce-staff-edit.component';
import { WorkforceStaffHubComponent } from './workforce-staff-hub.component';
import { WorkforceStaffListComponent } from './workforce-staff-list.component';
import type { WorkforceView } from './workforce.logic';

export type StaffViewKey = Extract<WorkforceView, 'hub' | 'list' | 'detail' | 'edit' | 'create'>;

export const WORKFORCE_STAFF_VIEWS: Partial<Record<StaffViewKey, Type<unknown>>> = {
  hub: WorkforceStaffHubComponent,
  list: WorkforceStaffListComponent,
  detail: WorkforceStaffDetailComponent,
  edit: WorkforceStaffEditComponent,
  create: WorkforceCreateAccountComponent,
};
