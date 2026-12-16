/**
 * Asset summary card shown at the top of the Record Service, Edit Asset and Retire Asset modals.
 * `full` shows the pills and the four service dates (Record Service, Retire); `compact` shows the
 * name, asset ID and Active pill only (Edit Asset). UI only; the thumbnail is a placeholder tile.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input, LOCALE_ID, inject } from '@angular/core';
import { formatIsoDate, type AssetView } from './farmer-assets-shared';
import { FARMER_ASSETS_STRINGS as S } from './farmer-assets-tab.strings';

@Component({
  selector: 'tohfa-farmer-assets-summary',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
      }
      .sum {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        align-items: center;
        gap: var(--space-16);
        padding: var(--space-16) var(--space-18);
        border: var(--border-card);
        border-radius: var(--r-card);
        background: var(--tohfa-surface);
      }
      .thumb {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: calc(var(--space-32) * 2);
        height: calc(var(--space-32) * 2);
        border: 1px solid var(--neutral-status-bd);
        border-radius: var(--r-md);
        background: var(--neutral-status-bg);
        color: var(--tohfa-muted);
        overflow: hidden;
      }
      .thumb svg {
        width: 100%;
        height: 100%;
        display: block;
      }
      .name {
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }
      .code {
        margin: var(--space-4) 0 0;
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }
      .pills {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-6);
        margin-top: var(--space-8);
      }
      .tohfa-badge {
        border-color: transparent;
      }
      .dates {
        display: grid;
        grid-template-columns: repeat(2, auto);
        gap: var(--space-8) var(--space-18);
        margin: 0;
      }
      .dates dt {
        display: flex;
        align-items: center;
        gap: var(--space-4);
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }
      .dates dt .icon {
        font-size: var(--icon-row-action);
      }
      .dates dd {
        margin: var(--space-4) 0 0;
        font-size: var(--fs-cell);
        font-weight: var(--fw-xbold);
      }
      .dates dd.overdue {
        color: var(--err);
      }

      @media (max-width: 560px) {
        .sum {
          grid-template-columns: auto minmax(0, 1fr);
        }
        .dates {
          grid-column: 1 / -1;
        }
      }
    `,
  ],
  template: `
    <section class="sum" *ngIf="view as v" [attr.aria-label]="S.ASSET_DETAILS">
      <span class="thumb" role="img" [attr.aria-label]="S.ASSET_PHOTO">
        <ng-container [ngSwitch]="v.asset.typeCode">
          <svg *ngSwitchCase="'POWER_TILLER'" viewBox="0 0 64 64" aria-hidden="true">
            <rect width="64" height="64" fill="#d8e7f4" />
            <path d="M0 36 Q32 30 64 36 L64 64 L0 64 Z" fill="#6f4e37" />
            <circle cx="32" cy="40" r="9" fill="#2e3136" />
            <rect x="26" y="26" width="16" height="10" rx="2" fill="#d94234" />
            <path d="M18 22 L28 29 M40 28 L52 38" stroke="#30343a" stroke-width="3" stroke-linecap="round" />
          </svg>
          <svg *ngSwitchCase="'SPRAYER'" viewBox="0 0 64 64" aria-hidden="true">
            <rect width="64" height="64" fill="#e6f2ea" />
            <path d="M0 44 L64 44 L64 64 L0 64 Z" fill="#4f9b53" />
            <rect x="22" y="20" width="20" height="26" rx="4" fill="#1982c4" />
            <rect x="26" y="15" width="12" height="5" rx="1.5" fill="#204a6d" />
            <path d="M42 26 Q52 24 50 38 L56 42" stroke="#222" stroke-width="2.5" fill="none" stroke-linecap="round" />
          </svg>
          <svg *ngSwitchDefault viewBox="0 0 64 64" aria-hidden="true">
            <rect width="64" height="64" fill="#f2ece1" />
            <path d="M0 44 L64 44 L64 64 L0 64 Z" fill="#6e9f52" />
            <rect x="18" y="22" width="28" height="18" rx="4" fill="#e68627" />
            <circle cx="24" cy="44" r="6" fill="#2f3237" />
            <circle cx="42" cy="44" r="6" fill="#2f3237" />
          </svg>
        </ng-container>
      </span>
      <div>
        <h3 class="name">{{ v.asset.name }}</h3>
        <p class="code">{{ compact ? S.assetId(v.asset.code) : S.codeLine(v.asset.code, v.categoryLabel) }}</p>
        <div class="pills" *ngIf="!compact">
          <span class="tohfa-badge tohfa-badge-success">{{ S.PILL_ACTIVE }}</span>
          <span class="tohfa-badge tohfa-badge-danger" *ngIf="v.overdue">{{ S.PILL_OVERDUE }}</span>
        </div>
      </div>
      <span class="tohfa-badge tohfa-badge-lg tohfa-badge-success" *ngIf="compact">{{ S.PILL_ACTIVE }}</span>
      <dl class="dates" *ngIf="!compact">
        <div>
          <dt><span class="material-symbols-outlined icon" aria-hidden="true">calendar_month</span>{{ S.PURCHASED }}</dt>
          <dd>{{ date(v.asset.purchasedOn) }}</dd>
        </div>
        <div>
          <dt><span class="material-symbols-outlined icon" aria-hidden="true">calendar_month</span>{{ S.LAST_SERVICE }}</dt>
          <dd>{{ v.asset.lastServicedOn ? date(v.asset.lastServicedOn) : S.NOT_SERVICED }}</dd>
        </div>
        <div>
          <dt><span class="material-symbols-outlined icon" aria-hidden="true">autorenew</span>{{ S.SERVICE_EVERY }}</dt>
          <dd>{{ S.days(v.asset.serviceIntervalDays) }}</dd>
        </div>
        <div>
          <dt><span class="material-symbols-outlined icon" aria-hidden="true">event_upcoming</span>{{ S.NEXT_SERVICE_DUE }}</dt>
          <dd [class.overdue]="v.overdue">{{ date(v.nextServiceDueOn) }}</dd>
        </div>
      </dl>
    </section>
  `,
})
export class FarmerAssetsSummaryComponent {
  private readonly locale = inject(LOCALE_ID);

  @Input({ required: true }) view!: AssetView;
  /** Edit Asset variant: name, "Asset ID: …" and the Active pill only. */
  @Input() compact = false;

  readonly S = S;

  date(iso: string): string {
    return formatIsoDate(iso, this.locale);
  }
}
