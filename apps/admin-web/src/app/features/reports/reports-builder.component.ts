/**
 * Report Builder and Add Report Field (mobile ReportBuilderScreen, ReportAddFieldScreen). The fields live in the page:
 * no endpoint saves, schedules or generates a report, so Save Template is disabled and says so. Mobile claims
 * "Template Saved" here without saving anything.
 */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FIELD_CATEGORIES, fieldCategoryLabel, filterFields, type FieldFilter } from './reports-builder.logic';
import { RP_PARTS, RP_STYLES } from './reports-parts.component';
import { canOpen, canOpenProfitLoss } from './reports-views.logic';
import { ReportsNav } from './reports.nav';
import { ReportsStore } from './reports.store';
import { rt } from './reports.strings';

@Component({
  selector: 'tohfa-rp-builder',
  standalone: true,
  imports: [...RP_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <tohfa-rp-header [title]="t('reports.web.builder.title')" [subtitle]="t('reports.web.builder.subtitle')"></tohfa-rp-header>
    <h2 class="section-title">{{ t('reports.web.builder.templates') }}</h2>
    <div class="pc-cards">
      @for (card of templates; track card.id) {
        <button type="button" class="pc-card-button" [attr.data-testid]="'reports.template.' + card.id" (click)="open(card.id)">
          <span class="ck-title-chip"><span class="material-symbols-outlined" aria-hidden="true">{{ card.icon }}</span></span>
          <span class="pc-card-button-main">
            <span class="name">{{ card.title }}</span>
            <span class="pc-line">{{ card.subtitle }}</span>
          </span>
          <span class="material-symbols-outlined pc-card-arrow" aria-hidden="true">chevron_right</span>
        </button>
      }
    </div>

    <section class="card rp-section">
      <h2 class="section-title">{{ t('reports.web.builder.custom') }}</h2>
      @for (field of store.fields(); track field) {
        <div class="ck-row">
          <span class="ck-row-main name" data-testid="reports.builder.field">{{ field }}</span>
          <button type="button" class="btn btn-sm" [attr.aria-label]="t('reports.web.builder.remove', { name: field })" (click)="remove(field)">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
      }
      <p class="ck-note ck-note-unavailable">{{ t('reports.web.builder.unavailable') }}</p>
      <div class="btn-row">
        <button type="button" class="btn" data-testid="reports.builder.add" (click)="nav.go({ view: 'builder-field' })">{{ t('reports.web.builder.add') }}</button>
        <button type="button" class="btn btn-primary" disabled data-testid="reports.builder.save" [title]="t('reports.web.builder.unavailable')">{{ t('reports.web.builder.save') }}</button>
      </div>
    </section>
  `,
})
export class ReportsBuilderComponent {
  readonly nav = inject(ReportsNav);
  readonly store = inject(ReportsStore);
  readonly t = rt;
  readonly templates = (
    [
      { id: 'profit-loss', icon: 'bar_chart', title: rt('reports.web.builder.pl'), subtitle: rt('reports.web.builder.plSub') },
      { id: 'farmers', icon: 'groups', title: rt('reports.web.builder.farmers'), subtitle: rt('reports.web.builder.farmersSub') },
      { id: 'warehouse-ops', icon: 'warehouse', title: rt('reports.web.builder.warehouse'), subtitle: rt('reports.web.builder.warehouseSub') },
    ] as const
  ).filter(({ id }) => (id === 'profit-loss' ? canOpenProfitLoss(this.store.can) : canOpen(id, this.store.can)));

  open(id: 'profit-loss' | 'farmers' | 'warehouse-ops'): void {
    if (id === 'profit-loss') this.nav.profitLoss();
    else this.nav.go({ view: id, from: 'builder' });
  }

  remove(name: string): void {
    this.store.fields.update((fields) => fields.filter((field) => field !== name));
  }
}

@Component({
  selector: 'tohfa-rp-builder-field',
  standalone: true,
  imports: [...RP_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <tohfa-rp-header [title]="t('reports.web.addField.title')" [subtitle]="t('reports.web.addField.subtitle')">
      <button type="button" class="btn btn-primary" data-testid="reports.addField.done" (click)="nav.back()">{{ t('reports.web.addField.done') }}</button>
    </tohfa-rp-header>
    <tohfa-pr-search class="fin-block" [placeholder]="t('reports.web.addField.search')" [(value)]="search"></tohfa-pr-search>
    <tohfa-rp-chips name="field" [label]="t('reports.web.recent.category')" [options]="categories" [value]="category()" (valueChange)="setCategory($event)"></tohfa-rp-chips>
    <div class="pc-cards">
      @for (field of fields(); track field.id) {
        <div class="card" data-testid="reports.addField.option">
          <div class="row-between">
            <span class="name">{{ field.name }}</span>
            <tohfa-fin-badge [label]="field.category" tone="muted"></tohfa-fin-badge>
          </div>
          <p class="caption">{{ field.description }}</p>
          <div class="btn-row">
            <button type="button" class="btn btn-sm" [disabled]="has(field.name)" (click)="add(field.name)">{{ has(field.name) ? t('reports.web.addField.added') : t('reports.web.addField.add') }}</button>
          </div>
        </div>
      }
    </div>
    @if (fields().length === 0) {
      <tohfa-pr-empty [title]="t('reports.addField.empty.title')" [body]="t('reports.addField.empty.message')"></tohfa-pr-empty>
    }
  `,
})
export class ReportsBuilderFieldComponent {
  readonly nav = inject(ReportsNav);
  private readonly store = inject(ReportsStore);
  readonly t = rt;
  readonly categories = FIELD_CATEGORIES.map((category) => ({ value: category, label: fieldCategoryLabel(category) }));
  readonly category = signal<FieldFilter>('All');
  readonly search = signal('');
  readonly fields = computed(() => filterFields(this.category(), this.search()));

  has(name: string): boolean {
    return this.store.fields().includes(name);
  }

  add(name: string): void {
    if (!this.has(name)) this.store.fields.update((fields) => [...fields, name]);
  }

  setCategory(value: string): void {
    this.category.set(FIELD_CATEGORIES.find((category) => category === value) ?? 'All');
  }
}
