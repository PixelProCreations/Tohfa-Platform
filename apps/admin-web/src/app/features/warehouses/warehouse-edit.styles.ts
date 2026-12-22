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
  .full-row {
    grid-column: 1 / -1;
  }
  .field-server-error {
    margin: var(--space-4) 0 0;
    font-size: var(--fs-cap);
    color: var(--err);
  }
`,
];
