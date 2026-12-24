/**
 * System Configuration and Emergency Database Export (mobile SystemConfigurationScreen and
 * EmergencyExportScreen).
 *
 * System Configuration: no endpoint reads or writes these system_config values, so every field is
 * drawn with the dash and every control is disabled, Reset and Save included. Nothing here is a
 * local default: the design's "30 Minutes", "2.00", "₹ 10.00" were sample values.
 *
 * Emergency Database Export: system.db_export.raw exists in docs/rbac.json but no route does. The
 * form itself works (reason, details capped at 250 characters as the design, options) but Export
 * Database runs a host callback on mobile and this console passes none, so it is disabled.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Output, signal } from '@angular/core';
import { CustomerPageHeaderComponent } from '../../customers/customers-parts.component';
import {
  EXPORT_DETAILS_MAX,
  EXPORT_OPTIONS,
  EXPORT_OPTION_LABEL,
  EXPORT_REASONS,
  EXPORT_REASON_LABEL,
  toggleIn,
  type EmergencyExportOption,
  type EmergencyExportReason,
} from './system-settings.logic';
import { SYSTEM_SETTINGS_STYLES } from './system-settings-parts.component';
import { DASH, sst, type SaSettingsStringKey } from './system-settings.strings';

@Component({
  selector: 'tohfa-system-configuration',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings-shared.css'],
  styles: [SYSTEM_SETTINGS_STYLES],
  template: `
    <tohfa-customer-page-header [title]="s('saSettings.config.title')" icon="settings" [backText]="s('saSettings.common.back')" (back)="back.emit()" />
    <div class="grid-2">
      <section class="st-panel">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">security</span>{{ s('saSettings.config.section.session') }}</h2>
        </div>
        <div class="st-panel-body">
          <label class="field">
            <span class="label">{{ s('saSettings.config.sessionTimeout') }}</span>
            <select class="select" disabled><option>{{ dash }}</option></select>
          </label>
          <label class="field">
            <span class="label">{{ s('saSettings.config.maxLoginAttempts') }}</span>
            <select class="select" disabled><option>{{ dash }}</option></select>
          </label>
          <div class="field-row">
            <div class="field-row-text">
              <p class="field-row-label">{{ s('saSettings.config.forcePasswordChange') }}</p>
              <p class="field-row-sub">{{ s('saSettings.config.forcePasswordChangeHint') }}</p>
            </div>
            <label class="switch">
              <input type="checkbox" disabled [attr.aria-label]="s('saSettings.config.forcePasswordChange')" />
              <span class="switch-track"></span>
            </label>
          </div>
        </div>
      </section>

      <section class="st-panel">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">payments</span>{{ s('saSettings.config.section.fees') }}</h2>
        </div>
        <div class="st-panel-body">
          <label class="field">
            <span class="label">{{ s('saSettings.config.platformFee') }}</span>
            <span class="input-icon readonly">
              <input type="text" [value]="dash" readonly disabled />
              <span class="suffix">{{ s('saSettings.config.percentSuffix') }}</span>
            </span>
          </label>
          <label class="field" style="margin-bottom: 0;">
            <span class="label">{{ s('saSettings.config.transactionFee') }}</span>
            <select class="select" disabled><option>{{ dash }}</option></select>
          </label>
        </div>
      </section>

      <section class="st-panel">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">verified</span>{{ s('saSettings.config.section.certificate') }}</h2>
        </div>
        <div class="st-panel-body">
          <label class="field">
            <span class="label">{{ s('saSettings.config.certWarning') }}</span>
            <select class="select" disabled><option>{{ dash }}</option></select>
          </label>
          <span class="label">{{ s('saSettings.config.sendReminderTo') }}</span>
          <div class="check-grid">
            <label class="check-row disabled"><input type="checkbox" class="check" disabled />{{ s('saSettings.config.remind.superAdmin') }}</label>
            <label class="check-row disabled"><input type="checkbox" class="check" disabled />{{ s('saSettings.config.remind.tohfaAdmin') }}</label>
          </div>
          <label class="check-row disabled"><input type="checkbox" class="check" disabled />{{ s('saSettings.config.warehouseAdmin') }}</label>
        </div>
      </section>

      <section class="st-panel" style="align-self: start;">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">tune</span>{{ s('saSettings.config.section.other') }}</h2>
        </div>
        <div class="st-panel-body">
          <div class="field-row" style="padding-top: 0;">
            <p class="field-row-label">{{ s('saSettings.config.maintenanceMode') }}</p>
            <label class="switch">
              <input type="checkbox" disabled [attr.aria-label]="s('saSettings.config.maintenanceMode')" />
              <span class="switch-track"></span>
            </label>
          </div>
          <div class="field-row" style="padding-bottom: 0;">
            <p class="field-row-label">{{ s('saSettings.config.allowDataExport') }}</p>
            <label class="switch">
              <input type="checkbox" disabled [attr.aria-label]="s('saSettings.config.allowDataExport')" />
              <span class="switch-track"></span>
            </label>
          </div>
        </div>
      </section>
    </div>
    <div class="st-footer-bar end">
      <button type="button" class="btn btn-outline" disabled>{{ s('saSettings.common.reset') }}</button>
      <button type="button" class="btn btn-primary" disabled>{{ s('saSettings.config.save') }}</button>
    </div>
  `,
})
export class SystemConfigurationComponent {
  @Output() readonly back = new EventEmitter<void>();
  readonly dash = DASH;
  readonly s = (key: SaSettingsStringKey): string => sst(key);
}

@Component({
  selector: 'tohfa-emergency-export',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings-shared.css'],
  styles: [
    SYSTEM_SETTINGS_STYLES,
    `
      .warning { display: flex; align-items: flex-start; gap: var(--space-10); margin: 0 0 var(--space-6); }
      .warning .material-symbols-outlined { color: var(--tohfa-primary); }
    `,
  ],
  template: `
    <tohfa-customer-page-header [title]="s('saSettings.export.title')" icon="database" [backText]="s('saSettings.common.back')" (back)="back.emit()" />
    <div class="note warn warning" role="note" style="margin-bottom: var(--space-16); margin-top: 0;">
      <span class="material-symbols-outlined" aria-hidden="true">warning</span>
      <span>{{ s('saSettings.export.warning') }}</span>
    </div>

    <div class="grid-2">
      <section class="st-panel">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">database</span>{{ s('saSettings.export.section.export') }}</h2>
        </div>
        <div class="st-panel-body">
          <label class="field">
            <span class="label">{{ s('saSettings.export.reason') }}</span>
            <select class="select" [attr.aria-label]="s('saSettings.export.reasonTitle')" (change)="setReason($event)">
              <option value="" disabled [selected]="reason() === null">{{ s('saSettings.export.reasonPlaceholder') }}</option>
              <option *ngFor="let r of reasons" [value]="r" [selected]="reason() === r">{{ s(reasonLabel[r]) }}</option>
            </select>
          </label>
          <label class="field" style="margin-bottom: 0;">
            <span class="label">{{ s('saSettings.export.details') }}</span>
            <textarea
              class="input"
              rows="4"
              [attr.maxlength]="max"
              [placeholder]="s('saSettings.export.detailsPlaceholder')"
              [value]="details()"
              (input)="setDetails($event)"
            ></textarea>
            <span class="char-count">{{ charCount() }}</span>
          </label>
        </div>
      </section>

      <section class="st-panel" style="align-self: start;">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">checklist</span>{{ s('saSettings.export.section.options') }}</h2>
        </div>
        <div class="st-panel-body">
          <label class="check-row" *ngFor="let o of options">
            <input type="checkbox" class="check" [checked]="selected().includes(o)" (change)="toggle(o)" />{{ s(optionLabel[o]) }}
          </label>
        </div>
      </section>
    </div>

    <div class="st-footer-bar end">
      <button type="button" class="btn btn-primary" disabled>{{ s('saSettings.export.submit') }}</button>
    </div>
  `,
})
export class EmergencyExportComponent {
  @Output() readonly back = new EventEmitter<void>();

  readonly reason = signal<EmergencyExportReason | null>(null);
  readonly details = signal('');
  readonly selected = signal<readonly EmergencyExportOption[]>(['full']);

  readonly reasons = EXPORT_REASONS;
  readonly reasonLabel = EXPORT_REASON_LABEL;
  readonly options = EXPORT_OPTIONS;
  readonly optionLabel = EXPORT_OPTION_LABEL;
  readonly max = EXPORT_DETAILS_MAX;
  readonly s = (key: SaSettingsStringKey): string => sst(key);

  charCount(): string {
    return sst('saSettings.export.charCount', { count: this.details().length, max: EXPORT_DETAILS_MAX });
  }

  setReason(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.reason.set(EXPORT_REASONS.find((r) => r === value) ?? null);
  }

  setDetails(event: Event): void {
    this.details.set((event.target as HTMLTextAreaElement).value.slice(0, EXPORT_DETAILS_MAX));
  }

  toggle(option: EmergencyExportOption): void {
    this.selected.update((prev) => toggleIn(prev, option));
  }
}
