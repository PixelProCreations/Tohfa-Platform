/**
 * Add / edit one master-list option: name, Tamil name, sort order. Edit PATCHes only what changed and simply closes
 * when nothing did. A failure keeps the popup open and filled, with the reason under the fields.
 */
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal, type OnInit } from '@angular/core';
import {
  CATALOG_KIND_LABEL,
  CATALOG_NAME_MAX,
  buildCatalogCreateBody,
  buildCatalogPatchBody,
  catalogCodeNote,
  catalogErrorText,
  catalogFormValues,
  catalogProblemText,
  validateCatalogForm,
  type CatalogFormValues,
  type CatalogScope,
} from './produce-catalog.logic';
import { ProduceDialogs } from './produce-dialogs';
import { ProduceModalComponent } from './produce-modal.component';
import { inputValue } from './produce.resource';
import { ProduceService } from './produce.service';
import { pt } from './produce.strings';
import type { CatalogOptionDto } from './produce.types';

@Component({
  selector: 'tohfa-produce-catalog-form',
  standalone: true,
  imports: [ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <tohfa-produce-modal [title]="title()" (closed)="close()">
      <form (submit)="save($event)">
        @if (item() === null && scope().parent; as parent) {
          <div class="kv pc-lead"><span class="kv-label">{{ t('produce.catalog.form.parent') }}</span><span class="kv-value">{{ parent.name }}</span></div>
        }
        <label class="field">
          <span class="label">{{ t('produce.catalog.form.name') }}</span>
          <input class="input" data-autofocus [maxLength]="nameMax" [placeholder]="t('produce.catalog.form.namePlaceholder')" [value]="values().name" (input)="set('name', $event)" />
          @if (codeNote(); as note) {
            <span class="hint">{{ note }}</span>
          }
        </label>
        <label class="field">
          <span class="label">{{ t('produce.catalog.form.nameTa') }}</span>
          <input class="input" [maxLength]="nameMax" [placeholder]="t('produce.catalog.form.nameTaPlaceholder')" [value]="values().nameTa" (input)="set('nameTa', $event)" />
        </label>
        <label class="field">
          <span class="label">{{ t('produce.catalog.form.sortOrder') }}</span>
          <input class="input" inputmode="numeric" [placeholder]="t('produce.catalog.form.sortOrderPlaceholder')" [value]="values().sortOrder" (input)="set('sortOrder', $event)" />
          <span class="hint">{{ t('produce.catalog.form.sortOrderHelper') }}</span>
        </label>
        @if (error()) {
          <p class="error-text" role="alert">{{ error() }}</p>
        }
        <div class="btn-row">
          <button type="button" class="btn" (click)="close()">{{ t('produce.cancel') }}</button>
          <button type="submit" class="btn btn-primary" [disabled]="busy()">{{ t('produce.save') }}</button>
        </div>
      </form>
    </tohfa-produce-modal>
  `,
})
export class ProduceCatalogFormComponent implements OnInit {
  private readonly api = inject(ProduceService);
  private readonly dialogs = inject(ProduceDialogs);

  readonly scope = input.required<CatalogScope>();
  /** Null adds a new option. */
  readonly item = input.required<CatalogOptionDto | null>();
  /** A write finished, either way: the list behind it should refetch. */
  readonly settled = output<void>();
  readonly closed = output<void>();

  /** The tab can change while a save is in flight; an output of a destroyed component must not emit. */
  private alive = true;

  readonly t = pt;
  readonly nameMax = CATALOG_NAME_MAX;
  readonly values = signal<CatalogFormValues>({ name: '', nameTa: '', sortOrder: '' });
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  private readonly kind = computed(() => this.item()?.kind ?? this.scope().kind);
  readonly codeNote = computed(() => catalogCodeNote(this.kind(), this.item() ?? undefined));
  readonly title = computed(() =>
    pt(this.item() === null ? 'produce.catalog.form.titleAdd' : 'produce.catalog.form.titleEdit', { kind: pt(CATALOG_KIND_LABEL[this.kind()]) }),
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.alive = false));
  }

  ngOnInit(): void {
    this.values.set(catalogFormValues(this.item() ?? undefined));
  }

  set(field: keyof CatalogFormValues, event: Event): void {
    const value = inputValue(event);
    this.values.update((v) => ({ ...v, [field]: value }));
  }

  /** Not while saving: the answer would have nowhere to show. */
  close(): void {
    if (!this.busy()) this.closed.emit();
  }

  save(event: Event): void {
    event.preventDefault();
    if (this.busy()) return;
    const values = this.values();
    const problem = validateCatalogForm(values);
    this.error.set(problem === null ? null : catalogProblemText(problem));
    if (problem !== null) return;

    const item = this.item();
    const patch = item === null ? null : buildCatalogPatchBody(item, values);
    if (patch !== null && Object.keys(patch).length === 0) {
      this.closed.emit();
      return;
    }
    this.busy.set(true);
    const request = item === null || patch === null ? this.api.createCatalogOption(buildCatalogCreateBody(this.scope(), values)) : this.api.updateCatalogOption(item.id, patch);
    request.subscribe({
      next: () => {
        this.busy.set(false);
        if (this.alive) {
          this.settled.emit();
          this.closed.emit();
        }
        this.dialogs.notice(
          pt(item === null ? 'produce.catalog.addedTitle' : 'produce.catalog.savedTitle'),
          pt(item === null ? 'produce.catalog.addedBody' : 'produce.catalog.savedBody', { name: values.name.trim() }),
          'success',
        );
      },
      error: (err: unknown) => {
        this.busy.set(false);
        if (this.alive) this.settled.emit();
        this.error.set(catalogErrorText(err));
      },
    });
  }
}
