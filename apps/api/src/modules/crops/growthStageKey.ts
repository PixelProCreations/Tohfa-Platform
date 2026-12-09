/**
 * BR-264: the stable code of a crop's growth stage, derived from its name.
 *
 * WHY derive it at all: `crop_milestone_templates` and `farm_crop_milestones` are keyed by
 * `(crop, stage_code)` (0036's unique constraints). The admin now names stages freely, so the code
 * must come from the name, and it must be the SAME code the BR-257 fixed stages already use for
 * the same name ('Seeding' -> STAGE_SEEDING, 'Fruit setting' and 'Fruit-setting' ->
 * STAGE_FRUIT_SETTING). That is what lets a legacy crop be re-saved through the named shape
 * without touching its template rows: the repo upserts on the code, so the rows keep their ids and
 * the farmers' milestones keep their template_id.
 *
 * Consequence (documented in BR-264): RENAMING a stage changes its code. The old template row is
 * deleted and a new one inserted; a farmer's existing milestone for that stage keeps its own copied
 * name, status and dates and only loses its template_id (ON DELETE SET NULL), exactly as a dropped
 * stage does under BR-257e.
 *
 * Pure: no I/O, used by the request schema (duplicate-code check) and the service (row codes).
 */
import { createHash } from 'node:crypto';

/** Longest code body after `STAGE_` (the name itself is capped at 80 characters by the schema). */
const MAX_CODE_BODY = 60;

/** Trimmed, with every run of whitespace collapsed to one space: how a stage name is stored. */
export function normaliseStageName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

const trimUnderscores = (s: string): string => s.replace(/^_+|_+$/g, '');

/**
 * `STAGE_<BODY>`: the name with diacritics folded (NFKD, combining marks removed), upper-cased,
 * every run of characters other than A-Z / 0-9 turned into one `_`, `_` trimmed from both ends,
 * capped at 60 characters (and re-trimmed). A name with no Latin letter or digit (a Tamil-only
 * name) has no such body, so it gets `STAGE_X` + the first 8 hex characters (lower-case, so it can
 * never equal an upper-case body) of the SHA-256 of the lower-cased, normalised name.
 */
export function deriveStageCode(name: string): string {
  const folded = name.normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase();
  const body = trimUnderscores(trimUnderscores(folded.replace(/[^A-Z0-9]+/g, '_')).slice(0, MAX_CODE_BODY));
  if (body.length > 0) return `STAGE_${body}`;
  const digest = createHash('sha256').update(normaliseStageName(name).toLowerCase(), 'utf8').digest('hex');
  return `STAGE_X${digest.slice(0, 8)}`;
}
