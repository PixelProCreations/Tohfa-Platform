/**
 * Styles of the Edit Warehouse tabs (designs 16–19), layered on the Add wizard's form styles
 * (WAREHOUSE_FORM_STYLES: fields, groups, switches). What the edit design adds is the card with a
 * tinted header, the two-column card layout and the filled day chips. Tokens only.
 *
 * NOTE: styles.css gives every <button> an amber background, so each button style sets its own.
 */
import { WAREHOUSE_FORM_STYLES } from './warehouse-add.styles';

export const WAREHOUSE_EDIT_STYLES = [
  WAREHOUSE_FORM_STYLES,
  `
  .cols {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-14);
    align-items: start;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: var(--space-14);
    min-width: 0;
  }
  .full-row {
    grid-column: 1 / -1;
  }

  /* ---------- Card with tinted header ---------- */
  .ecard {
    border: var(--border-card);
    border-radius: var(--r-card);
    background: var(--tohfa-surface);
    overflow: hidden;
  }
  .ecard-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-12);
    min-height: var(--tohfa-min-touch-target);
    padding: var(--space-6) var(--space-16);
    background: var(--tohfa-amber-tint);
  }
  .ecard-title {
    display: flex;
    align-items: center;
    gap: var(--space-8);
    margin: 0;
    font-size: var(--fs-body);
    font-weight: var(--fw-bold);
    color: var(--tohfa-brown);
  }
  .ecard-title .icon {
    font-size: var(--icon-filter);
    color: var(--tohfa-brown);
  }
  .ecard-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-14);
    padding: var(--space-16);
  }
  .field-server-error {
    margin: var(--space-4) 0 0;
    font-size: var(--fs-cap);
    color: var(--err);
  }

  @media (max-width: 1000px) {
    .cols {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`,
];
