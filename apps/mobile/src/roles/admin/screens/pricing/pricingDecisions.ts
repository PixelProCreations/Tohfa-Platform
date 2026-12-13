/**
 * Pending owner UI defaults (D11, D15, D16) centralized in one switchboard so
 * behaviour changes need only flipping a flag rather than hunting JSX.
 */
export const PRICING_UI_DEFAULTS = {
  /** D16: Confirmation checkbox in Step 3 starts unticked. */
  confirmPreticked: false,
  /** D15: Show crop thumbnails on the bulk preview table and SA ceiling cards. */
  showCropPicture: true,
} as const;
