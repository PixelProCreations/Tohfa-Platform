import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'tohfa-action-card',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        height: 100%;
        font-family: var(--font, 'Poppins', sans-serif);
      }

      .tohfa-action-btn {
        width: 100%;
        height: 100%;
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: var(--r-card, 14px);
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        box-sizing: border-box;
        transition: border-color 0.16s ease, background-color 0.16s ease, transform 0.14s ease, box-shadow 0.16s ease;
      }

      .tohfa-action-btn:hover {
        background: var(--tohfa-surface, #ffffff);
        border-color: var(--tohfa-amber, #e48932);
        transform: translateY(-1px);
        box-shadow: 0 4px 12px rgba(92, 52, 16, 0.06);
      }

      .tohfa-action-btn:active {
        transform: translateY(0);
        background: #fdf9f3;
      }

      .tohfa-action-btn.stacked {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 10px;
        padding: 18px 14px;
        min-height: 108px;
      }

      .tohfa-action-btn.inline {
        display: flex;
        flex-direction: row;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 14px 18px;
        text-align: left;
      }

      .inline-left {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }

      .action-chip {
        width: 40px;
        height: 40px;
        border-radius: 10px;
        background: var(--tohfa-amber-tint, #fbeede);
        border: 1px solid var(--tohfa-amber-border, #f6d9b3);
        color: var(--tohfa-brown, #8a4e15);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        transition: background-color 0.16s ease, color 0.16s ease, border-color 0.16s ease;
      }

      .inline .action-chip {
        width: 36px;
        height: 36px;
        border-radius: 9px;
      }

      .action-chip .material-symbols-outlined {
        font-size: 20px;
        line-height: 1;
      }

      .tohfa-action-btn:hover .action-chip {
        background: var(--tohfa-amber, #e48932);
        border-color: var(--tohfa-amber, #e48932);
        color: #ffffff;
      }

      .action-label {
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        line-height: 1.3;
      }

      .inline .action-label {
        font-size: 13.5px;
        font-weight: 700;
      }

      .action-chevron {
        font-size: 18px;
        color: var(--tohfa-muted, #9aa294);
        transition: transform 0.15s ease, color 0.15s ease;
      }

      .tohfa-action-btn:hover .action-chevron {
        color: var(--tohfa-amber, #e48932);
        transform: translateX(2px);
      }
    `,
  ],
  template: `
    <button
      type="button"
      class="tohfa-action-btn"
      [class.stacked]="layout === 'stacked'"
      [class.inline]="layout === 'inline'"
      (click)="actionClick.emit()"
    >
      <ng-container *ngIf="layout === 'stacked'">
        <div class="action-chip">
          <span class="material-symbols-outlined" aria-hidden="true">{{ icon }}</span>
        </div>
        <span class="action-label">{{ label }}</span>
      </ng-container>

      <ng-container *ngIf="layout === 'inline'">
        <div class="inline-left">
          <div class="action-chip">
            <span class="material-symbols-outlined" aria-hidden="true">{{ icon }}</span>
          </div>
          <span class="action-label">{{ label }}</span>
        </div>
        <span class="material-symbols-outlined action-chevron" aria-hidden="true">chevron_right</span>
      </ng-container>
    </button>
  `,
})
export class TohfaActionCardComponent {
  @Input({ required: true }) label = '';
  @Input() icon = 'bolt';
  @Input() layout: 'stacked' | 'inline' = 'stacked';

  @Output() actionClick = new EventEmitter<void>();
}
