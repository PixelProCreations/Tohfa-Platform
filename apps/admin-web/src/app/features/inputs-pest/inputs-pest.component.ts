/**
 * Inputs & Pest Management host (`/inputs-pest?view=...`): the Super Admin mobile InputsPestManagementFlow
 * (origin/Dev). It picks the view, refuses one the caller holds no docs/rbac.json code for (nothing is requested
 * then), and draws the module's dialogs.
 */
import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, type Type } from '@angular/core';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { InputsCatalogComponent } from './inputs-catalog.component';
import { InputsDetailComponent } from './inputs-detail.component';
import { InputsFormComponent } from './inputs-form.component';
import { InputsGuideFormComponent } from './inputs-guide-form.component';
import { InputsGuidesComponent } from './inputs-guides.component';
import { InputsHomeComponent } from './inputs-home.component';
import { InputsIncidentDetailComponent } from './inputs-incident-detail.component';
import { InputsIncidentsComponent } from './inputs-incidents.component';
import { InputsPestFormComponent } from './inputs-pest-form.component';
import { InputsPestLibraryComponent } from './inputs-pest-library.component';
import { InputsPestDeniedComponent } from './inputs-pest-parts.component';
import { deniedView, type InputsPestView } from './inputs-pest-views.logic';
import { InputsPestNav } from './inputs-pest.nav';
import { InputsPestStore } from './inputs-pest.store';
import { InputsWeatherFormComponent } from './inputs-weather-form.component';
import { InputsWeatherComponent } from './inputs-weather.component';

const VIEWS: Readonly<Record<InputsPestView, Type<unknown>>> = {
  home: InputsHomeComponent,
  catalog: InputsCatalogComponent,
  add_input: InputsFormComponent,
  edit_input: InputsFormComponent,
  input_detail: InputsDetailComponent,
  pest_library: InputsPestLibraryComponent,
  add_pest: InputsPestFormComponent,
  edit_pest: InputsPestFormComponent,
  application_guides: InputsGuidesComponent,
  add_guide: InputsGuideFormComponent,
  edit_guide: InputsGuideFormComponent,
  pest_incidents: InputsIncidentsComponent,
  incident_detail: InputsIncidentDetailComponent,
  weather_notes: InputsWeatherComponent,
  weather_note_form: InputsWeatherFormComponent,
};

@Component({
  selector: 'tohfa-inputs-pest',
  standalone: true,
  imports: [NgComponentOutlet, ProduceModalComponent],
  providers: [InputsPestStore, ProduceDialogs],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './inputs-pest-shared.css'],
  template: `
    @for (screen of screens(); track screen.key) {
      <ng-container *ngComponentOutlet="screen.component"></ng-container>
    }
    @if (dialogs.dialog(); as d) {
      <tohfa-produce-modal [title]="d.title" (closed)="dialogs.dismiss()">
        @if (d.message) {
          <p class="ck-note ip-lines" [class.ck-note-success]="d.tone === 'success'" [class.ck-note-error]="d.tone === 'error'">{{ d.message }}</p>
        }
        <div class="btn-row">
          @if (d.cancelLabel) {
            <button type="button" class="btn" (click)="dialogs.dismiss()">{{ d.cancelLabel }}</button>
          }
          <button type="button" class="btn" data-autofocus [class.btn-primary]="!d.destructive" [class.btn-danger]="d.destructive" (click)="dialogs.accept()">{{ d.confirmLabel }}</button>
        </div>
      </tohfa-produce-modal>
    }
  `,
})
export class InputsPestComponent {
  private readonly nav = inject(InputsPestNav);
  private readonly store = inject(InputsPestStore);
  readonly dialogs = inject(ProduceDialogs);

  /** Keyed by view and id, so a form is rebuilt (never reused with the last row's values) when either changes. */
  readonly screens = computed(() => {
    const { view, id } = this.nav.target();
    const component = deniedView(view, this.store.can) === null ? VIEWS[view] : InputsPestDeniedComponent;
    return [{ key: `${view}:${id ?? ''}`, component }];
  });
}
