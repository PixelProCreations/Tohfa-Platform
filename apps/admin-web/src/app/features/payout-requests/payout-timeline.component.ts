/**
 * Vertical transaction / settlement timeline (designs 47, 49, 51, 53). Each entry may carry a
 * right-aligned time and a status badge.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

export type TimelineTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export type TimelineItem = {
  title: string;
  text: string;
  at?: string;
  badge?: string;
  tone?: TimelineTone;
  state: 'done' | 'current' | 'todo';
};

@Component({
  selector: 'tohfa-payout-timeline',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host { display: block; }
      ol { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--space-12); }
      li { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: var(--space-10); }
      li:not(:last-child)::before {
        content: '';
        position: absolute;
        left: calc(var(--space-16) / 2);
        top: var(--space-18);
        bottom: calc(-1 * var(--space-12));
        border-left: 1px solid var(--ok-bd);
      }
      .dot {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--space-16);
        height: var(--space-16);
        margin-top: var(--space-4);
        border-radius: var(--r-circle);
        border: 1px solid var(--tohfa-border);
        background: var(--tohfa-surface);
        color: var(--ok);
      }
      .done .dot { border-color: var(--ok-bd); background: var(--ok-bg); }
      .current .dot { border-color: var(--tohfa-amber); background: var(--tohfa-amber-tint); color: var(--tohfa-amber); }
      .dot .material-symbols-outlined { font-size: var(--fs-badge); }
      .title { margin: 0; font-size: var(--fs-badge); font-weight: var(--fw-bold); }
      .done .title { color: var(--ok); }
      .current .title { color: var(--tohfa-amber); }
      .todo .title { color: var(--tohfa-slate); }
      .text { margin: var(--space-4) 0 0; font-size: var(--fs-badge-s); color: var(--tohfa-slate); }
      .side { display: flex; flex-direction: column; align-items: flex-end; gap: var(--space-4); }
      .at { font-size: var(--fs-badge-s); color: var(--tohfa-muted); white-space: nowrap; }
    `,
  ],
  template: `
    <ol>
      <li *ngFor="let e of items" [class]="e.state">
        <span class="dot" aria-hidden="true">
          <span class="material-symbols-outlined" *ngIf="e.state === 'done'">check</span>
          <span class="material-symbols-outlined" *ngIf="e.state === 'current'">radio_button_checked</span>
        </span>
        <div>
          <p class="title">{{ e.title }}</p>
          <p class="text">{{ e.text }}</p>
        </div>
        <div class="side" *ngIf="e.at || e.badge">
          <span class="at" *ngIf="e.at">{{ e.at }}</span>
          <span *ngIf="e.badge" class="tohfa-badge tohfa-badge-sm" [ngClass]="'tohfa-badge-' + (e.tone ?? 'neutral')">{{ e.badge }}</span>
        </div>
      </li>
    </ol>
  `,
})
export class PayoutTimelineComponent {
  @Input({ required: true }) items: readonly TimelineItem[] = [];
}
