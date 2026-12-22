/**
 * Styles shared by the four warehouse view screens (profile, operating, storage, documents).
 * Tokens only (theme.css / tokens.generated.css); no literal colours or spacing.
 *
 * NOTE: styles.css gives every <button> an amber background, so each button style below sets
 * its own background explicitly.
 */
export const WAREHOUSE_VIEW_STYLES = `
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
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .muted {
    color: var(--tohfa-muted);
  }

  /* ---------- Header ---------- */
  .back {
    display: inline-flex;
    align-items: center;
    gap: var(--space-4);
    align-self: flex-start;
    font-size: var(--fs-dense);
    font-weight: var(--fw-semi);
    color: var(--tohfa-amber-active);
    text-decoration: none;
  }
  .back:hover {
    color: var(--tohfa-brown-deep);
  }
  .back .icon {
    font-size: var(--icon-row-action);
  }
  .page-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-12);
  }
  .head-title {
    display: flex;
    align-items: center;
    gap: var(--space-12);
  }
  .back-tile {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    flex: none;
    border: var(--border-card);
    border-radius: 10px;
    background: var(--tohfa-surface);
    color: var(--tohfa-ink);
    text-decoration: none;
  }
  .back-tile:hover {
    background: var(--tohfa-amber-tint);
    border-color: var(--tohfa-amber);
    color: var(--tohfa-brown);
  }
  .back-tile .icon {
    font-size: var(--icon-btn);
  }
  .head-chip {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--tohfa-min-touch-target);
    height: var(--tohfa-min-touch-target);
    border-radius: var(--r-md);
    background: var(--tohfa-amber-tint);
    color: var(--tohfa-brown);
  }
  .head-chip .icon {
    font-size: var(--icon-nav);
  }
  .page-title {
    margin: 0;
    font-size: var(--fs-title);
    font-weight: var(--fw-xbold);
    line-height: 1.2;
  }
  .page-subtitle {
    margin: 0;
    font-size: var(--fs-dense);
    color: var(--tohfa-slate);
  }
  .page-head .tohfa-btn {
    min-height: var(--tohfa-min-touch-target);
    border-radius: var(--tohfa-radius-button);
  }

  /* ---------- Cards with the tinted header the designs draw ---------- */
  .card {
    background: var(--tohfa-surface);
    border: var(--border-card);
    border-radius: var(--r-card);
    overflow: hidden;
    min-width: 0;
  }
  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-8);
    margin: 0;
    padding: var(--space-12) var(--space-16);
    background: var(--tohfa-amber-tint);
    font-size: var(--fs-card);
    font-weight: var(--fw-bold);
    color: var(--tohfa-brown);
  }
  .card-head .title {
    display: inline-flex;
    align-items: center;
    gap: var(--space-8);
  }
  .card-head .icon {
    font-size: var(--icon-filter);
    color: var(--tohfa-brown);
  }
  .card-body {
    padding: var(--space-14) var(--space-16);
  }
  .card-body.flush {
    padding: 0;
  }
  .empty {
    margin: 0;
    font-size: var(--fs-dense);
    color: var(--tohfa-slate);
  }

  /* ---------- Label / value fields ---------- */
  .fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-14) var(--space-16);
    margin: 0;
  }
  .field {
    min-width: 0;
  }
  .field.full {
    grid-column: 1 / -1;
  }
  .field dt {
    margin-bottom: var(--space-4);
    font-size: var(--fs-badge);
    color: var(--tohfa-slate);
  }
  .field dd {
    margin: 0;
    font-size: var(--fs-cell);
    font-weight: var(--fw-bold);
    color: var(--tohfa-ink);
    overflow-wrap: anywhere;
  }
  .ok-text {
    color: var(--ok);
  }
  .warn-text {
    color: var(--warn);
  }
  .err-text {
    color: var(--err);
  }

  /* ---------- KPI tiles ---------- */
  .kpis {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-12);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .kpi {
    display: flex;
    align-items: center;
    gap: var(--space-12);
    min-width: 0;
    padding: var(--space-14) var(--space-16);
    background: var(--tohfa-surface);
    border: var(--border-card);
    border-radius: var(--r-card);
  }
  .kpi-chip {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--space-32);
    height: var(--space-32);
    border-radius: var(--r-md);
  }
  .kpi-chip .icon {
    font-size: var(--icon-filter);
  }
  .kpi-label {
    display: block;
    font-size: var(--fs-label);
    font-weight: var(--fw-semi);
    text-transform: uppercase;
    color: var(--tohfa-slate);
  }
  .kpi-value {
    display: block;
    margin-top: var(--space-4);
    font-size: var(--fs-kpi);
    font-weight: var(--fw-xbold);
    line-height: 1.1;
  }
  .tone-amber .kpi-chip { background: var(--tohfa-amber-tint); color: var(--tohfa-brown); }
  .tone-ok .kpi-chip { background: var(--ok-bg); color: var(--ok); }
  .tone-ok .kpi-value { color: var(--ok); }
  .tone-err .kpi-chip { background: var(--err-bg); color: var(--err); }
  .tone-err .kpi-value { color: var(--err); }
  .tone-warn .kpi-chip { background: var(--warn-bg); color: var(--tohfa-amber-active); }
  .tone-warn .kpi-value { color: var(--tohfa-amber-active); }
  .tone-neutral .kpi-chip { background: var(--neutral-status-bg); color: var(--neutral-status); }

  /* ---------- Pills + search toolbar ---------- */
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-8);
  }
  .pill {
    min-height: var(--tohfa-min-touch-target);
    padding: var(--space-6) var(--space-16);
    border: var(--border-input);
    border-radius: var(--tohfa-radius-button);
    background: var(--tohfa-surface);
    color: var(--tohfa-ink);
    font-size: var(--fs-dense);
    font-weight: var(--fw-semi);
  }
  .pill:hover {
    background: var(--tohfa-amber-tint);
  }
  .pill.selected,
  .pill.selected:hover {
    background: var(--tohfa-amber);
    border-color: var(--tohfa-amber);
    color: var(--tohfa-neutral-white);
  }
  .search {
    position: relative;
    display: flex;
    flex: 1;
    align-items: center;
    min-width: calc(var(--tohfa-min-touch-target) * 5);
  }
  .search .icon {
    position: absolute;
    left: var(--space-12);
    color: var(--tohfa-muted);
    font-size: var(--icon-input);
    pointer-events: none;
  }
  .search .tohfa-input {
    width: 100%;
    min-height: var(--tohfa-min-touch-target);
    padding-left: var(--space-32);
    border-radius: var(--tohfa-radius-input);
  }
  select.tohfa-input {
    min-height: var(--tohfa-min-touch-target);
    border-radius: var(--tohfa-radius-input);
    cursor: pointer;
  }

  /* ---------- Bars ---------- */
  .bar {
    height: var(--space-8);
    border-radius: var(--r-pill);
    background: var(--tohfa-divider);
    overflow: hidden;
  }
  .bar-fill {
    display: block;
    height: 100%;
    border-radius: var(--r-pill);
    background: var(--tohfa-amber);
  }
  .bar.near .bar-fill {
    background: var(--warn);
  }

  /* ---------- Table cells ---------- */
  .name-cell {
    display: inline-flex;
    align-items: center;
    gap: var(--space-10);
  }
  .row-chip {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--space-28);
    height: var(--space-28);
    border-radius: var(--r-sm);
    background: var(--tohfa-amber-tint);
    color: var(--tohfa-brown);
  }
  .row-chip .icon {
    font-size: var(--icon-row-action);
  }
  .strong {
    font-weight: var(--fw-bold);
  }
  .sub {
    display: block;
    font-size: var(--fs-badge);
    color: var(--tohfa-slate);
  }
  .status::before {
    content: '';
    width: var(--space-6);
    height: var(--space-6);
    margin-right: var(--space-4);
    border-radius: var(--r-circle);
    background: currentColor;
  }
  .row-actions {
    display: inline-flex;
    align-items: center;
    gap: var(--space-6);
  }
  .row-actions .tohfa-btn {
    padding: var(--space-4) var(--space-10);
    font-size: var(--fs-cap);
  }
  .row-actions .tohfa-btn .icon {
    font-size: var(--icon-row-action);
  }
  .kebab {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-4);
    border: none;
    border-radius: var(--r-xs);
    background: transparent;
    color: var(--tohfa-muted);
    cursor: not-allowed;
  }
  .kebab:hover {
    background: transparent;
  }

  @media (max-width: 1200px) {
    .kpis {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
`;
