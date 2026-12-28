/** The filter bar the pest library and the guides list share: search, All / Published / Draft, Include retired, Reset. */
import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { inputValue } from '../produce/produce.resource';
import { LIBRARY_STATUSES, type LibraryStatus } from './inputs-pest-library.logic';
import { ipt } from './inputs-pest.strings';

@Component({
  selector: 'tohfa-ip-toolbar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './inputs-pest-shared.css'],
  template: `
    <div class="ck-filter-shell">
      <div class="ip-toolbar-row">
        <div class="ck-search-box">
          <span class="material-symbols-outlined" aria-hidden="true">search</span>
          <input class="input" type="search" [placeholder]="placeholder()" [attr.aria-label]="placeholder()" [value]="search()" (input)="search.set(read($event))" />
        </div>
        <label class="ip-status-field">
          <span class="label">{{ t('ip.status') }}</span>
          <select class="select" (change)="pick($event)">
            @for (s of statuses; track s) {
              <option [value]="s" [selected]="s === status()">{{ label(s) }}</option>
            }
          </select>
        </label>
        <button type="button" class="chip" role="switch" [class.selected]="includeRetired()" [attr.aria-checked]="includeRetired()" (click)="includeRetired.set(!includeRetired())">{{ t('pestCatalog.filter.includeRetired') }}</button>
        <button type="button" class="btn" (click)="reset()">{{ t('ip.reset') }}</button>
      </div>
    </div>
  `,
})
export class InputsPestToolbarComponent {
  readonly placeholder = input.required<string>();
  readonly search = model.required<string>();
  readonly status = model.required<LibraryStatus>();
  readonly includeRetired = model.required<boolean>();

  readonly t = ipt;
  readonly read = inputValue;
  readonly statuses = LIBRARY_STATUSES;

  label(status: LibraryStatus): string {
    return ipt(`ip.status.${status}`);
  }

  pick(event: Event): void {
    const value = inputValue(event);
    this.status.set(LIBRARY_STATUSES.find((s) => s === value) ?? 'All');
  }

  /** As on mobile, Reset leaves "Include retired" alone. */
  reset(): void {
    this.status.set('All');
    this.search.set('');
  }
}
