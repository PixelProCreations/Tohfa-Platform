/**
 * Change Password, in the two forms mobile draws:
 *   variant "settings" — SettingsScreen's inline form (hub row and Security's Password row):
 *                        labelled inputs with placeholders; an invalid form is a "Check the
 *                        password" notice.
 *   variant "profile"  — AdminProfileScreen's change_password view: the requirement tick and the
 *                        error under the form.
 * Both POST /auth/me/change-password (auth.password.change_own). The only rule the server applies
 * is the 10..128 length (docs/openapi.yaml); the form checks nothing else. Success revokes EVERY
 * session of the account, this one included, so the page clears its tokens and goes to login.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { errorMessage } from '../customers/customers.logic';
import {
  NEW_PASSWORD_MAX_LENGTH,
  NEW_PASSWORD_MIN_LENGTH,
  isCurrentPasswordWrong,
  newPasswordLengthOk,
  passwordErrorText,
  passwordFormErrorKey,
} from './settings.logic';
import { SettingsService } from './settings.service';
import { SettingsStore } from './settings.store';
import { SETTINGS_STRINGS, st } from './settings.strings';

@Component({
  selector: 'tohfa-settings-password',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./settings-shared.css'],
  styles: [
    `
      .req {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        color: var(--tohfa-slate);
        font-size: var(--fs-dense);
        margin: 0;
      }
      .req.met {
        color: var(--ok);
        font-weight: var(--fw-semi);
      }
    `,
  ],
  template: `
    <ng-container *ngIf="variant === 'settings'; else profileForm">
      <form (ngSubmit)="submit()">
        <div class="grid-2">
          <section class="st-panel">
            <div class="st-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">key</span>{{ s['settings.changePassword.subtitle'] }}</h2>
            </div>
            <div class="st-panel-body">
              <div class="field">
                <label class="label" for="cp-current">{{ s['settings.changePassword.current'] }}</label>
                <input id="cp-current" name="current" type="password" autocomplete="current-password" class="input" [(ngModel)]="current" [placeholder]="s['settings.changePassword.placeholder.current']" [disabled]="pending()" />
              </div>
              <div class="field">
                <label class="label" for="cp-new">{{ s['settings.changePassword.new'] }}</label>
                <input id="cp-new" name="next" type="password" autocomplete="new-password" class="input" [ngModel]="next" (ngModelChange)="next = $event; nextValue.set($event)" [placeholder]="newPlaceholder" [disabled]="pending()" />
              </div>
              <div class="field" style="margin-bottom: 0;">
                <label class="label" for="cp-confirm">{{ s['settings.changePassword.confirm'] }}</label>
                <input id="cp-confirm" name="confirm" type="password" autocomplete="new-password" class="input" [(ngModel)]="confirm" [placeholder]="s['settings.changePassword.placeholder.confirm']" [disabled]="pending()" />
              </div>
              <p *ngIf="serverError()" class="note danger" role="alert">{{ serverError() }}</p>
            </div>
          </section>

          <section class="st-panel">
            <div class="st-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">verified_user</span>{{ s['adminProfile.password.requirements'] }}</h2>
            </div>
            <div class="st-panel-body">
              <p class="req" [class.met]="lengthMet()">
                <span class="material-symbols-outlined" aria-hidden="true">{{ lengthMet() ? 'check_circle' : 'radio_button_unchecked' }}</span>
                {{ rule }}
              </p>
              <p class="note">{{ s['profile.password.signOutNote'] }}</p>
            </div>
          </section>
        </div>

        <div class="st-footer-bar end">
          <button type="button" class="btn btn-outline" [disabled]="pending()" (click)="store.back()">{{ s['settings.changePassword.cancel'] }}</button>
          <button type="submit" class="btn btn-primary" [disabled]="pending()">
            {{ pending() ? s['profile.password.updating'] : s['settings.changePassword.update'] }}
          </button>
        </div>
      </form>
    </ng-container>

    <ng-template #profileForm>
      <form (ngSubmit)="submit()">
        <div class="grid-2">
          <section class="st-panel">
            <div class="st-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">key</span>{{ s['adminProfile.security.section'] }}</h2>
            </div>
            <div class="st-panel-body">
              <div class="field">
                <label class="label" for="pp-current">{{ s['adminProfile.password.current'] }}</label>
                <input id="pp-current" name="current" type="password" autocomplete="current-password" class="input" [(ngModel)]="current" [disabled]="pending()" />
              </div>
              <div class="field">
                <label class="label" for="pp-new">{{ s['adminProfile.password.new'] }}</label>
                <input id="pp-new" name="next" type="password" autocomplete="new-password" class="input" [ngModel]="next" (ngModelChange)="next = $event; nextValue.set($event)" [disabled]="pending()" />
              </div>
              <div class="field" style="margin-bottom: 0;">
                <label class="label" for="pp-confirm">{{ s['adminProfile.password.confirm'] }}</label>
                <input id="pp-confirm" name="confirm" type="password" autocomplete="new-password" class="input" [(ngModel)]="confirm" [disabled]="pending()" />
              </div>
              <p *ngIf="formError() ?? serverError()" class="note danger" role="alert">{{ formError() ?? serverError() }}</p>
            </div>
          </section>

          <section class="st-panel">
            <div class="st-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">verified_user</span>{{ s['adminProfile.password.requirements'] }}</h2>
            </div>
            <div class="st-panel-body">
              <p class="req" [class.met]="lengthMet()">
                <span class="material-symbols-outlined" aria-hidden="true">{{ lengthMet() ? 'check_circle' : 'radio_button_unchecked' }}</span>
                {{ rule }}
              </p>
              <p class="note">{{ s['profile.password.signOutNote'] }}</p>
            </div>
          </section>
        </div>

        <div class="st-footer-bar end">
          <button type="button" class="btn btn-outline" [disabled]="pending()" (click)="store.back()">{{ s['adminProfile.action.cancel'] }}</button>
          <button type="submit" class="btn btn-primary" [disabled]="pending()">
            {{ pending() ? s['adminProfile.password.updating'] : s['adminProfile.password.update'] }}
          </button>
        </div>
      </form>
    </ng-template>
  `,
})
export class SettingsPasswordComponent {
  @Input() variant: 'settings' | 'profile' = 'settings';

  readonly store = inject(SettingsStore);
  private readonly api = inject(SettingsService);
  readonly s = SETTINGS_STRINGS;
  readonly newPlaceholder = st('settings.changePassword.placeholder.new', { min: NEW_PASSWORD_MIN_LENGTH });
  readonly rule = st('adminProfile.password.rule', { min: NEW_PASSWORD_MIN_LENGTH, max: NEW_PASSWORD_MAX_LENGTH });

  current = '';
  next = '';
  confirm = '';
  readonly nextValue = signal('');
  readonly lengthMet = computed(() => newPasswordLengthOk(this.nextValue()));
  readonly pending = signal(false);
  readonly formError = signal<string | null>(null);
  readonly serverError = signal<string | null>(null);

  submit(): void {
    if (this.pending()) return;
    const invalid = passwordFormErrorKey({ current: this.current, next: this.next, confirm: this.confirm });
    this.serverError.set(null);
    if (invalid !== null) {
      const text = passwordErrorText(invalid);
      if (this.variant === 'settings') this.store.notice.set({ title: this.s['profile.password.invalidTitle'], body: text });
      else this.formError.set(text);
      return;
    }
    this.formError.set(null);
    this.pending.set(true);
    this.api.changePassword({ currentPassword: this.current, newPassword: this.next }).subscribe({
      next: () => {
        this.pending.set(false);
        this.current = '';
        this.next = '';
        this.confirm = '';
        this.nextValue.set('');
        // Success is only ever reported from the server's 204. Every session is gone: leave for login.
        this.store.notice.set({
          title: this.s['profile.password.changedTitle'],
          body: this.s['profile.password.changedBody'],
          then: () => this.store.signOutLocally(),
        });
      },
      error: (err: unknown) => {
        this.pending.set(false);
        this.serverError.set(isCurrentPasswordWrong(err) ? passwordErrorText('profile.password.error.currentIncorrect') : errorMessage(err));
      },
    });
  }
}
