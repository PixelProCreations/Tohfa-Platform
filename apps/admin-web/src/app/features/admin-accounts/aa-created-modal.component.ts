/**
 * Mobile CreateAdminAccountScreen "Created" modal: opens only from a real 201. BR-112: no
 * credential exists, so none is shown — only the sign-in mobile that was just typed and the admin
 * code the server generated. "Done & Return" goes back to the directory (mobile toDirectory).
 */
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { nationalDigits } from './admin-accounts.api';
import { roleLabelKey, type CreateRoleKey } from './admin-accounts.logic';
import { AA_STRINGS, aat } from './admin-accounts.strings';

export interface CreatedAccount {
  userId: string;
  adminCode: string;
  fullName: string;
  role: CreateRoleKey;
  /** E.164, as sent. */
  mobile: string;
}

/** The dialling prefix drawn beside the number (mobile MOBILE_COUNTRY_CODE). */
const MOBILE_COUNTRY_CODE = '+91';

@Component({
  selector: 'tohfa-aa-created-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', '../workforce/workforce-shared.css', './admin-accounts.css'],
  template: `
    @if (created) {
      <div class="wf-modal-backdrop" role="presentation">
        <div class="wf-modal" role="dialog" aria-modal="true">
          <div class="wf-modal-head">
            <h3>{{ s['adminAccountCreate.created.title'] }}</h3>
          </div>
          <div class="wf-modal-body">
            <p class="muted">{{ subtitle() }}</p>
            <div class="kv"><span class="kv-label">{{ s['adminAccountCreate.created.mobile'] }}</span><span class="kv-value">{{ mobile() }}</span></div>
            <div class="kv"><span class="kv-label">{{ s['adminAccount.created.adminCode'] }}</span><span class="kv-value">{{ created.adminCode }}</span></div>
            <p class="note">{{ s['adminAccount.created.notice'] }}</p>
            <p class="note ok">{{ s['adminAccountCreate.created.activeNote'] }}</p>
          </div>
          <div class="wf-modal-foot">
            <button type="button" class="btn btn-primary" (click)="done.emit()">{{ s['adminAccountCreate.created.done'] }}</button>
          </div>
        </div>
      </div>
    }
  `,
})
export class AaCreatedModalComponent {
  readonly s = AA_STRINGS;
  @Input() created: CreatedAccount | null = null;
  @Output() done = new EventEmitter<void>();

  subtitle(): string {
    const c = this.created;
    return aat('adminAccount.created.subtitle', { name: c?.fullName ?? '', role: c === null ? '' : this.s[roleLabelKey(c.role)] });
  }

  mobile(): string {
    return `${MOBILE_COUNTRY_CODE} ${nationalDigits(this.created?.mobile ?? '')}`;
  }
}
