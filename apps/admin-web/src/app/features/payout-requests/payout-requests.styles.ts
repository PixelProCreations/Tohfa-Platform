/**
 * Shared CSS for the single-payout lifecycle screens. Every value is a theme / design-token custom
 * property (theme.css, tokens.generated.css); only 1px borders are literal.
 */
export const PAYOUT_SHARED_STYLES = `
  :host {
    display: flex;
    flex-direction: column;
    gap: var(--space-16);
    font-family: var(--font);
    color: var(--tohfa-ink);
  }
  .icon { font-size: var(--icon-btn); }
  .icon-s { font-size: var(--icon-row-action); }

  /* ---------- Page head ---------- */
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
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--space-32);
    height: var(--space-32);
    border-radius: var(--r-sm);
    background: var(--tohfa-amber-tint);
    color: var(--tohfa-amber-active);
  }
  .page-title {
    margin: 0 0 var(--space-4);
    font-size: var(--fs-title);
    font-weight: var(--fw-xbold);
    line-height: 1.2;
  }
  .page-subtitle { margin: 0; font-size: var(--fs-dense); color: var(--tohfa-slate); }
  .status-pill {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-4);
    padding: var(--space-8) var(--space-14);
    border-radius: var(--r-md);
    background: var(--warn-bg);
    border: 1px solid var(--warn-bd);
    color: var(--warn);
    font-size: var(--fs-badge);
    font-weight: var(--fw-bold);
  }
  .status-pill.ok { background: var(--ok-bg); border-color: var(--ok-bd); color: var(--ok); }
  .status-pill small { font-size: var(--fs-badge-s); font-weight: var(--fw-medium); }

  /* ---------- Summary strip ---------- */
  .strip {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(calc(var(--space-28) * 5), 1fr));
    gap: var(--space-12);
    padding: var(--space-12) var(--space-16);
  }
  .strip-item { display: flex; gap: var(--space-8); align-items: flex-start; }
  .strip-item .icon-s { color: var(--tohfa-amber); }
  .strip-label { display: block; font-size: var(--fs-badge-s); color: var(--tohfa-slate); }
  .strip-value { display: block; font-size: var(--fs-cell); font-weight: var(--fw-xbold); }
  .strip-value.money { color: var(--ok); }

  /* ---------- Layout ---------- */
  .grid-2 {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: var(--space-16);
    align-items: start;
  }
  .grid-3 {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr) minmax(0, 1fr);
    gap: var(--space-16);
    align-items: start;
  }
  .col { display: flex; flex-direction: column; gap: var(--space-16); min-width: 0; }
  @media (max-width: 1100px) {
    .grid-2, .grid-3 { grid-template-columns: minmax(0, 1fr); }
  }

  /* ---------- Panels ---------- */
  .panel { padding: 0; overflow: hidden; }
  .panel-head {
    display: flex;
    align-items: center;
    gap: var(--space-8);
    margin: 0;
    padding: var(--space-12) var(--space-16);
    background: var(--tohfa-amber-tint);
    color: var(--tohfa-brown);
    font-size: var(--fs-body);
    font-weight: var(--fw-bold);
  }
  .panel-head.plain { background: var(--tohfa-surface); color: var(--tohfa-ink); border-bottom: var(--border-divider); }
  .panel-head.ok { background: var(--ok-bg); color: var(--ok); }
  .panel-head .icon-s { color: var(--tohfa-amber); }
  .panel-body { padding: var(--space-12) var(--space-16) var(--space-16); }
  .rows { margin: 0; padding: 0 var(--space-16) var(--space-6); }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-16);
    padding: var(--space-10) 0;
    border-bottom: var(--border-divider);
  }
  .row:last-child { border-bottom: none; }
  .row dt { font-size: var(--fs-badge); color: var(--tohfa-brown); display: inline-flex; gap: var(--space-4); align-items: center; }
  .row dd {
    margin: 0;
    font-size: var(--fs-badge);
    font-weight: var(--fw-xbold);
    text-align: right;
    display: inline-flex;
    align-items: center;
    gap: var(--space-6);
    justify-content: flex-end;
  }
  .row.hl {
    background: var(--tohfa-amber-tint);
    border-radius: var(--r-sm);
    padding: var(--space-10) var(--space-12);
    margin: var(--space-6) calc(-1 * var(--space-4));
    border-bottom: none;
  }
  .row.hl dt { color: var(--tohfa-ink); font-weight: var(--fw-xbold); }
  .row.hl dd { color: var(--tohfa-amber); font-size: var(--fs-body); }
  .row.hl.ok { background: var(--ok-bg); }
  .row.hl.ok dd { color: var(--ok); }
  .money-ok { color: var(--ok); }
  .money-amber { color: var(--tohfa-amber); }
  .money-purple { color: var(--purple); }
  .t-ok { color: var(--ok); }
  .t-muted { color: var(--tohfa-muted); }
  .t-slate { color: var(--tohfa-slate); }

  /* ---------- Identity blocks ---------- */
  .ident { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--space-16); padding: var(--space-12) var(--space-16); align-items: center; }
  .ident .rows { padding: 0; }
  .ident-left { display: flex; flex-direction: column; align-items: center; gap: var(--space-6); min-width: calc(var(--space-28) * 4); text-align: center; }
  .avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--space-32);
    height: var(--space-32);
    padding: var(--space-6);
    box-sizing: content-box;
    border-radius: var(--r-circle);
    background: var(--tohfa-amber-tint);
    color: var(--tohfa-amber-active);
    font-weight: var(--fw-xbold);
    font-size: var(--fs-cell);
  }
  .photo {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--space-32);
    height: var(--space-32);
    padding: var(--space-6);
    box-sizing: content-box;
    border-radius: var(--r-sm);
    border: 1px solid var(--tohfa-border);
    background: var(--tohfa-page);
    color: var(--tohfa-muted);
  }
  .ident-name { font-size: var(--fs-card); font-weight: var(--fw-xbold); }
  .tag {
    font-size: var(--fs-badge-s);
    color: var(--tohfa-slate);
    background: var(--tohfa-divider);
    border-radius: var(--r-xs);
    padding: var(--space-4) var(--space-6);
  }

  /* ---------- Banners ---------- */
  .banner { align-items: flex-start; }
  .banner strong { display: block; font-size: var(--fs-cell); }
  .banner p { margin: var(--space-4) 0 0; font-weight: var(--fw-medium); color: var(--tohfa-ink); }
  .note {
    display: flex;
    gap: var(--space-8);
    align-items: flex-start;
    padding: var(--space-10) var(--space-12);
    border-radius: var(--r-sm);
    font-size: var(--fs-badge);
    background: var(--tohfa-amber-tint);
    color: var(--tohfa-brown);
  }
  .note.ok { background: var(--ok-bg); color: var(--ok); border: 1px solid var(--ok-bd); }
  .note.info { background: var(--info-bg); color: var(--info); }
  .note p { margin: var(--space-4) 0 0; color: var(--tohfa-ink); }

  /* ---------- Forms ---------- */
  .field { display: flex; flex-direction: column; }
  .field + .field { margin-top: var(--space-14); }
  .field-error { margin-top: var(--space-4); font-size: var(--fs-cap); color: var(--err); }
  .counter { align-self: flex-end; margin-top: var(--space-4); font-size: var(--fs-badge-s); color: var(--tohfa-muted); }
  textarea.tohfa-input { resize: vertical; min-height: calc(var(--space-32) * 2.5); }
  .tohfa-input[readonly] { background: var(--tohfa-page); }
  .btn-block { width: 100%; }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-10);
  }
  .actions.end { justify-content: flex-end; }
  .actions.split { justify-content: space-between; }
  .flash { font-size: var(--fs-cap); color: var(--ok); }
  .flash.err { color: var(--err); }

  /* ---------- Document list ---------- */
  .docs { display: flex; flex-direction: column; gap: var(--space-10); }
`;
