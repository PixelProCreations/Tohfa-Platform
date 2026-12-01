import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';

export type KpiTone = 'amber' | 'ok' | 'warn' | 'err' | 'info' | 'purple' | 'neutral';
export type KpiLayout = 'vertical' | 'horizontal';

@Component({
  selector: 'tohfa-kpi-card',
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

      .tohfa-kpi-card {
        width: 100%;
        height: 100%;
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: var(--r-card, 14px);
        padding: 16px 18px;
        display: flex;
        text-align: left;
        box-sizing: border-box;
        transition: border-color 0.16s ease, background-color 0.16s ease, transform 0.14s ease, box-shadow 0.16s ease;
      }

      .tohfa-kpi-card.vertical {
        flex-direction: column;
        justify-content: space-between;
        gap: 12px;
        min-height: 118px;
      }

      .tohfa-kpi-card.horizontal {
        flex-direction: row;
        align-items: center;
        gap: 14px;
        min-height: 82px;
      }

      .tohfa-kpi-card.clickable {
        cursor: pointer;
      }

      .tohfa-kpi-card.clickable:hover {
        border-color: var(--tohfa-amber, #e48932);
        transform: translateY(-1px);
        box-shadow: 0 4px 12px rgba(92, 52, 16, 0.06);
      }

      .tohfa-kpi-card.active {
        border-color: var(--tohfa-amber, #e48932);
        background: #fdf9f3;
        box-shadow: 0 0 0 1px rgba(228, 137, 50, 0.2);
      }

      /* Vertical Header */
      .kpi-v-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
      }

      .kpi-v-arrow {
        font-size: 16px;
        color: var(--tohfa-muted, #9aa294);
        opacity: 0;
        transform: translateX(-2px);
        transition: opacity 0.15s ease, transform 0.15s ease, color 0.15s ease;
      }

      .tohfa-kpi-card.clickable:hover .kpi-v-arrow {
        opacity: 1;
        transform: translateX(0);
        color: var(--tohfa-amber, #e48932);
      }

      /* Icon Chip */
      .kpi-chip {
        border-radius: 10px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        border: 1px solid transparent;
      }

      .vertical .kpi-chip {
        width: 36px;
        height: 36px;
      }

      .horizontal .kpi-chip {
        width: 44px;
        height: 44px;
        border-radius: 12px;
      }

      .kpi-chip .material-symbols-outlined {
        font-size: 20px;
        line-height: 1;
      }

      .horizontal .kpi-chip .material-symbols-outlined {
        font-size: 22px;
      }

      /* Tones */
      .tone-amber {
        background: var(--tohfa-amber-tint, #fbeede);
        color: var(--tohfa-brown, #8a4e15);
        border-color: var(--tohfa-amber-border, #f6d9b3);
      }

      .tone-ok {
        background: var(--ok-bg, #e6f5ed);
        color: var(--ok, #1e8e5a);
        border-color: var(--ok-bd, #bfe4cf);
      }

      .tone-warn {
        background: var(--warn-bg, #fdf3dc);
        color: var(--warn, #c98a02);
        border-color: var(--warn-bd, #f6d9b3);
      }

      .tone-err {
        background: var(--err-bg, #fdecec);
        color: var(--err, #b3261e);
        border-color: var(--err-bd, #f3c1c1);
      }

      .tone-info {
        background: var(--info-bg, #e4edf5);
        color: var(--info, #2c6fb0);
        border-color: var(--info-bd, #d7e8f5);
      }

      .tone-purple {
        background: var(--purple-bg, #f0e9fb);
        color: var(--purple, #6b4fa0);
        border-color: var(--purple-bd, #dcd3f5);
      }

      .tone-neutral {
        background: var(--tohfa-page, #f7f5ee);
        color: var(--tohfa-slate, #5c6b63);
        border-color: var(--tohfa-border, #e4e0d3);
      }

      /* Text Block */
      .kpi-body {
        display: flex;
        flex-direction: column;
        min-width: 0;
        flex: 1;
      }

      .vertical .kpi-body {
        gap: 4px;
      }

      .horizontal .kpi-body {
        gap: 3px;
      }

      .kpi-value {
        font-size: 22px;
        font-weight: 800;
        color: var(--tohfa-ink, #1d2420);
        line-height: 1.15;
        letter-spacing: -0.02em;
        font-variant-numeric: tabular-nums;
      }

      .kpi-value.val-warn {
        color: var(--warn, #c98a02);
      }

      .kpi-value.val-err {
        color: var(--err, #b3261e);
      }

      .kpi-label {
        font-size: 11.5px;
        font-weight: 600;
        color: var(--tohfa-slate, #5c6b63);
        line-height: 1.3;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .kpi-sub {
        font-size: 10.5px;
        font-weight: 500;
        color: var(--tohfa-muted, #9aa294);
        line-height: 1.25;
      }
    `,
  ],
  template: `
    <div
      class="tohfa-kpi-card"
      [class.vertical]="layout === 'vertical'"
      [class.horizontal]="layout === 'horizontal'"
      [class.clickable]="clickable"
      [class.active]="active"
      [attr.role]="clickable ? 'button' : null"
      [attr.tabindex]="clickable ? 0 : null"
      (click)="onClick()"
      (keydown.enter)="onClick()"
      (keydown.space)="$event.preventDefault(); onClick()"
    >
      <ng-container *ngIf="layout === 'vertical'">
        <div class="kpi-v-top">
          <div class="kpi-chip" [ngClass]="'tone-' + tone">
            <span class="material-symbols-outlined" aria-hidden="true">{{ icon }}</span>
          </div>
          <span *ngIf="clickable" class="material-symbols-outlined kpi-v-arrow" aria-hidden="true">arrow_forward</span>
        </div>
        <div class="kpi-body">
          <div class="kpi-value" [class.val-warn]="highlightValue && tone === 'warn'" [class.val-err]="highlightValue && tone === 'err'">
            {{ value }}
          </div>
          <div class="kpi-label">{{ label }}</div>
          <div *ngIf="subLabel" class="kpi-sub">{{ subLabel }}</div>
        </div>
      </ng-container>

      <ng-container *ngIf="layout === 'horizontal'">
        <div class="kpi-chip" [ngClass]="'tone-' + tone">
          <span class="material-symbols-outlined" aria-hidden="true">{{ icon }}</span>
        </div>
        <div class="kpi-body">
          <div class="kpi-label">{{ label }}</div>
          <div class="kpi-value" [class.val-warn]="highlightValue && tone === 'warn'" [class.val-err]="highlightValue && tone === 'err'">
            {{ value }}
          </div>
          <div *ngIf="subLabel" class="kpi-sub">{{ subLabel }}</div>
        </div>
      </ng-container>
    </div>
  `,
})
export class TohfaKpiCardComponent {
  @Input({ required: true }) label = '';
  @Input({ required: true }) value: string | number = '';
  @Input() subLabel = '';
  @Input() icon = 'analytics';
  @Input() tone: KpiTone = 'amber';
  @Input() layout: KpiLayout = 'vertical';
  @Input() clickable = false;
  @Input() active = false;
  @Input() highlightValue = false;

  @Output() cardClick = new EventEmitter<void>();

  onClick(): void {
    if (this.clickable) {
      this.cardClick.emit();
    }
  }
}
