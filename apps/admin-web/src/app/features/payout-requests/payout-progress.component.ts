/**
 * Horizontal status stepper (Approved → In Processing → Paid → Settled) used on designs 47, 49, 51.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

export type ProgressStep = { label: string; sub: readonly string[]; state: 'done' | 'current' | 'todo' };

@Component({
  selector: 'tohfa-payout-progress',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host { display: block; }
      ol {
        display: flex;
        margin: 0;
        padding: var(--space-12) var(--space-8);
        list-style: none;
      }
      li {
        position: relative;
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: var(--space-4);
        min-width: 0;
      }
      /* Connector to the next step. */
      li:not(:last-child)::after {
        content: '';
        position: absolute;
        top: calc(var(--space-12) - 1px);
        left: calc(50% + var(--space-16));
        right: calc(-50% + var(--space-16));
        border-top: 1px solid var(--tohfa-border);
      }
      li.done:not(:last-child)::after { border-top-color: var(--ok); }
      .dot {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--space-24);
        height: var(--space-24);
        border-radius: var(--r-circle);
        border: 1px solid var(--tohfa-border);
        background: var(--tohfa-surface);
        color: var(--tohfa-neutral-white);
      }
      .done .dot { background: var(--ok); border-color: var(--ok); }
      .current .dot { background: var(--tohfa-amber); border-color: var(--tohfa-amber); }
      .dot .material-symbols-outlined { font-size: var(--icon-row-action); }
      .label { font-size: var(--fs-badge); font-weight: var(--fw-bold); color: var(--tohfa-slate); }
      .done .label { color: var(--ok); }
      .current .label { color: var(--tohfa-amber); }
      .sub { font-size: var(--fs-badge-s); color: var(--tohfa-muted); }
    `,
  ],
  template: `
    <ol>
      <li *ngFor="let s of steps" [class]="s.state" [attr.aria-current]="s.state === 'current' ? 'step' : null">
        <span class="dot" aria-hidden="true">
          <span class="material-symbols-outlined" *ngIf="s.state === 'done'">check</span>
          <span class="material-symbols-outlined" *ngIf="s.state === 'current'">more_horiz</span>
        </span>
        <span class="label">{{ s.label }}</span>
        <span class="sub" *ngFor="let line of s.sub">{{ line }}</span>
      </li>
    </ol>
  `,
})
export class PayoutProgressComponent {
  @Input({ required: true }) steps: readonly ProgressStep[] = [];
}
