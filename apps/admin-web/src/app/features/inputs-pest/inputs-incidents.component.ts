/** `view=pest_incidents`: a mobile stub kept as it is. The filters work on nothing, because mobile lists nothing here. */
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { inputValue } from '../produce/produce.resource';
import { INCIDENT_CROPS } from './inputs-pest-options';
import { InputsPestEmptyComponent, InputsPestHeaderComponent } from './inputs-pest-parts.component';
import { NO_VALUE, ipt, type InputsPestStringKey } from './inputs-pest.strings';

interface FilterGroup {
  id: 'crop' | 'severity' | 'status';
  label: InputsPestStringKey;
  options: readonly { value: string; label: string }[];
}

const ALL = 'All';
const all = { value: ALL, label: ipt('farmerPestIncidents.filter.all') };
const option = (value: string, key: InputsPestStringKey): { value: string; label: string } => ({ value, label: ipt(key) });

const GROUPS: readonly FilterGroup[] = [
  { id: 'crop', label: 'farmerPestIncidents.filter.crop', options: [all, ...INCIDENT_CROPS.map((crop) => ({ value: crop, label: crop }))] },
  {
    id: 'severity',
    label: 'farmerPestIncidents.filter.severity',
    options: [all, option('Low', 'farmerPestIncidents.filter.low'), option('Medium', 'farmerPestIncidents.filter.medium'), option('High', 'farmerPestIncidents.filter.high')],
  },
  { id: 'status', label: 'farmerPestIncidents.filter.status', options: [all, option('Resolved', 'farmerPestIncidents.filter.resolved'), option('Ongoing', 'farmerPestIncidents.filter.ongoing')] },
];
const NO_FILTERS = { crop: ALL, severity: ALL, status: ALL };

@Component({
  selector: 'tohfa-inputs-incidents',
  standalone: true,
  imports: [InputsPestHeaderComponent, InputsPestEmptyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './inputs-pest-shared.css'],
  template: `
    <tohfa-ip-header icon="report" [title]="t('ip.incidents.title')" [subtitle]="dash"></tohfa-ip-header>
    <div class="ck-filter-shell">
      <div class="ip-toolbar-row">
        <div class="ck-search-box">
          <span class="material-symbols-outlined" aria-hidden="true">search</span>
          <input class="input" type="search" [placeholder]="t('ip.pest.search')" [attr.aria-label]="t('ip.pest.search')" [value]="search()" (input)="search.set(read($event))" />
        </div>
        @for (group of groups; track group.id) {
          <label class="ip-status-field">
            <span class="label">{{ t(group.label) }}</span>
            <select class="select" (change)="pick(group.id, $event)">
              @for (o of group.options; track o.value) {
                <option [value]="o.value" [selected]="o.value === filters()[group.id]">{{ o.label }}</option>
              }
            </select>
          </label>
        }
        <button type="button" class="btn" (click)="clear()">{{ t('farmerPestIncidents.filter.clear') }}</button>
      </div>
    </div>
    <section class="ck-panel">
      <div class="ck-panel-head">
        <h2>
          <span class="material-symbols-outlined" aria-hidden="true">report</span>
          <span>{{ t('ip.incidents.title') }}</span>
        </h2>
        <span class="pc-count-pill">{{ dash }}</span>
      </div>
      <div class="ck-panel-body">
        <tohfa-ip-empty icon="report" [title]="t('wiringFarmers.incidents.unavailable')" [body]="t('wiringFarmers.incidents.unavailableSub')"></tohfa-ip-empty>
      </div>
    </section>
  `,
})
export class InputsIncidentsComponent {
  readonly t = ipt;
  readonly dash = NO_VALUE;
  readonly read = inputValue;
  readonly groups = GROUPS;
  readonly search = signal('');
  readonly filters = signal(NO_FILTERS);

  pick(id: FilterGroup['id'], event: Event): void {
    this.filters.update((f) => ({ ...f, [id]: inputValue(event) }));
  }

  clear(): void {
    this.filters.set(NO_FILTERS);
  }
}
