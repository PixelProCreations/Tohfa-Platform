/**
 * Workforce & Staff host (`/workforce?view=…`): the Super Admin mobile StaffFlow
 * (origin/Dev apps/mobile/src/roles/admin/screens/warehouse/staff-attendance/StaffFlow.tsx), the
 * More > PEOPLE > "Staff & Admin Accounts" row, live against /admin/warehouse-staff,
 * /admin/staff-attendance, /roles and /admin/accounts.
 *
 * The host only picks the view: it parses `view`, refuses one the caller's docs/rbac.json codes do
 * not open (mobile canOpenStaffRoute -> the not-available note, no request sent), and mounts the
 * component registered for it in the three view registries. Every view reads its own params.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { WORKFORCE_ATTENDANCE_VIEWS } from './workforce-attendance.views';
import { WorkforceNotAvailableComponent } from './workforce-not-available.component';
import { WORKFORCE_ROLES_VIEWS } from './workforce-roles.views';
import { WORKFORCE_STAFF_VIEWS } from './workforce-staff.views';
import { canOpenWorkforceView, parseWorkforceView } from './workforce.logic';

const VIEWS = { ...WORKFORCE_STAFF_VIEWS, ...WORKFORCE_ATTENDANCE_VIEWS, ...WORKFORCE_ROLES_VIEWS };

@Component({
  selector: 'tohfa-workforce',
  standalone: true,
  imports: [CommonModule, WorkforceNotAvailableComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *ngIf="allowed() && component() as c; else denied">
      <ng-container *ngComponentOutlet="c"></ng-container>
    </ng-container>
    <ng-template #denied><tohfa-wf-not-available></tohfa-wf-not-available></ng-template>
  `,
})
export class WorkforceComponent {
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);

  readonly view = toSignal(this.route.queryParamMap.pipe(map((p) => parseWorkforceView(p.get('view')))), {
    initialValue: parseWorkforceView(this.route.snapshot.queryParamMap.get('view')),
  });
  readonly allowed = computed(() => canOpenWorkforceView(this.view(), (code) => this.rbac.can(code)));
  readonly component = computed(() => VIEWS[this.view()] ?? null);
}
