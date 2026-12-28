/**
 * The dashboard "Market Control" card (mobile MarketControlCard; BR-296): one control over every active warehouse.
 * Without market.schedule.manage nothing is requested, the badge is the dash and the buttons are disabled.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ProduceDialogs } from '../../produce/produce-dialogs';
import { ProduceModalComponent } from '../../produce/produce-modal.component';
import { produceErrorText } from '../../produce/produce.logic';
import { inputValue } from '../../produce/produce.resource';
import {
  closeReasonError,
  fanOutFeedbackMessage,
  groupUpcomingSchedules,
  MARKET_CLOSE_REASON_MAX,
  MARKET_CLOSE_REASON_MIN,
  MARKET_STATUS_LABEL_KEY,
  marketStatusBody,
  marketToggleAction,
  REPEAT_LABEL_KEY,
  scheduleRowText,
  scheduleWhenLabel,
  summarizeMarketStatus,
  type FanOutSummary,
  type MarketMode,
  type UpcomingScheduleGroup,
} from './market-control.logic';
import { MarketControlStore } from './market-control.store';
import { mct } from './market-control.strings';
import { MarketScheduleFormComponent, type ScheduleFormResult } from './market-schedule-form.component';

/** What a dashboard link may ask the card to open (`/dashboard?modal=market-...`). */
export type MarketCardRequest = 'market-schedule' | 'market-schedule-open' | 'market-schedule-close' | 'market-close';

@Component({
  selector: 'tohfa-market-control-card',
  standalone: true,
  imports: [ProduceModalComponent, MarketScheduleFormComponent],
  providers: [MarketControlStore, ProduceDialogs],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../../community/community-shared.css', './market-control.css'],
  template: `
    <section class="card mc-card">
      <div class="mc-head">
        <div>
          <h3 class="name">{{ t('superAdminDashboard.market.title') }}</h3>
          <p class="caption mc-flush">{{ t('superAdminDashboard.market.subtitle') }}</p>
        </div>
        <span
          class="badge"
          data-testid="market.badge"
          [class.badge-ok]="status() === 'OPEN'"
          [class.badge-err]="status() === 'CLOSED'"
          [class.badge-warn]="status() === 'PARTIAL'"
          [class.badge-muted]="status() === 'NONE'"
          >{{ badge() }}</span
        >
      </div>

      @if (store.error() || failedNames()) {
        <p class="mc-retry" role="alert">
          <span class="error-text">{{ failedNames() ? t('marketControl.status.partialLoadError', { names: failedNames() ?? '' }) : t('marketControl.status.loadError') }}</span>
          <button type="button" class="btn" (click)="store.load()">{{ t('marketControl.retry') }}</button>
        </p>
      }

      <div class="mc-actions">
        <button type="button" class="btn" [class.btn-danger]="action() !== 'OPEN'" [disabled]="action() === null || busy()" data-testid="market.toggle" (click)="askToggle()">{{
          t(action() === 'OPEN' ? 'marketControl.open' : 'superAdminDashboard.market.close')
        }}</button>
        <button type="button" class="btn btn-primary" data-testid="market.schedule" (click)="schedule(null, 'OPEN')">{{ t('superAdminDashboard.market.schedule') }}</button>
      </div>

      <h4 class="section-title">{{ t('superAdminDashboard.market.upcoming') }}</h4>
      @if (!store.data()) {
        <p class="caption">{{ t('marketControl.web.noValue') }}</p>
      }
      @for (row of upcoming(); track row.group.key) {
        <div class="mc-row">
          <span class="material-symbols-outlined" aria-hidden="true">calendar_month</span>
          <div class="mc-row-main">
            <p class="name">{{ row.title }}</p>
            <p class="caption mc-flush">{{ row.when }}</p>
          </div>
          <span class="badge badge-warn">{{ t('superAdminDashboard.market.scheduled') }}</span>
          <button type="button" class="mc-more" [attr.aria-label]="t('marketControl.web.more')" [attr.aria-expanded]="menu() === row.group.key" (click)="menu.set(menu() === row.group.key ? null : row.group.key)">
            <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
          </button>
          @if (menu() === row.group.key) {
            <div class="mc-menu">
              <button type="button" (click)="details.set(row.group); menu.set(null)">{{ t('scheduleMarket.menu.viewDetails') }}</button>
              <button type="button" (click)="schedule(row.group, row.group.mode); menu.set(null)">{{ t('scheduleMarket.menu.editSchedule') }}</button>
              <button type="button" class="error-text" [disabled]="busy()" (click)="askDelete(row.group); menu.set(null)">{{ t('scheduleMarket.menu.cancelSchedule') }}</button>
            </div>
          }
        </div>
      } @empty {
        @if (store.data()) {
          <p class="caption">{{ t('marketControl.upcoming.empty') }}</p>
        }
      }
    </section>

    @if (closing()) {
      <tohfa-produce-modal [title]="t('marketControl.closeModal.title')" (closed)="closing.set(false)">
        <p class="caption">{{ t('marketControl.closeModal.body') }}</p>
        <label class="field">
          <span class="label">{{ t('marketControl.closeModal.reasonLabel') }}</span>
          <textarea class="input" rows="3" data-autofocus data-testid="market.close.reason" [attr.maxlength]="max + 1" [placeholder]="t('marketControl.closeModal.reasonPlaceholder')" [value]="reason()" (input)="reason.set(read($event))" (blur)="touched.set(true)"></textarea>
          @if (reasonError() === 'TOO_LONG') {
            <span class="error-text" role="alert">{{ t('marketControl.closeModal.reasonTooLong', { max }) }}</span>
          } @else if (touched() && reasonError() === 'TOO_SHORT') {
            <span class="error-text" role="alert">{{ t('marketControl.closeModal.reasonTooShort', { min }) }}</span>
          }
        </label>
        <div class="btn-row">
          <button type="button" class="btn" (click)="closing.set(false)">{{ t('marketControl.cancel') }}</button>
          <button type="button" class="btn btn-danger" [disabled]="reasonError() !== null" data-testid="market.close.confirm" (click)="close()">{{ t('marketControl.closeModal.confirm') }}</button>
        </div>
      </tohfa-produce-modal>
    }
    @if (details(); as group) {
      <tohfa-produce-modal [title]="t('scheduleMarket.details.title')" (closed)="details.set(null)">
        <div>
          @for (row of detailRows(group); track row.label) {
            <div class="kv">
              <span class="kv-label">{{ row.label }}</span>
              <span class="kv-value">{{ row.value }}</span>
            </div>
          }
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" (click)="details.set(null)">{{ t('scheduleMarket.details.close') }}</button>
        </div>
      </tohfa-produce-modal>
    }
    @if (form(); as f) {
      <tohfa-market-schedule-form [edit]="f.edit" [initialMode]="f.mode" (closed)="form.set(null)" (saved)="onSaved($event)"></tohfa-market-schedule-form>
    }
    @if (dialogs.dialog(); as d) {
      <tohfa-produce-modal [title]="d.title" (closed)="dialogs.dismiss()">
        <p class="ck-note" [class.ck-note-success]="d.tone === 'success'" [class.ck-note-error]="d.tone === 'error'">{{ d.message }}</p>
        <div class="btn-row">
          @if (d.cancelLabel) {
            <button type="button" class="btn" (click)="dialogs.dismiss()">{{ d.cancelLabel }}</button>
          }
          <button type="button" class="btn" data-autofocus data-testid="market.dialog.confirm" [class.btn-primary]="!d.destructive" [class.btn-danger]="d.destructive" (click)="dialogs.accept()">{{ d.confirmLabel }}</button>
        </div>
      </tohfa-produce-modal>
    }
  `,
})
export class MarketControlCardComponent {
  readonly store = inject(MarketControlStore);
  readonly dialogs = inject(ProduceDialogs);
  readonly request = input<MarketCardRequest | null>(null);

  readonly status = computed(() => {
    const data = this.store.data();
    return data === undefined ? 'NONE' : summarizeMarketStatus(data.statuses);
  });
  readonly badge = computed(() => {
    const status = this.status();
    return status === 'NONE' ? mct('marketControl.web.noValue') : mct(MARKET_STATUS_LABEL_KEY[status]);
  });
  readonly action = computed(() => marketToggleAction(this.status()));
  readonly failedNames = computed(() => this.store.data()?.failedNames.join(', ') || null);
  readonly upcoming = computed(() =>
    groupUpcomingSchedules(this.store.data()?.schedules ?? [], new Date()).map((group) => ({ group, ...scheduleRowText(group) })),
  );

  readonly busy = signal(false);
  readonly menu = signal<string | null>(null);
  readonly details = signal<UpcomingScheduleGroup | null>(null);
  readonly form = signal<{ edit: UpcomingScheduleGroup | null; mode: MarketMode } | null>(null);
  readonly closing = signal(false);
  readonly reason = signal('');
  readonly touched = signal(false);
  readonly reasonError = computed(() => closeReasonError(this.reason()));

  readonly t = mct;
  readonly read = inputValue;
  readonly min = MARKET_CLOSE_REASON_MIN;
  readonly max = MARKET_CLOSE_REASON_MAX;

  constructor() {
    this.store.load();
    effect(
      () => {
        const request = this.request();
        untracked(() => {
          if (request === 'market-close') this.askClose();
          else if (request !== null) this.schedule(null, request === 'market-schedule-close' ? 'CLOSE' : 'OPEN');
        });
      },
      { allowSignalWrites: true },
    );
  }

  schedule(edit: UpcomingScheduleGroup | null, mode: MarketMode): void {
    this.form.set({ edit, mode });
  }

  askToggle(): void {
    if (this.action() !== 'OPEN') {
      this.askClose();
      return;
    }
    this.dialogs.confirm({
      title: mct('marketControl.openModal.title'),
      message: mct('marketControl.openModal.body'),
      confirmLabel: mct('marketControl.openModal.confirm'),
      cancelLabel: mct('marketControl.cancel'),
      onConfirm: () => void this.run('marketControl.feedback.opened', () => this.store.setStatus(marketStatusBody('OPEN', ''))),
    });
  }

  close(): void {
    // Opened from a link, the form may be up before the warehouses are known.
    if (this.reasonError() !== null || this.action() !== 'CLOSE') return;
    const body = marketStatusBody('CLOSE', this.reason());
    this.closing.set(false);
    void this.run('marketControl.feedback.closed', () => this.store.setStatus(body));
  }

  askDelete(group: UpcomingScheduleGroup): void {
    this.dialogs.confirm({
      title: mct('marketControl.delete.title'),
      message: mct('marketControl.delete.body', { count: group.members.length }),
      confirmLabel: mct('marketControl.delete.confirm'),
      cancelLabel: mct('marketControl.cancel'),
      destructive: true,
      onConfirm: () => void this.run('marketControl.feedback.scheduleDeleted', () => this.store.deleteSchedules(group.members)),
    });
  }

  onSaved(result: ScheduleFormResult): void {
    this.form.set(null);
    this.dialogs.notice(result.title, result.message, result.failed ? 'error' : 'success');
  }

  detailRows(group: UpcomingScheduleGroup): { label: string; value: string }[] {
    return [
      { label: mct('scheduleMarket.action'), value: mct(group.mode === 'OPEN' ? 'scheduleMarket.actionOpen' : 'scheduleMarket.actionClose') },
      { label: mct('marketControl.details.next'), value: scheduleWhenLabel(group.nextAtMs) },
      { label: mct('saSchedule.summaryRepeat'), value: mct(REPEAT_LABEL_KEY[group.repeatRule]) },
      { label: mct('marketControl.details.warehouses'), value: String(group.members.length) },
      { label: mct('marketControl.details.notes'), value: group.notes ?? mct('marketControl.web.noValue') },
    ];
  }

  private askClose(): void {
    if (!this.store.canManage) return;
    this.reason.set('');
    this.touched.set(false);
    this.closing.set(true);
  }

  private async run(title: Parameters<typeof mct>[0], write: () => Promise<FanOutSummary>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      this.dialogs.notice(mct(title), fanOutFeedbackMessage(await write()), 'success');
    } catch (err) {
      this.dialogs.notice(mct('marketControl.feedback.failed'), produceErrorText(err), 'error');
    } finally {
      this.busy.set(false);
    }
  }
}
