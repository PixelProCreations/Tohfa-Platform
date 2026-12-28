/**
 * The attendance views of Workforce & Staff, by URL view (workforce.logic.ts WORKFORCE_VIEWS). The
 * host (workforce.component.ts) looks a view up here and mounts it with ngComponentOutlet; each view
 * reads its own query params. Mobile StaffFlow routes -> views:
 *   Attendance -> attendance, AttendanceDetail -> attendance-detail,
 *   AttendanceCorrection -> correction, AttendanceHistory -> history.
 */
import type { Type } from '@angular/core';
import { AttendanceCorrectionComponent } from './attendance-correction.component';
import { AttendanceDetailComponent } from './attendance-detail.component';
import { AttendanceHistoryComponent } from './attendance-history.component';
import { AttendanceOverviewComponent } from './attendance-overview.component';
import type { WorkforceView } from './workforce.logic';

export const WORKFORCE_ATTENDANCE_VIEWS: Partial<Record<WorkforceView, Type<unknown>>> = {
  attendance: AttendanceOverviewComponent,
  'attendance-detail': AttendanceDetailComponent,
  correction: AttendanceCorrectionComponent,
  history: AttendanceHistoryComponent,
};
