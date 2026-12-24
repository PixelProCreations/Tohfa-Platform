/**
 * Settings hub (mobile SettingsScreen, M16-S04): ACCOUNT / SECURITY / SUPPORT / ABOUT rows and
 * Logout with its confirmation. Rows are gated through settings.logic settingsHubSections (the
 * permission each screen's endpoint needs, docs/rbac.json); the API decides independently.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { settingsHubSections, type HubRow } from './settings.logic';
import { SettingsStore } from './settings.store';
import { SETTINGS_STRINGS } from './settings.strings';
import { SettingsConfirmComponent } from './settings-parts.component';

@Component({
  selector: 'tohfa-settings-hub',
  standalone: true,
  imports: [CommonModule, SettingsConfirmComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./settings-shared.css'],
  template: `
    <div class="st-hub-grid">
      <section *ngFor="let section of sections()" class="st-panel">
        <div class="st-panel-head">
          <h2>{{ s[section.titleKey] }}</h2>
        </div>
        <button *ngFor="let row of section.rows" type="button" class="menu-row" (click)="open(row)">
          <span class="menu-row-icon" aria-hidden="true"><span class="material-symbols-outlined">{{ row.icon }}</span></span>
          <span class="menu-row-text">
            <p class="menu-row-title">{{ s[row.titleKey] }}</p>
            <p class="menu-row-sub">{{ s[row.subKey] }}</p>
          </span>
          <span class="material-symbols-outlined menu-row-chevron" aria-hidden="true">chevron_right</span>
        </button>
      </section>
    </div>

    <div class="st-panel logout-card">
      <button type="button" class="menu-row danger" (click)="confirmLogout.set(true)">
        <span class="menu-row-icon" aria-hidden="true"><span class="material-symbols-outlined">logout</span></span>
        <span class="menu-row-text">
          <p class="menu-row-title">{{ s['settings.row.logout'] }}</p>
          <p class="menu-row-sub">{{ s['settings.logout.message'] }}</p>
        </span>
        <span class="material-symbols-outlined menu-row-chevron" aria-hidden="true">chevron_right</span>
      </button>
    </div>

    <tohfa-settings-confirm
      *ngIf="confirmLogout()"
      icon="logout"
      [title]="s['settings.logout.title']"
      [message]="s['settings.logout.message']"
      [confirmLabel]="s['settings.logout.confirm']"
      [destructive]="true"
      (cancelled)="confirmLogout.set(false)"
      (confirmed)="logout()"
    ></tohfa-settings-confirm>
  `,
  styles: [
    `
      .logout-card {
        margin-top: var(--space-16);
      }
    `,
  ],
})
export class SettingsHubComponent {
  private readonly store = inject(SettingsStore);
  readonly s = SETTINGS_STRINGS;
  readonly sections = computed(() => settingsHubSections((code) => this.store.can(code)));
  readonly confirmLogout = signal(false);

  open(row: HubRow): void {
    this.store.go(row.id, 'hub');
  }

  logout(): void {
    this.confirmLogout.set(false);
    this.store.logout();
  }
}
