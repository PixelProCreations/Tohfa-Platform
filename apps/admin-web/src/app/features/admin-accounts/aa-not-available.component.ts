/**
 * Mobile AdminAccountsFlow NotAvailable: a view the caller's docs/rbac.json codes do not open (or a
 * detail/edit without a target) shows this note and sends no request. The server enforces it again.
 * `title` / `message` default to adminAccounts.flow.unavailable.*; a view passes its own mobile pair.
 */
import { ChangeDetectionStrategy, Component, Input, inject } from '@angular/core';
import { AdminAccountsNav } from './admin-accounts.nav';
import { AA_STRINGS } from './admin-accounts.strings';

@Component({
  selector: 'tohfa-aa-not-available',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', '../workforce/workforce-shared.css'],
  template: `
    @if (showBack) {
      <div class="wf-back-row">
        <button type="button" class="btn btn-outline btn-sm" (click)="nav.back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          {{ s['adminAccounts.back'] }}
        </button>
      </div>
    }
    <div class="state" role="status">
      <span class="material-symbols-outlined wf-state-icon" aria-hidden="true">lock</span>
      <p class="state-title">{{ title || s['adminAccounts.flow.unavailable.title'] }}</p>
      <p class="state-subtitle">{{ message || s['adminAccounts.flow.unavailable.message'] }}</p>
    </div>
  `,
})
export class AaNotAvailableComponent {
  readonly nav = inject(AdminAccountsNav);
  readonly s = AA_STRINGS;
  @Input() title = '';
  @Input() message = '';
  @Input() showBack = true;
}
