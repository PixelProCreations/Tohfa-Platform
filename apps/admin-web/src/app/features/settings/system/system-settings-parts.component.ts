/**
 * Small pieces every System Settings sub-screen draws with (mobile SystemSettingsParts.tsx): the
 * label + value detail row with its optional copy icon, and the component styles the screens share
 * on top of ../settings-shared.css. Colours, spacing and radii come only from theme.css custom
 * properties (root CLAUDE.md §2.7).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { sst } from './system-settings.strings';

/** Styles added to settings-shared.css by every System Settings screen. */
export const SYSTEM_SETTINGS_STYLES = `
  .form-card { margin-top: var(--space-10); }
  .field-row { display: flex; align-items: center; justify-content: space-between; gap: var(--space-12); padding: var(--space-10) 0; }
  .field-row + .field-row { border-top: 1px solid var(--tohfa-divider); }
  .field-row-text { flex: 1; min-width: 0; }
  .field-row-label { margin: 0; font-size: var(--fs-cell); font-weight: var(--fw-semi); }
  .field-row-sub { margin: 2px 0 0; font-size: var(--fs-dense); color: var(--tohfa-slate); }
  .check-row { display: flex; align-items: center; gap: var(--space-10); padding: var(--space-8) 0; font-size: var(--fs-cell); cursor: pointer; }
  .check-row.disabled { cursor: not-allowed; opacity: 0.6; }
  .check-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 var(--space-12); }
  .input-icon { display: flex; align-items: center; gap: var(--space-8); border: var(--border-input); border-radius: var(--tohfa-radius-input); background: var(--tohfa-surface); padding: 0 var(--space-12); min-height: var(--tohfa-min-touch-target); }
  .input-icon.readonly { background: var(--tohfa-page); }
  .input-icon .material-symbols-outlined { color: var(--tohfa-slate); font-size: 20px; }
  .input-icon input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; font-family: var(--font); font-size: var(--fs-input); color: var(--tohfa-ink); min-height: 40px; }
  .input-icon:focus-within { box-shadow: 0 0 0 3px var(--tohfa-focus-ring); }
  .suffix { color: var(--tohfa-slate); font-weight: var(--fw-semi); }
  .help { display: flex; align-items: center; gap: var(--space-4); margin: var(--space-4) 0 0; font-size: var(--fs-cap); color: var(--tohfa-slate); }
  .help .material-symbols-outlined { font-size: 14px; }
  .char-count { align-self: flex-end; font-size: var(--fs-cap); color: var(--tohfa-slate); }
  .sticky-actions { margin-top: var(--space-16); background: var(--tohfa-surface); border: var(--border-card); border-radius: var(--r-card); padding: var(--space-12) var(--space-18); box-shadow: var(--shadow-card); justify-content: flex-end; }
  .icon-btn { min-width: var(--tohfa-min-touch-target); padding: 0 var(--space-10); }
  .menu-row:disabled { cursor: not-allowed; opacity: 0.55; }
  .tone-ok { background: var(--ok-bg); color: var(--ok); }
  .tone-err { background: var(--err-bg); color: var(--err); }
  .tone-warn { background: var(--warn-bg); color: var(--warn); }
  .filter-bar { display: flex; align-items: center; justify-content: space-between; gap: var(--space-10); margin-bottom: var(--space-12); }
  .block { display: block; }
  .flush { margin: 0; }
  .filter-bar-title { margin: 0; font-size: var(--fs-section); font-weight: var(--fw-bold); }
`;

/** One label / value row of a detail card; `copy` draws mobile's copy icon (disabled without a host). */
@Component({
  selector: 'tohfa-ss-detail-row',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings-shared.css'],
  styles: [
    `
      :host { display: block; }
      .kv.divided { border-top: 1px dashed var(--tohfa-border); }
      .kv-value { display: inline-flex; align-items: center; gap: var(--space-6); word-break: break-all; }
      .kv-value.plain { font-weight: var(--fw-regular); }
      .copy { background: none; border: 0; padding: 0; color: var(--tohfa-primary); cursor: pointer; display: inline-flex; }
      .copy:disabled { color: var(--tohfa-disabled-fg); cursor: not-allowed; }
      .copy .material-symbols-outlined { font-size: 18px; }
    `,
  ],
  template: `
    <div class="kv" [class.divided]="!first">
      <span class="kv-label">{{ label }}</span>
      <span class="kv-value" [class.plain]="!strong">
        <span>{{ value }}</span>
        <button *ngIf="copy" type="button" class="copy" disabled [attr.aria-label]="copyLabel">
          <span class="material-symbols-outlined" aria-hidden="true">content_copy</span>
        </button>
      </span>
    </div>
  `,
})
export class SsDetailRowComponent {
  @Input({ required: true }) label = '';
  @Input({ required: true }) value = '';
  @Input() strong = false;
  /** The first row of its card draws no divider above it. */
  @Input() first = false;
  /** Draw the copy icon. Always disabled here: the console passes no clipboard host (as mobile without onCopyText). */
  @Input() copy = false;
  readonly copyLabel = sst('saSettings.common.copy');
}
