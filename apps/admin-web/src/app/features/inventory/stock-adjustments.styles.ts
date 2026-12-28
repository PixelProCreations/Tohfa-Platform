/** Styles shared by the Stock Adjustment list, request and detail screens. Tokens only. */
export const STOCK_ADJUSTMENTS_STYLES = `
  :host {
    display: flex;
    flex-direction: column;
    gap: var(--space-16);
    font-family: var(--font);
    color: var(--tohfa-ink);
  }
  .icon { font-size: var(--icon-btn); }
  .page-head,
  .head-left,
  .bar,
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-12);
  }
  .page-head { justify-content: space-between; }
  .back-tile {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--tohfa-min-touch-target);
    height: var(--tohfa-min-touch-target);
    border: var(--border-card);
    border-radius: var(--tohfa-radius-button);
    background: var(--tohfa-surface);
    color: var(--tohfa-ink);
    text-decoration: none;
  }
  .back-tile:hover {
    background: var(--tohfa-amber-tint);
    border-color: var(--tohfa-amber);
    color: var(--tohfa-brown);
  }
  .page-title {
    margin: 0;
    font-size: var(--fs-title);
    font-weight: var(--fw-xbold);
    line-height: 1.2;
  }
  .tohfa-btn {
    min-height: var(--tohfa-min-touch-target);
    border-radius: var(--tohfa-radius-button);
  }
  .tohfa-btn[disabled] {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .btn-outline {
    background: var(--tohfa-surface);
    color: var(--tohfa-ink);
    border: var(--border-card);
    padding: 0 var(--space-14);
    font-size: var(--fs-dense);
  }
  .btn-outline:hover { background: var(--tohfa-page); }
  .btn-danger {
    color: var(--err);
    border-color: var(--err);
  }
  .banner-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-12);
  }
  .muted { color: var(--tohfa-slate); }
  .pill {
    min-height: var(--tohfa-min-touch-target);
    padding: 0 var(--space-14);
    border: var(--border-card);
    border-radius: var(--tohfa-radius-button);
    background: var(--tohfa-surface);
    color: var(--tohfa-ink);
    font-family: var(--font);
    font-size: var(--fs-dense);
    font-weight: var(--fw-bold);
    cursor: pointer;
  }
  .pill.active {
    background: var(--tohfa-amber);
    border-color: var(--tohfa-amber);
    color: var(--tohfa-neutral-white);
  }
  .pill:focus-visible {
    outline: none;
    box-shadow: var(--tohfa-focus-ring);
  }
  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-6);
  }
  .bar .tohfa-input { width: auto; }
  .tohfa-input {
    min-height: var(--tohfa-min-touch-target);
    border-radius: var(--tohfa-radius-input);
    font-size: var(--fs-dense);
  }
  .ref,
  .qty { font-weight: var(--fw-xbold); }
  .ref { color: var(--tohfa-ink); }
  .panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-14);
    padding: var(--space-16);
  }
  .panel-title {
    margin: 0;
    font-size: var(--fs-body);
    font-weight: var(--fw-bold);
    color: var(--tohfa-brown);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    margin: 0;
    padding: 0;
    border: none;
    min-width: 0;
  }
  .field-error {
    margin: 0;
    font-size: var(--fs-badge);
    color: var(--err);
  }
  .facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-12) var(--space-16);
    margin: 0;
  }
  .facts dt {
    font-size: var(--fs-badge);
    color: var(--tohfa-slate);
  }
  .facts dd {
    margin: var(--space-4) 0 0;
    font-size: var(--fs-dense);
    font-weight: var(--fw-bold);
    overflow-wrap: anywhere;
  }
  .reason {
    margin: 0;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  @media (max-width: 700px) {
    .facts { grid-template-columns: minmax(0, 1fr); }
  }
`;
