/**
 * Styles shared by the inventory shell's Allocation tab, Set Channel Split, Adjust by Produce and
 * Override Split, so the three new screens read as one family. Tokens only (theme.css /
 * tokens.generated.css); no literal colours or spacing.
 *
 * NOTE: styles.css gives every <button> an amber background, so each button style below sets its
 * own background explicitly.
 *
 * Channel colours follow the approved Stock Allocation design: each channel carries one status
 * family so the split bar, card border and icon agree.
 */
export const ALLOCATION_STYLES = `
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

  /* ---------- Channel colours ---------- */
  .ch-ONLINE { --ch: var(--tohfa-amber); }
  .ch-LIVE_MARKET { --ch: var(--ok); }
  .ch-HORECA { --ch: var(--purple); }
  .ch-B2B { --ch: var(--err); }
  .ch-RESERVE { --ch: var(--info); }
  .ch-BUFFER { --ch: var(--warn); }

  /* ---------- Page ---------- */
  .page {
    padding: 0 0 var(--space-24);
    display: flex;
    flex-direction: column;
    gap: var(--space-16);
  }
  .back {
    display: inline-flex; align-items: center; gap: var(--space-4);
    color: var(--tohfa-brown); text-decoration: none;
    font-size: var(--fs-dense); font-weight: var(--fw-semi);
    align-self: flex-start;
  }
  .back:hover { color: var(--tohfa-brown-deep); }
  .page-head { display: flex; align-items: center; gap: var(--space-12); }
  .back-tile {
    display: inline-flex; align-items: center; justify-content: center;
    width: 36px; height: 36px; flex: none;
    border: var(--border-card); border-radius: 10px;
    background: var(--tohfa-surface); color: var(--tohfa-ink);
    text-decoration: none;
  }
  .back-tile:hover {
    background: var(--tohfa-amber-tint); border-color: var(--tohfa-amber); color: var(--tohfa-brown);
  }
  .back-tile .material-symbols-outlined { font-size: var(--icon-btn); }
  .page-head-text { flex: 1; min-width: 0; }
  .head-chip {
    width: var(--tohfa-min-touch-target); height: var(--tohfa-min-touch-target);
    flex-shrink: 0; border-radius: var(--r-sm);
    background: var(--tohfa-amber-tint); color: var(--tohfa-amber);
    display: inline-flex; align-items: center; justify-content: center;
  }
  .head-chip .material-symbols-outlined { font-size: var(--icon-nav); }
  .title { margin: 0; font-size: var(--fs-title); font-weight: var(--fw-xbold); line-height: 1.2; }
  .subtitle { margin: var(--space-4) 0 0; font-size: var(--fs-dense); color: var(--tohfa-slate); }

  /* ---------- Cards ---------- */
  .card {
    background: var(--tohfa-surface);
    border: var(--border-card);
    border-radius: var(--r-card);
    padding: var(--space-16);
  }
  .card-title { margin: 0 0 var(--space-12); font-size: var(--fs-card); font-weight: var(--fw-bold); }
  .section-title { margin: 0; font-size: var(--fs-card); font-weight: var(--fw-bold); }

  /* ---------- Split bar ---------- */
  .bar-head {
    display: flex; justify-content: space-between; align-items: center;
    gap: var(--space-12); margin-bottom: var(--space-8);
  }
  .bar-head .meta { font-size: var(--fs-cap); color: var(--tohfa-brown); font-weight: var(--fw-semi); }
  .bar-head .meta-hint { display: inline-flex; align-items: center; gap: var(--space-4); }
  .split-bar {
    display: flex; height: var(--space-6); border-radius: var(--r-pill);
    overflow: hidden; background: var(--tohfa-divider);
  }
  .split-bar .seg { background: var(--ch); height: 100%; }

  /* ---------- Badges ---------- */
  .pct {
    display: inline-flex; align-items: center; justify-content: center;
    padding: var(--space-4) var(--space-8); border-radius: var(--r-badge-sm);
    font-size: var(--fs-badge); font-weight: var(--fw-bold);
    background: var(--ok-bg); color: var(--ok); border: 1px solid var(--ok-bd);
    white-space: nowrap;
  }
  .pct.bad { background: var(--err-bg); color: var(--err); border-color: var(--err-bd); }
  .pct.muted { background: var(--neutral-status-bg); color: var(--neutral-status); border-color: var(--neutral-status-bd); }
  .pct.warn { background: var(--warn-bg); color: var(--warn); border-color: var(--warn-bd); }

  /* ---------- Tables ---------- */
  .table-card {
    background: var(--tohfa-surface); border: var(--border-card);
    border-radius: var(--r-card); overflow: auto;
  }
  table { width: 100%; border-collapse: collapse; }
  th {
    background: var(--tohfa-amber-tint); color: var(--tohfa-brown);
    font-size: var(--fs-table-header); font-weight: var(--fw-bold);
    text-transform: uppercase; letter-spacing: 0.3px; text-align: left;
    padding: var(--space-12) var(--space-14); white-space: nowrap;
  }
  td {
    padding: var(--space-11) var(--space-14); border-top: var(--border-divider);
    font-size: var(--fs-cell); font-weight: var(--fw-semi); vertical-align: middle;
  }
  td.strong { font-weight: var(--fw-bold); }
  .wh-cell { display: inline-flex; align-items: center; gap: var(--space-6); font-weight: var(--fw-bold); }
  .wh-cell .material-symbols-outlined { color: var(--tohfa-amber); font-size: var(--icon-row-action); }
  .empty { padding: var(--space-32); text-align: center; color: var(--tohfa-muted); }
  .muted { color: var(--tohfa-muted); }
  .num-info { color: var(--info); }

  /* ---------- Forms ---------- */
  .form-row {
    display: grid; grid-template-columns: 1fr 1fr; align-items: center;
    gap: var(--space-12); padding: var(--space-6) 0;
  }
  .form-label {
    display: inline-flex; align-items: center; gap: var(--space-8);
    font-size: var(--fs-cell); font-weight: var(--fw-semi);
  }
  .form-label .material-symbols-outlined { color: var(--ch, var(--tohfa-amber)); font-size: var(--icon-input); }
  .req { color: var(--err); }
  .hint { font-size: var(--fs-cap); color: var(--tohfa-slate); margin: var(--space-4) 0 0; }
  .error-text { font-size: var(--fs-cap); color: var(--err); margin: var(--space-8) 0 0; }
  .ok-text { font-size: var(--fs-cap); color: var(--ok); margin: var(--space-8) 0 0; }
  select, input[type='number'], input[type='search'] {
    min-height: var(--tohfa-min-touch-target); width: 100%;
    padding: 0 var(--space-12); border: var(--border-input); border-radius: var(--r-md);
    background: var(--tohfa-surface); color: var(--tohfa-ink); font-weight: var(--fw-semi);
  }
  select:disabled, input:disabled {
    background: var(--tohfa-disabled-bg); color: var(--tohfa-disabled-fg); cursor: not-allowed;
  }

  /* ---------- Buttons ---------- */
  .btn {
    min-height: var(--tohfa-min-touch-target); border-radius: var(--r-md);
    display: inline-flex; align-items: center; justify-content: center; gap: var(--space-6);
    font-size: var(--fs-cell); font-weight: var(--fw-bold); text-decoration: none;
  }
  .btn-primary { background: var(--tohfa-amber); color: var(--tohfa-surface); border: none; }
  .btn-primary:hover:not(:disabled) { background: var(--tohfa-amber-hover); }
  .btn-outline { background: var(--tohfa-surface); color: var(--tohfa-brown); border: 1px solid var(--tohfa-amber); }
  .btn-outline:hover:not(:disabled) { background: var(--tohfa-amber-tint); }
  .btn-cancel { background: var(--tohfa-surface); color: var(--tohfa-slate); border: var(--border-card); }
  .btn-cancel:hover:not(:disabled) { background: var(--tohfa-page); color: var(--tohfa-ink); }
  .btn:disabled {
    background: var(--tohfa-disabled-bg); color: var(--tohfa-disabled-fg);
    border-color: var(--tohfa-disabled-bg); cursor: not-allowed;
  }
  .btn-block { width: 100%; }
  .icon-btn {
    width: var(--tohfa-min-touch-target); height: var(--tohfa-min-touch-target); padding: 0;
    display: inline-flex; align-items: center; justify-content: center;
    background: var(--tohfa-surface); color: var(--tohfa-amber);
    border: var(--border-card); border-radius: var(--r-md);
  }
  .icon-btn:hover { background: var(--tohfa-amber-tint); }
  .icon-btn.active { background: var(--tohfa-amber-tint); border-color: var(--tohfa-amber); }

  /* ---------- Sticky Cancel / Save footer (design system edit screens) ---------- */
  .footer {
    position: sticky; bottom: 0; z-index: 1;
    display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-14);
    padding: var(--space-12) 0; background: var(--tohfa-page);
  }
`;
