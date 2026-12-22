/**
 * Application shell matching the TOHFA Admin Dashboard Desktop Design System:
 * - 244px fixed gradient sidebar (#5C3410 to #8A4E15)
 * - 72px fixed surface header with greeting, role pill, notifications, and profile menu
 * - Scrolling content canvas on cream background (#F7F5EE)
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import type { RoleCode } from '@tohfa/shared-types';
import { NAV, type NavRoute } from '../app.routes';
import { AuthService } from '../core/auth.service';
import { RbacService } from '../core/rbac.service';
import { LogoutPromptService, TohfaLogoutConfirmComponent } from '../shared/tohfa-logout-confirm.component';

interface ShellNotification {
  id: number;
  title: string;
  time: string;
  unread: boolean;
  route: string;
  permission: string;
}

@Component({
  selector: 'tohfa-shell',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterOutlet, RouterLink, RouterLinkActive, TohfaLogoutConfirmComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        min-height: 100vh;
        background: var(--tohfa-page, #F7F5EE);
        font-family: var(--font, 'Poppins', sans-serif);
        color: var(--tohfa-ink, #1D2420);
      }

      * {
        box-sizing: border-box;
      }

      /* ================= SIDEBAR ================= */
      .sidebar {
        /* One fixed width on every page: never let page content or flex pressure resize it. */
        width: 244px;
        min-width: 244px;
        max-width: 244px;
        flex: 0 0 244px;
        overflow: hidden;
        position: fixed;
        top: 0;
        bottom: 0;
        left: 0;
        background: linear-gradient(180deg, var(--tohfa-brown-deep, #5C3410) 0%, var(--tohfa-brown, #8A4E15) 100%);
        color: #ffffff;
        z-index: 100;
        display: flex;
        flex-direction: column;
        box-shadow: 2px 0 16px rgba(0, 0, 0, 0.12);
        transition: width 0.2s ease, transform 0.2s ease;
      }

      .sidebar-brand {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 18px 16px 14px 18px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      }

      .brand-row {
        display: flex;
        align-items: center;
        gap: 10px;
        text-decoration: none;
        color: #ffffff;
      }

      .brand-icon-box {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.12);
        display: flex;
        align-items: center;
        justify-content: center;
        color: #8ED18C;
        flex-shrink: 0;
      }

      .brand-text-block {
        display: flex;
        flex-direction: column;
      }

      .brand-title {
        font-size: 16px;
        font-weight: 800;
        letter-spacing: 0.05em;
        line-height: 1.1;
        color: #ffffff;
      }

      .brand-sub {
        font-size: 9.5px;
        font-weight: 500;
        color: rgba(255, 248, 238, 0.72);
        line-height: 1.25;
        margin-top: 2px;
        max-width: 148px;
      }

      .sidebar-toggle-btn {
        background: transparent;
        border: none;
        color: rgba(255, 255, 255, 0.75);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        border-radius: 6px;
        padding: 0;
        transition: background 0.15s ease, color 0.15s ease;
      }

      .sidebar-toggle-btn:hover {
        background: rgba(255, 255, 255, 0.12);
        color: #ffffff;
      }

      .nav-section-label {
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: rgba(255, 255, 255, 0.45);
        padding: 14px 18px 6px;
        margin: 0;
      }

      .sidebar-brand,
      .nav-section-label,
      .sidebar-footer {
        flex-shrink: 0;
      }

      .sidebar-nav {
        flex: 1 1 auto;
        /* min-height: 0 lets the flex child shrink so it scrolls and the last item (Settings) is reachable. */
        min-height: 0;
        overflow-x: hidden;
        overflow-y: auto;
        padding: 0 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 3px;
      }

      .sidebar-nav::-webkit-scrollbar {
        width: 4px;
      }

      .sidebar-nav::-webkit-scrollbar-thumb {
        background: rgba(255, 255, 255, 0.16);
        border-radius: 4px;
      }

      .nav-link {
        display: flex;
        align-items: center;
        gap: 9px;
        min-height: 38px;
        flex-shrink: 0;
        padding: 6px 10px;
        line-height: 1.25;
        border-radius: 10px;
        text-decoration: none;
        color: rgba(255, 255, 255, 0.82);
        font-size: 12px;
        font-weight: 500;
        transition: all 0.15s ease;
      }

      .nav-link:hover {
        background: rgba(255, 255, 255, 0.1);
        color: #ffffff;
      }

      .nav-link.active {
        background: var(--tohfa-amber, #E48932);
        color: #ffffff;
        font-weight: 600;
        box-shadow: 0 3px 10px rgba(228, 137, 50, 0.35);
      }

      button.nav-link {
        width: 100%;
        border: 0;
        background: transparent;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }

      .nav-group.group-active > .nav-link {
        background: var(--tohfa-amber, #E48932);
        color: #ffffff;
        font-weight: 600;
        box-shadow: 0 3px 10px rgba(228, 137, 50, 0.35);
      }

      .nav-chevron {
        flex-shrink: 0;
        transition: transform 0.15s ease;
      }

      .nav-chevron.open {
        transform: rotate(180deg);
      }

      .nav-link-icon {
        width: 18px;
        height: 18px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        opacity: 0.9;
      }

      .nav-link.active .nav-link-icon {
        opacity: 1;
      }

      .nav-link-text {
        flex: 1;
        min-width: 0;
        white-space: normal;
        line-height: 1.25;
      }

      .nav-badge {
        font-size: 10px;
        font-weight: 700;
        padding: 2px 7px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.2);
        color: #ffffff;
      }

      /* Sub items under Farmers Management matching mockup */
      .nav-group {
        flex-shrink: 0;
      }

      .nav-sub-list {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 4px 0 6px 34px;
      }

      .nav-sub-item {
        color: rgba(255, 255, 255, 0.72);
        font-size: 11px;
        font-weight: 500;
        text-decoration: none;
        padding: 4px 8px;
        border-radius: 6px;
        transition: all 0.15s ease;
        display: block;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .nav-sub-item:hover,
      .nav-sub-item.active {
        color: #ffffff;
        background: rgba(255, 255, 255, 0.12);
      }

      .sidebar-footer {
        padding: 14px 16px;
        border-top: 1px solid rgba(255, 255, 255, 0.1);
        display: flex;
        align-items: center;
        gap: 10px;
        background: rgba(0, 0, 0, 0.1);
        text-decoration: none;
        color: #ffffff;
        cursor: pointer;
        transition: background 0.15s ease;
      }

      .sidebar-footer:hover {
        background: rgba(255, 255, 255, 0.08);
        text-decoration: none;
        color: #ffffff;
      }

      .sidebar-avatar {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        background: var(--tohfa-amber, #E48932);
        color: #ffffff;
        font-size: 12px;
        font-weight: 700;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .sidebar-user-name {
        font-size: 12.5px;
        font-weight: 600;
        color: #ffffff;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      /* ================= TOP HEADER ================= */
      .top-header {
        position: fixed;
        top: 0;
        left: 244px;
        right: 0;
        height: 72px;
        background: var(--tohfa-surface, #FFFFFF);
        border-bottom: 1px solid var(--tohfa-border, #E4E0D3);
        z-index: 90;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 28px;
        gap: 16px;
        transition: left 0.2s ease;
      }

      .header-left {
        min-width: 0;
      }

      .header-greeting-title,
      .header-greeting-sub {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .header-right {
        flex-shrink: 0;
      }

      .header-greeting-title {
        font-size: 18px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
        margin: 0;
        line-height: 1.2;
      }

      .header-greeting-sub {
        font-size: 12px;
        font-weight: 500;
        color: var(--tohfa-slate, #5C6B63);
        margin: 2px 0 0;
      }

      .header-right {
        display: flex;
        align-items: center;
        gap: 16px;
      }

      /* Role Pill Dropdown */
      .role-pill-btn {
        background: var(--tohfa-amber-tint, #FBEEDE);
        border: 1px solid rgba(228, 137, 50, 0.3);
        color: var(--tohfa-brown, #8A4E15);
        padding: 6px 14px;
        border-radius: 999px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        display: flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        transition: background 0.15s ease, border-color 0.15s ease;
      }

      .role-pill-btn:hover {
        background: #f7e4ce;
        border-color: var(--tohfa-amber, #E48932);
      }

      /* Notification Bell */
      .bell-btn {
        width: 38px;
        height: 38px;
        padding: 0;
        flex-shrink: 0;
        border-radius: 50%;
        background: var(--tohfa-page, #F7F5EE);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        color: var(--tohfa-brown-deep, #5C3410);
        display: flex;
        align-items: center;
        justify-content: center;
        position: relative;
        cursor: pointer;
        transition: background 0.15s ease, border-color 0.15s ease;
      }

      .bell-btn svg {
        width: 18px;
        height: 18px;
        display: block;
        flex-shrink: 0;
        color: var(--tohfa-brown-deep, #5C3410);
      }

      .bell-btn:hover {
        background: #ede9dc;
        border-color: var(--tohfa-amber, #E48932);
      }

      .unread-dot {
        position: absolute;
        top: 8px;
        right: 9px;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #E53935;
        border: 1.5px solid #ffffff;
      }

      /* User Profile Pill */
      .user-profile-menu {
        position: relative;
      }

      .profile-pill {
        display: flex;
        align-items: center;
        gap: 10px;
        background: transparent;
        border: none;
        cursor: pointer;
        padding: 2px 4px;
        border-radius: 999px;
        transition: opacity 0.15s ease;
      }

      .profile-pill:hover {
        opacity: 0.85;
      }

      .profile-avatar {
        width: 38px;
        height: 38px;
        border-radius: 50%;
        background: var(--tohfa-amber, #E48932);
        color: #ffffff;
        font-size: 13.5px;
        font-weight: 700;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .profile-text-col {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        text-align: left;
      }

      .profile-name {
        font-size: 12.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
        line-height: 1.2;
      }

      .profile-email {
        font-size: 10.5px;
        color: var(--tohfa-slate, #5C6B63);
        line-height: 1.2;
      }

      .profile-chevron {
        color: var(--tohfa-slate, #5C6B63);
      }

      /* ================= DROPDOWNS ================= */
      .dropdown-backdrop {
        position: fixed;
        inset: 0;
        z-index: 110;
        background: transparent;
      }

      .dropdown-box {
        position: absolute;
        top: calc(100% + 8px);
        right: 0;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 12px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.14);
        z-index: 120;
        overflow: hidden;
      }

      .notifications-box {
        width: 320px;
      }

      .notifications-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 16px;
        border-bottom: 1px solid var(--tohfa-border, #E4E0D3);
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
      }

      .mark-read-btn {
        background: none;
        border: none;
        color: var(--tohfa-amber, #E48932);
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
        padding: 2px 6px;
        border-radius: 6px;
      }

      .mark-read-btn:hover {
        background: #FAF6EE;
        color: #8A4E15;
      }

      .notification-list {
        max-height: 280px;
        overflow-y: auto;
      }

      .notification-row {
        padding: 12px 16px;
        border-bottom: 1px solid #f2eee3;
        display: flex;
        align-items: flex-start;
        gap: 10px;
        transition: background 0.15s ease;
      }

      .notification-row:last-child {
        border-bottom: none;
      }

      .notification-row.unread {
        background: var(--tohfa-amber-tint, #FBEEDE);
      }

      .notif-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: var(--tohfa-amber, #E48932);
        margin-top: 5px;
        flex-shrink: 0;
      }

      .notif-text {
        font-size: 12.5px;
        color: var(--tohfa-ink, #1D2420);
        line-height: 1.35;
      }

      .notif-time {
        font-size: 10.5px;
        color: var(--tohfa-slate, #5C6B63);
        margin-top: 3px;
      }

      .notifications-footer {
        padding: 10px 16px;
        border-top: 1px solid var(--tohfa-border, #E4E0D3);
        background: var(--tohfa-page, #F7F5EE);
        text-align: center;
      }

      .notifications-footer-link {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-brown, #8A4E15);
        text-decoration: none;
      }

      .notifications-footer-link:hover {
        color: var(--tohfa-amber-active, #C97420);
        text-decoration: underline;
      }

      .profile-box {
        width: 230px;
        padding: 8px 0;
      }

      .profile-box-item {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 16px;
        color: var(--tohfa-ink, #1D2420);
        font-size: 13px;
        font-weight: 500;
        text-decoration: none;
        background: none;
        border: none;
        width: 100%;
        text-align: left;
        cursor: pointer;
        transition: background 0.15s ease;
      }

      .profile-box-item:hover {
        background: var(--tohfa-page, #F7F5EE);
        color: var(--tohfa-amber, #E48932);
      }

      .profile-box-divider {
        height: 1px;
        background: var(--tohfa-border, #E4E0D3);
        margin: 6px 0;
      }

      /* Role selection dropdown */
      .role-select-box {
        width: 255px;
        padding: 6px;
      }

      .role-option {
        width: 100%;
        padding: 9px 12px;
        border: none;
        border-radius: 8px;
        background: #ffffff;
        font-size: 12.5px;
        color: var(--tohfa-ink, #1D2420);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        text-align: left;
      }

      .role-option:hover {
        background: #FAF6EE;
        color: var(--tohfa-brown-deep, #5C3410);
      }

      .role-option.active {
        background: #FFF6E8;
        color: #8A4E15;
        font-weight: 700;
      }

      .role-option-info {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
      }

      .role-option-title {
        font-size: 12.5px;
        font-weight: 600;
        line-height: 1.25;
      }

      .role-option-sub {
        font-size: 10.5px;
        font-weight: 500;
        color: var(--tohfa-muted, #6C7470);
        line-height: 1.2;
      }

      /* ================= MAIN CONTENT CANVAS ================= */
      .content-area {
        margin-left: 244px;
        margin-top: 72px;
        min-height: calc(100vh - 72px);
        background: var(--tohfa-page, #F7F5EE);
        padding: 24px 28px 36px;
        min-width: 0;
        transition: margin-left 0.2s ease;
      }
    `,
  ],
  template: `
    <!-- FIXED LEFT SIDEBAR -->
    <aside class="sidebar">
      <div class="sidebar-brand">
        <a routerLink="/dashboard" class="brand-row">
          <div class="brand-icon-box">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"></path>
              <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"></path>
            </svg>
          </div>
          <div class="brand-text-block">
            <span class="brand-title">TOHFA</span>
            <span class="brand-sub">A Nilgiri Sustainable Farmer Collective</span>
          </div>
        </a>

        <button class="sidebar-toggle-btn" type="button" aria-label="Toggle Navigation">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="3" x2="21" y1="6" y2="6"></line>
            <line x1="3" x2="21" y1="12" y2="12"></line>
            <line x1="3" x2="21" y1="18" y2="18"></line>
          </svg>
        </button>
      </div>

      <div class="nav-section-label">MAIN</div>

      <nav class="sidebar-nav">
        <ng-container *ngFor="let item of visibleNav()">
          <!-- Farmers Management with Submenu -->
          <ng-container *ngIf="item.path === 'farmers'">
<div class="nav-group" [class.group-active]="onFarmersRoute()">
            <button
              type="button"
              class="nav-link"
              [attr.aria-expanded]="farmersExpanded()"
              (click)="openFarmersDirectory()"
            >
              <span class="nav-link-icon">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
                  <circle cx="9" cy="7" r="4"></circle>
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87"></path>
                  <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                </svg>
              </span>
              <span class="nav-link-text">{{ item.label }}</span>
              <svg class="nav-chevron" [class.open]="farmersExpanded()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
            </button>

            <div class="nav-sub-list" *ngIf="farmersExpanded()">
              <a [routerLink]="['/farmers']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Farmer Directory</a>
              <a [routerLink]="['/farmer-applications']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Farmer Applications</a>
              <a [routerLink]="['/farmers/verification-compliance']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Verification &amp; Compliance</a>
              <a [routerLink]="['/farmers/farm-records']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Farm Records</a>
              <a [routerLink]="['/farmers/ratings']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Farmer Ratings</a>
            </div>
</div>
          </ng-container>

          <!-- Audit Management with Submenu -->
          <ng-container *ngIf="item.path === 'audits'">
<div class="nav-group" [class.group-active]="onAuditsRoute()">
            <button
              type="button"
              class="nav-link"
              [attr.aria-expanded]="auditsExpanded()"
              (click)="openAuditsDashboard()"
            >
              <span class="nav-link-icon">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect width="18" height="18" x="3" y="3" rx="2"></rect>
                  <path d="m9 12 2 2 4-4"></path>
                </svg>
              </span>
              <span class="nav-link-text">{{ item.label }}</span>
              <svg class="nav-chevron" [class.open]="auditsExpanded()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
            </button>

            <div class="nav-sub-list" *ngIf="auditsExpanded()">
              <a [routerLink]="['/audits']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Dashboard</a>
              <a [routerLink]="['/audits/schedule']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Audit Schedule</a>
              <a [routerLink]="['/audits/history']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Audit History</a>
              <a [routerLink]="['/audits/reports']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Audit Reports</a>
              <a [routerLink]="['/audits/reports/history']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Report History</a>
            </div>
</div>
          </ng-container>

          <!-- Inputs & Pest Management with Submenu (Images 2, 3, 4) -->
          <ng-container *ngIf="item.path === 'inputs-pest'">
<div class="nav-group" routerLinkActive="group-active">
            <button
              type="button"
              class="nav-link"
              [attr.aria-expanded]="inputsPestExpanded()"
              (click)="openInputsPestDashboard()"
            >
              <span class="nav-link-icon">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect width="8" height="14" x="8" y="6" rx="4"></rect>
                  <path d="m19 7-3 2"></path>
                  <path d="m5 7 3 2"></path>
                  <path d="m19 19-3-2"></path>
                  <path d="m5 19 3-2"></path>
                  <path d="M20 13h-4"></path>
                  <path d="M4 13h4"></path>
                  <path d="m10 4 1 2"></path>
                  <path d="m14 4-1 2"></path>
                </svg>
              </span>
              <span class="nav-link-text">{{ item.label }}</span>
              <svg class="nav-chevron" [class.open]="inputsPestExpanded()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
            </button>

            <div class="nav-sub-list" *ngIf="inputsPestExpanded()">
              <a [routerLink]="['/inputs-pest']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Dashboard</a>
              <a [routerLink]="['/inputs-pest']" [queryParams]="{ view: 'catalog' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Input Catalog</a>
              <a [routerLink]="['/inputs-pest']" [queryParams]="{ view: 'pest_library' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Pest & Disease Library</a>
              <a [routerLink]="['/inputs-pest']" [queryParams]="{ view: 'guides_library' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Application Guides</a>
              <a [routerLink]="['/inputs-pest']" [queryParams]="{ view: 'pest_incidents' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Pest Incidents</a>
            </div>
</div>
          </ng-container>

          <!-- Produce & Crop with Submenu -->
          <ng-container *ngIf="item.path === 'listings'">
<div class="nav-group" routerLinkActive="group-active">
            <button
              type="button"
              class="nav-link"
              [attr.aria-expanded]="produceExpanded()"
              (click)="produceExpanded.set(!produceExpanded())"
            >
              <span class="nav-link-icon">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="7" cy="17" r="2"></circle>
                  <circle cx="17" cy="17" r="2"></circle>
                  <path d="M9 17h6"></path>
                  <path d="M19 17h1a1 1 0 0 0 1-1v-3.5a1.5 1.5 0 0 0-1.5-1.5H16l-3-6H7a1 1 0 0 0-1 1v6"></path>
                  <path d="M5 17H4a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1h2"></path>
                </svg>
              </span>
              <span class="nav-link-text">{{ item.label }}</span>
              <svg class="nav-chevron" [class.open]="produceExpanded()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
            </button>

            <div class="nav-sub-list" *ngIf="produceExpanded()">
              <a [routerLink]="['/listings']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Crop Calendar</a>
              <a [routerLink]="['/listings']" [queryParams]="{ view: 'breakdown' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Zone &amp; Crop Breakdown</a>
              <a [routerLink]="['/listings']" [queryParams]="{ view: 'forecast_insights' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Harvest Forecast &amp; Insights</a>
              <a [routerLink]="['/listings']" [queryParams]="{ view: 'crop_detail', tab: 'Crop history' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Crop History</a>
              <a [routerLink]="['/listings']" [queryParams]="{ view: 'crop_data' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Crop Data</a>
              <a [routerLink]="['/listings']" [queryParams]="{ view: 'crop_compare' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Crop Compare</a>
              <a [routerLink]="['/listings']" [queryParams]="{ view: 'product_listings' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Product Listings</a>
            </div>
</div>
          </ng-container>

          <!-- Market & Pricing with Submenu -->
          <ng-container *ngIf="item.path === 'pricing'">
<div class="nav-group" [class.group-active]="onPricingRoute()">
            <button
              type="button"
              class="nav-link"
              [attr.aria-expanded]="pricingExpanded()"
              (click)="openPricingDashboard()"
            >
              <span class="nav-link-icon">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M6 3h12"></path>
                  <path d="M6 8h12"></path>
                  <path d="m6 13 8.5 8"></path>
                  <path d="M6 13h3"></path>
                  <path d="M9 13c6.667 0 6.667-10 0-10"></path>
                </svg>
              </span>
              <span class="nav-link-text">{{ item.label }}</span>
              <svg class="nav-chevron" [class.open]="pricingExpanded()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
            </button>

            <div class="nav-sub-list" *ngIf="pricingExpanded()">
              <a [routerLink]="['/pricing']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Dashboard</a>
              <a [routerLink]="['/pricing']" [queryParams]="{ tab: 'overview' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Market Price Overview</a>
              <a [routerLink]="['/pricing']" [queryParams]="{ tab: 'fair-prices' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Fair Price Ceilings</a>
              <a [routerLink]="['/pricing']" [queryParams]="{ tab: 'retail-prices' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Retail Pricing</a>
              <a [routerLink]="['/pricing']" [queryParams]="{ tab: 'categories-grades' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Categories &amp; Grades</a>
              <a [routerLink]="['/pricing']" [queryParams]="{ tab: 'history' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Price History &amp; Counter-Offers</a>
              <a [routerLink]="['/pricing']" [queryParams]="{ tab: 'bulk-update' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Bulk Update Ceilings</a>
            </div>
</div>
          </ng-container>

          <!-- Purchase & Sales Management with Submenu -->
          <ng-container *ngIf="item.path === 'purchases'">
<div class="nav-group" routerLinkActive="group-active">
            <button
              type="button"
              class="nav-link"
              [attr.aria-expanded]="purchasesExpanded()"
              (click)="purchasesExpanded.set(!purchasesExpanded())"
            >
              <span class="nav-link-icon">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="8" cy="21" r="1"></circle>
                  <circle cx="19" cy="21" r="1"></circle>
                  <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"></path>
                </svg>
              </span>
              <span class="nav-link-text">{{ item.label }}</span>
              <svg class="nav-chevron" [class.open]="purchasesExpanded()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
            </button>

            <div class="nav-sub-list" *ngIf="purchasesExpanded()">
              <a [routerLink]="['/purchases']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Dashboard</a>
              <a [routerLink]="['/purchases']" [queryParams]="{ view: 'new_sale' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">New Sale</a>
              <a [routerLink]="['/purchases']" [queryParams]="{ view: 'select_products' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Select Products</a>
              <a [routerLink]="['/purchases']" [queryParams]="{ view: 'payment' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Payment</a>
              <a [routerLink]="['/purchases']" [queryParams]="{ view: 'sale_detail' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Sale Details</a>
              <a [routerLink]="['/purchases']" [queryParams]="{ view: 'horeca_b2b' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Create HORECA & B2B Order</a>
              <a [routerLink]="['/purchases']" [queryParams]="{ view: 'orders' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Purchase & Sales Orders</a>
              <a [routerLink]="['/purchases']" [queryParams]="{ view: 'order_detail', id: 'ORD-1024' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Order Details (ORD-1024)</a>
              <a [routerLink]="['/purchases']" [queryParams]="{ view: 'po_detail' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Purchase Order Details</a>
              <a [routerLink]="['/purchases']" [queryParams]="{ view: 'gr_detail' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Goods Receipt Details</a>
              <a [routerLink]="['/purchases']" [queryParams]="{ view: 'market_day_sales' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Market Day Sales</a>
              <a [routerLink]="['/purchases']" [queryParams]="{ view: 'invoices' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Billing & Invoices</a>
            </div>
</div>
          </ng-container>

          <!-- Inventory & Warehouse with Submenu -->
          <ng-container *ngIf="item.path === 'inventory'">
            <div class="nav-group" [class.group-active]="onInventoryRoute()">
              <button
                type="button"
                class="nav-link"
                [attr.aria-expanded]="inventoryExpanded()"
                (click)="openInventoryDashboard()"
              >
                <span class="nav-link-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M3 21V9l9-6 9 6v12H3z"></path>
                    <path d="M9 21v-8a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v8"></path>
                  </svg>
                </span>
                <span class="nav-link-text">{{ item.label }}</span>
                <svg class="nav-chevron" [class.open]="inventoryExpanded()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
              </button>

              <div class="nav-sub-list" *ngIf="inventoryExpanded()">
                <a [routerLink]="['/inventory']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Dashboard</a>
                <a *ngIf="can('inventory.batch.view')" [routerLink]="['/inventory/overview']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Stock Overview</a>
                <a *ngIf="can('inventory.batch.view')" [routerLink]="['/inventory/stock']" [queryParams]="{ tab: 'stock' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Stock List &amp; Batches</a>
                <a [routerLink]="['/inventory/stock']" [queryParams]="{ tab: 'ledger' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Stock Ledger</a>
                <a *ngIf="can('inventory.stock_verification.perform')" [routerLink]="['/inventory/stock']" [queryParams]="{ tab: 'verify' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Stock Verification</a>
                <a *ngIf="can('inventory.stock_verification.perform')" [routerLink]="['/inventory/stock/count']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Physical Count</a>
                <a *ngIf="can('inventory.batch.view')" [routerLink]="['/inventory/storage-locations']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Storage Locations</a>
                <a *ngIf="can('warehouse.all.view')" [routerLink]="['/inventory/capacity']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Warehouse Capacity</a>
                <a *ngIf="can('warehouse.all.view')" [routerLink]="['/warehouses']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Warehouses</a>
                <a *ngIf="can('transfer.inter_warehouse.view')" [routerLink]="['/transfers']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Inter-Warehouse Transfers</a>
                <a *ngIf="can('inventory.goods_receipt.record')" [routerLink]="['/goods-receipts']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Receive Goods</a>
              </div>
            </div>
          </ng-container>

          <!-- Customers Management with Submenu -->
          <ng-container *ngIf="item.path === 'customers'">
            <div class="nav-group" routerLinkActive="group-active">
              <button
                type="button"
                class="nav-link"
                [attr.aria-expanded]="customersExpanded()"
                (click)="customersExpanded.set(!customersExpanded())"
              >
                <span class="nav-link-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
                    <circle cx="9" cy="7" r="4"></circle>
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87"></path>
                    <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                  </svg>
                </span>
                <span class="nav-link-text">{{ item.label }}</span>
                <svg class="nav-chevron" [class.open]="customersExpanded()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
              </button>

              <div class="nav-sub-list" *ngIf="customersExpanded()">
                <a [routerLink]="['/customers']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Dashboard</a>
                <a [routerLink]="['/customers']" [queryParams]="{ view: 'customer_list' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Customer List</a>
                <a [routerLink]="['/customers']" [queryParams]="{ view: 'gst_business' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">GST &amp; Business</a>
                <a [routerLink]="['/customers']" [queryParams]="{ view: 'gst_detail' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">GST &amp; Business Details</a>
                <a [routerLink]="['/customers']" [queryParams]="{ view: 'disputes' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Disputes &amp; Mediation</a>
                <a [routerLink]="['/customers']" [queryParams]="{ view: 'add_customer' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Add Customer</a>
              </div>
            </div>
          </ng-container>

          <!-- Accounts & Finance with Submenu -->
          <ng-container *ngIf="item.path === 'payouts'">
            <div class="nav-group" [class.group-active]="onFinanceRoute()">
              <button
                type="button"
                class="nav-link"
                [attr.aria-expanded]="financeExpanded()"
                (click)="openFinanceDashboard()"
              >
                <span class="nav-link-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect width="20" height="14" x="2" y="5" rx="2"></rect>
                    <line x1="2" x2="22" y1="10" y2="10"></line>
                  </svg>
                </span>
                <span class="nav-link-text">{{ item.label }}</span>
                <svg class="nav-chevron" [class.open]="financeExpanded()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
              </button>

              <div class="nav-sub-list" *ngIf="financeExpanded()">
                <a [routerLink]="['/payouts']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Dashboard</a>
                <a *ngIf="can('payout.dues.view')" [routerLink]="['/payouts/dues']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Dues &amp; Payouts</a>
                <a *ngIf="can('finance.sales_income.view')" [routerLink]="['/finance/sales-income']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Sales Income &amp; Revenue</a>
                <a *ngIf="can('finance.pnl.view')" [routerLink]="['/finance/pnl']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Profit &amp; Loss</a>
                <a *ngIf="can('finance.sales_income.view')" [routerLink]="['/finance/revenue']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Revenue &amp; Expenses</a>
                <a *ngIf="can('customer.wallet.view')" [routerLink]="['/wallet/customers']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Customer Wallet</a>
                <a *ngIf="can('rma.request.process')" [routerLink]="['/finance/returns']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Review Returns</a>
                <a *ngIf="can('payout.view')" [routerLink]="['/payouts/transactions']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Payout Transactions</a>
                <a *ngIf="can('payout.view')" [routerLink]="['/payouts/batches']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Payout Batches</a>
                <a *ngIf="can('finance.expense.log')" [routerLink]="['/finance/expenses/new']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Add Expense</a>
                <a *ngIf="can('payment.method.configure')" [routerLink]="['/payments/methods']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Payment Methods</a>
                <a *ngIf="can('invoice.view_own')" [routerLink]="['/finance/invoices']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Invoice &amp; Billing</a>
              </div>
            </div>
          </ng-container>

          <!-- Workforce & Staff with Submenu -->
          <ng-container *ngIf="item.path === 'workforce'">
            <div class="nav-group" routerLinkActive="group-active">
              <button
                type="button"
                class="nav-link"
                [attr.aria-expanded]="workforceExpanded()"
                (click)="workforceExpanded.set(!workforceExpanded())"
              >
                <span class="nav-link-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
                    <circle cx="9" cy="7" r="4"></circle>
                  </svg>
                </span>
                <span class="nav-link-text">{{ item.label }}</span>
                <svg class="nav-chevron" [class.open]="workforceExpanded()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
              </button>

              <div class="nav-sub-list" *ngIf="workforceExpanded()">
                <a [routerLink]="['/workforce']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Dashboard</a>
                <a [routerLink]="['/workforce']" [queryParams]="{ view: 'staff_list' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Staff List</a>
                <a [routerLink]="['/workforce']" [queryParams]="{ view: 'create_staff', step: 1 }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Create Staff Account</a>
                <a [routerLink]="['/workforce']" [queryParams]="{ view: 'staff_detail' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Staff Details</a>
                <a [routerLink]="['/workforce']" [queryParams]="{ view: 'today_attendance' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Today's Attendance</a>
                <a [routerLink]="['/workforce']" [queryParams]="{ view: 'attendance_history' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Attendance History</a>
                <a [routerLink]="['/workforce']" [queryParams]="{ view: 'attendance_correction' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Attendance Correction</a>
              </div>
            </div>
          </ng-container>

          <!-- Community & Knowledge Management with Submenu -->
          <ng-container *ngIf="item.path === 'community'">
            <div class="nav-group" routerLinkActive="group-active">
              <button
                type="button"
                class="nav-link"
                [attr.aria-expanded]="communityExpanded()"
                (click)="communityExpanded.set(!communityExpanded())"
              >
                <span class="nav-link-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path>
                    <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>
                  </svg>
                </span>
                <span class="nav-link-text">{{ item.label }}</span>
                <svg class="nav-chevron" [class.open]="communityExpanded()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
              </button>

              <div class="nav-sub-list" *ngIf="communityExpanded()">
                <a [routerLink]="['/community']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Dashboard</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'knowledge_library' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Knowledge Library</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'communities' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Communities</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'trainings' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Trainings</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'groups' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Groups</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'community_details' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Community Details</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'article_details' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Article Details</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'content_details' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Content Details</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'content_replies' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Content Replies</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'group_chat' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Group Chat</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'create_content', type: 'Article' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Create Article</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'create_content', type: 'Announcement' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Create Content</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'create_content', type: 'Video' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Create Video</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'create_content', type: 'Training' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Create Training</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'create_community' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Create Community</a>
                <a [routerLink]="['/community']" [queryParams]="{ view: 'create_group' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Create Group</a>
              </div>
            </div>
          </ng-container>

          <!-- Notifications & Reports with Submenu -->
          <ng-container *ngIf="item.path === 'reports'">
            <div class="nav-group" [class.group-active]="onReportsRoute()">
              <button
                type="button"
                class="nav-link"
                [attr.aria-expanded]="reportsExpanded()"
                (click)="openReportsHub()"
              >
                <span class="nav-link-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path>
                    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"></path>
                  </svg>
                </span>
                <span class="nav-link-text">{{ item.label }}</span>
                <svg class="nav-chevron" [class.open]="reportsExpanded()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
              </button>

              <div class="nav-sub-list" *ngIf="reportsExpanded()">
                <a *ngIf="can('notification.own.view')" [routerLink]="['/reports']" [class.active]="onReportsSubView('notifications')" class="nav-sub-item">Notifications</a>
                <a *ngIf="can('report.export.file')" [routerLink]="['/reports']" [queryParams]="{ view: 'reports' }" [class.active]="onReportsSubView('reports')" class="nav-sub-item">Reports</a>
              </div>
            </div>
          </ng-container>

          <!-- Settings & Profile with Submenu -->
          <ng-container *ngIf="item.path === 'settings'">
            <div class="nav-group" routerLinkActive="group-active" [class.group-active]="onSettingsRoute()">
              <button
                type="button"
                class="nav-link"
                [attr.aria-expanded]="settingsExpanded()"
                (click)="openSettingsOverview()"
              >
                <span class="nav-link-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="3"></circle>
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
                  </svg>
                </span>
                <span class="nav-link-text">{{ item.label }}</span>
                <svg class="nav-chevron" [class.open]="settingsExpanded()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
              </button>

              <div class="nav-sub-list" *ngIf="settingsExpanded()">
                <a [routerLink]="['/settings']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Settings Overview</a>
                <a [routerLink]="['/settings']" [queryParams]="{ section: 'profile' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">My Profile</a>
                <a [routerLink]="['/settings']" [queryParams]="{ section: 'edit-profile' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Edit Profile</a>
                <a [routerLink]="['/settings']" [queryParams]="{ section: 'notifications' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Notification Settings</a>
                <a [routerLink]="['/settings']" [queryParams]="{ section: 'bank-accounts' }" class="nav-sub-item" [class.active]="settingsSectionIn(bankSections)">Bank Accounts</a>
                <a [routerLink]="['/settings']" [queryParams]="{ section: 'security' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Security</a>
                <a [routerLink]="['/settings']" [queryParams]="{ section: 'system-audit' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">System &amp; Audit Log</a>
                <a [routerLink]="['/settings']" [queryParams]="{ section: 'system-configuration' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">System Configuration</a>
                <a [routerLink]="['/settings']" [queryParams]="{ section: 'audit-log' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Audit Log</a>
                <a [routerLink]="['/settings']" [queryParams]="{ section: 'integration-keys' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Integration Keys</a>
                <a [routerLink]="['/settings']" [queryParams]="{ section: 'emergency-export' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Emergency Export</a>
                <a [routerLink]="['/settings']" [queryParams]="{ section: 'roles-access' }" class="nav-sub-item" [class.active]="settingsSectionIn(roleSections)">Roles &amp; Access</a>
                <a [routerLink]="['/settings']" [queryParams]="{ section: 'help-support' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Help &amp; Support</a>
                <a [routerLink]="['/settings']" [queryParams]="{ section: 'about' }" class="nav-sub-item" [class.active]="settingsSectionIn(aboutSections)">About TOHFA</a>
              </div>
            </div>
          </ng-container>

          <!-- Zone Management with Submenu -->
          <ng-container *ngIf="item.path === 'zones'">
            <div class="nav-group" routerLinkActive="group-active">
              <button
                type="button"
                class="nav-link"
                [attr.aria-expanded]="zonesExpanded()"
                (click)="openZonesDashboard()"
              >
                <span class="nav-link-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"></path>
                    <circle cx="12" cy="10" r="3"></circle>
                  </svg>
                </span>
                <span class="nav-link-text">{{ item.label }}</span>
                <svg class="nav-chevron" [class.open]="zonesExpanded()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>
              </button>

              <div class="nav-sub-list" *ngIf="zonesExpanded()">
                <a [routerLink]="['/zones']" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Zone Dashboard</a>
                <a [routerLink]="['/zones']" [queryParams]="{ view: 'list' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Zone List</a>
                <a [routerLink]="['/zones']" [queryParams]="{ view: 'create' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Create Zone</a>
                <a [routerLink]="['/zones']" [queryParams]="{ view: 'details', zoneId: 'ZN-001', tab: 'overview' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Zone Details</a>
                <a [routerLink]="['/zones']" [queryParams]="{ view: 'locations', zoneId: 'ZN-001' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Location Management</a>
                <a [routerLink]="['/zones']" [queryParams]="{ view: 'assign', zoneId: 'ZN-001' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Assign Farmers</a>
                <a [routerLink]="['/zones']" [queryParams]="{ view: 'map', zoneId: 'ZN-001' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Zone Map &amp; Boundary</a>
                <a [routerLink]="['/zones']" [queryParams]="{ view: 'reports' }" routerLinkActive="active" [routerLinkActiveOptions]="subActive" class="nav-sub-item">Zone-wise Reports</a>
              </div>
            </div>
          </ng-container>

          <!-- Standard Nav Item -->
          <a
            *ngIf="item.path !== 'farmers' && item.path !== 'audits' && item.path !== 'inputs-pest' && item.path !== 'pricing' && item.path !== 'listings' && item.path !== 'purchases' && item.path !== 'inventory' && item.path !== 'customers' && item.path !== 'payouts' && item.path !== 'workforce' && item.path !== 'community' && item.path !== 'reports' && item.path !== 'settings' && item.path !== 'zones'"
            [routerLink]="['/' + item.path]"
            routerLinkActive="active"
            class="nav-link"
          >
            <!-- Material Symbol / SVG Icon for each nav item -->
            <span class="nav-link-icon">
              <!-- Dashboard -->
              <svg *ngIf="item.icon === 'dashboard'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect width="7" height="9" x="3" y="3" rx="1"></rect>
                <rect width="7" height="5" x="14" y="3" rx="1"></rect>
                <rect width="7" height="9" x="14" y="12" rx="1"></rect>
                <rect width="7" height="5" x="3" y="16" rx="1"></rect>
              </svg>

              <!-- Approvals Inbox -->
              <svg *ngIf="item.icon === 'inbox'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="22 12 16 12 14 15 10 15 8 12 2 12"></polyline>
                <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path>
              </svg>

              <!-- Tractor Icon (Produce & Crop) -->
              <svg *ngIf="item.icon === 'agriculture'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="7" cy="17" r="2"></circle>
                <circle cx="17" cy="17" r="2"></circle>
                <path d="M9 17h6"></path>
                <path d="M19 17h1a1 1 0 0 0 1-1v-3.5a1.5 1.5 0 0 0-1.5-1.5H16l-3-6H7a1 1 0 0 0-1 1v6"></path>
                <path d="M5 17H4a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1h2"></path>
              </svg>

              <!-- Leaf Eco -->
              <svg *ngIf="item.icon === 'eco'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"></path>
                <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"></path>
              </svg>

            <!-- Audit Management -->
            <svg *ngIf="item.icon === 'fact_check'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect width="18" height="18" x="3" y="3" rx="2"></rect>
              <path d="m9 12 2 2 4-4"></path>
            </svg>

            <!-- Inputs & Pest -->
            <svg *ngIf="item.icon === 'pest_control'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="m8 2 1.88 1.88"></path>
              <path d="M14.12 3.88 16 2"></path>
              <rect width="8" height="14" x="8" y="6" rx="4"></rect>
              <path d="M19 13h2"></path>
              <path d="M3 13h2"></path>
            </svg>

            <!-- Market & Pricing -->
            <svg *ngIf="item.icon === 'currency_rupee'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M6 3h12"></path>
              <path d="M6 8h12"></path>
              <path d="m6 13 8.5 8"></path>
              <path d="M6 13h3a4 4 0 0 0 0-8"></path>
            </svg>

            <!-- Purchases Management -->
            <svg *ngIf="item.icon === 'shopping_cart'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="8" cy="21" r="1"></circle>
              <circle cx="19" cy="21" r="1"></circle>
              <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"></path>
            </svg>

            <!-- Sales Management -->
            <svg *ngIf="item.icon === 'bar_chart'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="12" x2="12" y1="20" y2="10"></line>
              <line x1="18" x2="18" y1="20" y2="4"></line>
              <line x1="6" x2="6" y1="20" y2="16"></line>
            </svg>

            <!-- Inventory & Warehouse -->
            <svg *ngIf="item.icon === 'warehouse'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 21V9l9-6 9 6v12H3z"></path>
              <path d="M9 21v-8a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v8"></path>
            </svg>

            <!-- Reserve & Allocation -->
            <svg *ngIf="item.icon === 'sync_alt'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="m21 12-4-4v3H7v2h10v3z"></path>
              <path d="m3 12 4 4v-3h10v-2H7V8z"></path>
            </svg>

            <!-- Customers Management -->
            <svg *ngIf="item.icon === 'groups'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
              <circle cx="9" cy="7" r="4"></circle>
              <path d="M22 21v-2a4 4 0 0 0-3-3.87"></path>
              <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
            </svg>

            <!-- Accounts & Finance -->
            <svg *ngIf="item.icon === 'account_balance_wallet'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect width="20" height="14" x="2" y="5" rx="2"></rect>
              <line x1="2" x2="22" y1="10" y2="10"></line>
            </svg>

            <!-- Workforce & Staff -->
            <svg *ngIf="item.icon === 'badge'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
              <circle cx="9" cy="7" r="4"></circle>
            </svg>

            <!-- Notifications & Reports -->
            <svg *ngIf="item.icon === 'notifications'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path>
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"></path>
            </svg>

            <!-- Settings & Profile -->
            <svg *ngIf="item.icon === 'settings'" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3"></circle>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
            </svg>
          </span>

          <span class="nav-link-text">{{ item.label }}</span>
          <span *ngIf="item.badge" class="nav-badge">{{ item.badge }}</span>
        </a>
      </ng-container>
    </nav>

      <!-- Sidebar User Footer -->
      <a [routerLink]="['/settings']" [queryParams]="{ section: 'profile' }" class="sidebar-footer">
        <div class="sidebar-avatar">{{ profileInitials() }}</div>
        <span class="sidebar-user-name">{{ activeRoleDisplay() }}</span>
      </a>
    </aside>

    <!-- FIXED TOP HEADER -->
    <header class="top-header">
      <div class="header-left">
        <h1 class="header-greeting-title">Good Morning, {{ activeRoleDisplay() }}</h1>
        <p class="header-greeting-sub">Nilgiris Horticulture Organic Farmers Association · {{ headerScope() }}</p>
      </div>

      <div class="header-right">
        <!-- Role Pill with switch capability -->
        <div class="user-profile-menu">
          <button class="role-pill-btn" type="button" (click)="toggleRoleMenu()">
            <span>Role: {{ formatRole(activeRole()) }}</span>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="6 9 12 15 18 9"></polyline>
            </svg>
          </button>

          <!-- Role selection menu: Super Admin can switch across all admin roles -->
          <div class="dropdown-box role-select-box" *ngIf="roleMenuOpen()">
            <button
              type="button"
              class="role-option"
              *ngFor="let role of switchableRoles()"
              [class.active]="role === activeRoleOrDefault()"
              (click)="selectRole(role)"
            >
              <span class="role-option-info">
                <span class="role-option-title">{{ formatRole(role) }}</span>
                <span class="role-option-sub">{{ roleScopeLabel(role) }}</span>
              </span>
              <svg *ngIf="role === activeRoleOrDefault()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            </button>
          </div>
        </div>

        <!-- Notification Bell -->
        <div class="user-profile-menu" *ngIf="can('notification.own.view')">
          <button class="bell-btn" type="button" aria-label="Notifications" (click)="toggleNotifications()">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"></path>
              <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
            </svg>
            <span class="unread-dot" *ngIf="unreadCount() > 0"></span>
          </button>

          <!-- Notifications Panel -->
          <div class="dropdown-box notifications-box" *ngIf="notificationsOpen()">
            <div class="notifications-header">
              <span>Notifications ({{ unreadCount() }})</span>
              <button *ngIf="can('notification.own.mark_read')" class="mark-read-btn" type="button" (click)="markAllRead()">Mark all read</button>
            </div>
            <div class="notification-list">
              <div
                class="notification-row"
                *ngFor="let n of visibleNotifications()"
                [class.unread]="n.unread"
                style="cursor: pointer;"
                (click)="openShellNotification(n)"
              >
                <span class="notif-dot" *ngIf="n.unread"></span>
                <div>
                  <div class="notif-text">{{ n.title }}</div>
                  <div class="notif-time">{{ n.time }}</div>
                </div>
              </div>
            </div>
            <div class="notifications-footer">
              <a [routerLink]="['/reports']" class="notifications-footer-link" (click)="closeMenus()">View All Notifications →</a>
            </div>
          </div>
        </div>

        <!-- User Profile Pill -->
        <div class="user-profile-menu">
          <button class="profile-pill" type="button" (click)="toggleProfile()">
            <div class="profile-avatar">{{ profileInitials() }}</div>
            <div class="profile-text-col">
              <span class="profile-name">{{ activeRoleDisplay() }}</span>
              <span class="profile-email">super.admin&#64;tohfa.org</span>
            </div>
            <svg class="profile-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="6 9 12 15 18 9"></polyline>
            </svg>
          </button>

          <!-- Profile Dropdown -->
          <div class="dropdown-box profile-box" *ngIf="profileOpen()">
            <a [routerLink]="['/settings']" [queryParams]="{ section: 'profile' }" class="profile-box-item" (click)="closeMenus()">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"></path>
                <circle cx="12" cy="7" r="4"></circle>
              </svg>
              View Profile
            </a>
            <a [routerLink]="['/settings']" class="profile-box-item" (click)="closeMenus()">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="3"></circle>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
              </svg>
              Account Settings
            </a>
            <div class="profile-box-divider"></div>
            <button class="profile-box-item" type="button" (click)="onLogout()" style="color: var(--err);">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
                <polyline points="16 17 21 12 16 7"></polyline>
                <line x1="21" x2="9" y1="12" y2="12"></line>
              </svg>
              Logout
            </button>
          </div>
        </div>
      </div>

      <!-- Backdrop for closing dropdowns -->
      <div
        class="dropdown-backdrop"
        *ngIf="notificationsOpen() || profileOpen() || roleMenuOpen()"
        (click)="closeMenus()"
      ></div>
    </header>

    <!-- MAIN SCROLLING CONTENT CANVAS -->
    <main class="content-area">
      <router-outlet />
    </main>

    <!-- SA-M15-S35: the single Logout confirmation, shared by every Logout entry point -->
    <tohfa-logout-confirm
      *ngIf="logoutPrompt.isOpen()"
      (cancelled)="logoutPrompt.close()"
      (confirmed)="confirmLogout()"
    />
  `,
})
export class ShellComponent {
  private readonly rbac = inject(RbacService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly logoutPrompt = inject(LogoutPromptService);

  /**
   * The active route's `data.title`, shown after the org name in the header ("… · Zone
   * Management"). Routes without a title keep the platform-wide wording.
   */
  private readonly pageTitle = signal(this.activeTitle());

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationEnd) {
        this.pageTitle.set(this.activeTitle());
        this.currentUrl.set(event.urlAfterRedirects);
        if (this.onFarmersRoute()) this.farmersExpanded.set(true);
        if (this.onAuditsRoute()) this.auditsExpanded.set(true);
        if (this.onPricingRoute()) this.pricingExpanded.set(true);
        if (this.onInventoryRoute()) this.inventoryExpanded.set(true);
        if (this.onFinanceRoute()) this.financeExpanded.set(true);
        if (this.onSettingsRoute()) this.settingsExpanded.set(true);
        // A confirmation belongs to the screen it was asked on; browser Back dismisses it.
        this.logoutPrompt.close();
      }
    });
  }

  headerScope(): string {
    const title = this.pageTitle();
    return title === '' ? 'Platform-wide view' : title;
  }

  /** The deepest activated route's `data.title`, or '' when none declares one. */
  private activeTitle(): string {
    let route = this.router.routerState.snapshot.root;
    while (route.firstChild) route = route.firstChild;
    const title = route.data['title'];
    return typeof title === 'string' ? title : '';
  }

  // Collapsed by default; the group containing the current route stays highlighted and expands on entry.
  readonly farmersExpanded = signal(this.onInitialFarmersRoute());
  readonly auditsExpanded = signal(this.isAuditsPath(this.router.url));
  readonly pricingExpanded = signal(this.isPricingPath(this.router.url));
  readonly inputsPestExpanded = signal(false);
  readonly produceExpanded = signal(false);
  readonly purchasesExpanded = signal(false);
  readonly inventoryExpanded = signal(this.isInventoryPath(this.router.url));
  readonly customersExpanded = signal(false);
  readonly financeExpanded = signal(this.isFinancePath(this.router.url));
  readonly workforceExpanded = signal(false);
  readonly communityExpanded = signal(false);
  readonly reportsExpanded = signal(false);
  readonly zonesExpanded = signal(this.router.url.startsWith('/zones'));
  readonly settingsExpanded = signal(this.router.url.startsWith('/settings'));
  /**
   * Current URL, tracked so the Settings group stays highlighted while collapsed and so a
   * sub-item can stay active across its child screens (Roles & Access -> Assign & Access),
   * which exact routerLinkActive matching cannot express.
   */
  private readonly currentUrl = signal(this.router.url);
  readonly bankSections: readonly string[] = ['bank-accounts', 'add-bank-account', 'edit-bank-account', 'bank-details'];
  readonly roleSections: readonly string[] = ['roles-access', 'assign-access'];
  // About stays highlighted while a legal dialog is open (?section=about&doc=privacy).
  readonly aboutSections: readonly string[] = ['about'];
  // Sub-items match on path plus exact query params so each one highlights on its own.
  readonly subActive = { paths: 'exact', queryParams: 'exact', fragment: 'ignored', matrixParams: 'ignored' } as const;
  readonly isAuthenticated = computed(() => this.auth.isAuthenticated());
  private readonly allAdminRoles: readonly RoleCode[] = [
    'SUPER_ADMIN',
    'TOHFA_ADMIN',
    'FARMER_ADMIN',
    'MAIN_WH_ADMIN',
    'SUB_WH_ADMIN',
  ];

  readonly activeRole = computed(() => this.auth.activeRole());
  readonly activeRoleOrDefault = computed<RoleCode>(() => this.activeRole() ?? 'SUPER_ADMIN');
  readonly roles = computed(() => this.auth.roles());

  /** Super Admin has authority to inspect and switch into all 5 admin login roles. */
  readonly switchableRoles = computed<readonly RoleCode[]>(() => {
    const assigned = this.roles();
    if (
      assigned.includes('SUPER_ADMIN') ||
      this.activeRole() === 'SUPER_ADMIN' ||
      assigned.length === 0
    ) {
      return this.allAdminRoles;
    }
    return assigned;
  });

  formatRole(role: string | null): string {
    if (!role) return 'Super Admin';
    switch (role) {
      case 'SUPER_ADMIN':
        return 'Super Admin';
      case 'TOHFA_ADMIN':
        return 'TOHFA Admin';
      case 'FARMER_ADMIN':
        return 'Farmer Admin';
      case 'MAIN_WH_ADMIN':
        return 'Main Warehouse Admin';
      case 'SUB_WH_ADMIN':
        return 'Sub Warehouse Admin';
      default:
        return role
          .toLowerCase()
          .split('_')
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ');
    }
  }

  roleScopeLabel(role: RoleCode): string {
    switch (role) {
      case 'SUPER_ADMIN':
        return 'Full platform access';
      case 'TOHFA_ADMIN':
        return 'Association & operations';
      case 'FARMER_ADMIN':
        return 'Zone & farmer operations';
      case 'MAIN_WH_ADMIN':
        return 'All warehouses & dispatch';
      case 'SUB_WH_ADMIN':
        return 'Assigned warehouse scope';
      default:
        return 'Role-based access';
    }
  }

  readonly activeRoleDisplay = computed(() => {
    const role = this.activeRole();
    return this.formatRole(role);
  });

  /** Recomputes whenever active roles change */
  readonly visibleNav = computed<readonly NavRoute[]>(() => {
    this.rbac.activeRoles();
    return NAV.filter((item) => this.rbac.can(item.permission));
  });

  readonly profileInitials = computed(() => {
    const role = this.activeRole();
    if (!role) return 'SA';
    const parts = role.split('_');
    const first = parts[0]?.charAt(0) ?? '';
    const second = parts[1]?.charAt(0) ?? '';
    if (first && second) {
      return (first + second).toUpperCase();
    }
    return role.slice(0, 2).toUpperCase();
  });

  readonly notifications = signal<ShellNotification[]>([
    { id: 1, title: 'Farmer payout of ₹14,200 escalated to Super Admin', time: '10:20 AM', unread: true, route: '/payouts', permission: 'payout.dues.view' },
    { id: 2, title: 'High-value inter-warehouse transfer pending approval', time: '09:20 AM', unread: true, route: '/transfers', permission: 'transfer.inter_warehouse.view' },
    { id: 3, title: 'Stock adjustment submitted for Kotagiri Sub (-42 kg)', time: '08:30 AM', unread: true, route: '/inventory/stock', permission: 'inventory.stock_ledger.view_own' },
    { id: 4, title: 'Dispute escalated to Super Admin', time: '08:05 AM', unread: false, route: '/customers', permission: 'dispute.farmer.mediate' },
  ]);

  readonly visibleNotifications = computed(() => {
    this.rbac.activeRoles();
    return this.notifications().filter((n) => this.rbac.can(n.permission));
  });

  readonly unreadCount = computed(() => this.visibleNotifications().filter((n) => n.unread).length);

  readonly notificationsOpen = signal(false);
  readonly profileOpen = signal(false);
  readonly roleMenuOpen = signal(false);

  toggleNotifications(): void {
    this.closeMenus();
    this.notificationsOpen.update((open) => !open);
  }

  toggleProfile(): void {
    this.closeMenus();
    this.profileOpen.update((open) => !open);
  }

  toggleRoleMenu(): void {
    if (this.switchableRoles().length <= 1) return;
    this.closeMenus();
    this.roleMenuOpen.update((open) => !open);
  }

  closeMenus(): void {
    this.notificationsOpen.set(false);
    this.profileOpen.set(false);
    this.roleMenuOpen.set(false);
  }

  can(permission: string): boolean {
    this.rbac.activeRoles();
    return this.rbac.can(permission);
  }

  canMutate(permission: string): boolean {
    this.rbac.activeRoles();
    return this.rbac.canMutate(permission);
  }

  onInventoryRoute(): boolean {
    return this.isInventoryPath(this.currentUrl());
  }

  onReportsRoute(): boolean {
    const path = this.currentUrl().split('?')[0] ?? '';
    return path === '/reports' || path.startsWith('/reports/');
  }

  onReportsSubView(kind: 'notifications' | 'reports'): boolean {
    if (!this.onReportsRoute()) return false;
    const url = this.currentUrl();
    const isReportsChild =
      url.includes('view=reports') ||
      url.includes('view=view_report') ||
      url.includes('view=export_report');
    return kind === 'reports' ? isReportsChild : !isReportsChild;
  }

  openReportsHub(): void {
    const urlPath = this.router.url.split('?')[0] ?? '';
    if (urlPath === '/reports') {
      this.reportsExpanded.update((open) => !open);
      return;
    }
    this.reportsExpanded.set(true);
    void this.router.navigate(['/reports']);
  }

  private isInventoryPath(url: string): boolean {
    const path = url.split('?')[0] ?? '';
    return (
      path.startsWith('/inventory') ||
      path.startsWith('/warehouses') ||
      path.startsWith('/transfers') ||
      path.startsWith('/goods-receipts')
    );
  }

  openInventoryDashboard(): void {
    const urlPath = this.router.url.split('?')[0] ?? '';
    if (urlPath === '/inventory') {
      this.inventoryExpanded.update((open) => !open);
      return;
    }
    this.inventoryExpanded.set(true);
    void this.router.navigate(['/inventory']);
  }

  onPricingRoute(): boolean {
    return this.isPricingPath(this.currentUrl());
  }

  private isPricingPath(url: string): boolean {
    const path = url.split('?')[0] ?? '';
    return path.startsWith('/pricing');
  }

  openPricingDashboard(): void {
    const urlPath = this.router.url.split('?')[0] ?? '';
    const onDashboard = urlPath === '/pricing' && !this.router.url.includes('tab=');
    if (onDashboard) {
      this.pricingExpanded.update((open) => !open);
      return;
    }
    this.pricingExpanded.set(true);
    void this.router.navigate(['/pricing']);
  }

  onAuditsRoute(): boolean {
    return this.isAuditsPath(this.currentUrl());
  }

  private isAuditsPath(url: string): boolean {
    const path = url.split('?')[0] ?? '';
    return path.startsWith('/audits');
  }

  openAuditsDashboard(): void {
    const urlPath = this.router.url.split('?')[0] ?? '';
    if (urlPath === '/audits') {
      this.auditsExpanded.update((open) => !open);
      return;
    }
    this.auditsExpanded.set(true);
    void this.router.navigate(['/audits']);
  }

  onFarmersRoute(): boolean {
    return this.isFarmersPath(this.currentUrl());
  }

  private onInitialFarmersRoute(): boolean {
    return this.isFarmersPath(this.router.url);
  }

  private isFarmersPath(url: string): boolean {
    const path = url.split('?')[0] ?? '';
    return path.startsWith('/farmers') || path.startsWith('/farmer-applications');
  }

  openFarmersDirectory(): void {
    const urlPath = this.router.url.split('?')[0] ?? '';
    if (urlPath === '/farmers') {
      this.farmersExpanded.update((open) => !open);
      return;
    }
    this.farmersExpanded.set(true);
    void this.router.navigate(['/farmers']);
  }

  openInputsPestDashboard(): void {
    const urlPath = this.router.url.split('?')[0];
    const onDashboard = urlPath === '/inputs-pest' && !this.router.url.includes('view=');
    if (onDashboard) {
      this.inputsPestExpanded.update((open) => !open);
      return;
    }
    this.inputsPestExpanded.set(true);
    void this.router.navigate(['/inputs-pest']);
  }

  openZonesDashboard(): void {
    const urlPath = this.router.url.split('?')[0];
    const onDashboard = urlPath === '/zones' && !this.router.url.includes('view=');
    if (onDashboard) {
      this.zonesExpanded.update((open) => !open);
      return;
    }
    this.zonesExpanded.set(true);
    void this.router.navigate(['/zones']);
  }

  onSettingsRoute(): boolean {
    return this.currentUrl().split('?')[0] === '/settings';
  }

  onFinanceRoute(): boolean {
    return this.isFinancePath(this.currentUrl());
  }

  private isFinancePath(url: string): boolean {
    const path = url.split('?')[0] ?? '';
    return (
      path.startsWith('/payouts') ||
      path.startsWith('/finance') ||
      path.startsWith('/wallet') ||
      path.startsWith('/payments')
    );
  }

  openFinanceDashboard(): void {
    const urlPath = this.router.url.split('?')[0] ?? '';
    if (urlPath === '/payouts') {
      this.financeExpanded.update((open) => !open);
      return;
    }
    this.financeExpanded.set(true);
    void this.router.navigate(['/payouts']);
  }

  settingsSectionIn(sections: readonly string[]): boolean {
    if (!this.onSettingsRoute()) return false;
    const query = this.currentUrl().split('?')[1] ?? '';
    const section = new URLSearchParams(query).get('section');
    return section !== null && sections.includes(section);
  }

  openSettingsOverview(): void {
    const urlPath = this.router.url.split('?')[0];
    const onOverview = urlPath === '/settings' && !this.router.url.includes('section=');
    if (onOverview) {
      this.settingsExpanded.update((open) => !open);
      return;
    }
    this.settingsExpanded.set(true);
    void this.router.navigate(['/settings']);
  }

  markNotificationRead(id: number): void {
    if (!this.rbac.can('notification.own.mark_read')) return;
    this.notifications.update((list) => list.map((n) => (n.id === id ? { ...n, unread: false } : n)));
  }

  openShellNotification(item: ShellNotification): void {
    this.markNotificationRead(item.id);
    this.closeMenus();
    if (this.rbac.can(item.permission)) {
      void this.router.navigate([item.route]);
    } else {
      void this.router.navigate(['/reports']);
    }
  }

  markAllRead(): void {
    if (!this.rbac.can('notification.own.mark_read')) return;
    this.notifications.update((list) => list.map((n) => ({ ...n, unread: false })));
  }

  selectRole(role: RoleCode): void {
    this.auth.selectRole(role);
    this.closeMenus();
    const currentPath = this.router.url.split('?')[0]?.replace(/^\//, '') ?? '';
    const matchedNav = NAV.find(
      (item) => currentPath === item.path || currentPath.startsWith(item.path + '/'),
    );
    if (matchedNav && !this.rbac.can(matchedNav.permission)) {
      void this.router.navigate([this.rbac.firstAllowedPath(NAV)]);
    }
  }

  /** Profile-menu Logout asks first (SA-M15-S35); only the dialog's Logout signs out. */
  onLogout(): void {
    this.closeMenus();
    this.logoutPrompt.open();
  }

  confirmLogout(): void {
    this.logoutPrompt.close();
    this.auth.logout();
  }
}

/** Landing page when a guard rejects a navigation. */
@Component({
  selector: 'tohfa-forbidden',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 60vh;
        font-family: var(--font, 'Poppins', sans-serif);
      }
      .forbidden-card {
        background: var(--tohfa-surface, #FFFFFF);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-card, 14px);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.06);
        max-width: 440px;
        text-align: center;
        padding: 40px 32px;
      }
      .forbidden-icon {
        width: 54px;
        height: 54px;
        margin: 0 auto 16px;
        border-radius: 14px;
        background: var(--tohfa-tint-err, #FDE8E8);
        color: var(--tohfa-err, #9C2525);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .forbidden-icon svg {
        width: 28px;
        height: 28px;
      }
      .forbidden-title {
        font-size: 19px;
        font-weight: 700;
        margin: 0 0 8px 0;
        color: var(--tohfa-ink, #1D2420);
      }
      .forbidden-text {
        font-size: 13.5px;
        font-weight: 400;
        color: var(--tohfa-slate, #5C6B63);
        margin: 0 0 24px;
        line-height: 1.5;
      }
      .return-link {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: var(--tohfa-amber, #E48932);
        color: #fff;
        padding: 9px 20px;
        border-radius: 9px;
        text-decoration: none;
        font-size: 13px;
        font-weight: 600;
      }
    `,
  ],
  template: `
    <div class="forbidden-card">
      <div class="forbidden-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>
        </svg>
      </div>
      <h2 class="forbidden-title">Not permitted</h2>
      <p class="forbidden-text">Your role does not grant access to this screen. Contact a TOHFA Admin if you need it.</p>
      <a routerLink="/dashboard" class="return-link">Return to Dashboard</a>
    </div>
  `,
})
export class ForbiddenComponent { }
