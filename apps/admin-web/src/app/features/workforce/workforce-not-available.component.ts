/**
 * Mobile StaffFlow's not-available note: a view the caller lacks the docs/rbac.json code for shows
 * this instead of a screen that would 403, and sends no request. The server enforces it again.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input, inject } from '@angular/core';
import { WorkforceNav } from './workforce.nav';
import { WORKFORCE_STRINGS } from './workforce.strings';

@Component({
  selector: 'tohfa-wf-not-available',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css'],
  template: `
    <div class="wf-back-row">
      <button type="button" class="btn btn-outline btn-sm" (click)="nav.back()">
        <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
        {{ s['workforce.back'] }}
      </button>
    </div>
    <div class="state" role="status">
      <span class="material-symbols-outlined wf-state-icon" aria-hidden="true">lock</span>
      <p class="state-title">{{ s['staff.denied.title'] }}</p>
      <p class="state-subtitle">{{ message || s['staff.denied.screen'] }}</p>
    </div>
  `,
})
export class WorkforceNotAvailableComponent {
  readonly nav = inject(WorkforceNav);
  readonly s = WORKFORCE_STRINGS;
  @Input() message = '';
}
