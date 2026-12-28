/** `view=weather_note_form`: add a weather risk note, or edit the one in `id` (BR-310), found in the list (no single GET). */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ProduceGateComponent } from '../produce/produce-parts.component';
import { produceErrorText } from '../produce/produce.logic';
import { Resource } from '../produce/produce.resource';
import { InputsPestDateComponent, InputsPestTextComponent } from './inputs-pest-fields.component';
import { InputsPestHeaderComponent, InputsPestSectionComponent } from './inputs-pest-parts.component';
import { InputsPestNav } from './inputs-pest.nav';
import { InputsPestService } from './inputs-pest.service';
import { ipt } from './inputs-pest.strings';
import type { WeatherRiskNoteView } from './inputs-pest.types';
import {
  WEATHER_NOTE_MAX,
  WEATHER_REGION_MAX,
  WEATHER_RISK_LEVEL_MAX,
  buildWeatherNoteCreateBody,
  buildWeatherNotePatchBody,
  validateWeatherNoteForm,
  weatherNoteErrorText,
  weatherNoteFormFrom,
  type WeatherNoteFormValues,
} from './inputs-weather.logic';

@Component({
  selector: 'tohfa-inputs-weather-form',
  standalone: true,
  imports: [InputsPestHeaderComponent, InputsPestSectionComponent, InputsPestTextComponent, InputsPestDateComponent, ProduceGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './inputs-pest-shared.css'],
  template: `
    <tohfa-ip-header icon="thunderstorm" [title]="t(isEdit ? 'weatherNotes.form.titleEdit' : 'weatherNotes.form.titleAdd')"></tohfa-ip-header>
    @if (isEdit && !note()) {
      <tohfa-produce-gate [loading]="list.loading()" [error]="loadError()" (retry)="list.reload()"></tohfa-produce-gate>
    } @else {
      <form (submit)="save($event)">
        <tohfa-ip-section icon="thunderstorm" [title]="t('weatherNotes.form.section')">
          <div class="pc-form-grid">
            <tohfa-ip-text [label]="t('weatherNotes.form.region')" [required]="true" [max]="regionMax" [value]="v().region" (changed)="set({ region: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('weatherNotes.form.riskLevel')" [max]="riskMax" [hint]="t('weatherNotes.form.riskLevelHint')" [value]="v().riskLevel" (changed)="set({ riskLevel: $event })"></tohfa-ip-text>
            <tohfa-ip-text class="pc-span" [label]="t('weatherNotes.form.note')" [required]="true" [rows]="4" [max]="noteMax" [value]="v().note" (changed)="set({ note: $event })"></tohfa-ip-text>
            <tohfa-ip-date [label]="t('weatherNotes.form.validFrom')" [pickLabel]="t('weatherNotes.form.pickDate', { field: t('weatherNotes.form.validFrom') })" [value]="v().validFrom" (changed)="set({ validFrom: $event })"></tohfa-ip-date>
            <tohfa-ip-date [label]="t('weatherNotes.form.validUntil')" [pickLabel]="t('weatherNotes.form.pickDate', { field: t('weatherNotes.form.validUntil') })" [value]="v().validUntil" (changed)="set({ validUntil: $event })"></tohfa-ip-date>
          </div>
          <p class="hint">{{ t('weatherNotes.form.datesHint') }}</p>
        </tohfa-ip-section>
        <div class="ck-form-footer">
          @if (formError()) {
            <p class="error-text ip-form-error" role="alert">{{ formError() }}</p>
          }
          <button type="button" class="btn" (click)="nav.back()">{{ t('weatherNotes.cancel') }}</button>
          <button type="submit" class="btn btn-primary" [disabled]="saving()">{{ t(isEdit ? 'weatherNotes.form.saveChanges' : 'weatherNotes.form.save') }}</button>
        </div>
      </form>
    }
  `,
})
export class InputsWeatherFormComponent {
  private readonly api = inject(InputsPestService);
  readonly nav = inject(InputsPestNav);

  readonly t = ipt;
  readonly regionMax = WEATHER_REGION_MAX;
  readonly noteMax = WEATHER_NOTE_MAX;
  readonly riskMax = WEATHER_RISK_LEVEL_MAX;
  private readonly id = this.nav.id();
  readonly isEdit = this.id !== undefined;

  readonly list = new Resource<{ items: WeatherRiskNoteView[] }>();
  readonly note = computed(() => this.list.data()?.items.find((n) => n.id === this.id));
  readonly loadError = computed(() => (this.list.error() === null ? null : produceErrorText(this.list.error())));
  readonly v = signal<WeatherNoteFormValues>(weatherNoteFormFrom(null));
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);

  constructor() {
    if (this.isEdit) this.list.load('notes', () => this.api.weatherNotes());
    effect(() => this.v.set(weatherNoteFormFrom(this.note())), { allowSignalWrites: true });
  }

  set(patch: Partial<WeatherNoteFormValues>): void {
    this.v.update((v) => ({ ...v, ...patch }));
  }

  save(event: Event): void {
    event.preventDefault();
    if (this.saving()) return;
    const invalid = validateWeatherNoteForm(this.v());
    if (invalid !== null) {
      this.formError.set(weatherNoteErrorText(invalid));
      return;
    }
    this.formError.set(null);
    const original = this.note();
    const patch = original === undefined ? null : buildWeatherNotePatchBody(original, this.v());
    if (patch !== null && Object.keys(patch).length === 0) {
      this.nav.back();
      return;
    }
    this.saving.set(true);
    const request = original === undefined || patch === null ? this.api.createWeatherNote(buildWeatherNoteCreateBody(this.v())) : this.api.updateWeatherNote(original.id, patch);
    request.subscribe({
      next: this.nav.backFromHere(),
      error: (err: unknown) => {
        this.saving.set(false);
        this.formError.set(produceErrorText(err));
      },
    });
  }
}
