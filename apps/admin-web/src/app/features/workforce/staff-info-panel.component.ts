/**
 * A titled panel of label/value pairs, the web form of mobile's SectionTitle + InfoCard (pairs two
 * per row). Staff Detail draws Basic Information and the BR-295 details with it. The rows arrive
 * already filtered (staffBasicInfoRows / staffProfileRows), so a hidden line never reaches here,
 * and the values arrive already masked (last 4 only, BR-298).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

export interface StaffInfoPair {
  label: string;
  value: string;
}

@Component({
  selector: 'tohfa-staff-info-panel',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-profile.css'],
  template: `
    <section class="wf-panel">
      <div class="wf-panel-head">
        <h2>
          <span class="material-symbols-outlined" aria-hidden="true">{{ icon }}</span>
          {{ title }}
        </h2>
      </div>
      <div class="wf-panel-body">
        <dl *ngIf="rows.length > 0" class="sp-pairs">
          <div *ngFor="let row of rows" class="sp-pair">
            <dt class="kv-label">{{ row.label }}</dt>
            <dd class="sp-pair-value">{{ row.value }}</dd>
          </div>
        </dl>
        <p *ngIf="rows.length === 0 && emptyText" class="muted">{{ emptyText }}</p>
        <p *ngIf="note" class="sp-note">{{ note }}</p>
      </div>
    </section>
  `,
})
export class StaffInfoPanelComponent {
  @Input({ required: true }) title = '';
  @Input() icon = 'badge';
  @Input() rows: readonly StaffInfoPair[] = [];
  /** Shown instead of the pairs when there are none (mobile staffAccountCreate.detailsEmpty). */
  @Input() emptyText = '';
  /** An info note under the pairs (mobile InfoNote). */
  @Input() note = '';
}
