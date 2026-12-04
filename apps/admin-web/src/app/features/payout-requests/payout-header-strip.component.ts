/**
 * The "Farmer Payout / Request ID" header strip of designs 47, 49, 51 and 53: a title block on the
 * left and labelled facts (status, amount, farmer, farmer id, zone) on the right.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

export type StripFact = { label: string; value: string; tone?: 'warn' | 'ok' | 'plain'; icon?: string };

@Component({
  selector: 'tohfa-payout-header-strip',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-16);
        padding: var(--space-14) var(--space-18);
        border: 1px solid var(--tohfa-amber-border);
        border-radius: var(--r-card);
        background: var(--tohfa-amber-tint);
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .title { display: flex; align-items: center; gap: var(--space-12); }
      .chip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--space-32);
        height: var(--space-32);
        border-radius: var(--r-sm);
        background: var(--tohfa-surface);
        color: var(--tohfa-amber-active);
      }
      h1 { margin: 0; font-size: var(--fs-card); font-weight: var(--fw-xbold); }
      p { margin: var(--space-4) 0 0; font-size: var(--fs-badge-s); color: var(--tohfa-slate); }
      dl { display: flex; flex-wrap: wrap; margin: 0; }
      .fact { padding: 0 var(--space-16); border-left: 1px solid var(--tohfa-amber-border); }
      dt { font-size: var(--fs-badge-s); color: var(--tohfa-slate); }
      dd {
        margin: var(--space-4) 0 0;
        font-size: var(--fs-cell);
        font-weight: var(--fw-xbold);
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
      }
      dd.warn { color: var(--warn); }
      dd.ok { color: var(--ok); }
      dd .material-symbols-outlined { font-size: var(--icon-row-action); }
    `,
  ],
  template: `
    <div class="title">
      <span class="chip material-symbols-outlined" aria-hidden="true">payments</span>
      <div>
        <h1>{{ heading }}</h1>
        <p>{{ subheading }}</p>
      </div>
    </div>
    <dl>
      <div class="fact" *ngFor="let f of facts">
        <dt>{{ f.label }}</dt>
        <dd [class]="f.tone ?? 'plain'">
          <span class="material-symbols-outlined" *ngIf="f.icon" aria-hidden="true">{{ f.icon }}</span>{{ f.value }}
        </dd>
      </div>
    </dl>
  `,
})
export class PayoutHeaderStripComponent {
  @Input({ required: true }) heading = '';
  @Input({ required: true }) subheading = '';
  @Input({ required: true }) facts: readonly StripFact[] = [];
}
