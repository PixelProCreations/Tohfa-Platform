/**
 * Integration Keys screens (mobile IntegrationKeysScreen, IntegrationFormScreen and
 * IntegrationDetailView).
 *
 * There is no integration-keys endpoint (system.integration_key.manage exists in docs/rbac.json, no
 * route in docs/openapi.yaml), so the host passes no items and the list shows the empty state in the
 * design's chrome; a card renders as soon as real items exist. Add / Edit: the fields can be filled
 * in but nothing is saved, so Save Integration and Regenerate are disabled and Service Provider is
 * disabled (no provider list exists). The API key is never shown: Edit shows the server's masked key
 * or the dash. Detail: values the integration does not carry are the dash, the switch and checkboxes
 * are read-only, copy icons and Test Connection are disabled (no clipboard host, no test route).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnInit, Output, signal } from '@angular/core';
import { CustomerPageHeaderComponent, CustomerStateComponent } from '../../customers/customers-parts.component';
import {
  DETAIL_USES,
  INTEGRATION_TYPES,
  INTEGRATION_TYPE_ICON,
  INTEGRATION_TYPE_LABEL,
  INTEGRATION_USES,
  INTEGRATION_USE_LABEL,
  toggleIn,
  type IntegrationKeyView,
  type IntegrationKind,
  type IntegrationStatus,
  type IntegrationUse,
} from './system-settings.logic';
import { SYSTEM_SETTINGS_STYLES, SsDetailRowComponent } from './system-settings-parts.component';
import { DASH, sst, type SaSettingsStringKey } from './system-settings.strings';

const s = (key: SaSettingsStringKey): string => sst(key);

const SUMMARY_STYLES = `
  .integration-card { display: flex; align-items: center; gap: var(--space-12); width: 100%; text-align: left; font: inherit; color: inherit; }
  button.integration-card { cursor: pointer; }
  button.integration-card:hover { border-color: var(--tohfa-amber); }
  .integration-text { flex: 1; min-width: 0; }
`;

/** Connected / Not Connected pill, or the dash when the status is unknown (mobile StatusPill). */
function pill(status: IntegrationStatus | null): { cls: string; text: string } {
  if (status === 'connected') return { cls: 'badge-ok', text: s('saSettings.integration.status.connected') };
  if (status === 'not_connected') return { cls: 'badge-err', text: s('saSettings.integration.status.notConnected') };
  return { cls: 'badge-muted', text: DASH };
}

// ─── List ────────────────────────────────────────────────────────────────────

@Component({
  selector: 'tohfa-integration-keys',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings-shared.css'],
  styles: [SYSTEM_SETTINGS_STYLES, SUMMARY_STYLES],
  template: `
    <tohfa-customer-page-header [title]="s('saSettings.integrations.title')" icon="hub" [backText]="s('saSettings.common.back')" (back)="back.emit()">
      <button type="button" class="btn btn-primary" (click)="add.emit()">
        <span class="material-symbols-outlined" aria-hidden="true">add_circle</span>
        {{ s('saSettings.integrationForm.addTitle') }}
      </button>
    </tohfa-customer-page-header>
    <section class="st-panel">
      <div class="st-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">hub</span>{{ s('saSettings.integrations.title') }}</h2>
        <span class="badge badge-muted">{{ items.length }}</span>
      </div>
      <div class="st-panel-body">
        <tohfa-customer-state
          *ngIf="items.length === 0"
          kind="empty"
          icon="hub"
          [title]="s('saSettings.integrations.emptyTitle')"
          [subtitle]="s('saSettings.integrations.emptySubtitle')"
        />
        <div class="list-grid" *ngIf="items.length > 0">
          <button type="button" class="card integration-card" *ngFor="let item of items" (click)="open.emit(item)">
            <span class="menu-row-icon" aria-hidden="true"><span class="material-symbols-outlined">{{ typeIcon[item.icon] }}</span></span>
            <span class="integration-text">
              <span class="menu-row-title block">{{ item.name }}</span>
              <span class="menu-row-sub block">{{ item.subtitle ?? dash }}</span>
            </span>
            <span class="badge" [ngClass]="pill(item.status).cls">{{ pill(item.status).text }}</span>
            <span class="material-symbols-outlined menu-row-chevron" aria-hidden="true">chevron_right</span>
          </button>
        </div>
      </div>
    </section>
  `,
})
export class IntegrationKeysComponent {
  @Input({ required: true }) items: readonly IntegrationKeyView[] = [];
  @Output() readonly back = new EventEmitter<void>();
  @Output() readonly add = new EventEmitter<void>();
  @Output() readonly open = new EventEmitter<IntegrationKeyView>();
  readonly typeIcon = INTEGRATION_TYPE_ICON;
  readonly dash = DASH;
  readonly s = s;
  readonly pill = pill;
}

// ─── Add / Edit ──────────────────────────────────────────────────────────────

@Component({
  selector: 'tohfa-integration-form',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings-shared.css'],
  styles: [SYSTEM_SETTINGS_STYLES, SUMMARY_STYLES, `.regen-row { display: flex; gap: var(--space-8); } .regen-row .input-icon { flex: 1; }`],
  template: `
    <tohfa-customer-page-header
      [title]="s(mode === 'edit' ? 'saSettings.integrationForm.editTitle' : 'saSettings.integrationForm.addTitle')"
      icon="hub"
      [backText]="s('saSettings.common.back')"
      (back)="back.emit()"
    />
    <ng-container *ngIf="mode === 'edit'; else addForm">
      <div class="st-hero">
        <div class="integration-card" style="width: auto;">
          <span class="menu-row-icon" aria-hidden="true"><span class="material-symbols-outlined">{{ typeIcon[integration?.icon ?? 'sms'] }}</span></span>
          <div class="integration-text">
            <span class="menu-row-title block">{{ integration?.name ?? dash }}</span>
            <span class="menu-row-sub block">{{ integration?.subtitle ?? dash }}</span>
          </div>
        </div>
        <span class="badge" [ngClass]="pill(integration?.status ?? null).cls">{{ pill(integration?.status ?? null).text }}</span>
      </div>

      <section class="st-panel">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">hub</span>{{ s('saSettings.integrationForm.section.config') }}</h2>
        </div>
        <div class="st-panel-body grid-2">
          <div>
            <label class="field">
              <span class="label">{{ s('saSettings.integrationForm.serviceName') }}</span>
              <input class="input" type="text" [value]="name()" (input)="name.set(val($event))" />
            </label>
            <label class="field">
              <span class="label">{{ s('saSettings.integrationForm.provider') }}</span>
              <select class="select" disabled><option>{{ integration?.provider ?? s('saSettings.integrationForm.providerPlaceholder') }}</option></select>
            </label>
            <label class="field">
              <span class="label">{{ s('saSettings.integrationForm.apiKey') }}</span>
              <span class="input-icon readonly">
                <input type="text" [value]="integration?.apiKeyMasked ?? dash" readonly disabled />
                <span class="material-symbols-outlined" aria-hidden="true">visibility_off</span>
              </span>
            </label>
            <div class="field" style="margin-bottom: 0;">
              <span class="label">{{ s('saSettings.integrationForm.secret') }}</span>
              <div class="regen-row">
                <span class="input-icon readonly">
                  <span class="material-symbols-outlined" aria-hidden="true">key</span>
                  <input type="text" [value]="dash" readonly disabled [attr.aria-label]="s('saSettings.integrationForm.secret')" />
                  <span class="material-symbols-outlined" aria-hidden="true">visibility_off</span>
                </span>
                <button type="button" class="btn btn-outline" disabled>
                  <span class="material-symbols-outlined" aria-hidden="true">autorenew</span>{{ s('saSettings.integrationForm.regenerate') }}
                </button>
              </div>
              <p class="help"><span class="material-symbols-outlined" aria-hidden="true">info</span>{{ s('saSettings.integrationForm.regenerateHelp') }}</p>
            </div>
          </div>

          <div>
            <label class="field">
              <span class="label">{{ s('saSettings.integrationForm.senderId') }}</span>
              <span class="input-icon">
                <span class="material-symbols-outlined" aria-hidden="true">chat_bubble</span>
                <input type="text" [value]="senderId()" (input)="senderId.set(val($event))" />
              </span>
            </label>
            <label class="field">
              <span class="label">{{ s('saSettings.integrationForm.endpoint') }}</span>
              <span class="input-icon">
                <span class="material-symbols-outlined" aria-hidden="true">link</span>
                <input type="text" [value]="endpoint()" (input)="endpoint.set(val($event))" />
              </span>
            </label>
            <div class="field-row">
              <p class="field-row-label">{{ s('saSettings.integrationForm.active') }}</p>
              <label class="switch">
                <input type="checkbox" [checked]="active()" (change)="active.set(!active())" [attr.aria-label]="s('saSettings.integrationForm.active')" />
                <span class="switch-track"></span>
              </label>
            </div>
            <span class="label" style="display: block; margin-top: var(--space-10);">{{ s('saSettings.integrationForm.allowedUses') }}</span>
            <ng-container *ngTemplateOutlet="useChecks"></ng-container>
          </div>
        </div>
      </section>
    </ng-container>

    <ng-template #addForm>
      <div class="grid-2">
        <div class="stack">
          <section class="st-panel">
            <div class="st-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">hub</span>{{ s('saSettings.integrationForm.section.basic') }}</h2>
            </div>
            <div class="st-panel-body">
              <label class="field">
                <span class="label">{{ s('saSettings.integrationForm.serviceName') }}</span>
                <input class="input" type="text" [value]="name()" [placeholder]="s('saSettings.integrationForm.serviceNamePlaceholder')" (input)="name.set(val($event))" />
              </label>
              <label class="field">
                <span class="label">{{ s('saSettings.integrationForm.type') }}</span>
                <select class="select" [attr.aria-label]="s('saSettings.integrationForm.typeTitle')" (change)="setType($event)">
                  <option value="" disabled [selected]="type() === null">{{ s('saSettings.integrationForm.typePlaceholder') }}</option>
                  <option *ngFor="let k of types" [value]="k" [selected]="type() === k">{{ s(typeLabel[k]) }}</option>
                </select>
              </label>
              <label class="field" style="margin-bottom: 0;">
                <span class="label">{{ s('saSettings.integrationForm.provider') }}</span>
                <select class="select" disabled><option>{{ integration?.provider ?? s('saSettings.integrationForm.providerPlaceholder') }}</option></select>
              </label>
            </div>
          </section>

          <section class="st-panel">
            <div class="st-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">tune</span>{{ s('saSettings.integrationForm.section.settings') }}</h2>
            </div>
            <div class="st-panel-body">
              <div class="field-row" style="padding: 0;">
                <div class="field-row-text">
                  <p class="field-row-label">{{ s('saSettings.integrationForm.active') }}</p>
                  <p class="field-row-sub">{{ s('saSettings.integrationForm.activeHint') }}</p>
                </div>
                <label class="switch">
                  <input type="checkbox" [checked]="active()" (change)="active.set(!active())" [attr.aria-label]="s('saSettings.integrationForm.active')" />
                  <span class="switch-track"></span>
                </label>
              </div>
            </div>
          </section>
        </div>

        <div class="stack">
          <section class="st-panel">
            <div class="st-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">settings</span>{{ s('saSettings.integrationForm.section.config') }}</h2>
            </div>
            <div class="st-panel-body">
              <label class="field">
                <span class="label">{{ s('saSettings.integrationForm.endpoint') }}</span>
                <span class="input-icon">
                  <span class="material-symbols-outlined" aria-hidden="true">language</span>
                  <input type="text" [value]="endpoint()" [placeholder]="s('saSettings.integrationForm.endpointPlaceholder')" (input)="endpoint.set(val($event))" />
                </span>
              </label>
              <label class="field">
                <span class="label">{{ s('saSettings.integrationForm.secret') }}</span>
                <span class="input-icon">
                  <span class="material-symbols-outlined" aria-hidden="true">key</span>
                  <input type="password" autocomplete="off" [value]="secret()" [placeholder]="s('saSettings.integrationForm.secretPlaceholder')" (input)="secret.set(val($event))" />
                  <span class="material-symbols-outlined" aria-hidden="true">visibility_off</span>
                </span>
              </label>
              <div class="field">
                <label class="label" for="ss-sender-id">{{ s('saSettings.integrationForm.senderId') }}</label>
                <span class="input-icon">
                  <span class="material-symbols-outlined" aria-hidden="true">chat_bubble</span>
                  <input id="ss-sender-id" type="text" [value]="senderId()" [placeholder]="s('saSettings.integrationForm.senderIdPlaceholder')" (input)="senderId.set(val($event))" />
                </span>
                <p class="help"><span class="material-symbols-outlined" aria-hidden="true">info</span>{{ s('saSettings.integrationForm.senderIdHelp') }}</p>
              </div>
              <label class="field" style="margin-bottom: 0;">
                <span class="label">{{ s('saSettings.integrationForm.webhook') }}</span>
                <span class="input-icon">
                  <span class="material-symbols-outlined" aria-hidden="true">link</span>
                  <input type="text" [value]="webhook()" [placeholder]="s('saSettings.integrationForm.webhookPlaceholder')" (input)="webhook.set(val($event))" />
                </span>
              </label>
            </div>
          </section>

          <section class="st-panel">
            <div class="st-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">checklist</span>{{ s('saSettings.integrationForm.section.uses') }}</h2>
            </div>
            <div class="st-panel-body">
              <ng-container *ngTemplateOutlet="useChecks"></ng-container>
              <p class="note"><span class="material-symbols-outlined" aria-hidden="true">lock</span> {{ s('saSettings.integrationForm.roleAccess') }}</p>
            </div>
          </section>
        </div>
      </div>
    </ng-template>

    <ng-template #useChecks>
      <label class="check-row" *ngFor="let use of uses">
        <input type="checkbox" class="check" [checked]="allowed().includes(use)" (change)="toggleUse(use)" />{{ s(useLabel[use]) }}
      </label>
    </ng-template>

    <div class="st-footer-bar end">
      <button type="button" class="btn btn-outline" (click)="back.emit()">{{ s('saSettings.common.cancel') }}</button>
      <button type="button" class="btn btn-primary" disabled>{{ s('saSettings.integrationForm.save') }}</button>
    </div>
  `,
})
export class IntegrationFormComponent implements OnInit {
  @Input({ required: true }) mode: 'add' | 'edit' = 'add';
  /** The integration being edited (edit mode); null when unknown. */
  @Input() integration: IntegrationKeyView | null = null;
  @Output() readonly back = new EventEmitter<void>();

  readonly name = signal('');
  readonly type = signal<IntegrationKind | null>(null);
  readonly endpoint = signal('');
  readonly secret = signal('');
  readonly senderId = signal('');
  readonly webhook = signal('');
  readonly active = signal(true);
  readonly allowed = signal<readonly IntegrationUse[]>([]);

  readonly types = INTEGRATION_TYPES;
  readonly typeLabel = INTEGRATION_TYPE_LABEL;
  readonly typeIcon = INTEGRATION_TYPE_ICON;
  readonly uses = INTEGRATION_USES;
  readonly useLabel = INTEGRATION_USE_LABEL;
  readonly dash = DASH;
  readonly s = s;
  readonly pill = pill;

  ngOnInit(): void {
    const i = this.integration;
    this.name.set(i?.name ?? '');
    this.type.set(this.mode === 'edit' ? (i?.icon ?? null) : null);
    this.endpoint.set(i?.apiEndpoint ?? '');
    this.senderId.set(i?.senderId ?? '');
    this.webhook.set(i?.webhookUrl ?? '');
    this.active.set(this.mode === 'add' ? true : i?.status === 'connected');
    this.allowed.set(i?.allowedUses ?? []);
  }

  val(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  setType(event: Event): void {
    const value = this.val(event);
    this.type.set(INTEGRATION_TYPES.find((k) => k === value) ?? null);
  }

  toggleUse(use: IntegrationUse): void {
    this.allowed.update((prev) => toggleIn(prev, use));
  }
}

// ─── Detail ──────────────────────────────────────────────────────────────────

@Component({
  selector: 'tohfa-integration-detail',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, SsDetailRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings-shared.css'],
  styles: [SYSTEM_SETTINGS_STYLES],
  template: `
    <tohfa-customer-page-header [title]="integration?.name ?? dash" icon="hub" [backText]="s('saSettings.common.back')" (back)="back.emit()">
      <button type="button" class="btn btn-outline" (click)="edit.emit()">
        <span class="material-symbols-outlined" aria-hidden="true">edit</span>
        {{ s('saSettings.integrationDetail.edit') }}
      </button>
    </tohfa-customer-page-header>
    <div class="grid-2">
      <section class="st-panel">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">hub</span>{{ s('saSettings.integrationDetail.section.details') }}</h2>
        </div>
        <div class="st-panel-body">
          <tohfa-ss-detail-row [first]="true" [label]="s('saSettings.integrationDetail.provider')" [value]="v(integration?.provider)" [strong]="true" />
          <tohfa-ss-detail-row [label]="s('saSettings.integrationDetail.key')" [value]="v(integration?.apiKeyMasked)" [copy]="true" />
          <tohfa-ss-detail-row [label]="s('saSettings.integrationDetail.senderId')" [value]="v(integration?.senderId)" [strong]="true" [copy]="true" />
          <tohfa-ss-detail-row [label]="s('saSettings.integrationDetail.endpoint')" [value]="v(integration?.apiEndpoint)" [copy]="true" />
          <tohfa-ss-detail-row [label]="s('saSettings.integrationDetail.createdOn')" [value]="v(integration?.createdOn)" />
          <tohfa-ss-detail-row [label]="s('saSettings.integrationDetail.lastUsed')" [value]="v(integration?.lastUsed)" />
        </div>
      </section>
      <section class="st-panel" style="align-self: start;">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">tune</span>{{ s('saSettings.integrationDetail.section.config') }}</h2>
        </div>
        <div class="st-panel-body">
          <div class="field-row" style="padding-top: 0;">
            <p class="field-row-label">{{ s('saSettings.config.maintenanceMode') }}</p>
            <label class="switch">
              <input type="checkbox" disabled [checked]="integration?.maintenanceMode ?? false" [attr.aria-label]="s('saSettings.config.maintenanceMode')" />
              <span class="switch-track"></span>
            </label>
          </div>
          <hr class="divider" />
          <span class="label">{{ s('saSettings.integrationDetail.allowedUses') }}</span>
          <label class="check-row disabled" *ngFor="let use of detailUses">
            <input type="checkbox" class="check" disabled [checked]="integration?.allowedUses?.includes(use) ?? false" />{{ s(useLabel[use]) }}
          </label>
        </div>
      </section>
    </div>
    <div class="btn-row sticky-actions">
      <button type="button" class="btn" disabled>
        <span class="material-symbols-outlined" aria-hidden="true">network_check</span>{{ s('saSettings.integrationDetail.test') }}
      </button>
      <button type="button" class="btn btn-primary" (click)="edit.emit()">{{ s('saSettings.integrationDetail.edit') }}</button>
    </div>
  `,
})
export class IntegrationDetailComponent {
  @Input({ required: true }) integration: IntegrationKeyView | null = null;
  @Output() readonly back = new EventEmitter<void>();
  @Output() readonly edit = new EventEmitter<void>();
  readonly detailUses = DETAIL_USES;
  readonly useLabel = INTEGRATION_USE_LABEL;
  readonly dash = DASH;
  readonly s = s;

  v(value: string | null | undefined): string {
    return value === null || value === undefined || value.length === 0 ? DASH : value;
  }
}
