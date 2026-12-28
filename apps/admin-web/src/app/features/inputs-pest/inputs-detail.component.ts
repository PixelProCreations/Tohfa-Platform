/**
 * `view=input_detail`: one catalogue input. Every value is the server's or the dash. A PENDING row is a farmer's
 * request (BR-305): with inputs.catalog.manage the review section approves or rejects it, both needing a category and
 * a manufacturer, a rejection also a reason.
 *
 * Mobile stubs kept as they are: documents, approval history and Deactivate / Terminate / Delete are drawn, disabled.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ProduceGateComponent } from '../produce/produce-parts.component';
import { produceErrorText } from '../produce/produce.logic';
import { Resource } from '../produce/produce.resource';
import { basicRows, buildReviewBody, canReview, compositionRows, inputStatusKey, reviewValuesFromDto, type ReviewErrors, type ReviewValues } from './inputs-catalog.logic';
import { InputsPestTextComponent } from './inputs-pest-fields.component';
import { InputsPestHeaderComponent, InputsPestRowsComponent, InputsPestSectionComponent } from './inputs-pest-parts.component';
import { PERM, isElevatedAdmin } from './inputs-pest-views.logic';
import { InputsPestNav } from './inputs-pest.nav';
import { InputsPestService } from './inputs-pest.service';
import { InputsPestStore } from './inputs-pest.store';
import { NO_VALUE, ipt, type InputsPestStringKey } from './inputs-pest.strings';
import type { ApprovedInputDto } from './inputs-pest.types';

type DetailTab = 'basic' | 'composition' | 'documents' | 'history';

const TABS: readonly { tab: DetailTab; label: InputsPestStringKey }[] = [
  { tab: 'basic', label: 'ip.input.basic' },
  { tab: 'composition', label: 'ip.input.composition' },
  { tab: 'documents', label: 'ip.input.documents' },
  { tab: 'history', label: 'ip.detail.history' },
];

@Component({
  selector: 'tohfa-inputs-detail',
  standalone: true,
  imports: [InputsPestHeaderComponent, InputsPestSectionComponent, InputsPestRowsComponent, InputsPestTextComponent, ProduceGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './inputs-pest-shared.css'],
  template: `
    <tohfa-ip-header icon="inventory_2" [title]="row.data()?.name ?? t('ip.catalog.title')" [subtitle]="subtitle()">
      @if (canManage && row.data()) {
        <button type="button" class="btn" (click)="edit()">
          <span class="material-symbols-outlined" aria-hidden="true">edit</span><span>{{ t('ip.action.edit') }}</span>
        </button>
      }
    </tohfa-ip-header>

    @if (row.data(); as dto) {
      @if (!elevated) {
        <div class="ck-toolbar-card">
          <div class="tabs pc-flush">
            @for (item of tabs; track item.tab) {
              <button type="button" class="tab" [class.active]="tab() === item.tab" [attr.aria-pressed]="tab() === item.tab" (click)="tab.set(item.tab)">{{ t(item.label) }}</button>
            }
          </div>
        </div>
      }

      @if (tab() === 'basic' || tab() === 'composition') {
        <div class="grid-2 ip-block">
          <tohfa-ip-section icon="info" [title]="t('ip.detail.basic')"><tohfa-ip-rows [rows]="basic(dto)"></tohfa-ip-rows></tohfa-ip-section>
          <tohfa-ip-section icon="science" [title]="t('ip.input.composition')"><tohfa-ip-rows [rows]="composition(dto)"></tohfa-ip-rows></tohfa-ip-section>
        </div>
      }

      @if (reviewable(dto.status)) {
        <tohfa-ip-section icon="rate_review" [title]="t('inputsCatalog.review.title')">
          <div class="pc-form-grid">
            <tohfa-ip-text [label]="t('inputsCatalog.review.category')" [value]="review().category" [error]="err('category')" (changed)="set({ category: $event })"></tohfa-ip-text>
            <tohfa-ip-text [label]="t('inputsCatalog.review.manufacturer')" [value]="review().manufacturer" [error]="err('manufacturer')" (changed)="set({ manufacturer: $event })"></tohfa-ip-text>
            <tohfa-ip-text class="pc-span" [label]="t('inputsCatalog.review.reason')" [rows]="3" [value]="review().reason" [error]="err('reason')" (changed)="set({ reason: $event })"></tohfa-ip-text>
          </div>
          @if (failure()) {
            <p class="error-text" role="alert">{{ failure() }}</p>
          }
          <div class="btn-row">
            <button type="button" class="btn btn-danger" [disabled]="saving()" (click)="submit(dto.id, 'reject')">{{ t('inputsCatalog.review.reject') }}</button>
            <button type="button" class="btn btn-primary" [disabled]="saving()" (click)="submit(dto.id, 'approve')">{{ t('inputsCatalog.review.approve') }}</button>
          </div>
        </tohfa-ip-section>
      }

      @if (tab() === 'documents') {
        <tohfa-ip-section icon="description" [title]="t('ip.detail.supporting')">
          @for (doc of documents; track doc) {
            <div class="kv"><span class="kv-label">{{ t(doc) }}</span><button type="button" class="link-btn" disabled>{{ t('ip.detail.viewPdf') }}</button></div>
          }
        </tohfa-ip-section>
      }
      @if (tab() === 'history') {
        <tohfa-ip-section icon="history" [title]="t('ip.detail.history')"><p class="muted">{{ dash }}</p></tohfa-ip-section>
      }

      <section class="ck-panel">
        <div class="ck-panel-body">
          <p class="ck-note ck-note-unavailable pc-flush">{{ t('wiringFarmers.inputs.actionsUnavailable') }}</p>
          <div class="btn-row">
            @for (action of lifecycle; track action) {
              <button type="button" class="btn" disabled>{{ t(action) }}</button>
            }
          </div>
        </div>
      </section>
    } @else {
      <tohfa-produce-gate [loading]="row.loading()" [error]="loadError()" (retry)="row.reload()"></tohfa-produce-gate>
    }
  `,
})
export class InputsDetailComponent {
  private readonly api = inject(InputsPestService);
  private readonly nav = inject(InputsPestNav);
  private readonly store = inject(InputsPestStore);

  readonly t = ipt;
  readonly dash = NO_VALUE;
  readonly tabs = TABS;
  readonly documents = ['ip.detail.msds', 'ip.detail.npop', 'ip.detail.label'] as const;
  readonly basic = basicRows;
  readonly composition = compositionRows;
  readonly canManage = this.store.can(PERM.inputsManage);
  readonly elevated = isElevatedAdmin(this.store.can);
  readonly lifecycle: readonly InputsPestStringKey[] = this.elevated ? ['ip.detail.deactivateAccount', 'ip.detail.terminate', 'ip.detail.delete'] : ['ip.detail.deactivate'];

  readonly tab = signal<DetailTab>('basic');
  readonly row = new Resource<ApprovedInputDto>();
  readonly loadError = computed(() => (this.row.error() === null ? null : produceErrorText(this.row.error())));
  readonly subtitle = computed(() => {
    const dto = this.row.data();
    if (dto === undefined || this.elevated) return null;
    const status = inputStatusKey(dto.status);
    return ipt('ip.catalog.metaRequest', { code: dto.code, type: status === null ? NO_VALUE : ipt(status) });
  });

  readonly review = signal<ReviewValues>(reviewValuesFromDto(null));
  private readonly reviewErrors = signal<ReviewErrors>({});
  readonly failure = signal<string | null>(null);
  readonly saving = signal(false);

  constructor() {
    const id = this.nav.id();
    if (id !== undefined) this.row.load(id, () => this.api.input(id));
    effect(
      () => {
        const dto = this.row.data();
        if (dto !== undefined) this.review.set(reviewValuesFromDto(dto));
      },
      { allowSignalWrites: true },
    );
  }

  reviewable(status: string): boolean {
    return canReview(status, this.canManage);
  }

  edit(): void {
    this.nav.go('edit_input', this.nav.id());
  }

  err(field: keyof ReviewValues): string | null {
    const key = this.reviewErrors()[field];
    return key === undefined ? null : ipt(key);
  }

  set(patch: Partial<ReviewValues>): void {
    this.review.update((v) => ({ ...v, ...patch }));
  }

  submit(id: string, kind: 'approve' | 'reject'): void {
    if (this.saving()) return;
    const result = buildReviewBody(kind, this.review());
    this.reviewErrors.set(result.ok ? {} : result.errors);
    if (!result.ok) return;
    this.failure.set(null);
    this.saving.set(true);
    this.api.updateInput(id, result.body).subscribe({
      next: this.nav.backFromHere(),
      error: (err: unknown) => {
        this.saving.set(false);
        this.failure.set(produceErrorText(err));
      },
    });
  }
}
