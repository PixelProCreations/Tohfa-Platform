/**
 * Styles shared by the Invoices (design 33) and Returns (designs 34, 35) screens: page header chip,
 * five KPI tiles, the search + select filter bar, row pills and the dialog/drawer/toast chrome.
 * Every value is a theme/token custom property (admin-web CLAUDE.md); only 1px borders and media
 * breakpoints are literal.
 */
export const FINANCE_LIST_STYLES = `
  :host {
    display: flex;
    flex-direction: column;
    gap: var(--space-16);
    font-family: var(--font);
    color: var(--tohfa-ink);
  }
  .icon {
    font-size: var(--icon-btn);
  }

  /* ---------- Header ---------- */
  .page-head {
    display: flex;
    align-items: flex-start;
    gap: var(--space-12);
  }
  .head-chip {
    flex: none;
    background: var(--tohfa-amber-tint);
    color: var(--tohfa-amber-active);
  }
  .page-title {
    margin: 0 0 var(--space-4);
    font-size: var(--fs-title);
    font-weight: var(--fw-xbold);
    line-height: 1.2;
  }
  .page-subtitle {
    margin: 0;
    font-size: var(--fs-dense);
    color: var(--tohfa-slate);
  }

  /* ---------- KPI tiles ---------- */
  .kpis {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: var(--space-12);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .kpi {
    flex-direction: row;
    align-items: center;
    gap: var(--space-12);
  }
  .kpi .tohfa-kpi-chip {
    flex: none;
    width: auto;
    height: auto;
    padding: var(--space-10);
    border-radius: var(--r-md);
  }
  .kpi .tohfa-kpi-chip .icon {
    font-size: var(--icon-kpi-chip);
  }
  .kpi-value {
    display: block;
    font-size: var(--fs-kpi);
    font-weight: var(--fw-xbold);
    line-height: 1.2;
  }
  .kpi-label {
    display: block;
    font-size: var(--fs-badge);
    font-weight: var(--fw-semi);
  }
  .tone-ok {
    background: var(--ok-bg);
    color: var(--ok);
  }
  .tone-amber {
    background: var(--tohfa-amber-tint);
    color: var(--tohfa-amber);
  }
  .tone-err {
    background: var(--err-bg);
    color: var(--err);
  }
  .tone-purple {
    background: var(--purple-bg);
    color: var(--purple);
  }
  .tone-info {
    background: var(--info-bg);
    color: var(--info);
  }

  /* ---------- Filters ---------- */
  .filters {
    display: grid;
    grid-template-columns: minmax(0, 1.5fr) repeat(4, minmax(0, 1fr));
    gap: var(--space-10);
  }
  .field {
    position: relative;
    display: flex;
    align-items: center;
  }
  .field > .icon {
    position: absolute;
    left: var(--space-10);
    font-size: var(--icon-row-action);
    color: var(--tohfa-slate);
    pointer-events: none;
  }
  .field .tohfa-input {
    width: 100%;
    min-height: var(--tohfa-min-touch-target);
    padding-left: var(--space-32);
    border-radius: var(--tohfa-radius-input);
    background-color: var(--tohfa-surface);
    font-size: var(--fs-dense);
  }
  .field select.tohfa-input {
    font-weight: var(--fw-semi);
    cursor: pointer;
  }
  .summary-line {
    margin: 0;
    font-size: var(--fs-badge);
    font-weight: var(--fw-semi);
    color: var(--tohfa-brown);
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  /* ---------- Table cells ---------- */
  .strong {
    font-weight: var(--fw-xbold);
  }
  .muted {
    color: var(--tohfa-slate);
  }
  .sub {
    display: block;
    font-size: var(--fs-badge-s);
    color: var(--tohfa-muted);
  }
  .pill {
    font-size: var(--fs-badge-s);
  }
  .status-badge {
    gap: var(--space-4);
  }
  .status-badge .icon {
    font-size: var(--fs-badge);
  }
  .actions {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: var(--space-6);
  }
  .act-btn {
    display: inline-flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-4) var(--space-10);
    min-height: auto;
    font-size: var(--fs-badge);
    font-weight: var(--fw-semi);
    cursor: pointer;
  }
  .act-btn .icon {
    font-size: var(--fs-dense);
  }
  .kebab {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-4);
    border: none;
    border-radius: var(--r-xs);
    background: transparent;
    color: var(--tohfa-slate);
    cursor: pointer;
  }
  .kebab:hover {
    background: var(--tohfa-page);
  }
  .kebab .icon {
    font-size: var(--icon-row-action);
  }
  .menu {
    position: absolute;
    top: 100%;
    right: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    min-width: calc(var(--space-32) * 5);
    padding: var(--space-4) 0;
    background: var(--tohfa-surface);
    border: var(--border-card);
    border-radius: var(--r-md);
    box-shadow: var(--shadow-card);
  }
  .menu button {
    padding: var(--space-8) var(--space-12);
    border: none;
    background: transparent;
    color: var(--tohfa-ink);
    font-family: var(--font);
    font-size: var(--fs-dense);
    text-align: left;
    cursor: pointer;
  }
  .menu button:hover {
    background: var(--tohfa-page);
  }
  .menu .danger {
    color: var(--err);
  }

  /* ---------- Dialogs, drawer, toast ---------- */
  .dialog-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-12);
    margin-bottom: var(--space-16);
  }
  .dialog-title {
    margin: 0;
    font-size: var(--fs-title-dialog);
    font-weight: var(--fw-xbold);
  }
  .dialog-body {
    margin: 0 0 var(--space-16);
    font-size: var(--fs-dense);
    color: var(--tohfa-slate);
  }
  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-10);
    margin-top: var(--space-20);
  }
  .close-btn {
    display: inline-flex;
    padding: var(--space-4);
    border: none;
    border-radius: var(--r-xs);
    background: transparent;
    color: var(--tohfa-slate);
    cursor: pointer;
  }
  .close-btn .icon {
    font-size: var(--icon-dialog-close);
  }
  .btn {
    min-height: var(--tohfa-min-touch-target);
    border-radius: var(--tohfa-radius-button);
    padding: 0 var(--space-20);
    font-family: var(--font);
    font-weight: var(--fw-bold);
    cursor: pointer;
  }
  .btn-outline {
    background: var(--tohfa-surface);
    color: var(--tohfa-ink);
    border: var(--border-card);
  }
  .btn-approve {
    background: var(--ok);
    color: var(--tohfa-neutral-white);
    border: 1px solid var(--ok);
  }
  .btn-reject {
    background: var(--tohfa-surface);
    color: var(--err);
    border: 1px solid var(--err);
  }
  .btn-danger {
    background: var(--err);
    color: var(--tohfa-neutral-white);
    border: 1px solid var(--err);
  }
  .btn[disabled] {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .field-error {
    margin: var(--space-4) 0 0;
    font-size: var(--fs-badge);
    color: var(--err);
  }
  .timeline {
    display: flex;
    flex-direction: column;
    gap: var(--space-14);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .step {
    position: relative;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: var(--space-10);
    align-items: start;
  }
  .step:not(:last-child)::before {
    content: '';
    position: absolute;
    left: calc(var(--space-18) / 2);
    top: var(--space-20);
    bottom: calc(-1 * var(--space-14));
    border-left: 1px solid var(--tohfa-divider);
  }
  .dot {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--space-18);
    height: var(--space-18);
    border-radius: var(--r-circle);
    background: var(--ok);
    color: var(--tohfa-neutral-white);
  }
  .dot.err {
    background: var(--err);
  }
  .dot .icon {
    font-size: var(--fs-badge);
  }
  .step-title {
    display: block;
    font-size: var(--fs-dense);
    font-weight: var(--fw-xbold);
  }
  .step-meta {
    display: block;
    font-size: var(--fs-badge-s);
    color: var(--tohfa-muted);
  }
  .toast {
    position: fixed;
    right: var(--space-24);
    bottom: var(--space-24);
    z-index: 1100;
    display: flex;
    align-items: center;
    gap: var(--space-12);
    box-shadow: var(--shadow-card);
  }
  .toast button {
    display: inline-flex;
    border: none;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }

  @media (max-width: 1200px) {
    .kpis {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .filters {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @media (max-width: 700px) {
    .kpis,
    .filters {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`;
