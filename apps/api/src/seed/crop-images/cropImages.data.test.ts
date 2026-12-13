/**
 * The crop-image seed's mapping and its 28 PNG assets (db/seed/assets/crop-images/), no database.
 * The seed stores these bytes UNCHANGED as each crop's BR-263 image, so every asset must already
 * be what the BR-263 attach path would accept: a real, decodable PNG with no EXIF/XMP/IPTC (BR-16).
 */
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { sniffMimeType } from '../../storage/imageProcessor.js';
import { CROP_DETAILS } from '../crop-details/cropDetails.data.js';
import { CROP_IMAGES, CROP_IMAGES_ASSET_DIR, CROP_IMAGES_NO_MATCH, cropImageAssetPath } from './cropImages.data.js';
import { loadCropImageAssets } from './cropImagesSeed.js';
import { cropImagesSeedRefusal } from './guard.js';

/** The 30 reference crops of db/seed/001_reference.sql (the crop-detail seed covers exactly them). */
const REFERENCE_SLUGS = CROP_DETAILS.map((c) => c.slug);

describe('crop-image seed data', () => {
  it('maps 28 distinct reference crops; leek and rajma have no picture; together they are all 30', () => {
    const slugs = CROP_IMAGES.map((c) => c.slug);
    expect(slugs).toHaveLength(28);
    expect(new Set(slugs).size).toBe(28);
    for (const slug of slugs) expect(REFERENCE_SLUGS, slug).toContain(slug);
    expect([...CROP_IMAGES_NO_MATCH].sort()).toEqual(['leek', 'rajma']);
    expect([...slugs, ...CROP_IMAGES_NO_MATCH].sort()).toEqual([...REFERENCE_SLUGS].sort());
  });

  it('uses the database slugs (pepper, millet), not display names', () => {
    const slugs = CROP_IMAGES.map((c) => c.slug);
    expect(slugs).toContain('pepper');
    expect(slugs).toContain('millet');
    expect(slugs).not.toContain('black-pepper');
    expect(slugs).not.toContain('finger-millet');
  });

  it('the asset folder holds exactly the 28 <slug>.png files and the README', async () => {
    const files = (await readdir(CROP_IMAGES_ASSET_DIR)).sort();
    expect(files).toEqual([...CROP_IMAGES.map((c) => `${c.slug}.png`), 'README.md'].sort());
  });

  it('BR-263 / BR-16: every asset is a decodable PNG (magic bytes) with no EXIF, XMP or IPTC', async () => {
    for (const { slug } of CROP_IMAGES) {
      const bytes = await readFile(cropImageAssetPath(slug));
      expect(bytes.length, slug).toBeGreaterThan(0);
      expect(sniffMimeType(bytes), slug).toBe('image/png');
      const meta = await sharp(bytes).metadata();
      expect(meta.format, slug).toBe('png');
      expect(meta.exif, slug).toBeUndefined();
      expect(meta.xmp, slug).toBeUndefined();
      expect(meta.iptc, slug).toBeUndefined();
      // It really decodes, not only starts with the PNG signature.
      const { info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
      expect(info.width, slug).toBeGreaterThan(0);
      expect(info.height, slug).toBeGreaterThan(0);
    }
  });

  it('loadCropImageAssets returns each asset with its sha256 and size', async () => {
    const assets = await loadCropImageAssets(CROP_IMAGES);
    expect(assets).toHaveLength(28);
    for (const asset of assets) {
      const bytes = await readFile(cropImageAssetPath(asset.slug));
      expect(asset.bytes.equals(bytes), asset.slug).toBe(true);
      expect(asset.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
      expect(asset.sizeBytes).toBe(bytes.length);
    }
  });

  it('loadCropImageAssets refuses a non-PNG or a missing asset before anything is written', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'crop-images-bad-'));
    try {
      await writeFile(path.join(dir, 'carrot.png'), Buffer.from('GIF89a not a png at all'));
      await expect(loadCropImageAssets([{ slug: 'carrot', confidence: 'high', shows: 'x' }], dir)).rejects.toThrow(/carrot.*not a PNG/);
      await expect(loadCropImageAssets([{ slug: 'potato', confidence: 'high', shows: 'x' }], dir)).rejects.toThrow(/potato/);
      // A truncated PNG: right signature, undecodable body.
      const real = await readFile(cropImageAssetPath('carrot'));
      await writeFile(path.join(dir, 'carrot.png'), real.subarray(0, 64));
      await expect(loadCropImageAssets([{ slug: 'carrot', confidence: 'high', shows: 'x' }], dir)).rejects.toThrow(/carrot/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('crop-image seed guard', () => {
  const ok = { SEED_CROP_IMAGES: 'true', DATABASE_URL: 'postgres://u:p@localhost:5432/x' };

  it('is opt-in, refuses production, and needs an explicit DATABASE_URL', () => {
    expect(cropImagesSeedRefusal(ok)).toBeNull();
    expect(cropImagesSeedRefusal({ ...ok, SEED_CROP_IMAGES: undefined })).toMatch(/SEED_CROP_IMAGES=true/);
    expect(cropImagesSeedRefusal({ ...ok, SEED_CROP_IMAGES: '1' })).toMatch(/SEED_CROP_IMAGES=true/);
    expect(cropImagesSeedRefusal({ ...ok, NODE_ENV: 'production' })).toMatch(/production/);
    expect(cropImagesSeedRefusal({ ...ok, DATABASE_URL: '' })).toMatch(/DATABASE_URL/);
    expect(cropImagesSeedRefusal({ SEED_CROP_IMAGES: 'true' })).toMatch(/DATABASE_URL/);
  });

  it('a storage-dir override must be an absolute path and cannot be combined with Azure', () => {
    expect(cropImagesSeedRefusal({ ...ok, SEED_CROP_IMAGES_LOCAL_DIR: '/tmp/x' })).toBeNull();
    expect(cropImagesSeedRefusal({ ...ok, SEED_CROP_IMAGES_LOCAL_DIR: 'relative/dir' })).toMatch(/absolute/);
    expect(
      cropImagesSeedRefusal({ ...ok, SEED_CROP_IMAGES_LOCAL_DIR: '/tmp/x', AZURE_STORAGE_CONNECTION_STRING: 'DefaultEndpointsProtocol=https;x' }),
    ).toMatch(/Azure/);
  });
});
