/** `view=weather_notes`: the weather risk notes farmers read (BR-310). Retire / reactivate is confirmed, then reported. */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { ProduceGateComponent } from '../produce/produce-parts.component';
import { produceErrorText } from '../produce/produce.logic';
import { Resource, inputValue } from '../produce/produce.resource';
import { InputsPestEmptyComponent, InputsPestHeaderComponent } from './inputs-pest-parts.component';
import { InputsPestNav } from './inputs-pest.nav';
import { InputsPestService } from './inputs-pest.service';
import { NO_VALUE, ipt } from './inputs-pest.strings';
import type { WeatherRiskNoteView } from './inputs-pest.types';
import { filterWeatherNotes, sortWeatherNotes, weatherNoteStatusBody, weatherNoteValidity } from './inputs-weather.logic';

@Component({
  selector: 'tohfa-inputs-weather',
  standalone: true,
  imports: [InputsPestHeaderComponent, InputsPestEmptyComponent, ProduceGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './inputs-pest-shared.css'],
  template: `
    <tohfa-ip-header icon="thunderstorm" [title]="t('weatherNotes.title')">
      <button type="button" class="btn btn-primary" (click)="nav.go('weather_note_form')">
        <span class="material-symbols-outlined" aria-hidden="true">add</span><span>{{ t('weatherNotes.add') }}</span>
      </button>
    </tohfa-ip-header>
    <div class="ck-filter-shell">
      <div class="ip-toolbar-row">
        <div class="ck-search-box">
          <span class="material-symbols-outlined" aria-hidden="true">search</span>
          <input class="input" type="search" [placeholder]="t('weatherNotes.searchPlaceholder')" [attr.aria-label]="t('weatherNotes.searchPlaceholder')" [value]="search()" (input)="search.set(read($event))" />
        </div>
      </div>
    </div>

    <section class="ck-panel">
      <div class="ck-panel-head">
        <h2>
          <span class="material-symbols-outlined" aria-hidden="true">thunderstorm</span>
          <span>{{ t('weatherNotes.title') }}</span>
        </h2>
        @if (all(); as notes) {
          @if (notes.length > 0) {
            <span class="pc-count-pill" aria-live="polite">{{ t('weatherNotes.count', { count: shown().length }) }}</span>
          }
        }
      </div>
      <div class="ck-panel-body">
        @if (all(); as notes) {
          @if (notes.length === 0) {
            <tohfa-ip-empty icon="thunderstorm" [title]="t('weatherNotes.empty.title')" [body]="t('weatherNotes.empty.body')"></tohfa-ip-empty>
          } @else if (shown().length === 0) {
            <tohfa-ip-empty icon="search_off" [title]="t('weatherNotes.empty.search')"></tohfa-ip-empty>
          } @else {
            <div class="pc-cards">
              @for (card of shown(); track card.note.id) {
                <article class="card">
                  <div class="pc-card-head">
                    <h2 class="pc-card-title">{{ card.note.region }}</h2>
                    <span class="badge" [class.badge-ok]="card.note.isActive" [class.badge-muted]="!card.note.isActive">{{ t(card.note.isActive ? 'weatherNotes.status.active' : 'weatherNotes.status.retired') }}</span>
                  </div>
                  <p class="ip-lines">{{ card.note.note }}</p>
                  <p class="pc-line">{{ t('weatherNotes.card.riskLevel', { value: card.note.riskLevel ?? dash }) }}</p>
                  <p class="pc-line">{{ t('weatherNotes.card.validity', card.validity) }}</p>
                  <div class="pc-card-actions">
                    <button type="button" class="btn btn-sm" (click)="nav.go('weather_note_form', card.note.id)">{{ t('weatherNotes.action.edit') }}</button>
                    <button type="button" class="btn btn-sm" [disabled]="busy()" (click)="toggle(card.note)">{{ t(card.note.isActive ? 'weatherNotes.action.retire' : 'weatherNotes.action.reactivate') }}</button>
                  </div>
                </article>
              }
            </div>
          }
        } @else {
          <tohfa-produce-gate [loading]="!list.error()" [error]="loadError()" (retry)="list.reload()"></tohfa-produce-gate>
        }
      </div>
    </section>
  `,
})
export class InputsWeatherComponent {
  private readonly api = inject(InputsPestService);
  private readonly dialogs = inject(ProduceDialogs);
  readonly nav = inject(InputsPestNav);

  readonly t = ipt;
  readonly dash = NO_VALUE;
  readonly read = inputValue;
  readonly search = signal('');
  readonly busy = signal(false);
  readonly list = new Resource<{ items: WeatherRiskNoteView[] }>();
  readonly all = computed(() => {
    const data = this.list.data();
    return data === undefined ? undefined : sortWeatherNotes(data.items);
  });
  readonly shown = computed(() =>
    filterWeatherNotes(this.all() ?? [], this.search()).map((note) => ({ note, validity: weatherNoteValidity(note) })),
  );
  readonly loadError = computed(() => (this.list.error() === null ? null : produceErrorText(this.list.error())));

  constructor() {
    this.list.load('notes', () => this.api.weatherNotes());
  }

  toggle(note: WeatherRiskNoteView): void {
    const retire = note.isActive;
    const { region } = note;
    this.dialogs.confirm({
      title: ipt(retire ? 'weatherNotes.retire.title' : 'weatherNotes.reactivate.title'),
      message: ipt(retire ? 'weatherNotes.retire.body' : 'weatherNotes.reactivate.body', { region }),
      confirmLabel: ipt(retire ? 'weatherNotes.action.retire' : 'weatherNotes.action.reactivate'),
      destructive: retire,
      onConfirm: () => {
        if (this.busy()) return;
        this.busy.set(true);
        this.api.updateWeatherNote(note.id, weatherNoteStatusBody(note)).subscribe({
          next: () => {
            this.busy.set(false);
            this.list.reload();
            this.dialogs.notice(
              ipt(retire ? 'weatherNotes.retired.doneTitle' : 'weatherNotes.reactivated.doneTitle'),
              ipt(retire ? 'weatherNotes.retired.doneBody' : 'weatherNotes.reactivated.doneBody', { region }),
              'success',
            );
          },
          error: (err: unknown) => {
            this.busy.set(false);
            this.dialogs.notice(ipt('weatherNotes.error.title'), produceErrorText(err), 'error');
          },
        });
      },
    });
  }
}
