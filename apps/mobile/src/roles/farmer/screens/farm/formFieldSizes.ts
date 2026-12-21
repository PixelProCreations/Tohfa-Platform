/**
 * One size standard for the boxes on the farmer's farm forms (text inputs,
 * dropdown/picker fields, date fields and notes boxes).
 *
 * Owner complaint (Dec 2026): the Input Management and Pest Management forms
 * felt too small to tap and read outdoors. The New Crop form was the one that
 * felt right (16pt text, 12pt corners, 14pt side padding, 8pt label gap), so
 * these values follow it and add a floor: every single-line box is at least
 * MIN_TOUCH_TARGET + spacing.sm tall, so it stays a comfortable target even
 * where a screen's own padding is smaller.
 *
 * Only sizes live here -- never colours, borders or weights, so each screen
 * keeps its own look. Every value comes from the design tokens; nothing is a
 * fixed `height`, so a box grows with the text at large font scale instead of
 * clipping it. There is no "field height" token, so the height is built from
 * the two nearest existing ones (minTouchTarget + spacing.sm).
 */
import { lineHeights, MIN_TOUCH_TARGET, radius, spacing, typography } from '../../theme';

/** Minimum height of a single-line input, picker or date field (44 + 8 = 52). */
export const FIELD_MIN_HEIGHT = MIN_TOUCH_TARGET + spacing.sm;
/** Text size inside a field: the body-large token (16), never caption/body-small. */
export const FIELD_FONT_SIZE = typography.bodyLarge;
/** Side padding inside a field (14, as on New Crop). */
export const FIELD_PADDING_H = spacing.mdLg;
/** Top/bottom padding inside a field (12). */
export const FIELD_PADDING_V = spacing.md;
/** Field corner radius (12, as on New Crop). */
export const FIELD_RADIUS = radius.lg;
/** Gap between a field's label and its box (8). */
export const FIELD_LABEL_GAP = spacing.sm;
/** Gap between one field group and the next (16). */
export const FIELD_GROUP_GAP = spacing.lg;
/** How many lines a notes box shows before it scrolls. */
export const NOTES_VISIBLE_LINES = 4;
/** Notes box minimum height: four lines of field text plus its top and bottom padding. */
export const NOTES_MIN_HEIGHT =
  Math.ceil(FIELD_FONT_SIZE * lineHeights.body) * NOTES_VISIBLE_LINES + FIELD_PADDING_V * 2;

/** Size part of a single-line field box (spread into a screen's own style). */
export const fieldBoxSize = {
  minHeight: FIELD_MIN_HEIGHT,
  paddingHorizontal: FIELD_PADDING_H,
  paddingVertical: FIELD_PADDING_V,
  borderRadius: FIELD_RADIUS,
} as const;

/** Size part of a multi-line notes box: four lines tall, text starting at the top. */
export const notesBoxSize = {
  minHeight: NOTES_MIN_HEIGHT,
  paddingHorizontal: FIELD_PADDING_H,
  paddingTop: FIELD_PADDING_V,
  paddingBottom: FIELD_PADDING_V,
  borderRadius: FIELD_RADIUS,
  fontSize: FIELD_FONT_SIZE,
  textAlignVertical: 'top',
} as const;
