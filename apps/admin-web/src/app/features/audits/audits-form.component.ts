/**
 * Schedule Audit form (mobile ScheduleAuditFormScreen): with an audit it edits / reschedules it, without one it
 * schedules a new one. The Super Admin flow opens it only with an audit; mobile has no button for a new one.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { PricingGateComponent } from '../pricing/pricing-parts.component';
import { PagedList } from '../pricing/pricing.resource';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { produceErrorText } from '../produce/produce.logic';
import { Resource, inputValue } from '../produce/produce.resource';
import { NO_VALUE } from './audits-dates.logic';
import {
  auditorFieldValue,
  buildCreateBody,
  buildUpdateBody,
  draftFromAudit,
  emptyDraft,
  farmOptions,
  farmerOptionLabel,
  type ScheduleAuditDraft,
} from './audits-form.logic';
import { AuditsHeaderComponent } from './audits-parts.component';
import type { Choice } from './audits-schedule.logic';
import { PERM } from './audits-views.logic';
import { AuditsNav } from './audits.nav';
import { AuditsService } from './audits.service';
import { AuditsStore } from './audits.store';
import { at } from './audits.strings';
import type { AuditDetailDto, AuditFarmerDto, FarmerListItemDto } from './audits.types';

type Picker = 'farmer' | 'farm' | 'auditor';

@Component({
  selector: 'tohfa-au-form',
  standalone: true,
  imports: [AuditsHeaderComponent, PricingGateComponent, ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    <tohfa-au-header [title]="t('admin.audits.form.title')"></tohfa-au-header>

    @if (!ready()) {
      <tohfa-pr-gate [ready]="false" [error]="store.audit.error()" (retry)="store.audit.reload()"></tohfa-pr-gate>
    } @else {
      <form class="card" (submit)="submit($event)">
        <h2 class="section-title">{{ t('admin.audits.form.section.info') }}</h2>
        <div class="pc-form-grid">
          <label class="field">
            <span class="label">{{ t('admin.audits.form.field.auditId') }}</span>
            <input class="input" disabled [value]="dash" />
          </label>
          <label class="field">
            <span class="label">{{ t('admin.audits.form.field.duration') }}</span>
            <!-- The API records no duration; the field is disabled on mobile too. -->
            <input class="input" disabled [value]="dash" />
          </label>
          <label class="field">
            <span class="label">{{ t('admin.audits.form.field.date') }}</span>
            <input
              class="input"
              data-testid="audits.form.date"
              [placeholder]="t('admin.audits.form.placeholder.date')"
              [disabled]="!editable()"
              [value]="draft().date"
              (input)="patch({ date: read($event) })"
            />
          </label>
          <label class="field">
            <span class="label">{{ t('admin.audits.form.field.startTime') }}</span>
            <input
              class="input"
              data-testid="audits.form.time"
              [placeholder]="t('admin.audits.form.placeholder.time')"
              [disabled]="!editable()"
              [value]="draft().startTime"
              (input)="patch({ startTime: read($event) })"
            />
          </label>
        </div>

        <h2 class="section-title">{{ t('admin.audits.form.section.farmer') }}</h2>
        <div class="pc-form-grid">
          <div class="field">
            <span class="label">{{ t('admin.audits.form.field.farmer') }}</span>
            <button type="button" class="btn au-picker" data-testid="audits.form.farmer" [disabled]="!farmerPickable()" (click)="open('farmer')">
              <span>{{ draft().farmerLabel }}</span><span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
            </button>
          </div>
          <div class="field">
            <span class="label">{{ t('admin.audits.form.field.farm') }}</span>
            <button type="button" class="btn au-picker" data-testid="audits.form.farm" [disabled]="!farmPickable()" (click)="open('farm')">
              <span>{{ draft().farmLabel }}</span><span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
            </button>
            <span class="hint">{{ t('admin.audits.form.farmHint') }}</span>
          </div>
        </div>

        <h2 class="section-title">{{ t('admin.audits.form.section.auditor') }}</h2>
        <div class="field">
          <span class="label">{{ t('admin.audits.form.field.auditor') }}</span>
          <button type="button" class="btn au-picker" [disabled]="!editable() || draft().auditType !== 'INTERNAL'" (click)="open('auditor')">
            <span>{{ auditor() }}</span><span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
          </button>
        </div>

        @if (error(); as e) {
          <p class="error-text" role="alert" data-testid="audits.form.error">{{ e }}</p>
        }
        <div class="btn-row">
          <button type="button" class="btn" (click)="saveDraft()">{{ t('admin.audits.form.saveDraft') }}</button>
          <button type="submit" class="btn btn-primary" data-testid="audits.form.submit" [disabled]="!editable() || saving()">{{ t('admin.audits.form.submit') }}</button>
        </div>
      </form>
    }

    @if (picker(); as kind) {
      <tohfa-produce-modal [title]="t(pickerTitle[kind])" (closed)="picker.set(null)">
        @switch (kind) {
          @case ('farmer') {
            @if (!farmers.loaded() || farmers.error()) {
              <tohfa-pr-gate [ready]="false" [error]="farmers.error()" (retry)="farmers.reload()"></tohfa-pr-gate>
            }
          }
          @case ('farm') {
            <tohfa-pr-gate [ready]="farmer.data() !== undefined" [error]="farmer.error()" (retry)="farmer.reload()"></tohfa-pr-gate>
          }
        }
        <div class="au-options">
          @for (o of options(); track o.id) {
            <button type="button" class="au-option" (click)="pick(kind, o)">{{ o.label }}</button>
          } @empty {
            <!-- No endpoint lists the auditors, so the auditor popup offers only the dash (mobile). -->
            <p class="caption">{{ dash }}</p>
          }
        </div>
        @if (kind === 'farmer' && farmers.hasMore()) {
          <button type="button" class="btn" [disabled]="farmers.loading()" (click)="farmers.loadMore()">{{ t('admin.audits.web.loadMore') }}</button>
        }
      </tohfa-produce-modal>
    }
  `,
})
export class AuditsFormComponent {
  private readonly api = inject(AuditsService);
  private readonly nav = inject(AuditsNav);
  readonly store = inject(AuditsStore);
  readonly t = at;
  readonly dash = NO_VALUE;
  readonly read = inputValue;
  readonly pickerTitle = {
    farmer: 'admin.audits.form.picker.farmer',
    farm: 'admin.audits.form.picker.farm',
    auditor: 'admin.audits.form.picker.auditor',
  } as const;

  private readonly id = this.nav.target().id;
  private readonly canListFarmers = this.store.can(PERM.farmers);
  private readonly audit = computed(() => (this.id === undefined ? undefined : this.store.audit.data()));

  readonly draft = signal<ScheduleAuditDraft>(emptyDraft());
  readonly ready = signal(this.id === undefined);
  readonly picker = signal<Picker | null>(null);
  readonly error = signal<string | null>(null);
  readonly saving = signal(false);
  readonly farmers = new PagedList<FarmerListItemDto>();
  readonly farmer = new Resource<AuditFarmerDto>();

  /** PATCH takes SCHEDULED audits only. */
  readonly editable = computed(() => this.store.can(PERM.schedule) && (this.id === undefined || this.audit()?.status === 'SCHEDULED'));
  readonly farmerPickable = computed(() => this.editable() && this.id === undefined && this.canListFarmers);
  readonly farmPickable = computed(() => this.editable() && this.canListFarmers && this.draft().farmerId !== null);
  readonly auditor = computed(() => auditorFieldValue(this.audit(), this.draft()));
  readonly options = computed<readonly Choice[]>(() => {
    switch (this.picker()) {
      case 'farmer':
        return this.farmers.items().map((f) => ({ id: f.id, label: farmerOptionLabel(f) }));
      case 'farm': {
        const farmer = this.farmer.data();
        return farmer === undefined ? [] : farmOptions(farmer);
      }
      default:
        return [];
    }
  });

  constructor() {
    if (this.id === undefined) {
      this.draft.set(this.store.newDraft() ?? emptyDraft());
      return;
    }
    this.store.open(this.id);
    // Once, from the fresh read: a later answer must not overwrite what was typed.
    effect(
      () => {
        const audit = this.audit();
        if (audit === undefined || this.store.audit.loading() || untracked(this.ready)) return;
        this.draft.set(draftFromAudit(audit));
        this.ready.set(true);
      },
      { allowSignalWrites: true },
    );
  }

  patch(change: Partial<ScheduleAuditDraft>): void {
    this.draft.update((d) => ({ ...d, ...change }));
    this.error.set(null);
  }

  open(kind: Picker): void {
    this.picker.set(kind);
    const { farmerId } = this.draft();
    if (kind === 'farmer' && !this.farmers.loaded()) this.farmers.load((cursor) => this.api.farmers(cursor));
    if (kind === 'farm' && farmerId !== null) this.farmer.load(farmerId, () => this.api.farmer(farmerId));
  }

  pick(kind: Picker, choice: Choice): void {
    if (kind === 'farmer') this.patch({ farmerId: choice.id, farmerLabel: choice.label, farmId: null, farmLabel: NO_VALUE });
    if (kind === 'farm') this.patch({ farmId: choice.id, farmLabel: choice.label });
    this.picker.set(null);
  }

  /** In memory only, and a new audit's only: mobile does not bring back a draft of an existing audit either. */
  saveDraft(): void {
    if (this.id === undefined) this.store.newDraft.set(this.draft());
    this.nav.back();
  }

  submit(event: Event): void {
    event.preventDefault();
    if (!this.editable() || this.saving()) return;
    const audit = this.audit();
    if (audit === undefined) {
      const result = buildCreateBody(this.draft());
      if (result.ok) void this.send(this.api.create(result.body));
      else this.error.set(result.error);
    } else {
      const result = buildUpdateBody(audit, this.draft());
      if (result.ok) void this.send(this.api.update(audit.id, result.body));
      else this.error.set(result.error);
    }
  }

  private async send(request: Observable<AuditDetailDto>): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(request);
      if (this.id === undefined) this.store.newDraft.set(null);
      this.nav.back();
    } catch (err) {
      this.error.set(produceErrorText(err));
    } finally {
      this.saving.set(false);
    }
  }
}
