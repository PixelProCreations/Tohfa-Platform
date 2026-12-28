/**
 * Crop record detail (mobile CropRecordDetailScreen): the record handed over by the list, with no call of its own. The
 * seven pills change nothing but themselves, and no stage date is sent, so every stage shows a dash. After a reload
 * there is no record to show, so the list it came from opens instead.
 */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ProduceHeaderComponent } from './produce-parts.component';
import { GROWTH_STAGE_KEYS, RECORD_PILL_KEYS, recordDetailView } from './produce-records.logic';
import { parentTarget } from './produce-views.logic';
import { PRODUCE_DASH } from './produce.logic';
import { ProduceNav } from './produce.nav';
import { ProduceStore } from './produce.store';
import { pt } from './produce.strings';

@Component({
  selector: 'tohfa-produce-record',
  standalone: true,
  imports: [ProduceHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    @if (view(); as v) {
      <tohfa-produce-header [title]="v.title" [subtitle]="v.subtitle" icon="psychiatry"></tohfa-produce-header>
      <div class="ck-toolbar-card">
        <div class="tabs pc-flush">
          @for (key of pills; track key) {
            <button type="button" class="tab" [class.active]="pill() === key" [attr.aria-pressed]="pill() === key" (click)="pill.set(key)">{{ t(key) }}</button>
          }
        </div>
      </div>
      <div class="grid-2">
        <section class="ck-panel">
          <div class="ck-panel-head">
            <h2>
              <span class="material-symbols-outlined" aria-hidden="true">info</span>
              <span>{{ t('pc.record.id') }}</span>
            </h2>
          </div>
          <div class="ck-panel-body">
            @for (row of v.rows; track row.label) {
              <div class="kv"><span class="kv-label">{{ row.label }}</span><span class="kv-value">{{ row.value }}</span></div>
            }
            <p class="hint pc-save-note pc-flush">{{ t('pc.record.calculated') }}</p>
          </div>
        </section>
        <section class="ck-panel rec-stages">
          <div class="ck-panel-head">
            <h2>
              <span class="material-symbols-outlined" aria-hidden="true">timeline</span>
              <span>{{ t('pc.record.stages') }}</span>
            </h2>
          </div>
          <div class="ck-panel-body">
            @for (key of stages; track key; let last = $last) {
              <div class="kv">
                <span class="row"><span class="material-symbols-outlined" [class.current]="last" aria-hidden="true">{{ last ? 'radio_button_checked' : 'check_circle' }}</span>{{ t(key) }}</span>
                <span class="kv-value">{{ dash }}</span>
              </div>
            }
            <p class="hint pc-save-note pc-flush">{{ t('pc.record.stageNote') }}</p>
          </div>
        </section>
      </div>
    }
  `,
  styles: [
    '.grid-2 > .card.rec-stages { margin-top: 0; }',
    '.rec-stages .kv { align-items: center; }',
    '.rec-stages .material-symbols-outlined { font-size: 20px; color: var(--ok); }',
    '.rec-stages .current { color: var(--tohfa-amber); }',
  ],
})
export class ProduceRecordComponent {
  private readonly store = inject(ProduceStore);
  private readonly nav = inject(ProduceNav);

  readonly t = pt;
  readonly dash = PRODUCE_DASH;
  readonly pills = RECORD_PILL_KEYS;
  readonly stages = GROWTH_STAGE_KEYS;
  readonly pill = signal<(typeof RECORD_PILL_KEYS)[number]>('pc.record.tab.overview');
  readonly view = computed(() => {
    const record = this.store.record();
    return record === null || record.id !== this.nav.id() ? null : recordDetailView(record);
  });

  constructor() {
    if (this.view() === null) this.nav.go(parentTarget(this.nav.target()) ?? { view: 'calendar' }, true);
  }
}
