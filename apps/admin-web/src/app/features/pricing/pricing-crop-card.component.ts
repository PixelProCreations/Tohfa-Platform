/** One crop with its Grade 1 / 2 / 3 prices: the card both the ceiling list and the retail list draw (mobile CropGradeCard). */
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { noValue } from './pricing-ceiling.logic';
import { prt } from './pricing.strings';

export interface CropCardView {
  id: string;
  cropName: string | null;
  categoryName: string | null;
  imageUrl: string | null;
  dateLine: string;
  /** Already formatted: "₹280/kg" or the dash. */
  cells: readonly { key: string; label: string; price: string }[];
  badge: { label: string; tone: 'ok' | 'type' | 'err' } | null;
  actions: readonly { key: string; label: string }[];
}

@Component({
  selector: 'tohfa-pr-crop-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './pricing-shared.css'],
  template: `
    @if (card(); as c) {
      <article class="card stack">
        <button type="button" class="pr-card-open" [disabled]="!pressable()" [attr.aria-label]="t('pricing.web.cardOpen', { crop: name() })" (click)="opened.emit()">
          <span class="pr-thumb">
            @if (c.imageUrl && c.imageUrl !== brokenUrl()) {
              <img [src]="c.imageUrl" [alt]="t('pricing.web.cropPicture', { crop: name() })" (error)="brokenUrl.set(c.imageUrl)" />
            } @else {
              <span aria-hidden="true">{{ initial() }}</span>
            }
          </span>
          <span class="pr-card-main">
            <span class="pc-card-title">{{ name() }}</span>
            @if (c.categoryName) {
              <p class="pc-line">{{ c.categoryName }}</p>
            }
            <p class="pc-line">{{ c.dateLine }}</p>
          </span>
          @if (pressable()) {
            <span class="material-symbols-outlined pc-card-arrow" aria-hidden="true">chevron_right</span>
          }
        </button>
        <dl class="pr-strip pc-flush">
          @for (cell of c.cells; track cell.key) {
            <div>
              <dt>{{ cell.label }}</dt>
              <dd>{{ cell.price }}</dd>
            </div>
          }
          @if (c.badge; as b) {
            <span class="badge" [class.badge-ok]="b.tone === 'ok'" [class.badge-type]="b.tone === 'type'" [class.badge-err]="b.tone === 'err'">{{ b.label }}</span>
          }
        </dl>
        @if (c.actions.length > 0) {
          <div class="pc-card-actions">
            @for (a of c.actions; track a.key) {
              <button type="button" class="btn btn-sm" (click)="action.emit(a.key)">{{ a.label }}</button>
            }
          </div>
        }
      </article>
    }
  `,
})
export class PricingCropCardComponent {
  readonly card = input.required<CropCardView>();
  readonly pressable = input(true);
  readonly opened = output<void>();
  readonly action = output<string>();
  readonly t = prt;
  /** Crop pictures are short-lived signed URLs; one that no longer loads falls back to the initial. */
  readonly brokenUrl = signal<string | null>(null);
  readonly name = computed(() => this.card().cropName ?? noValue());
  readonly initial = computed(() => (this.card().cropName ?? prt('pricing.web.missingText')).slice(0, 1).toUpperCase());
}
