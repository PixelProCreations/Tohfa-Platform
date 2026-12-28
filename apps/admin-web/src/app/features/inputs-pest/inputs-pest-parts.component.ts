/** The small shared pieces of the Inputs & Pest views: page header, message card, section and label / value rows. */
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { DetailRow } from './inputs-catalog.logic';
import { deniedView } from './inputs-pest-views.logic';
import { InputsPestNav } from './inputs-pest.nav';
import { InputsPestStore } from './inputs-pest.store';
import { ipt } from './inputs-pest.strings';

const STYLES = ['../community/community-shared.css', '../produce/produce-shared.css', './inputs-pest-shared.css'];

@Component({
  selector: 'tohfa-ip-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    <header class="ck-page-header">
      <div class="ck-title-wrap">
        <span class="ck-title-chip"><span class="material-symbols-outlined" aria-hidden="true">{{ icon() }}</span></span>
        <div>
          <h1 class="ck-title">{{ title() }}</h1>
          @if (subtitle()) {
            <p class="ck-subtitle">{{ subtitle() }}</p>
          }
        </div>
      </div>
      <div class="ck-header-actions">
        <ng-content></ng-content>
        <button type="button" class="btn pc-back-btn" (click)="nav.back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          <span>{{ t('ip.web.back') }}</span>
        </button>
      </div>
    </header>
  `,
})
export class InputsPestHeaderComponent {
  readonly nav = inject(InputsPestNav);
  readonly title = input.required<string>();
  readonly subtitle = input<string | null>(null);
  readonly icon = input('pest_control');
  readonly t = ipt;
}

/** An empty list, or a feature the server does not offer. */
@Component({
  selector: 'tohfa-ip-empty',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    <div class="card state" role="status">
      @if (icon(); as ic) {
        <div class="ip-empty-icon"><span class="material-symbols-outlined" aria-hidden="true">{{ ic }}</span></div>
      }
      <p class="state-title">{{ title() }}</p>
      @if (body()) {
        <p class="state-subtitle">{{ body() }}</p>
      }
    </div>
  `,
})
export class InputsPestEmptyComponent {
  readonly title = input.required<string>();
  readonly body = input<string | null>(null);
  readonly icon = input<string | null>(null);
}

/** A view the caller holds no docs/rbac.json code for: nothing is requested. The server enforces it again. */
@Component({
  selector: 'tohfa-ip-denied',
  standalone: true,
  imports: [InputsPestHeaderComponent, InputsPestEmptyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tohfa-ip-header [title]="t('ip.title')"></tohfa-ip-header>
    @if (denied(); as d) {
      <tohfa-ip-empty icon="lock" [title]="t(d.title)" [body]="t(d.body)"></tohfa-ip-empty>
    }
  `,
})
export class InputsPestDeniedComponent {
  private readonly nav = inject(InputsPestNav);
  private readonly store = inject(InputsPestStore);
  readonly denied = computed(() => deniedView(this.nav.view(), this.store.can));
  readonly t = ipt;
}

@Component({
  selector: 'tohfa-ip-section',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    <section class="ck-panel ip-block">
      <div class="ck-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">{{ icon() }}</span><span>{{ title() }}</span></h2>
        <ng-content select="[sectionAction]"></ng-content>
      </div>
      <div class="ck-panel-body"><ng-content></ng-content></div>
    </section>
  `,
})
export class InputsPestSectionComponent {
  readonly title = input.required<string>();
  readonly icon = input('list_alt');
}

@Component({
  selector: 'tohfa-ip-rows',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    @for (row of rows(); track row.label) {
      <div class="kv"><span class="kv-label">{{ row.label }}</span><span class="kv-value">{{ row.value }}</span></div>
    }
  `,
})
export class InputsPestRowsComponent {
  readonly rows = input.required<readonly DetailRow[]>();
}
