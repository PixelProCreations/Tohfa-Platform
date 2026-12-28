/**
 * Admin Accounts host (`/admin-accounts?view=…`): the Super Admin mobile AdminAccountsFlow
 * (origin/Dev apps/mobile/src/roles/admin/screens/dashboard/admin-accounts/AdminAccountsFlow.tsx),
 * live against /admin/accounts, /admin/sub-warehouse-admins, /admin/promotions, /admin/audit-log,
 * /roles, /auth/me and /admin/zones.
 *
 *   directory (default) -> detail (&id=) -> edit (&id=, a Farmer Admin's zones)
 *                                        -> activity (&adminId=, filtered to that admin)
 *                                        -> matrix
 *                       -> create, matrix, activity (all rows), requests
 *
 * The host only picks the view: it parses `view`, refuses one the caller's docs/rbac.json codes do
 * not open (canOpenAdminAccountsRoute -> mobile's "Not available" note, no request sent), and a
 * detail/edit without an id gets the same note (mobile: no admin). Each view reads its own params
 * and reacts to changes. The server enforces all of it again.
 */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { canOpenAdminAccountsRoute, parseAdminAccountsView, viewNeedsId } from './admin-accounts-flow.logic';
import { AaActivityComponent } from './aa-activity.component';
import { AaCreateComponent } from './aa-create.component';
import { AaDetailComponent } from './aa-detail.component';
import { AaDirectoryComponent } from './aa-directory.component';
import { AaEditComponent } from './aa-edit.component';
import { AaMatrixComponent } from './aa-matrix.component';
import { AaNotAvailableComponent } from './aa-not-available.component';
import { AaRequestsComponent } from './aa-requests.component';

@Component({
  selector: 'tohfa-admin-accounts',
  standalone: true,
  imports: [
    AaNotAvailableComponent,
    AaDirectoryComponent,
    AaDetailComponent,
    AaCreateComponent,
    AaEditComponent,
    AaMatrixComponent,
    AaActivityComponent,
    AaRequestsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!allowed()) {
      <tohfa-aa-not-available [showBack]="view() !== 'directory'"></tohfa-aa-not-available>
    } @else {
      @switch (view()) {
        @case ('directory') { <tohfa-aa-directory></tohfa-aa-directory> }
        @case ('detail') { <tohfa-aa-detail></tohfa-aa-detail> }
        @case ('create') { <tohfa-aa-create></tohfa-aa-create> }
        @case ('edit') { <tohfa-aa-edit></tohfa-aa-edit> }
        @case ('matrix') { <tohfa-aa-matrix></tohfa-aa-matrix> }
        @case ('activity') { <tohfa-aa-activity></tohfa-aa-activity> }
        @case ('requests') { <tohfa-aa-requests></tohfa-aa-requests> }
      }
    }
  `,
})
export class AdminAccountsComponent {
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);

  private readonly params = toSignal(this.route.queryParamMap.pipe(map((p) => ({ view: parseAdminAccountsView(p.get('view')), id: p.get('id') }))), {
    initialValue: {
      view: parseAdminAccountsView(this.route.snapshot.queryParamMap.get('view')),
      id: this.route.snapshot.queryParamMap.get('id'),
    },
  });

  readonly view = computed(() => this.params().view);
  readonly allowed = computed(() => {
    const { view, id } = this.params();
    if (!canOpenAdminAccountsRoute(view, (code) => this.rbac.can(code))) return false;
    return !viewNeedsId(view) || (id !== null && id.trim() !== '');
  });
}
