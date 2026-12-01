import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'tohfa-section-card',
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

      .tohfa-section-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: var(--r-card, 14px);
        overflow: hidden;
        display: flex;
        flex-direction: column;
        height: 100%;
        box-sizing: border-box;
      }

      .section-card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 14px 18px;
        border-bottom: 1px solid var(--tohfa-divider, #f0eee4);
        background: var(--tohfa-surface, #ffffff);
      }

      .section-card-head.peach {
        background: #faf3eb;
        border-bottom-color: #ebe5d8;
      }

      .head-left {
        display: flex;
        align-items: center;
        gap: 9px;
        min-width: 0;
      }

      .head-icon-wrap {
        width: 26px;
        height: 26px;
        border-radius: 7px;
        background: var(--tohfa-amber-tint, #fbeede);
        color: var(--tohfa-brown, #8a4e15);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .peach .head-icon-wrap {
        background: #ffffff;
        border: 1px solid #ebd8c0;
      }

      .head-icon-wrap .material-symbols-outlined {
        font-size: 16px;
        line-height: 1;
      }

      .head-title {
        margin: 0;
        font-size: 14px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        line-height: 1.3;
      }

      .peach .head-title {
        color: #4a3e31;
      }

      .head-action-btn {
        background: transparent;
        border: none;
        padding: 4px 8px;
        border-radius: 6px;
        color: var(--tohfa-amber-active, #a8610f);
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;
        transition: background-color 0.15s ease, color 0.15s ease;
      }

      .head-action-btn:hover {
        background: var(--tohfa-amber-tint, #fbeede);
        color: var(--tohfa-brown-deep, #5c3410);
      }

      .head-action-btn .material-symbols-outlined {
        font-size: 15px;
      }

      .section-card-body {
        padding: 16px 18px;
        flex: 1;
      }

      .section-card-body.no-pad {
        padding: 0;
      }
    `,
  ],
  template: `
    <div class="tohfa-section-card">
      <div class="section-card-head" [class.peach]="headerTone === 'peach'">
        <div class="head-left">
          <div *ngIf="icon" class="head-icon-wrap">
            <span class="material-symbols-outlined" aria-hidden="true">{{ icon }}</span>
          </div>
          <h3 class="head-title">{{ title }}</h3>
        </div>
        <button
          *ngIf="actionLabel"
          type="button"
          class="head-action-btn"
          (click)="actionClick.emit()"
        >
          <span>{{ actionLabel }}</span>
          <span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
        </button>
      </div>
      <div class="section-card-body" [class.no-pad]="noPadding">
        <ng-content></ng-content>
      </div>
    </div>
  `,
})
export class TohfaSectionCardComponent {
  @Input({ required: true }) title = '';
  @Input() icon = '';
  @Input() headerTone: 'white' | 'peach' = 'white';
  @Input() actionLabel = '';
  @Input() noPadding = false;

  @Output() actionClick = new EventEmitter<void>();
}
