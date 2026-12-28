/**
 * Announcements (mobile AnnouncementsScreen, BR-213): the list and the create form. An announcement reaches real users
 * at once, so the web asks before sending. Mobile has no edit or retire, so neither has this.
 */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CommunityService } from '../community/community.service';
import type { AdminAnnouncementDto } from '../community/community.types';
import { FinanceMoreComponent } from '../finance/finance-parts.component';
import { PagedList } from '../pricing/pricing.resource';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { produceErrorText } from '../produce/produce.logic';
import { inputValue } from '../produce/produce.resource';
import {
  MESSAGE_MAX,
  TITLE_MAX,
  announcementBody,
  announcementProblem,
  toAnnouncementCard,
  type AnnouncementForm,
} from './reports-announcements.logic';
import { RP_PARTS, RP_STYLES } from './reports-parts.component';
import { PERM } from './reports-views.logic';
import { ReportsNav } from './reports.nav';
import { ReportsStore } from './reports.store';
import { rt } from './reports.strings';

/** One page, as on mobile. */
const PAGE = 20;

@Component({
  selector: 'tohfa-rp-announcements',
  standalone: true,
  imports: [...RP_PARTS, FinanceMoreComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <tohfa-rp-header [title]="t('reports.web.announcements.title')" [subtitle]="t('reports.web.announcements.subtitle')">
      <button type="button" class="btn btn-primary" data-testid="reports.announcements.new" (click)="nav.go({ view: 'announcement-new' })">{{ t('reports.web.announcements.new') }}</button>
    </tohfa-rp-header>
    @if (!list.loaded()) {
      <tohfa-pr-gate [ready]="false" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    } @else {
      <div class="pc-cards">
        @for (card of cards(); track card.id) {
          <article class="card" data-testid="reports.announcement">
            <tohfa-fin-badge [label]="card.tag" [tone]="card.system ? 'info' : 'warn'"></tohfa-fin-badge>
            <h2 class="name">{{ card.title }}</h2>
            <p class="body-text">{{ card.text }}</p>
            <p class="caption pc-flush">{{ card.footer }}</p>
          </article>
        }
      </div>
      @if (cards().length === 0) {
        <tohfa-pr-empty [title]="t('reports.web.announcements.empty')"></tohfa-pr-empty>
      }
      <tohfa-fin-more [list]="list"></tohfa-fin-more>
    }
  `,
})
export class ReportsAnnouncementsComponent {
  private readonly store = inject(ReportsStore);
  readonly nav = inject(ReportsNav);
  readonly t = rt;
  readonly list = new PagedList<AdminAnnouncementDto>();
  readonly cards = computed(() => this.list.items().map((dto) => toAnnouncementCard(dto, (id) => this.store.warehouseName(id))));

  constructor() {
    const api = inject(CommunityService);
    this.store.loadWarehouses();
    this.list.load((cursor) => api.listAnnouncements({ limit: PAGE, ...(cursor === undefined ? {} : { cursor }) }));
  }
}

@Component({
  selector: 'tohfa-rp-announcement-new',
  standalone: true,
  imports: [...RP_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <tohfa-rp-header [title]="t('reports.web.announcements.newTitle')" [subtitle]="t('reports.web.announcements.newSubtitle')"></tohfa-rp-header>
    <form class="card" (submit)="submit($event)">
      <div class="field">
        <span class="label">{{ t('reports.web.announcements.scope') }}</span>
        <div class="chips">
          <button type="button" class="chip" data-testid="reports.announce.system" [disabled]="!maySystem" [class.selected]="form().scope === 'system'" [attr.aria-pressed]="form().scope === 'system'" (click)="put('scope', 'system')">{{ t('reports.web.announcements.systemWide') }}</button>
          <button type="button" class="chip" data-testid="reports.announce.warehouse" [disabled]="!mayWarehouse()" [class.selected]="form().scope === 'warehouse'" [attr.aria-pressed]="form().scope === 'warehouse'" (click)="put('scope', 'warehouse')">{{ t('reports.web.announcements.warehouseSpecific') }}</button>
        </div>
        @if (!mayWarehouse()) {
          <span class="hint">{{ t('reports.web.announcements.warehouseUnavailable') }}</span>
        }
      </div>
      @if (form().scope === 'warehouse') {
        <label class="field">
          <span class="label">{{ t('reports.category.WAREHOUSE') }}</span>
          <select class="select" data-testid="reports.announce.warehouseId" (change)="set('warehouseId', $event)">
            @for (w of warehouses(); track w.id) {
              <option [value]="w.id" [selected]="w.id === form().warehouseId">{{ w.name }}</option>
            }
          </select>
        </label>
      }
      <label class="field">
        <span class="label">{{ t('reports.web.announcements.audience') }}</span>
        <input class="input" disabled [value]="t('reports.web.noValue')" />
        <span class="hint">{{ t('wiringReports.announcements.audienceUnavailable') }}</span>
      </label>
      <label class="field">
        <span class="label">{{ t('reports.web.announcements.fieldTitle') }}</span>
        <input class="input" data-testid="reports.announce.title" [attr.maxlength]="titleMax" [placeholder]="t('reports.web.announcements.titlePlaceholder')" [value]="form().title" (input)="set('title', $event)" />
      </label>
      <label class="field">
        <span class="label">{{ t('reports.web.announcements.fieldMessage') }}</span>
        <textarea class="input" rows="5" data-testid="reports.announce.message" [attr.maxlength]="messageMax" [placeholder]="t('reports.web.announcements.messagePlaceholder')" [value]="form().message" (input)="set('message', $event)"></textarea>
      </label>
      <div class="btn-row">
        <button type="submit" class="btn btn-primary" data-testid="reports.announce.send" [disabled]="sending()">{{ sending() ? t('reports.web.announcements.sending') : t('reports.web.announcements.send') }}</button>
      </div>
    </form>
  `,
})
export class ReportsAnnouncementNewComponent {
  private readonly api = inject(CommunityService);
  private readonly store = inject(ReportsStore);
  private readonly nav = inject(ReportsNav);
  private readonly dialogs = inject(ProduceDialogs);
  readonly t = rt;
  readonly titleMax = TITLE_MAX;
  readonly messageMax = MESSAGE_MAX;

  /** Each target has its own permission (BR-213); a warehouse can only be chosen from a list. */
  readonly maySystem = this.store.can(PERM.announceSystem);
  readonly warehouses = computed(() => this.store.warehouses.data() ?? []);
  readonly mayWarehouse = computed(() => this.store.can(PERM.announceWarehouse) && this.warehouses().length > 0);
  readonly sending = signal(false);

  private readonly draft = signal<AnnouncementForm>({ scope: this.maySystem ? 'system' : 'warehouse', warehouseId: '', title: '', message: '' });
  /** The first warehouse stands until another is chosen, as on mobile. */
  readonly form = computed<AnnouncementForm>(() => ({ ...this.draft(), warehouseId: this.draft().warehouseId || (this.warehouses()[0]?.id ?? '') }));

  constructor() {
    this.store.loadWarehouses();
  }

  set(field: 'warehouseId' | 'title' | 'message', event: Event): void {
    this.put(field, inputValue(event));
  }

  put<K extends keyof AnnouncementForm>(field: K, value: AnnouncementForm[K]): void {
    this.draft.update((form) => ({ ...form, [field]: value }));
  }

  submit(event: Event): void {
    event.preventDefault();
    if (this.sending()) return;
    const form = this.form();
    switch (announcementProblem(form)) {
      case 'incomplete':
        return this.dialogs.notice(rt('reports.web.announcements.incomplete'), rt('reports.web.announcements.incompleteBody'), 'error');
      case 'tooLong':
        return this.dialogs.notice(rt('reports.web.announcements.incomplete'), rt('reports.web.announcements.tooLong', { title: TITLE_MAX, message: MESSAGE_MAX }), 'error');
      case 'warehouse':
        return this.dialogs.notice(rt('wiringReports.announcements.broadcastFailedTitle'), rt('reports.web.announcements.warehouseUnavailable'), 'error');
      case null:
        this.dialogs.confirm({
          title: rt('reports.web.announcements.confirm'),
          message:
            form.scope === 'system'
              ? rt('reports.web.announcements.confirmSystem')
              : rt('reports.web.announcements.confirmWarehouse', { name: this.store.warehouseName(form.warehouseId) }),
          confirmLabel: rt('reports.web.announcements.send'),
          onConfirm: () => void this.send(form),
        });
    }
  }

  private async send(form: AnnouncementForm): Promise<void> {
    if (this.sending()) return;
    this.sending.set(true);
    try {
      await firstValueFrom(this.api.createAnnouncement(announcementBody(form)));
      this.nav.replace({ view: 'announcements' });
      this.dialogs.notice(rt('wiringReports.announcements.broadcastSuccessTitle'), rt('wiringReports.announcements.broadcastSuccessBody'), 'success');
    } catch (err) {
      this.dialogs.notice(rt('wiringReports.announcements.broadcastFailedTitle'), produceErrorText(err), 'error');
    } finally {
      this.sending.set(false);
    }
  }
}
