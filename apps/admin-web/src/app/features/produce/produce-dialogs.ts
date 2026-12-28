/**
 * The web form of mobile's Alert.alert / AdminConfirmDialog: one dialog at a time, asked for by any view and drawn by
 * the host. Provided by ProduceComponent.
 */
import { Injectable, signal } from '@angular/core';
import { pt } from './produce.strings';

export interface ProduceDialog {
  title: string;
  message: string;
  confirmLabel: string;
  /** Absent: a notice with one button. */
  cancelLabel?: string;
  destructive?: boolean;
  tone?: 'success' | 'error';
  onConfirm?: () => void;
}

@Injectable()
export class ProduceDialogs {
  private readonly current = signal<ProduceDialog | null>(null);
  readonly dialog = this.current.asReadonly();

  notice(title: string, message: string, tone?: 'success' | 'error', onClose?: () => void): void {
    this.current.set({
      title,
      message,
      confirmLabel: pt('produce.ok'),
      ...(tone === undefined ? {} : { tone }),
      ...(onClose === undefined ? {} : { onConfirm: onClose }),
    });
  }

  confirm(dialog: ProduceDialog): void {
    this.current.set({ cancelLabel: pt('produce.cancel'), ...dialog });
  }

  /** Closes first, so the action may open the next dialog. */
  accept(): void {
    const action = this.current()?.onConfirm;
    this.current.set(null);
    action?.();
  }

  /** Escape, the backdrop or Cancel. On a notice there is nothing to refuse, so it counts as OK. */
  dismiss(): void {
    if (this.current()?.cancelLabel === undefined) this.accept();
    else this.current.set(null);
  }
}
