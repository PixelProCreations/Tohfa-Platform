/**
 * `view=crop_form`: Add Crop Type, or with `id` Edit (read-only with `mode=view`). An edit form is never drawn without
 * its crop, even for a moment: it would save a second copy. The id may also be a crop code, which is what the
 * inventory module's crop page links with.
 */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ProduceCropEditorComponent } from './produce-crop-editor.component';
import { ProduceGateComponent, ProduceHeaderComponent } from './produce-parts.component';
import { findCrop } from './produce-views.logic';
import { produceErrorText } from './produce.logic';
import { ProduceNav } from './produce.nav';
import { ProduceStore } from './produce.store';
import { pt } from './produce.strings';

@Component({
  selector: 'tohfa-produce-crop-form',
  standalone: true,
  imports: [ProduceHeaderComponent, ProduceGateComponent, ProduceCropEditorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tohfa-produce-header [title]="title()" icon="eco"></tohfa-produce-header>
    @if (nav.id() === undefined) {
      <tohfa-produce-crop-editor [crop]="null" [readOnly]="false"></tohfa-produce-crop-editor>
    } @else if (crop()) {
      <tohfa-produce-crop-editor [crop]="crop() ?? null" [readOnly]="readOnly()"></tohfa-produce-crop-editor>
    } @else {
      <tohfa-produce-gate [loading]="store.crops.loading()" [error]="error()" (retry)="store.crops.reload()"></tohfa-produce-gate>
    }
  `,
})
export class ProduceCropFormComponent {
  readonly nav = inject(ProduceNav);
  readonly store = inject(ProduceStore);

  readonly readOnly = computed(() => this.nav.target().mode === 'view');
  readonly crop = computed(() => {
    const id = this.nav.id();
    return id === undefined ? undefined : findCrop(this.store.crops.data()?.items ?? [], id);
  });
  readonly error = computed(() => (this.store.crops.error() ? produceErrorText(this.store.crops.error()) : null));
  readonly title = computed(() =>
    pt(this.nav.id() === undefined ? 'produce.addCrop.titleAdd' : this.readOnly() ? 'produce.addCrop.titleView' : 'produce.addCrop.titleEdit'),
  );

  constructor() {
    this.store.loadCrops();
  }
}
