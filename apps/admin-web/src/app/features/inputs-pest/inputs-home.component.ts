/**
 * `/inputs-pest`: the home (BR-312). Exact counts and the latest rows of the two summary endpoints; a figure that is
 * loading, failed or not viewable is a dash, never a zero. As on mobile, every input card opens the unfiltered catalogue.
 */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { produceErrorText } from '../produce/produce.logic';
import { Resource } from '../produce/produce.resource';
import { attentionView, canViewInputs, canViewPests, countText, inputActivityRows, pestActivityRows, type HomeBadgeTone } from './inputs-home.logic';
import { InputsPestHeaderComponent, InputsPestSectionComponent } from './inputs-pest-parts.component';
import { canManageWeatherNotes } from './inputs-weather.logic';
import type { InputsPestView } from './inputs-pest-views.logic';
import { InputsPestNav } from './inputs-pest.nav';
import { InputsPestService } from './inputs-pest.service';
import { InputsPestStore } from './inputs-pest.store';
import { NO_VALUE, ipt, type InputsPestStringKey } from './inputs-pest.strings';
import type { InputsSummaryDto, PestLibrarySummaryDto } from './inputs-pest.types';

interface HomeRow {
  id: string;
  title: string;
  badge: string;
  badgeClass: string;
  subtitle: string;
}

const BADGE_CLASS: Readonly<Record<HomeBadgeTone, string>> = { approved: 'badge badge-ok', pending: 'badge badge-warn', inactive: 'badge badge-err' };

@Component({
  selector: 'tohfa-inputs-home',
  standalone: true,
  imports: [InputsPestHeaderComponent, InputsPestSectionComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './inputs-pest-shared.css'],
  template: `
    <tohfa-ip-header [title]="t('ip.title')"></tohfa-ip-header>

    <div class="ip-kpis">
      @for (kpi of kpis(); track kpi.label) {
        <button type="button" [class]="'ck-stat ' + kpi.tone" (click)="nav.go(kpi.view)">
          <span class="ck-stat-meta">
            <p class="ck-stat-value">{{ kpi.value }}</p>
            <p class="ck-stat-label">{{ t(kpi.label) }}</p>
          </span>
          <span class="ck-stat-icon"><span class="material-symbols-outlined" aria-hidden="true">{{ kpi.icon }}</span></span>
        </button>
      }
    </div>
    <p class="caption ip-block">{{ t('ip.home.footnote') }}</p>

    @if (failure(); as message) {
      <div class="ck-note ck-note-error" role="alert">
        <span class="ip-row-text">{{ t('inputsPestHome.live.loadError') }} {{ message }}</span>
        <button type="button" class="link-btn" (click)="retry()">{{ t('inputsPestHome.live.retry') }}</button>
      </div>
    }

    <div class="grid-2 ip-block">
      <tohfa-ip-section icon="inventory_2" [title]="t('ip.home.activity')">
        <button sectionAction type="button" class="link-btn" (click)="nav.go('catalog')">{{ t('ip.home.view') }}</button>
        @for (row of inputRows(); track row.id) {
          <button type="button" class="click-row" (click)="nav.go('catalog')">
            <span class="ip-row-text"><span class="name">{{ row.title }}</span><span class="meta">{{ row.subtitle }}</span></span>
            <span [class]="row.badgeClass">{{ row.badge }}</span>
            <span class="material-symbols-outlined ip-row-arrow" aria-hidden="true">chevron_right</span>
          </button>
        } @empty {
          <p class="muted">{{ inputsNote() }}</p>
        }
      </tohfa-ip-section>

      <tohfa-ip-section icon="bug_report" [title]="t('ip.home.library')">
        <button sectionAction type="button" class="link-btn" (click)="nav.go('pest_library')">{{ t('ip.home.view') }}</button>
        @for (row of pestRows(); track row.id) {
          <button type="button" class="click-row" (click)="nav.go('pest_library')">
            <span class="ip-row-text"><span class="name">{{ row.title }}</span><span class="meta">{{ row.subtitle }}</span></span>
            <span [class]="row.badgeClass">{{ row.badge }}</span>
            <span class="material-symbols-outlined ip-row-arrow" aria-hidden="true">chevron_right</span>
          </button>
        } @empty {
          <p class="muted">{{ pestsNote() }}</p>
        }
      </tohfa-ip-section>
    </div>

    <tohfa-ip-section icon="warning" [title]="t('ip.home.attention')">
      @if (attention(); as a) {
        @if (a.needsAttention) {
          <button type="button" class="click-row" (click)="nav.go('catalog')">
            <span class="ip-row-text">
              <span class="name">{{ a.title }}</span>
              @if (a.subtitle) {
                <span class="meta">{{ a.subtitle }}</span>
              }
            </span>
            <span class="badge badge-err">{{ a.badge }}</span>
            <span class="material-symbols-outlined ip-row-arrow" aria-hidden="true">chevron_right</span>
          </button>
        } @else {
          <p class="muted">{{ a.title }}</p>
        }
      } @else {
        <p class="muted">{{ viewInputs ? dash : t('inputsCatalog.list.noAccess') }}</p>
      }
    </tohfa-ip-section>

    <tohfa-ip-section icon="bolt" [title]="t('ip.home.quick')">
      <div class="ip-quick">
        @for (action of quickActions; track action.view) {
          <button type="button" class="ip-quick-card" (click)="nav.go(action.view)">
            <span class="ip-quick-left">
              <span class="ip-quick-icon"><span class="material-symbols-outlined" aria-hidden="true">{{ action.icon }}</span></span>
              <span>{{ t(action.label) }}</span>
            </span>
            <span class="material-symbols-outlined ip-quick-arrow" aria-hidden="true">chevron_right</span>
          </button>
        }
      </div>
    </tohfa-ip-section>
  `,
})
export class InputsHomeComponent {
  private readonly api = inject(InputsPestService);
  private readonly store = inject(InputsPestStore);
  readonly nav = inject(InputsPestNav);

  readonly t = ipt;
  readonly dash = NO_VALUE;
  readonly viewInputs = canViewInputs(this.store.can);
  readonly viewPests = canViewPests(this.store.can);
  private readonly inputs = new Resource<InputsSummaryDto>();
  private readonly pests = new Resource<PestLibrarySummaryDto>();

  readonly kpis = computed(() => {
    const i = this.inputs.data();
    const p = this.pests.data();
    const card = (label: InputsPestStringKey, value: number | undefined, icon: string, tone: string, view: InputsPestView = 'catalog') => ({ label, value: countText(value), icon, tone, view });
    return [
      card('ip.home.total', i?.total, 'inventory_2', ''),
      card('ip.home.approved', i?.approved, 'verified', 'tone-ok'),
      card('ip.home.pending', i?.pending, 'pending_actions', 'tone-warning'),
      card('ip.home.inactive', i?.inactive, 'block', 'tone-danger'),
      card('ip.home.pests', p?.pests, 'bug_report', '', 'pest_library'),
      card('ip.home.guides', p?.guides, 'menu_book', '', 'application_guides'),
    ];
  });

  readonly inputRows = computed<HomeRow[]>(() =>
    inputActivityRows(this.inputs.data()?.recent ?? [], new Date()).map(({ tone, ...row }) => ({ ...row, badgeClass: BADGE_CLASS[tone] })),
  );
  readonly pestRows = computed<HomeRow[]>(() =>
    pestActivityRows(this.pests.data()?.recentPests ?? [], new Date()).map((row) => ({ ...row, badgeClass: BADGE_CLASS.approved })),
  );
  readonly inputsNote = computed(() => (!this.viewInputs ? ipt('inputsCatalog.list.noAccess') : this.inputs.data() ? ipt('inputsPestHome.live.nothingYet') : NO_VALUE));
  readonly pestsNote = computed(() => (!this.viewPests ? ipt('pestCatalog.list.noAccess.title') : this.pests.data() ? ipt('inputsPestHome.live.nothingYet') : NO_VALUE));
  readonly attention = computed(() => {
    const summary = this.inputs.data();
    return summary === undefined ? null : attentionView(summary);
  });
  readonly failure = computed(() => {
    const error = this.inputs.error() ?? this.pests.error();
    return error === null ? null : produceErrorText(error);
  });

  readonly quickActions: readonly { view: InputsPestView; label: InputsPestStringKey; icon: string }[] = [
    { view: 'add_input', label: 'ip.quick.addInput', icon: 'add_circle' },
    { view: 'catalog', label: 'ip.quick.openCatalog', icon: 'inventory_2' },
    { view: 'pest_library', label: 'ip.quick.library', icon: 'bug_report' },
    { view: 'application_guides', label: 'ip.quick.guide', icon: 'menu_book' },
    { view: 'pest_incidents', label: 'ip.quick.incidents', icon: 'report' },
    ...(canManageWeatherNotes(this.store.can) ? [{ view: 'weather_notes', label: 'weatherNotes.hub.entry', icon: 'thunderstorm' } as const] : []),
  ];

  constructor() {
    this.retry();
  }

  retry(): void {
    if (this.viewInputs) this.inputs.load('summary', () => this.api.inputsSummary());
    if (this.viewPests) this.pests.load('summary', () => this.api.pestSummary());
  }
}
