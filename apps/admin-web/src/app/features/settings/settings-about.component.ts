/**
 * About TOHFA (mobile AboutScreen) and its three legal pages: Privacy Policy, Terms & Conditions
 * and Open Source Licenses. Static app and legal content, verbatim from mobile; no gate.
 *
 * Mobile fills Role / Warehouse from the warehouse scope its host passes; for the Super Admin
 * that is "All Warehouses", which mobile labels "Main Warehouse Admin". The signed-in role is
 * shown instead, with the same "All Warehouses" scope.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input, inject } from '@angular/core';
import type { SettingsView } from './settings.logic';
import { NO_VALUE } from './settings.logic';
import { SettingsStore } from './settings.store';
import { APP_INFO, LICENSES, PRIVACY_SECTIONS, SETTINGS_STRINGS, TERMS_SECTIONS, st } from './settings.strings';

@Component({
  selector: 'tohfa-settings-about',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./settings-shared.css'],
  styles: [
    `
      .hero-brand {
        display: flex;
        align-items: center;
        gap: var(--space-14);
      }
      .logo {
        width: 56px;
        height: 56px;
        border-radius: var(--r-lg);
        background: var(--tohfa-primary);
        color: var(--tohfa-surface);
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .pairs {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-14) var(--space-16);
        margin: 0;
      }
      .pairs dt {
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }
      .pairs dd {
        margin: var(--space-4) 0 0;
        font-weight: var(--fw-semi);
      }
      .status {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        color: var(--ok);
      }
      .doc-heading {
        font-weight: var(--fw-bold);
        margin: var(--space-16) 0 var(--space-4);
      }
      .doc-heading:first-child {
        margin-top: 0;
      }
      .doc-p {
        margin: 0;
        color: var(--tohfa-slate);
        line-height: 1.55;
      }
    `,
  ],
  template: `
    <ng-container *ngIf="view === 'about'">
      <section class="st-hero">
        <div class="hero-brand">
          <span class="logo" aria-hidden="true">T</span>
          <div>
            <p class="name">{{ s['about.app'] }}</p>
            <p class="meta">{{ s['about.org'] }}</p>
          </div>
        </div>
        <div class="row">
          <span class="badge badge-info">{{ versionBadge }}</span>
          <span class="badge badge-ok">{{ s['about.status.connected'] }}</span>
        </div>
      </section>

      <div class="grid-2">
        <section class="st-panel" style="align-self: start;">
          <div class="st-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">info</span>{{ s['about.section.info'] }}</h2>
          </div>
          <div class="st-panel-body">
            <dl class="pairs">
              <div><dt>{{ s['about.field.application'] }}</dt><dd>{{ app.application }}</dd></div>
              <div><dt>{{ s['about.field.version'] }}</dt><dd>{{ app.version }}</dd></div>
              <div><dt>{{ s['about.field.build'] }}</dt><dd>{{ app.build }}</dd></div>
              <div><dt>{{ s['about.field.environment'] }}</dt><dd>{{ app.environment }}</dd></div>
              <div><dt>{{ s['about.field.role'] }}</dt><dd>{{ store.roleText() || dash }}</dd></div>
              <div><dt>{{ s['about.field.warehouse'] }}</dt><dd>{{ s['settings.account.scopeAll'] }}</dd></div>
            </dl>
          </div>
        </section>

        <div class="stack">
          <section class="st-panel">
            <div class="st-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">verified_user</span>{{ s['about.section.status'] }}</h2>
            </div>
            <div class="menu-row static">
              <span class="menu-row-text"><p class="menu-row-title">{{ s['about.status.backend'] }}</p></span>
              <span class="status"><span class="material-symbols-outlined" aria-hidden="true">verified_user</span><span class="badge badge-ok">{{ s['about.status.connected'] }}</span></span>
            </div>
            <div class="menu-row static">
              <span class="menu-row-text"><p class="menu-row-title">{{ s['about.status.sync'] }}</p></span>
              <span class="status"><span class="material-symbols-outlined" aria-hidden="true">verified_user</span><span class="badge badge-ok">{{ s['about.status.synchronized'] }}</span></span>
            </div>
          </section>

          <section class="st-panel">
            <div class="st-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">gavel</span>{{ s['about.section.legal'] }}</h2>
            </div>
            <button *ngFor="let doc of docs" type="button" class="menu-row" (click)="store.go(doc.view)">
              <span class="menu-row-icon" aria-hidden="true"><span class="material-symbols-outlined">verified_user</span></span>
              <span class="menu-row-text"><p class="menu-row-title">{{ s[doc.titleKey] }}</p></span>
              <span class="material-symbols-outlined menu-row-chevron" aria-hidden="true">chevron_right</span>
            </button>
          </section>
        </div>
      </div>
    </ng-container>

    <section *ngIf="view !== 'about'" class="st-panel">
      <div class="st-panel-head">
        <div>
          <h2>
            {{
              view === 'about_privacy'
                ? s['about.privacy.docTitle']
                : view === 'about_terms'
                  ? s['about.terms.docTitle']
                  : s['about.licenses.docTitle']
            }}
          </h2>
          <p class="st-panel-sub">
            {{
              view === 'about_privacy'
                ? s['about.privacy.docSubtitle']
                : view === 'about_terms'
                  ? s['about.terms.docSubtitle']
                  : s['about.licenses.docSubtitle']
            }}
          </p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" (click)="store.go('about')">{{ s['about.done'] }}</button>
      </div>
      <div class="st-panel-body">
        <ng-container *ngIf="view === 'about_privacy'">
          <ng-container *ngFor="let section of privacy">
            <p class="doc-heading">{{ section.title }}</p>
            <p class="doc-p">{{ section.body }}</p>
          </ng-container>
        </ng-container>
        <ng-container *ngIf="view === 'about_terms'">
          <ng-container *ngFor="let section of terms">
            <p class="doc-heading">{{ section.title }}</p>
            <p class="doc-p">{{ section.body }}</p>
          </ng-container>
        </ng-container>
        <ng-container *ngIf="view === 'about_licenses'">
          <ng-container *ngFor="let item of licenses">
            <p class="doc-heading">{{ item.name }}</p>
            <p class="caption">{{ item.license }}</p>
            <p class="doc-p">{{ item.description }}</p>
          </ng-container>
        </ng-container>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" (click)="store.go('about')">{{ s['about.done'] }}</button>
        </div>
      </div>
    </section>
  `,
})
export class SettingsAboutComponent {
  @Input({ required: true }) view: SettingsView = 'about';

  readonly store = inject(SettingsStore);
  readonly s = SETTINGS_STRINGS;
  readonly app = APP_INFO;
  readonly dash = NO_VALUE;
  readonly privacy = PRIVACY_SECTIONS;
  readonly terms = TERMS_SECTIONS;
  readonly licenses = LICENSES;
  readonly versionBadge = st('about.versionBadge', { version: APP_INFO.version, build: APP_INFO.build });
  readonly docs = [
    { view: 'about_privacy', titleKey: 'about.privacy' },
    { view: 'about_terms', titleKey: 'about.terms' },
    { view: 'about_licenses', titleKey: 'about.licenses' },
  ] as const;
}
