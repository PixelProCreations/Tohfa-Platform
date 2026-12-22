/**
 * Logout confirmation (SA-M15-S35).
 *
 * There is exactly one of these on screen, rendered by the shell. Any screen that offers a
 * Logout entry point (profile menu, Settings & Profile) calls `LogoutPromptService.open()`
 * instead of signing out directly, so every path goes through the same confirmation and the
 * same `AuthService.logout()` call.
 */
import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  EventEmitter,
  HostListener,
  Injectable,
  type AfterViewInit,
  type OnDestroy,
  Output,
  ViewChild,
  signal,
} from '@angular/core';

@Injectable({ providedIn: 'root' })
export class LogoutPromptService {
  readonly isOpen = signal(false);

  open(): void {
    this.isOpen.set(true);
  }

  close(): void {
    this.isOpen.set(false);
  }
}

const COPY = {
  title: 'Logout',
  message: 'Are you sure you want to logout from TOHFA Admin Portal?',
  cancel: 'Cancel',
  confirm: 'Logout',
  close: 'Close dialog',
} as const;

@Component({
  selector: 'tohfa-logout-confirm',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="lo-backdrop" (click)="cancelled.emit()">
      <div
        #dialog
        class="lo-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="lo-title"
        aria-describedby="lo-message"
        (click)="$event.stopPropagation()"
        (keydown)="trapFocus($event)"
      >
        <button type="button" class="lo-close" [attr.aria-label]="copy.close" (click)="cancelled.emit()">
          <span class="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
        <span class="lo-hero" aria-hidden="true">
          <span class="material-symbols-outlined">logout</span>
        </span>
        <h2 class="lo-title" id="lo-title">{{ copy.title }}</h2>
        <p class="lo-message" id="lo-message">{{ copy.message }}</p>
        <div class="lo-actions">
          <button #cancelBtn type="button" class="lo-btn lo-btn-outline" (click)="cancelled.emit()">{{ copy.cancel }}</button>
          <button type="button" class="lo-btn lo-btn-primary" (click)="confirmed.emit()">
            <span class="material-symbols-outlined" aria-hidden="true">logout</span>
            {{ copy.confirm }}
          </button>
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      .lo-backdrop {
        position: fixed;
        inset: 0;
        z-index: 1300;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-20);
        background: color-mix(in srgb, var(--tohfa-ink) 42%, transparent);
      }

      .lo-dialog {
        position: relative;
        width: 100%;
        max-width: 304px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-10);
        padding: var(--space-24) var(--space-20) var(--space-18);
        border-radius: var(--r-dialog-wide);
        background: var(--tohfa-surface);
        box-shadow: var(--shadow-dialog);
        text-align: center;
        font-family: var(--font);
      }

      .lo-close {
        position: absolute;
        top: var(--space-12);
        right: var(--space-12);
        width: 28px;
        height: 28px;
        padding: 0;
        margin: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border: 1.5px solid var(--tohfa-slate);
        border-radius: var(--r-circle);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        line-height: 1;
        cursor: pointer;
      }

      .lo-close:hover {
        background: var(--tohfa-page);
        border-color: var(--tohfa-ink);
        color: var(--tohfa-ink);
      }

      .lo-close .material-symbols-outlined {
        font-size: var(--icon-btn);
        line-height: 1;
      }

      .lo-hero {
        width: 64px;
        height: 64px;
        display: grid;
        place-items: center;
        border-radius: var(--r-circle);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber-active);
      }

      .lo-hero .material-symbols-outlined {
        font-size: 30px;
      }

      .lo-title {
        margin: var(--space-4) 0 0;
        font-size: var(--fs-title-dialog);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
      }

      .lo-message {
        margin: 0;
        max-width: 240px;
        font-size: var(--fs-body);
        line-height: 1.5;
        color: var(--tohfa-ink);
      }

      .lo-actions {
        width: 100%;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-10);
        margin-top: var(--space-8);
      }

      .lo-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-6);
        min-height: 44px;
        border: 1px solid transparent;
        border-radius: var(--r-md);
        font-family: inherit;
        font-size: var(--fs-button-l);
        font-weight: var(--fw-semi);
        cursor: pointer;
      }

      .lo-btn .material-symbols-outlined {
        font-size: var(--icon-btn);
      }

      .lo-btn-outline {
        background: var(--tohfa-surface);
        border-color: var(--tohfa-border);
        color: var(--tohfa-ink);
      }

      .lo-btn-outline:hover {
        background: var(--tohfa-page);
        border-color: var(--tohfa-amber);
      }

      .lo-btn-primary {
        background: var(--tohfa-amber);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-surface);
      }

      .lo-btn-primary:hover {
        background: var(--tohfa-amber-hover);
        border-color: var(--tohfa-amber-hover);
      }

      .lo-btn:focus-visible,
      .lo-close:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
    `,
  ],
})
export class TohfaLogoutConfirmComponent implements AfterViewInit, OnDestroy {
  @Output() readonly cancelled = new EventEmitter<void>();
  @Output() readonly confirmed = new EventEmitter<void>();

  @ViewChild('dialog') private dialogRef?: ElementRef<HTMLElement>;
  @ViewChild('cancelBtn') private cancelBtnRef?: ElementRef<HTMLButtonElement>;

  readonly copy = COPY;

  /** Whatever had focus before the dialog opened (usually the Logout trigger). */
  private readonly returnFocusTo =
    typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;

  ngAfterViewInit(): void {
    // Cancel, not Logout, gets initial focus: an accidental Enter must not sign the user out.
    this.cancelBtnRef?.nativeElement.focus();
  }

  ngOnDestroy(): void {
    if (this.returnFocusTo?.isConnected) this.returnFocusTo.focus();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.cancelled.emit();
  }

  /** Keeps Tab / Shift+Tab inside the dialog while it is open. */
  trapFocus(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || !this.dialogRef) return;
    const focusables = Array.from(
      this.dialogRef.nativeElement.querySelectorAll<HTMLElement>('button:not([disabled])'),
    );
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
}
