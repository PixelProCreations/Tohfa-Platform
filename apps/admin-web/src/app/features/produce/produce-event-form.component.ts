/**
 * Create / Edit platform event (mobile CreateEventScreen, BR-58). Create publishes at once, so the audience must be
 * confirmed. Mobile stubs kept as they are: a banner upload and an event type "Add" that do nothing (drawn disabled),
 * and an end date and register link the API has no field for (never sent).
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ProduceDialogs } from './produce-dialogs';
import {
  AUDIENCE_LABEL,
  EVENT_TYPE_LABEL,
  checkEventForm,
  createEventBody,
  emptyEventForm,
  eventFormFrom,
  updateEventBody,
  type EventForm,
} from './produce-event.logic';
import { ProduceGateComponent, ProduceHeaderComponent } from './produce-parts.component';
import { PERM } from './produce-views.logic';
import { produceErrorText } from './produce.logic';
import { ProduceNav } from './produce.nav';
import { inputValue } from './produce.resource';
import { ProduceService } from './produce.service';
import { ProduceStore } from './produce.store';
import { pt, type ProduceStringKey } from './produce.strings';
import { PLATFORM_EVENT_AUDIENCES, PLATFORM_EVENT_TYPES, type PlatformEventAudience, type PlatformEventDto, type PlatformEventType } from './produce.types';

type TextField = 'title' | 'description' | 'location' | 'registerLink' | 'startDate' | 'endDate' | 'startTime' | 'endTime';

const SCHEDULE: readonly { key: TextField; label: ProduceStringKey; placeholder: ProduceStringKey }[] = [
  { key: 'startDate', label: 'produce.createEvent.startDate', placeholder: 'produce.createEvent.datePlaceholder' },
  { key: 'endDate', label: 'produce.createEvent.endDate', placeholder: 'produce.createEvent.datePlaceholder' },
  { key: 'startTime', label: 'produce.createEvent.startTime', placeholder: 'produce.createEvent.timePlaceholder' },
  { key: 'endTime', label: 'produce.createEvent.endTime', placeholder: 'produce.createEvent.timePlaceholder' },
];

@Component({
  selector: 'tohfa-produce-event-form',
  standalone: true,
  imports: [ProduceHeaderComponent, ProduceGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <tohfa-produce-header [title]="t(isEdit() ? 'produce.createEvent.titleEdit' : 'produce.createEvent.title')" icon="event"></tohfa-produce-header>
    @if (isEdit() && event() === null) {
      <tohfa-produce-gate [loading]="store.events.loading()" [error]="loadError()" (retry)="store.events.reload()"></tohfa-produce-gate>
    } @else {
      <form (submit)="save($event)">
        <section class="ck-panel">
          <div class="ck-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">event_note</span><span>{{ t('produce.createEvent.section1') }}</span></h2>
          </div>
          <div class="ck-panel-body">
            <div class="pc-form-grid">
              <label class="field">
                <span class="label">{{ t('produce.createEvent.eventTitle') }}</span>
                <input class="input" [placeholder]="t('produce.createEvent.eventTitlePlaceholder')" [value]="form().title" (input)="setText('title', $event)" />
              </label>
              <div class="field">
                <span class="label" id="pc-event-type">{{ t('produce.createEvent.eventType') }}</span>
                <div class="pc-inline">
                  <select class="select" aria-labelledby="pc-event-type" (change)="setType($event)">
                    @for (type of types; track type) {
                      <option [value]="type" [selected]="type === form().eventType">{{ t(typeLabel[type]) }}</option>
                    }
                  </select>
                  <button type="button" class="btn" disabled>{{ t('produce.addCrop.add') }}</button>
                </div>
              </div>
              <div class="field pc-span">
                <span class="label">{{ t('produce.createEvent.banner') }}</span>
                <div class="pc-upload"><button type="button" class="btn" disabled>{{ t('produce.createEvent.upload') }}</button></div>
              </div>
              <label class="field pc-span">
                <span class="label">{{ t('produce.createEvent.description') }}</span>
                <textarea class="input" rows="3" [placeholder]="t('produce.createEvent.descriptionPlaceholder')" [value]="form().description" (input)="setText('description', $event)"></textarea>
                <span class="hint">{{ t('produce.createEvent.codeNote') }}</span>
              </label>
              <label class="field">
                <span class="label">{{ t('produce.createEvent.location') }}</span>
                <input class="input" [placeholder]="t('produce.createEvent.locationPlaceholder')" [value]="form().location" (input)="setText('location', $event)" />
              </label>
              <label class="field">
                <span class="label">{{ t('produce.createEvent.registerLink') }}</span>
                <input class="input" [placeholder]="t('produce.createEvent.registerLinkPlaceholder')" [value]="form().registerLink" (input)="setText('registerLink', $event)" />
              </label>
            </div>
          </div>
        </section>

        <section class="ck-panel">
          <div class="ck-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">schedule</span><span>{{ t('produce.createEvent.section2') }}</span></h2>
          </div>
          <div class="ck-panel-body">
            <div class="pc-form-grid">
              @for (field of schedule; track field.key) {
                <label class="field">
                  <span class="label">{{ t(field.label) }}</span>
                  <input class="input" [placeholder]="t(field.placeholder)" [value]="form()[field.key]" (input)="setText(field.key, $event)" />
                </label>
              }
            </div>
          </div>
        </section>

        <section class="ck-panel">
          <div class="ck-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">group</span><span>{{ t('produce.createEvent.section3') }}</span></h2>
          </div>
          <div class="ck-panel-body">
            <label class="field">
              <span class="label">{{ t('produce.createEvent.audience') }}</span>
              <select class="select" (change)="setAudience($event)">
                @for (audience of audiences; track audience) {
                  <option [value]="audience" [selected]="audience === form().audience">{{ t(audienceLabel[audience]) }}</option>
                }
              </select>
            </label>
            <label class="row ev-confirm">
              <input #box type="checkbox" [checked]="form().audienceConfirmed" (change)="patch({ audienceConfirmed: box.checked })" />
              <span>{{ t('produce.createEvent.confirmAudience') }}</span>
            </label>
          </div>
        </section>

        <div class="ck-form-footer">
          <button type="button" class="btn" (click)="nav.back()">{{ t('produce.cancel') }}</button>
          <button type="submit" class="btn btn-primary" [disabled]="saving()">{{ t(isEdit() ? 'produce.createEvent.saveEdit' : 'produce.createEvent.publish') }}</button>
        </div>
      </form>
    }
  `,
  styles: ['.ev-confirm { min-height: var(--tohfa-min-touch-target); cursor: pointer; }'],
})
export class ProduceEventFormComponent {
  private readonly api = inject(ProduceService);
  private readonly dialogs = inject(ProduceDialogs);
  readonly store = inject(ProduceStore);
  readonly nav = inject(ProduceNav);

  readonly t = pt;
  readonly schedule = SCHEDULE;
  readonly types = PLATFORM_EVENT_TYPES;
  readonly typeLabel = EVENT_TYPE_LABEL;
  readonly audiences = PLATFORM_EVENT_AUDIENCES;
  readonly audienceLabel = AUDIENCE_LABEL;

  readonly form = signal<EventForm>(emptyEventForm());
  readonly saving = signal(false);
  readonly isEdit = computed(() => this.nav.id() !== undefined);
  /** The event as it was when the form opened: the base of the changed-fields-only PATCH. */
  readonly event = signal<PlatformEventDto | null>(null);
  readonly loadError = computed(() => (this.store.events.error() ? produceErrorText(this.store.events.error()) : null));

  constructor() {
    if (this.isEdit()) this.store.loadEvents();
    effect(
      () => {
        const found = this.store.events.data()?.items.find((e) => e.id === this.nav.id());
        if (found === undefined || this.event() !== null) return;
        this.event.set(found);
        this.form.set(eventFormFrom(found));
      },
      { allowSignalWrites: true },
    );
  }

  patch(change: Partial<EventForm>): void {
    this.form.update((f) => ({ ...f, ...change }));
  }

  setText(field: TextField, event: Event): void {
    this.patch({ [field]: inputValue(event) });
  }

  setType(event: Event): void {
    this.patch({ eventType: inputValue(event) as PlatformEventType });
  }

  setAudience(event: Event): void {
    this.patch({ audience: inputValue(event) as PlatformEventAudience });
  }

  save(submit: Event): void {
    submit.preventDefault();
    if (this.saving()) return;
    const check = checkEventForm(this.form(), this.store.can(PERM.events));
    if (!check.ok) {
      this.dialogs.notice(check.title, check.message);
      return;
    }
    const event = this.event();
    if (event === null) {
      this.send(this.api.createEvent(createEventBody(check.values)), 'produce.event.publishedTitle', 'produce.event.publishedBody');
      return;
    }
    const body = updateEventBody(check.values, event);
    if (Object.keys(body).length === 0) this.nav.back();
    else this.send(this.api.updateEvent(event.id, body), 'produce.event.updatedTitle', 'produce.event.updatedBody');
  }

  private send(request: ReturnType<ProduceService['createEvent']>, title: ProduceStringKey, body: ProduceStringKey): void {
    this.saving.set(true);
    const leave = this.nav.backFromHere();
    request.subscribe({
      next: () => {
        this.saving.set(false);
        this.dialogs.notice(pt(title), pt(body), 'success', leave);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.dialogs.notice(pt('produce.error.title'), produceErrorText(err), 'error');
      },
    });
  }
}
