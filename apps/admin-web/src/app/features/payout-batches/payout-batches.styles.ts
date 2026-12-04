/**
 * Styles shared by the dues, payout batch wizard, batch detail, payout list and transactions screens
 * (designs 39–43, 57–60) so they read as one family. Tokens only (theme.css /
 * tokens.generated.css); no literal colours or spacing.
 *
 * NOTE: styles.css gives every <button> an amber background, so each button style below sets its
 * own background explicitly.
 */
export const PAYOUT_BATCH_STYLES = `
  :host {
    display: flex;
    flex-direction: column;
    gap: var(--space-16);
    font-family: var(--font);
    color: var(--tohfa-ink);
  }
  .icon { font-size: var(--icon-btn); }
  .visually-hidden {
    position: absolute; width: 1px; height: 1px; overflow: hidden;
    clip: rect(0 0 0 0); white-space: nowrap;
  }

  /* ---------- Header ---------- */
  .page-head { display: flex; align-items: flex-start; gap: var(--space-12); }
  .head-chip {
    flex: none; display: inline-flex; align-items: center; justify-content: center;
    padding: var(--space-8); border-radius: var(--r-sm);
    background: var(--tohfa-amber-tint); color: var(--tohfa-amber-active);
  }
  .page-title { margin: 0 0 var(--space-4); font-size: var(--fs-title); font-weight: var(--fw-xbold); line-height: 1.2; }
  .page-subtitle { margin: 0; font-size: var(--fs-dense); color: var(--tohfa-slate); }

  /* ---------- KPI tiles ---------- */
  .kpis {
    display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-12);
    margin: 0; padding: 0; list-style: none;
  }
  .kpi {
    display: flex; align-items: center; gap: var(--space-12);
    padding: var(--space-15); background: var(--tohfa-surface);
    border: var(--border-card); border-radius: var(--r-card);
  }
  .kpi-chip {
    flex: none; display: inline-flex; align-items: center; justify-content: center;
    padding: var(--space-10); border-radius: var(--r-md);
  }
  .kpi-label { display: block; font-size: var(--fs-badge); font-weight: var(--fw-semi); color: var(--tohfa-ink); }
  .kpi-value { display: block; margin-top: var(--space-4); font-size: var(--fs-kpi); font-weight: var(--fw-xbold); line-height: 1.1; }
  /* Tinted tiles (designs 57, 60): the whole tile carries the tone. */
  .kpi.tinted { flex-direction: column; align-items: flex-start; gap: var(--space-8); }
  .kpi.tinted .kpi-head { display: flex; align-items: center; gap: var(--space-6); }
  .kpi.tinted .kpi-label { font-size: var(--fs-badge); font-weight: var(--fw-bold); letter-spacing: 0.3px; }
  .tone-amber { background: var(--tohfa-amber-tint); color: var(--tohfa-amber); border-color: var(--tohfa-amber-border); }
  .tone-ok { background: var(--ok-bg); color: var(--ok); border-color: var(--ok-bd); }
  .tone-warn { background: var(--warn-bg); color: var(--warn); border-color: var(--warn-bd); }
  .tone-err { background: var(--err-bg); color: var(--err); border-color: var(--err-bd); }
  .tone-info { background: var(--info-bg); color: var(--info); border-color: var(--info-bd); }
  .kpi.tinted .kpi-value { color: var(--tohfa-ink); }

  /* ---------- Cards ---------- */
  .card {
    background: var(--tohfa-surface); border: var(--border-card); border-radius: var(--r-card);
    overflow: hidden;
  }
  .card-pad { padding: var(--space-16) var(--space-18); }
  .card-head {
    display: flex; align-items: center; justify-content: space-between; gap: var(--space-8);
    padding: var(--space-12) var(--space-16);
    background: var(--tohfa-amber-tint); color: var(--tohfa-brown);
    font-size: var(--fs-card); font-weight: var(--fw-bold);
  }
  .card-head .title { display: inline-flex; align-items: center; gap: var(--space-8); }
  .card-head .icon { font-size: var(--icon-btn); }
  .card-head.plain { background: transparent; }

  /* ---------- Key/value summary rows ---------- */
  .kv { margin: 0; padding: var(--space-4) var(--space-16); }
  .kv-row {
    display: flex; justify-content: space-between; align-items: center; gap: var(--space-12);
    padding: var(--space-11) 0; border-bottom: var(--border-divider);
    font-size: var(--fs-dense);
  }
  .kv-row:last-child { border-bottom: none; }
  .kv-row dt { color: var(--tohfa-slate); }
  .kv-row dd { margin: 0; font-weight: var(--fw-bold); text-align: right; display: inline-flex; align-items: center; gap: var(--space-4); }
  .kv-row.strong dt, .kv-row.strong dd { color: var(--tohfa-ink); font-weight: var(--fw-xbold); }
  .copy {
    display: inline-flex; padding: 0; border: none; background: transparent;
    color: var(--tohfa-muted); cursor: pointer;
  }
  .copy .icon { font-size: var(--icon-row-action); }

  /* ---------- Controls ---------- */
  .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-10); }
  .search { position: relative; display: flex; align-items: center; flex: 1 1 auto; }
  .search > .icon { position: absolute; left: var(--space-12); color: var(--tohfa-muted); pointer-events: none; }
  .search .tohfa-input {
    width: 100%; min-height: var(--tohfa-min-touch-target);
    padding-left: var(--space-32); border-radius: var(--tohfa-radius-input); font-size: var(--fs-dense);
  }
  .search .trailing {
    position: absolute; right: var(--space-8); display: inline-flex; padding: var(--space-4);
    border: none; border-radius: var(--r-xs); background: transparent; color: var(--tohfa-slate); cursor: pointer;
  }
  .meta { font-size: var(--fs-dense); color: var(--tohfa-slate); white-space: nowrap; }
  .meta-link {
    padding: 0; border: none; background: transparent; color: var(--tohfa-slate);
    font-family: var(--font); font-size: var(--fs-dense); cursor: pointer; text-decoration: underline;
  }
  .meta strong { color: var(--ok); font-weight: var(--fw-semi); }
  .chip-btn {
    display: inline-flex; align-items: center; gap: var(--space-6);
    min-height: var(--tohfa-min-touch-target); padding: 0 var(--space-14);
    border: var(--border-card); border-radius: var(--tohfa-radius-button);
    background: var(--tohfa-surface); color: var(--tohfa-ink);
    font-family: var(--font); font-size: var(--fs-dense); font-weight: var(--fw-bold); cursor: pointer;
  }
  .chip-btn:hover { background: var(--tohfa-page); }
  .chip-btn:focus-visible, .row-btn:focus-visible, .copy:focus-visible { outline: none; box-shadow: var(--tohfa-focus-ring); }
  .chip-btn.square { padding: 0 var(--space-12); }
  .popover-wrap { position: relative; }
  .popover {
    position: absolute; top: calc(100% + var(--space-6)); right: 0; z-index: 5;
    display: flex; flex-direction: column; gap: var(--space-8);
    min-width: calc(var(--space-32) * 7); padding: var(--space-12);
    background: var(--tohfa-surface); border: var(--border-card); border-radius: var(--r-card);
    box-shadow: var(--shadow-dialog);
  }
  .popover label {
    display: flex; flex-direction: column; gap: var(--space-4);
    font-size: var(--fs-badge); font-weight: var(--fw-bold); color: var(--tohfa-slate);
  }
  .popover label.inline { flex-direction: row; align-items: center; gap: var(--space-8); font-size: var(--fs-dense); color: var(--tohfa-ink); }
  .popover .tohfa-input { min-height: var(--tohfa-min-touch-target); font-size: var(--fs-dense); }
  .popover-actions { display: flex; justify-content: space-between; gap: var(--space-8); }

  .tabs { display: flex; flex-wrap: wrap; gap: var(--space-8); }

  /* ---------- Buttons ---------- */
  .tohfa-btn { min-height: var(--tohfa-min-touch-target); border-radius: var(--tohfa-radius-button); gap: var(--space-6); }
  .btn-outline {
    background: var(--tohfa-surface); color: var(--tohfa-ink); border: var(--border-card);
    padding: 0 var(--space-18); font-size: var(--fs-dense);
  }
  .btn-outline:hover { background: var(--tohfa-page); }
  .btn-outline-amber { background: var(--tohfa-surface); color: var(--tohfa-brown); border: 1px solid var(--tohfa-amber); padding: 0 var(--space-18); }
  .btn-outline-amber:hover { background: var(--tohfa-amber-tint); }
  .btn-small { min-height: auto; padding: var(--space-6) var(--space-12); }
  .actions-bar { display: flex; justify-content: space-between; align-items: center; gap: var(--space-12); flex-wrap: wrap; }
  .actions-bar.end { justify-content: flex-end; }
  .actions-bar .group { display: flex; gap: var(--space-12); }

  /* ---------- Badges ---------- */
  .badges { display: inline-flex; flex-wrap: wrap; gap: var(--space-6); }
  .tohfa-badge { gap: var(--space-4); }
  .tohfa-badge .icon { font-size: var(--fs-badge); }

  /* ---------- Table cells ---------- */
  .strong { font-weight: var(--fw-xbold); }
  .muted { color: var(--tohfa-slate); }
  .sub { display: block; font-size: var(--fs-badge); color: var(--tohfa-muted); }
  .link { color: var(--tohfa-brown); font-weight: var(--fw-semi); }
  .farmer { display: inline-flex; align-items: center; gap: var(--space-6); font-weight: var(--fw-bold); }
  .farmer .icon { font-size: var(--icon-row-action); color: var(--tohfa-amber); }
  .avatar {
    flex: none; display: inline-flex; align-items: center; justify-content: center;
    padding: var(--space-6); border-radius: var(--r-circle);
    background: var(--tohfa-amber-tint); color: var(--tohfa-amber);
  }
  .row-btn {
    display: inline-flex; align-items: center; justify-content: center; padding: var(--space-4);
    border: none; border-radius: var(--r-xs); background: transparent; color: var(--tohfa-slate);
    cursor: pointer; text-decoration: none;
  }
  .row-btn:hover { background: var(--tohfa-page); color: var(--tohfa-ink); }
  .row-btn .icon { font-size: var(--icon-chevron); }
  .row-actions { display: inline-flex; gap: var(--space-4); }

  /* ---------- Farmer list (designs 42, 43) ---------- */
  .farmer-list { margin: 0; padding: 0; list-style: none; }
  .farmer-item {
    display: flex; align-items: center; gap: var(--space-12);
    padding: var(--space-14) var(--space-16); border-bottom: var(--border-divider);
    color: inherit; text-decoration: none;
  }
  .farmer-item:last-child { border-bottom: none; }
  .farmer-item:hover { background: var(--tohfa-page); }
  .farmer-item .who { flex: 1 1 auto; min-width: 0; }
  .farmer-item .name { display: block; font-size: var(--fs-body); font-weight: var(--fw-bold); }
  .farmer-item .amount { display: flex; flex-direction: column; align-items: flex-end; gap: var(--space-4); }
  .farmer-item .amount strong { font-size: var(--fs-card); font-weight: var(--fw-xbold); }
  .farmer-item .person { color: var(--tohfa-muted); }
  .farmer-item .chev { color: var(--tohfa-muted); font-size: var(--icon-chevron); }
  .list-head {
    display: flex; justify-content: space-between; padding: var(--space-8) var(--space-16);
    font-size: var(--fs-table-header); font-weight: var(--fw-xbold); letter-spacing: 0.3px;
    color: var(--tohfa-muted); border-bottom: var(--border-divider);
  }
  .empty { padding: var(--space-24); text-align: center; color: var(--tohfa-slate); font-size: var(--fs-cell); }

  /* ---------- Hero banner (designs 41–43) ---------- */
  .hero { display: flex; align-items: center; gap: var(--space-16); padding: var(--space-18) var(--space-24); }
  .hero-icon {
    flex: none; display: inline-flex; align-items: center; justify-content: center;
    padding: var(--space-12); border-radius: var(--r-circle); border: 1px solid currentColor;
  }
  .hero-icon .icon { font-size: var(--icon-dialog-hero); }
  .hero-icon.ok { color: var(--ok); }
  .hero-icon.amber { color: var(--tohfa-amber); }
  .hero h2 { margin: 0 0 var(--space-4); font-size: var(--fs-card); font-weight: var(--fw-xbold); }
  .hero p { margin: 0; font-size: var(--fs-dense); color: var(--tohfa-slate); }

  .split { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--space-16); align-items: start; }
  .split.wide-right { grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.6fr); }
  .split.wide-left { grid-template-columns: minmax(0, 2.4fr) minmax(0, 1fr); }
  .stack { display: flex; flex-direction: column; gap: var(--space-16); }

  @media (max-width: 1100px) {
    .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .split, .split.wide-right, .split.wide-left { grid-template-columns: minmax(0, 1fr); }
  }
`;
