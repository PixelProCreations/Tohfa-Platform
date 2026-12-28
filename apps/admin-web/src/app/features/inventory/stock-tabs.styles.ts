/**
 * Styles shared by the Stock, Ledger and Verify tab bodies and the Stock Physical Count &
 * Adjustment screen (designs 25-28), so they read as one family. Tokens only (theme.css /
 * tokens.generated.css); no literal colours or spacing.
 *
 * NOTE: styles.css gives every <button> an amber background, so each button style below sets its
 * own background explicitly.
 */
export const STOCK_TABS_STYLES = `
  :host {
    display: block;
    font-family: var(--font);
    color: var(--tohfa-ink);
  }
  .icon { font-size: var(--icon-btn); }
  .visually-hidden {
    position: absolute; width: 1px; height: 1px; overflow: hidden;
    clip: rect(0 0 0 0); white-space: nowrap;
  }

  /* ---------- Cards ---------- */
  .card {
    background: var(--tohfa-surface);
    border: var(--border-card);
    border-radius: var(--r-card);
    padding: var(--space-18);
  }
  .card-head {
    display: flex; align-items: center; gap: var(--space-8);
    margin: 0 0 var(--space-14);
  }
  .card-title {
    margin: 0; font-size: var(--fs-card); font-weight: var(--fw-xbold);
    display: inline-flex; align-items: center; gap: var(--space-8);
  }
  .card-title .material-symbols-outlined { color: var(--tohfa-brown); font-size: var(--icon-input); }
  .card-head .grow { flex: 1; min-width: 0; }
  .card-sub { margin: var(--space-4) 0 0; font-size: var(--fs-cap); color: var(--tohfa-slate); }

  /* ---------- Filters ---------- */
  .filters {
    display: grid; align-items: center; gap: var(--space-10);
  }
  .filters .tohfa-input, .control {
    min-height: var(--tohfa-min-touch-target);
    border-radius: var(--tohfa-radius-input);
    font-size: var(--fs-dense);
    font-weight: var(--fw-semi);
  }
  .search { position: relative; display: flex; align-items: center; }
  .search .icon {
    position: absolute; left: var(--space-12);
    color: var(--tohfa-slate); pointer-events: none;
  }
  .search .tohfa-input { padding-left: var(--space-32); font-weight: var(--fw-regular); }
  .tohfa-btn { min-height: var(--tohfa-min-touch-target); border-radius: var(--tohfa-radius-button); white-space: nowrap; }
  .btn-outline {
    background: var(--tohfa-surface); color: var(--tohfa-brown);
    border: 1px solid var(--tohfa-amber); border-radius: var(--tohfa-radius-button);
    padding: 0 var(--space-14); font-size: var(--fs-dense);
  }
  .btn-outline:hover:not(:disabled) { background: var(--tohfa-amber-tint); }
  .btn-plain {
    background: var(--tohfa-surface); color: var(--tohfa-ink);
    border: var(--border-card); border-radius: var(--tohfa-radius-button);
    padding: 0 var(--space-14); font-size: var(--fs-dense);
  }
  .btn-plain:hover:not(:disabled) { background: var(--tohfa-page); }

  /* ---------- Table cells ---------- */
  .sno { font-weight: var(--fw-bold); color: var(--tohfa-brown); }
  .product { display: inline-flex; align-items: center; gap: var(--space-10); }
  .thumb {
    flex: none; width: var(--space-28); height: var(--space-28);
    display: inline-flex; align-items: center; justify-content: center;
    background: var(--tohfa-page); border: var(--border-card); border-radius: var(--r-sm);
    color: var(--tohfa-muted);
  }
  .thumb .icon { font-size: var(--icon-row-action); }
  .product-name { font-weight: var(--fw-xbold); }
  .strong { font-weight: var(--fw-bold); }
  .muted { color: var(--tohfa-slate); }
  .wh { font-weight: var(--fw-semi); color: var(--tohfa-brown); }
  .wh.main { color: var(--info); }
  .when { display: inline-flex; align-items: center; gap: var(--space-6); color: var(--tohfa-slate); }
  .when .icon { font-size: var(--icon-row-action); color: var(--tohfa-amber); }

  /* Badges and quantity pills */
  .pill {
    display: inline-flex; align-items: center; gap: var(--space-4);
    padding: var(--space-4) var(--space-8); border-radius: var(--r-badge-sm);
    font-size: var(--fs-badge); font-weight: var(--fw-bold); white-space: nowrap;
    background: var(--neutral-status-bg); color: var(--neutral-status); border: 1px solid var(--neutral-status-bd);
  }
  .pill .icon { font-size: var(--fs-cell); }
  .pill.ok { background: var(--ok-bg); color: var(--ok); border-color: var(--ok-bd); }
  .pill.err { background: var(--err-bg); color: var(--err); border-color: var(--err-bd); }
  .pill.warn { background: var(--warn-bg); color: var(--warn); border-color: var(--warn-bd); }
  .pill.amber { background: var(--tohfa-amber-tint); color: var(--tohfa-brown); border-color: var(--tohfa-amber-border); }
  .neg { color: var(--err); }

  /* Row actions */
  .actions { display: inline-flex; align-items: center; gap: var(--space-4); position: relative; }
  .row-icon {
    display: inline-flex; align-items: center; justify-content: center;
    padding: var(--space-4); border: none; border-radius: var(--r-xs);
    background: transparent; color: var(--tohfa-slate); cursor: pointer; text-decoration: none;
  }
  .row-icon:hover { background: var(--tohfa-page); color: var(--tohfa-brown); text-decoration: none; }
  .row-icon.edit { color: var(--tohfa-amber); }
  .row-icon .icon { font-size: var(--icon-row-action); }
  .menu {
    position: absolute; right: 0; top: 100%; z-index: 2;
    min-width: max-content; padding: var(--space-4);
    display: flex; flex-direction: column;
    background: var(--tohfa-surface); border: var(--border-card); border-radius: var(--r-md);
    box-shadow: var(--shadow-card);
  }
  .menu a {
    padding: var(--space-8) var(--space-12); border-radius: var(--r-sm);
    color: var(--tohfa-ink); font-size: var(--fs-dense); font-weight: var(--fw-semi); text-decoration: none;
  }
  .menu a:hover { background: var(--tohfa-amber-tint); }

  /* Loading, error and empty states */
  .state {
    display: flex; flex-direction: column; align-items: center; gap: var(--space-12);
    padding: var(--space-24); text-align: center; color: var(--tohfa-slate); font-size: var(--fs-cell);
  }
  .tohfa-banner .grow { flex: 1; min-width: 0; }

  /* Footer controls */
  .per-page {
    min-height: var(--space-28); padding: 0 var(--space-10);
    border: var(--border-card); border-radius: var(--tohfa-radius-button);
    background: var(--tohfa-surface); color: var(--tohfa-ink);
    font-family: var(--font); font-size: var(--fs-dense); font-weight: var(--fw-semi);
  }
`;
