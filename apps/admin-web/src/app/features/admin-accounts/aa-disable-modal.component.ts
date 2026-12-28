/**
 * Mobile DisableAccountModal (BR-110): the confirm step before POST /admin/accounts/{id}/disable,
 * shared by the directory row and the account detail. Takes an optional reason (1-500 chars) and
 * reports success only with the server's response: the status shown afterwards is the one the 200
 * returned, never a local flip. A 409 is the last active Super Admin and is said in those words.
 * The caller decides whether to offer it at all (accountActions); the server checks every rule.
 */
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { AdminAccountStatusDto } from './admin-accounts.api';
import { DISABLE_REASON_MAX, normalizeDisableReason } from './admin-accounts-flow.logic';
import { conflictAwareMessage } from './admin-accounts-governance.logic';
import { AdminAccountsService } from './admin-accounts.service';
import { AA_STRINGS, aat } from './admin-accounts.strings';

export interface DisableTarget {
  id: string;
  fullName: string;
}

@Component({
  selector: 'tohfa-aa-disable-modal',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', '../workforce/workforce-shared.css'],
  template: `
    @if (target) {
      <div class="wf-modal-backdrop" role="presentation" (click)="close()">
        <div class="wf-modal" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
          <div class="wf-modal-head">
            <h3>{{ title() }}</h3>
          </div>
          <div class="wf-modal-body">
            <p class="muted">{{ s['adminAccounts.disable.message'] }}</p>
            <label class="field">
              <span class="label">{{ s['adminAccounts.disable.reason.label'] }}</span>
              <textarea
                class="input"
                rows="3"
                [ngModel]="reason()"
                (ngModelChange)="reason.set($event)"
                [placeholder]="s['adminAccounts.disable.reason.placeholder']"
                [disabled]="sending()"
              ></textarea>
            </label>
            @if (!normalized().ok) {
              <p class="error-text">{{ tooLong }}</p>
            }
            @if (error()) {
              <div class="note danger" role="alert">
                <strong>{{ s['adminAccounts.disable.error.title'] }}</strong>
                <div>{{ error() }}</div>
              </div>
            }
          </div>
          <div class="wf-modal-foot">
            <button type="button" class="btn btn-outline" (click)="close()" [disabled]="sending()">
              {{ s['adminAccounts.action.cancel'] }}
            </button>
            <button type="button" class="btn btn-danger" (click)="confirm()" [disabled]="!normalized().ok || sending()">
              {{ sending() ? s['adminAccounts.disable.sending'] : s['adminAccounts.disable.confirm'] }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class AaDisableModalComponent {
  private readonly api = inject(AdminAccountsService);
  readonly s = AA_STRINGS;
  readonly tooLong = aat('adminAccounts.disable.reason.tooLong', { max: DISABLE_REASON_MAX });

  /** The account to disable; null keeps the modal closed. */
  @Input() target: DisableTarget | null = null;
  @Output() closed = new EventEmitter<void>();
  /** Fires only after the server answered 200, with what it returned. */
  @Output() done = new EventEmitter<AdminAccountStatusDto>();

  readonly reason = signal('');
  readonly sending = signal(false);
  readonly error = signal('');
  readonly normalized = () => normalizeDisableReason(this.reason());

  title(): string {
    return aat('adminAccounts.disable.title', { name: this.target?.fullName ?? '' });
  }

  close(): void {
    if (this.sending()) return;
    this.reason.set('');
    this.error.set('');
    this.closed.emit();
  }

  confirm(): void {
    const n = this.normalized();
    const target = this.target;
    if (target === null || !n.ok || this.sending()) return;
    this.sending.set(true);
    this.error.set('');
    this.api.disableAdminAccount(target.id, n.reason === undefined ? {} : { reason: n.reason }).subscribe({
      next: (result) => {
        this.sending.set(false);
        this.reason.set('');
        this.done.emit(result);
        this.closed.emit();
      },
      error: (err: unknown) => {
        this.sending.set(false);
        this.error.set(conflictAwareMessage(err, 'adminAccounts.disable.error.lastSuperAdmin'));
      },
    });
  }
}
