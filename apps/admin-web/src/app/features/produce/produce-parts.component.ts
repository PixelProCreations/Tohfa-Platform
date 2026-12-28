/** The small shared pieces of the Produce & Crop views: page header, stat strip, and the not-available note. */
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { ProduceNav } from './produce.nav';
import { pt } from './produce.strings';

const STYLES = ['../community/community-shared.css', './produce-shared.css'];

@Component({
  selector: 'tohfa-produce-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    <header class="ck-page-header">
      <div class="ck-title-wrap">
        <span class="ck-title-chip"><span class="material-symbols-outlined" aria-hidden="true">{{ icon }}</span></span>
        <div>
          <h1 class="ck-title">{{ title }}</h1>
          @if (subtitle) {
            <p class="ck-subtitle">{{ subtitle }}</p>
          }
        </div>
      </div>
      <div class="ck-header-actions">
        <ng-content></ng-content>
        <button type="button" class="btn pc-back-btn" (click)="goBack()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          <span>{{ t('produce.back') }}</span>
        </button>
      </div>
    </header>
  `,
})
export class ProduceHeaderComponent {
  private readonly nav = inject(ProduceNav);

  @Input({ required: true }) title = '';
  @Input() subtitle: string | null = null;
  @Input() icon = 'agriculture';
  /** A form with unsaved work handles Back itself. */
  @Input() handlesBack = false;
  @Output() readonly back = new EventEmitter<void>();
  readonly t = pt;

  goBack(): void {
    if (this.handlesBack) this.back.emit();
    else this.nav.back();
  }
}

export interface ProduceStat {
  label: string;
  value: string;
  sub?: string;
  success?: boolean;
  icon?: string;
  tone?: 'amber' | 'ok' | 'info' | 'warn' | 'purple';
}

@Component({
  selector: 'tohfa-produce-stats',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    <dl class="pc-stats">
      @for (stat of stats; track stat.label) {
        <div class="pc-stat">
          <div class="pc-stat-body">
            <dt class="pc-stat-label">{{ stat.label }}</dt>
            <dd class="pc-stat-value" [class.success]="stat.success">{{ stat.value }}</dd>
            @if (stat.sub) {
              <dd class="pc-stat-sub">{{ stat.sub }}</dd>
            }
          </div>
          @if (stat.icon; as ic) {
            <span class="pc-stat-icon" [attr.data-tone]="stat.tone ?? 'amber'">
              <span class="material-symbols-outlined" aria-hidden="true">{{ ic }}</span>
            </span>
          }
        </div>
      }
    </dl>
  `,
})
export class ProduceStatsComponent {
  @Input({ required: true }) stats: readonly ProduceStat[] = [];
}

/** A view the caller holds no docs/rbac.json code for: nothing is requested. The server enforces it again. */
@Component({
  selector: 'tohfa-produce-not-available',
  standalone: true,
  imports: [ProduceHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    <tohfa-produce-header [title]="title"></tohfa-produce-header>
    <div class="card state" role="status">
      <span class="material-symbols-outlined" aria-hidden="true">lock</span>
      <p class="state-title">{{ t('pc.denied.title') }}</p>
      <p class="state-subtitle">{{ t('pc.denied.body') }}</p>
    </div>
  `,
})
export class ProduceNotAvailableComponent {
  readonly t = pt;
  readonly title = pt('produce.calendar.title');
}

/** An edit form whose item is loading, failed to load, or no longer exists: the form itself is never drawn empty. */
@Component({
  selector: 'tohfa-produce-gate',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    <div class="card state" [attr.role]="error ? 'alert' : 'status'">
      @if (loading) {
        <p class="state-subtitle">{{ t('async.loading') }}</p>
      } @else if (error) {
        <p class="state-title">{{ t('async.error.title') }}</p>
        <p class="state-subtitle">{{ error }}</p>
        <button type="button" class="btn btn-primary" (click)="retry.emit()">{{ t('async.retry') }}</button>
      } @else {
        <p class="state-title">{{ t('pc.missing.title') }}</p>
        <p class="state-subtitle">{{ t('pc.missing.body') }}</p>
      }
    </div>
  `,
})
export class ProduceGateComponent {
  @Input() loading = false;
  @Input() error: string | null = null;
  @Output() readonly retry = new EventEmitter<void>();
  readonly t = pt;
}
