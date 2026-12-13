/**
 * Which picture becomes which reference crop's BR-263 image, written by
 * `pnpm --filter @tohfa/api seed:crop-images` (cropImagesSeed.ts).
 *
 * The pictures are the customer-app product pictures the owner supplied on 2026-12-10, copied as
 * `db/seed/assets/crop-images/<slug>.png`. The zip's own file names (index.ts) were found to be
 * WRONG for many files (veg_carrot.png is a cabbage), so each picture was chosen by what it shows,
 * and the owner approved the matching. Provenance and the confidence notes are in that folder's
 * README.md. An admin can replace any of them through the Add/Edit Crop form; the seed never
 * overwrites an image a crop already has.
 *
 * Slugs are crop_master.slug values of db/seed/001_reference.sql (e.g. `pepper`, `millet`), not
 * display names.
 */
import { join } from 'node:path';
import { SEED_DIR } from '../../paths.js';

export type CropImageConfidence = 'high' | 'medium' | 'low';

export interface CropImageSpec {
  /** crop_master.slug the row is matched by; the asset is `<slug>.png`. */
  slug: string;
  /** How sure the match is (low/medium: see the README for why). */
  confidence: CropImageConfidence;
  /** What the picture shows, for the person reviewing it. */
  shows: string;
}

export const CROP_IMAGES_ASSET_DIR = join(SEED_DIR, 'assets', 'crop-images');

export function cropImageAssetPath(slug: string, assetDir: string = CROP_IMAGES_ASSET_DIR): string {
  return join(assetDir, `${slug}.png`);
}

/** Reference crops with no suitable picture in the supplied set: left without an image. */
export const CROP_IMAGES_NO_MATCH: readonly string[] = ['leek', 'rajma'];

export const CROP_IMAGES: readonly CropImageSpec[] = [
  { slug: 'avocado', confidence: 'high', shows: 'whole avocados plus a halved one with stone, leaves' },
  { slug: 'banana', confidence: 'high', shows: 'bunch of yellow bananas plus a peeled/sliced banana' },
  { slug: 'beans', confidence: 'high', shows: 'pile of whole green French beans' },
  { slug: 'beetroot', confidence: 'high', shows: 'whole beetroot with stalks plus a halved beet' },
  { slug: 'pepper', confidence: 'high', shows: 'wooden bowl full of black peppercorns (top view)' },
  { slug: 'broccoli', confidence: 'high', shows: 'whole broccoli heads' },
  { slug: 'cabbage', confidence: 'high', shows: 'whole green cabbage plus cut halves' },
  { slug: 'cardamom', confidence: 'high', shows: 'wooden bowl of green cardamom pods' },
  { slug: 'carrot', confidence: 'high', shows: 'three whole carrots with green tops' },
  { slug: 'cauliflower', confidence: 'high', shows: 'whole cauliflower head with leaves' },
  { slug: 'celery', confidence: 'medium', shows: 'wooden bowl of chopped celery stalks and leaves (top view)' },
  { slug: 'coffee', confidence: 'medium', shows: 'two roasted coffee beans with a green leaf (close-up)' },
  { slug: 'coriander', confidence: 'medium', shows: 'wooden bowl of fresh coriander leaves (top view)' },
  { slug: 'millet', confidence: 'high', shows: 'small bowl of reddish-brown round ragi grains (top view)' },
  { slug: 'garlic', confidence: 'high', shows: 'whole garlic bulbs with a sprig of parsley' },
  { slug: 'lettuce', confidence: 'medium', shows: 'wooden bowl of torn green lettuce leaves (top view)' },
  { slug: 'mint', confidence: 'medium', shows: 'wooden bowl of fresh mint leaves (top view)' },
  { slug: 'orange', confidence: 'high', shows: 'whole orange with leaf, a halved orange and a wedge' },
  { slug: 'passion-fruit', confidence: 'high', shows: 'whole purple passion fruit plus halves showing pulp' },
  { slug: 'peach', confidence: 'high', shows: 'whole peach with leaf, a halved peach with stone and a slice' },
  { slug: 'pear', confidence: 'high', shows: 'two whole green-yellow pears' },
  { slug: 'peas', confidence: 'high', shows: 'green pea pods, one open, with loose peas' },
  { slug: 'plum', confidence: 'high', shows: 'several red plums plus a halved plum with stone' },
  { slug: 'potato', confidence: 'high', shows: 'heap of whole potatoes' },
  { slug: 'radish', confidence: 'high', shows: 'two round red-and-white radishes with leaves' },
  { slug: 'spinach', confidence: 'medium', shows: 'wooden bowl of fresh spinach leaves (top view)' },
  { slug: 'strawberry', confidence: 'high', shows: 'three whole strawberries with leaves' },
  { slug: 'tea', confidence: 'low', shows: 'packaged kraft pouch "Nilgiri Green Tea" with a tea-leaf illustration' },
];
