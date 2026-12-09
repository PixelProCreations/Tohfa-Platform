import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

export type MarketModalMode =
  | 'schedule_open'
  | 'schedule_close'
  | 'confirm_close'
  | 'confirm_open'
  | 'success_closed'
  | 'success_opened'
  | 'success_scheduled';

export interface MarketScheduleSavedEvent {
  type: 'open' | 'close';
  date: string;
  time: string;
  repeat: string;
}

@Component({
  selector: 'tohfa-market-control-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font, 'Poppins', sans-serif);
      }

      * {
        box-sizing: border-box;
      }

      .modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(18, 24, 20, 0.45);
        backdrop-filter: blur(3px);
        z-index: 1000;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        animation: fadeInBackdrop 0.2s ease-out;
      }

      @keyframes fadeInBackdrop {
        from { opacity: 0; }
        to { opacity: 1; }
      }

      .modal-dialog {
        background: var(--tohfa-surface, #FFFFFF);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 20px;
        max-width: 520px;
        width: 100%;
        max-height: 90vh;
        display: flex;
        flex-direction: column;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.2);
        animation: slideUpModal 0.25s cubic-bezier(0.16, 1, 0.3, 1);
        overflow: hidden;
      }

      @keyframes slideUpModal {
        from {
          opacity: 0;
          transform: translateY(18px) scale(0.98);
        }
        to {
          opacity: 1;
          transform: translateY(0) scale(1);
        }
      }

      .modal-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        padding: 22px 24px 16px;
        border-bottom: 1px solid var(--tohfa-border, #E4E0D3);
      }

      .modal-title {
        font-size: 18px;
        font-weight: 800;
        color: var(--tohfa-ink, #1D2420);
        margin: 0 0 4px;
        line-height: 1.25;
      }

      .modal-sub {
        font-size: 12px;
        color: var(--tohfa-slate, #5C6B63);
        margin: 0;
      }

      .close-btn {
        background: none;
        border: none;
        color: var(--tohfa-slate, #5C6B63);
        cursor: pointer;
        padding: 4px;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background 0.15s ease, color 0.15s ease;
      }

      .close-btn:hover {
        background: var(--tohfa-page, #F7F5EE);
        color: var(--tohfa-ink, #1D2420);
      }

      .modal-body {
        padding: 18px 24px 20px;
        overflow-y: auto;
      }

      .mode-switch-bar {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
        padding: 4px;
        border-radius: 10px;
        background: var(--tohfa-page, #F7F5EE);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        margin-bottom: 16px;
      }

      .mode-switch-btn {
        border: none;
        border-radius: 7px;
        padding: 8px 10px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-slate, #5C6B63);
        background: transparent;
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .mode-switch-btn.active {
        background: #ffffff;
        color: var(--tohfa-brown, #8A4E15);
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
      }

      .grid-2-col {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 14px;
        margin-bottom: 16px;
      }

      .form-group {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .form-label {
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
      }

      .req {
        color: var(--tohfa-err, #9C2525);
      }

      .input-with-icon {
        position: relative;
        display: flex;
        align-items: center;
      }

      .text-input {
        width: 100%;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 10px;
        padding: 10px 38px 10px 14px;
        font-family: inherit;
        font-size: 13px;
        color: var(--tohfa-ink, #1D2420);
        background: #ffffff;
        transition: border-color 0.15s ease;
      }

      .text-input:focus,
      .text-area:focus {
        outline: none;
        border-color: var(--tohfa-amber, #E48932);
      }

      .input-icon-right {
        position: absolute;
        right: 12px;
        color: var(--tohfa-slate, #5C6B63);
        pointer-events: none;
      }

      .repeat-tabs-row {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 8px;
        margin-bottom: 16px;
      }

      .repeat-tab {
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 10px;
        padding: 10px 6px;
        background: #ffffff;
        text-align: center;
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1D2420);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .repeat-tab:hover {
        border-color: rgba(228, 137, 50, 0.45);
      }

      .repeat-tab.active {
        border: 1.5px solid var(--tohfa-amber, #E48932);
        background: var(--tohfa-amber-tint, #FBEEDE);
        color: var(--tohfa-brown, #8A4E15);
        font-weight: 700;
      }

      .summary-card {
        background: var(--tohfa-page, #F7F5EE);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 12px;
        padding: 15px 18px;
      }

      .summary-head {
        font-size: 10.5px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: var(--tohfa-slate, #5C6B63);
        margin: 0 0 11px;
      }

      .summary-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12.5px;
        margin-bottom: 8px;
      }

      .summary-row:last-child {
        margin-bottom: 0;
      }

      .summary-label {
        color: var(--tohfa-slate, #5C6B63);
        font-weight: 500;
      }

      .summary-val {
        color: var(--tohfa-ink, #1D2420);
        font-weight: 700;
      }

      .validation-msg {
        margin-top: 10px;
        font-size: 12px;
        font-weight: 600;
        color: var(--tohfa-err, #9C2525);
      }

      .center-badge-wrap {
        display: flex;
        justify-content: center;
        margin-bottom: 14px;
      }

      .badge-circle {
        width: 48px;
        height: 48px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .badge-circle.amber {
        background: var(--tohfa-amber-tint, #FBEEDE);
        color: var(--tohfa-amber, #E48932);
      }

      .badge-circle.red {
        background: var(--tohfa-tint-err, #FDE8E8);
        color: var(--tohfa-err, #9C2525);
      }

      .badge-circle.green {
        background: #E6F4EA;
        color: #1E8E5A;
      }

      .center-title {
        font-size: 18px;
        font-weight: 800;
        color: var(--tohfa-ink, #1D2420);
        text-align: center;
        margin: 0 0 6px;
      }

      .center-desc {
        font-size: 12.5px;
        color: var(--tohfa-slate, #5C6B63);
        text-align: center;
        line-height: 1.45;
        margin: 0 0 18px;
      }

      .status-strip-box {
        background: var(--tohfa-amber-tint, #FBEEDE);
        border: 1px solid rgba(228, 137, 50, 0.2);
        border-radius: 10px;
        padding: 12px 14px;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
        margin-bottom: 16px;
      }

      .strip-item {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .strip-icon {
        color: var(--tohfa-slate, #5C6B63);
        flex-shrink: 0;
      }

      .strip-col {
        display: flex;
        flex-direction: column;
      }

      .strip-lbl {
        font-size: 10.5px;
        font-weight: 600;
        color: var(--tohfa-slate, #5C6B63);
      }

      .strip-val {
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
        display: flex;
        align-items: center;
        gap: 5px;
      }

      .strip-val.ok {
        color: #1E8E5A;
      }

      .strip-val.err {
        color: var(--tohfa-err, #9C2525);
      }

      .dot-pill {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        display: inline-block;
      }

      .dot-pill.green { background: #1E8E5A; }
      .dot-pill.red { background: #E53935; }

      .text-area {
        width: 100%;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 10px;
        padding: 10px 14px;
        font-family: inherit;
        font-size: 13px;
        color: var(--tohfa-ink, #1D2420);
        min-height: 80px;
        resize: vertical;
      }

      .char-count {
        font-size: 10.5px;
        color: var(--tohfa-slate, #5C6B63);
        text-align: right;
        margin-top: 4px;
      }

      .success-strip {
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 10px;
        padding: 12px 16px;
        background: #ffffff;
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 18px;
      }

      .success-strip-left {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 12.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
      }

      .modal-footer {
        padding: 16px 24px;
        border-top: 1px solid var(--tohfa-border, #E4E0D3);
        display: flex;
        align-items: center;
        gap: 12px;
        background: #ffffff;
      }

      .btn-cancel {
        flex: 1;
        border: 1.5px solid var(--tohfa-border, #E4E0D3);
        background: #ffffff;
        color: var(--tohfa-ink, #1D2420);
        padding: 11px 20px;
        border-radius: 10px;
        font-family: inherit;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        transition: background 0.15s ease;
      }

      .btn-cancel:hover {
        background: var(--tohfa-page, #F7F5EE);
      }

      .btn-amber {
        flex: 1.35;
        border: none;
        background: var(--tohfa-amber, #E48932);
        color: #ffffff;
        padding: 11px 20px;
        border-radius: 10px;
        font-family: inherit;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 0 4px 14px rgba(228, 137, 50, 0.35);
        transition: background 0.15s ease, transform 0.05s ease;
      }

      .btn-amber:hover {
        background: var(--tohfa-amber-hover, #D47922);
      }

      .btn-amber:active {
        transform: translateY(1px);
      }

      .btn-full {
        width: 100%;
        flex: none;
      }
    `,
  ],
  template: `
    <div class="modal-backdrop" (click)="onBackdropClick($event)">
      <div class="modal-dialog" (click)="$event.stopPropagation()">

        <!-- ================= SCHEDULE MARKET OPEN / CLOSE (SA-Market-Control-S01 / S02) ================= -->
        @if (currentMode() === 'schedule_open' || currentMode() === 'schedule_close') {
          <div class="modal-header">
            <div>
              <h2 class="modal-title">
                {{ isCloseSchedule() ? 'Schedule Market Close' : 'Schedule Market Open' }}
              </h2>
              <p class="modal-sub">
                {{
                  isCloseSchedule()
                    ? 'Set a date and time to automatically close the market for customers.'
                    : 'Set a date and time to automatically open the market for customers.'
                }}
              </p>
            </div>
            <button class="close-btn" type="button" (click)="closeModal()">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" x2="6" y1="6" y2="18"></line>
                <line x1="6" x2="18" y1="6" y2="18"></line>
              </svg>
            </button>
          </div>

          <div class="modal-body">
            <div class="mode-switch-bar">
              <button
                type="button"
                class="mode-switch-btn"
                [class.active]="currentMode() === 'schedule_open'"
                (click)="switchScheduleMode('schedule_open')"
              >
                Schedule Open
              </button>
              <button
                type="button"
                class="mode-switch-btn"
                [class.active]="currentMode() === 'schedule_close'"
                (click)="switchScheduleMode('schedule_close')"
              >
                Schedule Close
              </button>
            </div>

            <div class="grid-2-col">
              <div class="form-group">
                <label class="form-label">
                  {{ isCloseSchedule() ? 'Closing Date' : 'Opening Date' }} <span class="req">*</span>
                </label>
                <div class="input-with-icon">
                  <input
                    type="text"
                    class="text-input"
                    [ngModel]="activeDate()"
                    (ngModelChange)="setActiveDate($event)"
                  />
                  <svg class="input-icon-right" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <rect width="18" height="18" x="3" y="4" rx="2" ry="2"></rect>
                    <line x1="16" x2="16" y1="2" y2="6"></line>
                    <line x1="8" x2="8" y1="2" y2="6"></line>
                    <line x1="3" x2="21" y1="10" y2="10"></line>
                  </svg>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label">
                  {{ isCloseSchedule() ? 'Closing Time' : 'Opening Time' }} <span class="req">*</span>
                </label>
                <div class="input-with-icon">
                  <input
                    type="text"
                    class="text-input"
                    [ngModel]="activeTime()"
                    (ngModelChange)="setActiveTime($event)"
                  />
                  <svg class="input-icon-right" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="12" cy="12" r="10"></circle>
                    <polyline points="12 6 12 12 16 14"></polyline>
                  </svg>
                </div>
              </div>
            </div>

            <div class="form-group">
              <label class="form-label">Repeat Option</label>
              <div class="repeat-tabs-row">
                @for (opt of repeatOptions; track opt) {
                  <button
                    type="button"
                    class="repeat-tab"
                    [class.active]="activeRepeat() === opt"
                    (click)="setActiveRepeat(opt)"
                  >
                    {{ opt }}
                  </button>
                }
              </div>
            </div>

            <div class="summary-card">
              <div class="summary-head">SCHEDULE SUMMARY</div>
              <div class="summary-row">
                <span class="summary-label">Action</span>
                <span class="summary-val">{{ isCloseSchedule() ? 'Close Market' : 'Open Market' }}</span>
              </div>
              <div class="summary-row">
                <span class="summary-label">Date</span>
                <span class="summary-val">{{ activeDate() }}</span>
              </div>
              <div class="summary-row">
                <span class="summary-label">Time</span>
                <span class="summary-val">{{ activeTime() }}</span>
              </div>
              <div class="summary-row">
                <span class="summary-label">Repeat</span>
                <span class="summary-val">{{ activeRepeat() }}</span>
              </div>
            </div>

            @if (formError()) {
              <div class="validation-msg">{{ formError() }}</div>
            }
          </div>

          <div class="modal-footer">
            <button class="btn-cancel" type="button" (click)="closeModal()">Cancel</button>
            <button class="btn-amber" type="button" (click)="applySchedule()">
              {{ isCloseSchedule() ? 'Schedule Close' : 'Schedule Open' }}
            </button>
          </div>
        }

        <!-- ================= CONFIRM CLOSE MARKET ================= -->
        @if (currentMode() === 'confirm_close') {
          <div style="padding: 20px 24px 0; text-align: right;">
            <button class="close-btn" type="button" style="margin-left: auto;" (click)="closeModal()">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" x2="6" y1="6" y2="18"></line>
                <line x1="6" x2="18" y1="6" y2="18"></line>
              </svg>
            </button>
          </div>

          <div class="modal-body" style="padding-top: 0;">
            <div class="center-badge-wrap">
              <div class="badge-circle amber">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                  <rect width="4" height="16" x="6" y="4"></rect>
                  <rect width="4" height="16" x="14" y="4"></rect>
                </svg>
              </div>
            </div>

            <h2 class="center-title">Close Market — Confirmation</h2>
            <p class="center-desc">
              Are you sure you want to close the market now?<br />
              Customers will not be able to place new orders once the market is closed.
            </p>

            <div class="status-strip-box">
              <div class="strip-item">
                <svg class="strip-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
                </svg>
                <div class="strip-col">
                  <span class="strip-lbl">Current Status</span>
                  <span class="strip-val ok">
                    <span class="dot-pill green"></span>
                    Market is Open
                  </span>
                </div>
              </div>

              <div class="strip-item">
                <svg class="strip-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <circle cx="12" cy="12" r="10"></circle>
                  <polyline points="12 6 12 12 16 14"></polyline>
                </svg>
                <div class="strip-col">
                  <span class="strip-lbl">Action</span>
                  <span class="strip-val err">Close Market (Immediately)</span>
                </div>
              </div>
            </div>

            <div class="form-group">
              <label class="form-label">Reason for Closing <span class="req">*</span></label>
              <textarea
                class="text-area"
                placeholder="Enter reason for closing the market..."
                [ngModel]="closeReason()"
                (ngModelChange)="closeReason.set($event); formError.set(null)"
                maxlength="250"
              ></textarea>
              <div class="char-count">{{ closeReason().length }} / 250</div>
            </div>

            @if (formError()) {
              <div class="validation-msg">{{ formError() }}</div>
            }
          </div>

          <div class="modal-footer">
            <button class="btn-cancel" type="button" (click)="closeModal()">Cancel</button>
            <button class="btn-amber" type="button" (click)="executeCloseMarket()">Confirm Close Market</button>
          </div>
        }

        <!-- ================= CONFIRM OPEN MARKET ================= -->
        @if (currentMode() === 'confirm_open') {
          <div style="padding: 20px 24px 0; text-align: right;">
            <button class="close-btn" type="button" style="margin-left: auto;" (click)="closeModal()">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" x2="6" y1="6" y2="18"></line>
                <line x1="6" x2="18" y1="6" y2="18"></line>
              </svg>
            </button>
          </div>

          <div class="modal-body" style="padding-top: 0;">
            <div class="center-badge-wrap">
              <div class="badge-circle green">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                  <polygon points="5 3 19 12 5 21 5 3"></polygon>
                </svg>
              </div>
            </div>

            <h2 class="center-title">Open Market — Confirmation</h2>
            <p class="center-desc">
              Are you sure you want to reopen the market now?<br />
              Customers will immediately be able to browse and place orders.
            </p>

            <div class="status-strip-box">
              <div class="strip-item">
                <svg class="strip-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
                </svg>
                <div class="strip-col">
                  <span class="strip-lbl">Current Status</span>
                  <span class="strip-val err">
                    <span class="dot-pill red"></span>
                    Market is Closed
                  </span>
                </div>
              </div>

              <div class="strip-item">
                <svg class="strip-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <circle cx="12" cy="12" r="10"></circle>
                  <polyline points="12 6 12 12 16 14"></polyline>
                </svg>
                <div class="strip-col">
                  <span class="strip-lbl">Action</span>
                  <span class="strip-val ok">Open Market (Immediately)</span>
                </div>
              </div>
            </div>
          </div>

          <div class="modal-footer">
            <button class="btn-cancel" type="button" (click)="closeModal()">Cancel</button>
            <button class="btn-amber" type="button" (click)="executeOpenMarket()">Confirm Open Market</button>
          </div>
        }

        <!-- ================= MARKET CLOSED / OPENED / SCHEDULED SUCCESS ================= -->
        @if (currentMode() === 'success_closed' || currentMode() === 'success_opened' || currentMode() === 'success_scheduled') {
          <div style="padding: 20px 24px 0; text-align: right;">
            <button class="close-btn" type="button" style="margin-left: auto;" (click)="closeModal()">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" x2="6" y1="6" y2="18"></line>
                <line x1="6" x2="18" y1="6" y2="18"></line>
              </svg>
            </button>
          </div>

          <div class="modal-body" style="padding-top: 0;">
            <div class="center-badge-wrap">
              <div
                class="badge-circle"
                [class.red]="currentMode() === 'success_closed'"
                [class.green]="currentMode() === 'success_opened'"
                [class.amber]="currentMode() === 'success_scheduled'"
              >
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
              </div>
            </div>

            <h2 class="center-title">{{ successTitle() }}</h2>
            <p class="center-desc">{{ successDescription() }}</p>

            @if (currentMode() === 'success_scheduled' && lastScheduled(); as sch) {
              <div class="summary-card" style="margin-bottom: 18px;">
                <div class="summary-head">CONFIRMED SCHEDULE</div>
                <div class="summary-row">
                  <span class="summary-label">Action</span>
                  <span class="summary-val">{{ sch.type === 'close' ? 'Close Market' : 'Open Market' }}</span>
                </div>
                <div class="summary-row">
                  <span class="summary-label">Date &amp; Time</span>
                  <span class="summary-val">{{ sch.date }} · {{ sch.time }}</span>
                </div>
                <div class="summary-row">
                  <span class="summary-label">Repeat</span>
                  <span class="summary-val">{{ sch.repeat }}</span>
                </div>
              </div>
            } @else {
              <div class="success-strip">
                <div class="success-strip-left">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <rect width="18" height="18" x="3" y="4" rx="2" ry="2"></rect>
                    <line x1="16" x2="16" y1="2" y2="6"></line>
                    <line x1="8" x2="8" y1="2" y2="6"></line>
                    <line x1="3" x2="21" y1="10" y2="10"></line>
                  </svg>
                  <span>Market Status</span>
                </div>
                <span class="strip-val" [class.err]="currentMode() === 'success_closed'" [class.ok]="currentMode() === 'success_opened'">
                  <span class="dot-pill" [class.red]="currentMode() === 'success_closed'" [class.green]="currentMode() === 'success_opened'"></span>
                  {{ currentMode() === 'success_closed' ? 'Market is Closed' : 'Market is Open' }}
                </span>
              </div>
            }

            <button class="btn-amber btn-full" type="button" (click)="closeModal()">OK</button>
          </div>
        }

      </div>
    </div>
  `,
})
export class MarketControlModalComponent {
  @Input() set mode(val: MarketModalMode) {
    this.formError.set(null);
    this.currentMode.set(val);
  }
  @Output() close = new EventEmitter<void>();
  @Output() marketStatusChanged = new EventEmitter<boolean>();
  @Output() scheduleSaved = new EventEmitter<MarketScheduleSavedEvent>();

  readonly currentMode = signal<MarketModalMode>('schedule_close');
  readonly formError = signal<string | null>(null);
  readonly lastScheduled = signal<MarketScheduleSavedEvent | null>(null);

  readonly openDate = signal('Nov 18, 2026');
  readonly openTime = signal('6:00 AM');
  readonly repeatOpen = signal('Daily');

  readonly closeDate = signal('Nov 19, 2026');
  readonly closeTime = signal('9:00 PM');
  readonly repeatClose = signal('Daily');

  readonly repeatOptions = ['One Time', 'Daily', 'Weekly', 'Monthly'];
  readonly closeReason = signal('');

  isCloseSchedule(): boolean {
    return this.currentMode() === 'schedule_close';
  }

  activeDate(): string {
    return this.isCloseSchedule() ? this.closeDate() : this.openDate();
  }

  setActiveDate(val: string): void {
    this.formError.set(null);
    if (this.isCloseSchedule()) this.closeDate.set(val);
    else this.openDate.set(val);
  }

  activeTime(): string {
    return this.isCloseSchedule() ? this.closeTime() : this.openTime();
  }

  setActiveTime(val: string): void {
    this.formError.set(null);
    if (this.isCloseSchedule()) this.closeTime.set(val);
    else this.openTime.set(val);
  }

  activeRepeat(): string {
    return this.isCloseSchedule() ? this.repeatClose() : this.repeatOpen();
  }

  setActiveRepeat(opt: string): void {
    if (this.isCloseSchedule()) this.repeatClose.set(opt);
    else this.repeatOpen.set(opt);
  }

  switchScheduleMode(mode: 'schedule_open' | 'schedule_close'): void {
    this.formError.set(null);
    this.currentMode.set(mode);
  }

  successTitle(): string {
    const mode = this.currentMode();
    if (mode === 'success_closed') return 'Market Closed Successfully!';
    if (mode === 'success_opened') return 'Market Opened Successfully!';
    const sch = this.lastScheduled();
    return sch?.type === 'close' ? 'Market Close Scheduled!' : 'Market Open Scheduled!';
  }

  successDescription(): string {
    const mode = this.currentMode();
    if (mode === 'success_closed') return 'The market has been closed. Customers can no longer place new orders.';
    if (mode === 'success_opened') return 'The market is now open. Customers can place new orders.';
    const sch = this.lastScheduled();
    return sch?.type === 'close'
      ? 'Your automatic market close schedule has been saved.'
      : 'Your automatic market open schedule has been saved.';
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closeModal();
    }
  }

  closeModal(): void {
    this.close.emit();
  }

  applySchedule(): void {
    const date = this.activeDate().trim();
    const time = this.activeTime().trim();
    if (!date || !time) {
      this.formError.set('Please enter both a date and time.');
      return;
    }
    const payload: MarketScheduleSavedEvent = {
      type: this.isCloseSchedule() ? 'close' : 'open',
      date,
      time,
      repeat: this.activeRepeat(),
    };
    this.lastScheduled.set(payload);
    this.scheduleSaved.emit(payload);
    this.currentMode.set('success_scheduled');
  }

  executeCloseMarket(): void {
    if (!this.closeReason().trim()) {
      this.formError.set('Please enter a reason before closing the market.');
      return;
    }
    this.closeReason.set('');
    this.marketStatusChanged.emit(false);
    this.currentMode.set('success_closed');
  }

  executeOpenMarket(): void {
    this.marketStatusChanged.emit(true);
    this.currentMode.set('success_opened');
  }
}
