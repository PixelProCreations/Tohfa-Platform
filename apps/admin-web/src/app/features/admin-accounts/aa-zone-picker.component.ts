/**
 * The zone section of mobile CreateAdminAccountScreen: exactly one zone for a new Farmer Admin
 * (BR-112, radio) or the whole set when editing one (BR-113, checkboxes). Rows come from
 * zonePickerRows (active zones, plus a bound inactive one so it can be removed). Without zone.view
 * the list cannot be read, so the section says so instead.
 */
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import type { AdminZoneOptionDto } from './admin-accounts.api';
import { AA_STRINGS, aat } from './admin-accounts.strings';

@Component({
  selector: 'tohfa-aa-zone-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './admin-accounts.css'],
  template: `
    @if (!zoneView) {
      <p class="note">{{ editing ? s['adminAccountCreate.zones.editNoPermission'] : s['adminAccountCreate.zones.noPermission'] }}</p>
    } @else {
      <div class="field">
        <span class="label">{{ editing ? s['adminAccountCreate.field.zonesEdit'] : s['adminAccountCreate.field.zone'] }}</span>
        <p class="caption">{{ editing ? s['adminAccountCreate.zones.editHint'] : s['adminAccountCreate.zones.hint'] }}</p>
        @if (loading) {
          <p class="muted">{{ s['adminAccountCreate.zones.loading'] }}</p>
        } @else if (error) {
          <p class="error-text" role="alert">{{ error }}</p>
        } @else if (rows.length === 0) {
          <p class="muted">{{ s['adminAccountCreate.zones.empty'] }}</p>
        } @else {
          <div class="aa-option-list" [attr.role]="editing ? 'group' : 'radiogroup'">
            @for (z of rows; track z.id) {
              <button
                type="button"
                class="aa-option"
                [class.selected]="isSelected(z.id)"
                [attr.role]="editing ? 'checkbox' : 'radio'"
                [attr.aria-checked]="isSelected(z.id)"
                (click)="toggle.emit(z.id)"
              >
                <span>{{ z.isActive ? z.name : inactive(z.name) }}</span>
                <span class="aa-option-code">{{ z.code }}</span>
              </button>
            }
          </div>
        }
      </div>
    }
  `,
})
export class AaZonePickerComponent {
  readonly s = AA_STRINGS;
  @Input() editing = false;
  @Input() zoneView = false;
  @Input() loading = false;
  @Input() error = '';
  @Input() rows: readonly AdminZoneOptionDto[] = [];
  @Input() selected: readonly string[] = [];
  @Output() toggle = new EventEmitter<string>();

  isSelected(id: string): boolean {
    return this.selected.includes(id);
  }

  inactive(name: string): string {
    return aat('adminAccountCreate.zones.inactive', { name });
  }
}
