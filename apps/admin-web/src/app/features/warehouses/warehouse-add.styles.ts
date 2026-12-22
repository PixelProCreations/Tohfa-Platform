/**
 * Styles shared by the Add Warehouse wizard and its four steps. Tokens only (theme.css /
 * tokens.generated.css); no literal colours or spacing.
 *
 * NOTE: styles.css gives every <button> an amber background, so each button style below sets
 * its own background explicitly.
 */
export const WAREHOUSE_FORM_STYLES = `
  :host {
    display: block;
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

  /* ---------- Sections ---------- */
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-18);
  }
  .section-title {
    display: flex;
    align-items: center;
    gap: var(--space-8);
    margin: 0 0 var(--space-14);
    font-size: var(--fs-body);
    font-weight: var(--fw-bold);
    color: var(--tohfa-brown);
  }
  .section-title .icon {
    color: var(--tohfa-amber);
    font-size: var(--icon-filter);
  }
  .section-title.spread {
    justify-content: space-between;
  }
  .divider {
    margin: var(--space-4) 0;
    border: none;
    border-top: var(--border-divider);
  }

  /* ---------- Fields ---------- */
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-14);
  }
  .full {
    grid-column: 1 / -1;
  }
  .field {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .field .tohfa-label {
    font-size: var(--fs-dense);
  }
  .tohfa-input {
    min-height: var(--tohfa-min-touch-target);
    border-radius: var(--tohfa-radius-input);
  }
  textarea.tohfa-input {
    min-height: calc(var(--tohfa-min-touch-target) * 2.5);
    resize: vertical;
  }
  select.tohfa-input {
    cursor: pointer;
  }
  .tohfa-input.invalid,
  .group.invalid {
    border-color: var(--err);
  }
  .field-error {
    margin: var(--space-4) 0 0;
    font-size: var(--fs-cap);
    color: var(--err);
  }
  .field-hint {
    margin: var(--space-4) 0 0;
    font-size: var(--fs-cap);
    color: var(--tohfa-slate);
  }
  .counter {
    margin: var(--space-4) 0 0;
    align-self: flex-end;
    font-size: var(--fs-cap);
    color: var(--tohfa-muted);
  }

  /* Prefix (+91, phone icon) and suffix (°C, %, unit) groups share the input frame. */
  .group {
    display: flex;
    align-items: stretch;
    border: var(--border-input);
    border-radius: var(--tohfa-radius-input);
    background: var(--tohfa-surface);
    overflow: hidden;
  }
  .group:focus-within {
    border-color: var(--tohfa-amber);
    box-shadow: var(--tohfa-focus-ring);
  }
  .group .tohfa-input {
    border: none;
    border-radius: 0;
    box-shadow: none;
  }
  .affix {
    display: inline-flex;
    align-items: center;
    padding: 0 var(--space-12);
    background: var(--tohfa-page);
    color: var(--tohfa-ink);
    font-size: var(--fs-dense);
    font-weight: var(--fw-bold);
  }
  .affix.prefix {
    border-right: var(--border-input);
  }
  .affix.suffix {
    border-left: var(--border-input);
  }
  .affix .icon {
    color: var(--tohfa-muted);
    font-size: var(--icon-input);
  }
  .group select.unit {
    flex: none;
    width: auto;
    border-left: var(--border-input);
    background: var(--tohfa-page);
    font-weight: var(--fw-bold);
  }
  .group.narrow {
    max-width: calc(var(--space-32) * 6);
  }

  /* ---------- Switches (role="switch") ---------- */
  .switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-12);
  }
  .switch {
    flex: none;
    position: relative;
    width: calc(var(--space-20) * 2);
    height: var(--space-24);
    padding: 0;
    border: none;
    border-radius: var(--r-pill);
    background: var(--tohfa-checkbox-border);
    cursor: pointer;
  }
  .switch::after {
    content: '';
    position: absolute;
    top: var(--space-4);
    left: var(--space-4);
    width: var(--space-16);
    height: var(--space-16);
    border-radius: var(--r-circle);
    background: var(--tohfa-surface);
    transition: transform 0.15s ease;
  }
  .switch[aria-checked='true'] {
    background: var(--ok);
  }
  .switch[aria-checked='true']::after {
    transform: translateX(var(--space-16));
  }
  .switch:hover {
    background: var(--tohfa-strong-border);
  }
  .switch[aria-checked='true']:hover {
    background: var(--ok);
  }
  .switch-text {
    display: flex;
    flex-direction: column;
  }
  .switch-title {
    font-size: var(--fs-cell);
    font-weight: var(--fw-bold);
  }
  .switch-hint {
    font-size: var(--fs-cap);
    color: var(--tohfa-slate);
  }

  /* ---------- Link-style and outline buttons ---------- */
  .link-btn {
    display: inline-flex;
    align-items: center;
    gap: var(--space-6);
    min-height: var(--tohfa-min-touch-target);
    padding: 0;
    border: none;
    background: none;
    color: var(--tohfa-amber-active);
    font-size: var(--fs-dense);
    font-weight: var(--fw-bold);
    cursor: pointer;
  }
  .link-btn:hover {
    background: none;
    color: var(--tohfa-brown);
  }
  .outline-btn {
    min-height: var(--tohfa-min-touch-target);
    border-radius: var(--tohfa-radius-button);
  }

  /* ---------- Two-column cards with tinted header ---------- */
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
  @media (max-width: 1000px) {
    .cols {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`;
