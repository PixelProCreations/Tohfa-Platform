/**
 * Styles shared by the three Customer Wallet screens (63, 65, 66). Every colour, size, spacing and
 * radius is a theme / design-token custom property (root CLAUDE.md §2.7).
 */
export const WALLET_SHARED_STYLES = `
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

  /* ---------- Page header ---------- */
  .page-head {
    display: flex;
    align-items: flex-start;
    gap: var(--space-12);
  }
  .head-chip {
    flex: none;
    width: auto;
    height: auto;
    padding: var(--space-10);
    border-radius: var(--r-md);
    background: var(--tohfa-amber-tint);
    color: var(--tohfa-amber);
  }
  .head-chip .icon {
    font-size: var(--icon-nav);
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

  /* ---------- Cards ---------- */
  .card {
    background: var(--tohfa-surface);
    border: var(--border-card);
    border-radius: var(--r-card);
    padding: var(--space-18);
  }
  .card-title {
    margin: 0 0 var(--space-14);
    font-size: var(--fs-card);
    font-weight: var(--fw-xbold);
    color: var(--tohfa-brown);
  }

  /* ---------- Customer identity ---------- */
  .who {
    display: flex;
    align-items: center;
    gap: var(--space-14);
  }
  .avatar {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: calc(var(--space-24) * 2);
    height: calc(var(--space-24) * 2);
    border-radius: var(--r-circle);
    background: var(--tohfa-amber-tint);
    color: var(--tohfa-amber);
  }
  .who-name {
    margin: 0 0 var(--space-4);
    font-size: var(--fs-card);
    font-weight: var(--fw-xbold);
  }
  .who-meta {
    margin: 0;
    font-size: var(--fs-cap);
    font-weight: var(--fw-semi);
    color: var(--tohfa-slate);
  }

  /* ---------- Amounts and badges ---------- */
  .credit {
    color: var(--ok);
    font-weight: var(--fw-xbold);
  }
  .debit {
    color: var(--err);
    font-weight: var(--fw-xbold);
  }
  .zero {
    color: var(--tohfa-ink);
    font-weight: var(--fw-xbold);
  }
  .badge-icon {
    gap: var(--space-4);
  }
  .badge-icon .icon {
    font-size: var(--fs-badge);
  }

  /* ---------- Banners ---------- */
  .banner-row {
    justify-content: space-between;
  }
  .banner-close {
    padding: 0;
    border: none;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  .banner-close:hover {
    background: transparent;
  }

  /* ---------- Buttons ---------- */
  .tohfa-btn {
    min-height: var(--tohfa-min-touch-target);
    border-radius: var(--tohfa-radius-button);
  }
`;
