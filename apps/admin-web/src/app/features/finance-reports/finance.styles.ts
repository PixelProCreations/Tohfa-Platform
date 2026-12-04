/**
 * Styles shared by the Accounts & Finance report and expense screens (designs 31, 32, 36, 67–70).
 * Every colour, size, spacing and radius is a theme / design-token variable (root CLAUDE.md §2.7);
 * the only literals are 1px hairlines and media-query breakpoints.
 */
export const FINANCE_STYLES = `
  :host {
    display: flex;
    flex-direction: column;
    gap: var(--space-16);
    font-family: var(--font);
    color: var(--tohfa-ink);
  }
  .icon { font-size: var(--icon-btn); }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  /* ---------- Header ---------- */
  .page-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-12);
  }
  .head-left { display: flex; align-items: flex-start; gap: var(--space-12); }
  .head-chip {
    flex: none;
    width: auto;
    height: auto;
    padding: var(--space-10);
    border-radius: var(--r-md);
    background: var(--tohfa-amber-tint);
    color: var(--tohfa-amber);
  }
  .page-title { margin: 0 0 var(--space-4); font-size: var(--fs-title); font-weight: var(--fw-xbold); line-height: 1.2; }
  .page-subtitle { margin: 0; font-size: var(--fs-dense); color: var(--tohfa-slate); }
  .head-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-10); }

  /* ---------- Controls ---------- */
  .select-wrap { position: relative; display: inline-flex; align-items: center; }
  .select-wrap > .icon {
    position: absolute;
    left: var(--space-10);
    font-size: var(--icon-row-action);
    color: var(--tohfa-slate);
    pointer-events: none;
  }
  .ctl {
    min-height: var(--tohfa-min-touch-target);
    border-radius: var(--tohfa-radius-input);
    font-size: var(--fs-dense);
    font-weight: var(--fw-semi);
  }
  select.ctl { width: auto; cursor: pointer; }
  .select-wrap > .icon + select.ctl { padding-left: var(--space-32); }
  .search { position: relative; display: flex; align-items: center; flex: 1 1 auto; }
  .search > .icon { position: absolute; left: var(--space-10); color: var(--tohfa-muted); pointer-events: none; }
  .search .tohfa-input { padding-left: var(--space-32); }
  .btn-outline {
    min-height: var(--tohfa-min-touch-target);
    border-radius: var(--tohfa-radius-button);
  }
  .tohfa-btn { min-height: var(--tohfa-min-touch-target); border-radius: var(--tohfa-radius-button); }
  .btn-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: var(--tohfa-min-touch-target);
    min-height: var(--tohfa-min-touch-target);
    border: var(--border-card);
    border-radius: var(--tohfa-radius-button);
    background: var(--tohfa-surface);
    color: var(--tohfa-slate);
    cursor: pointer;
  }
  .btn-icon:hover, .btn-icon.active { background: var(--tohfa-amber-tint); color: var(--tohfa-brown); }
  .btn-icon:focus-visible, .pill:focus-visible, .kebab:focus-visible, .link-btn:focus-visible {
    outline: none;
    box-shadow: var(--tohfa-focus-ring);
  }

  /* ---------- KPI tiles ---------- */
  .kpis { display: grid; gap: var(--space-12); margin: 0; padding: 0; list-style: none; }
  .kpis-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .kpis-6 { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  .kpis-7 { grid-template-columns: repeat(7, minmax(0, 1fr)); }
  .kpi-label {
    display: block;
    font-size: var(--fs-badge-s);
    font-weight: var(--fw-bold);
    text-transform: uppercase;
    letter-spacing: 0.3px;
    color: var(--tohfa-muted);
  }
  .kpi-value { display: block; font-size: var(--fs-page); font-weight: var(--fw-xbold); line-height: 1.3; }
  .kpi-value.big { font-size: var(--fs-title); }
  .kpi-muted { color: var(--tohfa-muted); }
  .tone-amber { background: var(--tohfa-amber-tint); color: var(--tohfa-amber); }
  .tone-ok { background: var(--ok-bg); color: var(--ok); }
  .tone-warn { background: var(--warn-bg); color: var(--warn); }
  .tone-err { background: var(--err-bg); color: var(--err); }
  .tone-info { background: var(--info-bg); color: var(--info); }
  .tone-purple { background: var(--purple-bg); color: var(--purple); }
  .round-chip {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    padding: var(--space-10);
    border-radius: var(--r-circle);
  }

  /* ---------- Cards ---------- */
  .card { display: flex; flex-direction: column; gap: var(--space-14); }
  .card-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-12); flex-wrap: wrap; }
  .card-title {
    display: flex;
    align-items: center;
    gap: var(--space-8);
    margin: 0;
    font-size: var(--fs-card);
    font-weight: var(--fw-xbold);
    color: var(--tohfa-brown);
  }
  .card-title .icon { color: var(--tohfa-brown); }

  /* ---------- Pills ---------- */
  .pills { display: flex; flex-wrap: wrap; gap: var(--space-8); }
  .pill {
    min-height: var(--tohfa-min-touch-target);
    padding: 0 var(--space-16);
    border: var(--border-card);
    border-radius: var(--tohfa-radius-button);
    background: var(--tohfa-surface);
    color: var(--tohfa-ink);
    font-family: var(--font);
    font-size: var(--fs-dense);
    font-weight: var(--fw-bold);
    cursor: pointer;
  }
  .pill:hover { background: var(--tohfa-page); }
  .pill.active { background: var(--tohfa-amber-tint); border-color: var(--tohfa-amber); color: var(--tohfa-brown); }

  /* ---------- Table cells ---------- */
  .strong { font-weight: var(--fw-xbold); }
  .muted { color: var(--tohfa-slate); }
  .sub { display: block; font-size: var(--fs-badge); color: var(--tohfa-muted); }
  .status-badge { gap: var(--space-4); }
  .status-badge .icon { font-size: var(--fs-badge); }
  .actions { position: relative; display: inline-flex; align-items: center; gap: var(--space-4); }
  .kebab, .eye {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-4);
    border: none;
    border-radius: var(--r-xs);
    background: transparent;
    color: var(--tohfa-slate);
    cursor: pointer;
    text-decoration: none;
  }
  .eye { color: var(--tohfa-amber); }
  .kebab:hover, .eye:hover { background: var(--tohfa-page); }
  .kebab .icon, .eye .icon { font-size: var(--icon-btn); }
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
    box-shadow: var(--shadow-dialog);
  }
  .menu a, .menu button {
    padding: var(--space-8) var(--space-12);
    border: none;
    background: transparent;
    color: var(--tohfa-ink);
    font-family: var(--font);
    font-size: var(--fs-dense);
    text-align: left;
    text-decoration: none;
    cursor: pointer;
  }
  .menu a:hover, .menu button:hover { background: var(--tohfa-page); }
  .menu .danger { color: var(--err); }
  .link-btn {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--tohfa-amber-active);
    font-family: var(--font);
    font-size: var(--fs-dense);
    font-weight: var(--fw-bold);
    cursor: pointer;
  }
  .pager-text { display: inline-flex; align-items: center; gap: var(--space-6); font-size: var(--fs-dense); color: var(--tohfa-slate); }
  .banner-row { justify-content: space-between; }
  .banner-close { border: none; background: transparent; color: inherit; cursor: pointer; }

  /* ---------- Dialog ---------- */
  .scrim { z-index: 1000; }
  .dialog {
    display: flex;
    flex-direction: column;
    max-height: calc(100vh - var(--space-32) * 2);
    padding: 0;
    overflow: hidden;
  }
  .dialog-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-12);
    padding: var(--space-14) var(--space-18);
    background: var(--tohfa-amber);
    color: var(--tohfa-neutral-white);
  }
  .dialog-head h2 { display: flex; align-items: center; gap: var(--space-8); margin: 0; font-size: var(--fs-card); font-weight: var(--fw-xbold); }
  .dialog-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-4);
    border: none;
    border-radius: var(--r-circle);
    background: var(--tohfa-surface);
    color: var(--tohfa-amber);
    cursor: pointer;
  }
  .dialog-close .icon { font-size: var(--icon-row-action); }
  .dialog-body { display: flex; flex-direction: column; gap: var(--space-12); padding: var(--space-14) var(--space-18); overflow-y: auto; }
  .dialog-foot { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-12); padding: var(--space-12) var(--space-18) var(--space-16); }
  .dl { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-12); margin: 0; }
  .dl dt { font-size: var(--fs-badge); font-weight: var(--fw-semi); color: var(--tohfa-muted); }
  .dl dd { margin: var(--space-4) 0 0; font-size: var(--fs-cell); font-weight: var(--fw-bold); }

  @media (max-width: 1200px) {
    .kpis-6, .kpis-7 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
  @media (max-width: 900px) {
    .kpis-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
`;

/** Starts a browser download of a text file (CSV / voucher). UI-only helper, no network. */
export function downloadText(fileName: string, content: string, mime = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
