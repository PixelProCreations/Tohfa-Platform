/** The crop picker of both price forms: category chips over the active crops of the crop master. */
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { PricingCategoryChipsComponent, PricingGateComponent } from './pricing-parts.component';
import type { CropOption } from './pricing-forms.logic';
import { PricingStore } from './pricing.store';
import { prt } from './pricing.strings';

@Component({
  selector: 'tohfa-pr-crop-picker',
  standalone: true,
  imports: [ProduceModalComponent, PricingCategoryChipsComponent, PricingGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './pricing-shared.css'],
  template: `
    <tohfa-produce-modal [title]="title()" (closed)="closed.emit()">
      <tohfa-pr-category-chips [categories]="store.categories()" [(value)]="category"></tohfa-pr-category-chips>
      <tohfa-pr-gate [ready]="!store.cropsLoading()" [error]="store.cropsError()" (retry)="store.reloadCrops()"></tohfa-pr-gate>
      <div class="pr-options">
        @for (c of shown(); track c.cropId) {
          <button type="button" class="pr-option" [class.selected]="c.cropId === selectedId()" [attr.data-testid]="'pricing.crop.' + c.cropId" (click)="picked.emit(c)">
            <span>{{ c.cropName }}</span>
            @if (c.categoryName) {
              <span class="caption">{{ c.categoryName }}</span>
            }
          </button>
        } @empty {
          @if (!store.cropsLoading() && !store.cropsError()) {
            <p class="state-subtitle">{{ t('pricing.web.none') }}</p>
          }
        }
      </div>
    </tohfa-produce-modal>
  `,
})
export class PricingCropPickerComponent {
  readonly store = inject(PricingStore);
  readonly title = input.required<string>();
  readonly selectedId = input('');
  readonly picked = output<CropOption>();
  readonly closed = output<void>();
  readonly t = prt;
  readonly category = signal('');
  readonly shown = computed(() => this.store.cropOptions().filter((c) => this.category() === '' || c.categoryId === this.category()));
}
