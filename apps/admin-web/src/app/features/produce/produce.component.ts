/**
 * Produce & Crop host (`/produce?view=...`): the Super Admin mobile "Crop & Produce Calendar" flow (origin/Dev:
 * screens/produce/ProduceControlFlow.tsx). It picks the view, refuses one the caller holds no docs/rbac.json code for
 * (nothing is requested then), and draws the module's dialogs. The views read their own params from ProduceNav.
 */
import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, type Type } from '@angular/core';
import { ProduceBreakdownComponent } from './produce-breakdown.component';
import { ProduceCalendarComponent } from './produce-calendar.component';
import { ProduceCropFormComponent } from './produce-crop-form.component';
import { ProduceDialogs } from './produce-dialogs';
import { ProduceEventFormComponent } from './produce-event-form.component';
import { ProduceFarmDataComponent } from './produce-farm-data.component';
import { ProduceForecastComponent } from './produce-forecast.component';
import { ProduceHistoryComponent } from './produce-history.component';
import { ProduceModalComponent } from './produce-modal.component';
import { ProduceNotAvailableComponent } from './produce-parts.component';
import { ProduceRecordComponent } from './produce-record.component';
import { ProduceRecordFormComponent } from './produce-record-form.component';
import { canOpenProduceView, type ProduceView } from './produce-views.logic';
import { ProduceNav } from './produce.nav';
import { ProduceStore } from './produce.store';

const VIEWS: Readonly<Record<ProduceView, Type<unknown>>> = {
  calendar: ProduceCalendarComponent,
  breakdown: ProduceBreakdownComponent,
  forecast: ProduceForecastComponent,
  history: ProduceHistoryComponent,
  record: ProduceRecordComponent,
  farm_data: ProduceFarmDataComponent,
  crop_form: ProduceCropFormComponent,
  event_form: ProduceEventFormComponent,
  record_form: ProduceRecordFormComponent,
};

@Component({
  selector: 'tohfa-produce',
  standalone: true,
  imports: [NgComponentOutlet, ProduceModalComponent],
  providers: [ProduceStore, ProduceDialogs],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <ng-container *ngComponentOutlet="view()"></ng-container>
    @if (dialogs.dialog(); as d) {
      <tohfa-produce-modal [title]="d.title" (closed)="dialogs.dismiss()">
        <p class="ck-note" [class.ck-note-success]="d.tone === 'success'" [class.ck-note-error]="d.tone === 'error'">{{ d.message }}</p>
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
export class ProduceComponent {
  private readonly nav = inject(ProduceNav);
  private readonly store = inject(ProduceStore);
  readonly dialogs = inject(ProduceDialogs);

  readonly view = computed(() => {
    const view = this.nav.view();
    return canOpenProduceView(view, this.store.can) ? VIEWS[view] : ProduceNotAvailableComponent;
  });

  constructor() {
    this.nav.resetHistory();
  }
}
